/** 独立 AI 增强审查服务端代理（零依赖，node:http）。
 *  运行：node server/ai-review-server.ts（Node ≥ 24，原生 TS 类型剥离）。
 *  密钥只从服务端环境变量读取，绝不写入前端源码、响应体或日志。
 *  法律数据用 fs 装载 data/legal/*.json（与 B 的 src/legal/query.ts 同构；
 *  query.ts 的 JSON import 无 attribute，Node 原生运行无法直接 import）。 */

import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

import { runAiReview } from '../src/ai-review/review.ts';
import type { AiReviewDeps } from '../src/ai-review/review.ts';
import { createLlmTransport } from '../src/ai-review/client.ts';
import type { LlmConfig, LlmTransport } from '../src/ai-review/client.ts';
import { articlesForScenarioLike, buildLegalContext, formatArticleCitationLike } from '../src/ai-review/legal.ts';
import type { LegalArticleLike, LegalContext, LegalRiskEntryLike } from '../src/ai-review/legal.ts';
import type { AiErrorCode, AiReviewRequest, AiReviewResult } from '../src/ai-review/types.ts';

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_LEGAL_DIR = join(SERVER_DIR, '..', 'data', 'legal');
/** 请求体上限：合同正文 6 万字（≈180KB UTF-8）留足余量，同时挡住无意义的超大包。 */
export const MAX_BODY_BYTES = 1_048_576;

/** 常量时间比较，避免通过响应时间逐字节猜出令牌。 */
export function tokenMatches(presented: string | undefined, expected: string): boolean {
  if (typeof presented !== 'string') return false;
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** 定长窗口计数：比赛演示规模够用，不引入外部存储。 */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  private readonly max: number;
  private readonly windowMs: number;
  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }
  /** 返回本次是否放行；同时给出剩余名额与建议等待秒数，便于 429 带上 Retry-After。 */
  take(key: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const windowStart = now - this.windowMs;
    const kept = (this.hits.get(key) ?? []).filter((t) => t > windowStart);
    if (kept.length >= this.max) {
      this.hits.set(key, kept);
      const waitMs = kept[0] + this.windowMs - now;
      return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) };
    }
    kept.push(now);
    this.hits.set(key, kept);
    // 顺手清理，避免不同来源地址无限累积
    if (this.hits.size > 4096) {
      for (const [k, list] of this.hits) if (list.filter((t) => t > windowStart).length === 0) this.hits.delete(k);
    }
    return { allowed: true, remaining: Math.max(0, this.max - kept.length), retryAfterSec: 0 };
  }
}

/** 只放行显式列出的来源；未配置时保持同源语义（不下发任何 CORS 头）。 */
export function corsHeadersFor(origin: string | undefined, allowed: readonly string[]): Record<string, string> | null {
  if (!origin || allowed.length === 0 || !allowed.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, X-Access-Token',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Max-Age': '600',
  };
}

export interface HandlerDeps {
  transport: LlmTransport;
  contextFor: (scenario: string) => LegalContext;
  model: string;
}

export interface HandlerResponse {
  httpStatus: number;
  result: AiReviewResult;
}

const ERROR_HTTP_STATUS: Record<AiErrorCode, number> = {
  invalid_request: 400,
  text_too_long: 400,
  not_configured: 500,
  timeout: 502,
  network: 502,
  auth: 502,
  rate_limit: 502,
  http_error: 502,
  empty_response: 502,
  invalid_json: 502,
  invalid_schema: 502,
};

function errorBody(code: AiErrorCode, message: string): AiReviewResult {
  return { status: 'error', findings: [], summary: null, warnings: [], error: { code, message }, model: null, usage: null, durationMs: 0 };
}

/** 纯函数请求处理（可注入依赖，供测试与未来集成复用）。 */
export async function handleAiReviewRequest(body: unknown, deps: HandlerDeps): Promise<HandlerResponse> {
  if (body === null || typeof body !== 'object' || Array.isArray(body))
    return { httpStatus: 400, result: errorBody('invalid_request', '请求体必须是 JSON 对象') };
  const obj = body as Record<string, unknown>;
  const request: AiReviewRequest = {
    rawText: obj['rawText'] as string,
    scenario: obj['scenario'] as AiReviewRequest['scenario'],
    ...(obj['partySide'] != null ? { partySide: obj['partySide'] as AiReviewRequest['partySide'] } : {}),
  };
  if (typeof request.rawText !== 'string')
    return { httpStatus: 400, result: errorBody('invalid_request', 'rawText 必须是字符串') };
  if (typeof request.scenario !== 'string')
    return { httpStatus: 400, result: errorBody('invalid_request', 'scenario 必须是字符串') };
  let context: LegalContext;
  try {
    context = deps.contextFor(request.scenario);
  } catch {
    return { httpStatus: 400, result: errorBody('invalid_request', `scenario 非法: ${request.scenario}`) };
  }
  const reviewDeps: AiReviewDeps = { transport: deps.transport, context, model: deps.model };
  const result = await runAiReview(request, reviewDeps);
  const httpStatus = result.status === 'error' && result.error ? ERROR_HTTP_STATUS[result.error.code] : 200;
  return { httpStatus, result };
}

export function loadLegalData(legalDir: string = DEFAULT_LEGAL_DIR): {
  articles: LegalArticleLike[];
  riskMapping: Record<string, LegalRiskEntryLike>;
} {
  const articles = JSON.parse(readFileSync(join(legalDir, 'articles.json'), 'utf8')) as LegalArticleLike[];
  const riskMapping = JSON.parse(readFileSync(join(legalDir, 'risk-mapping.json'), 'utf8')) as Record<string, LegalRiskEntryLike>;
  return { articles, riskMapping };
}

export function makeContextFor(legalDir?: string): (scenario: string) => LegalContext {
  const { articles, riskMapping } = loadLegalData(legalDir);
  return (scenario) => {
    if (scenario !== 'manufacturing_procurement' && scenario !== 'employment')
      throw new Error(`scenario 非法: ${scenario}`);
    return buildLegalContext(articlesForScenarioLike(articles, riskMapping, scenario), riskMapping, scenario, formatArticleCitationLike);
  };
}

export interface ServerOptions {
  config: LlmConfig;
  fetchImpl?: typeof fetch;
  legalDir?: string;
  /** 代理自身的访问令牌（不是模型密钥）。设置后所有 /api/ai-review 必须带 X-Access-Token。 */
  accessToken?: string;
  /** 允许跨源调用本站点函数的页面来源；留空即只接受同源请求。 */
  allowedOrigins?: string[];
  /** 主动限流：同一来源在 windowMs 内最多 max 次调用。 */
  rateLimit?: { max: number; windowMs: number };
}

function sendJson(res: ServerResponse, status: number, payload: unknown, extraHeaders: Record<string, string> = {}): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(body);
}

/**
 * 读取请求体，超过上限后只计数不再缓存。
 *
 * 这里刻意不调 `req.destroy()`：过早断开 socket 会让客户端拿到连接重置而不是 413，
 * 前端就无法区分「正文太大」和「服务不可用」，只能笼统报网络错误。
 * 但也不能无限陪跑，因此留出 4 倍余量后强制断开，挡住根本不听提示的上行流。
 */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    let overflow = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        overflow = true;
        chunks.length = 0;
        if (size > MAX_BODY_BYTES * 4) {
          // 只拒绝、不抢先 destroy：否则 413 还没写出去连接就断了，客户端拿到的是连接重置。
          reject(Object.assign(new Error('请求体持续超过上限'), { statusCode: 413 }));
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (overflow) {
        reject(Object.assign(new Error(`请求体超过 ${MAX_BODY_BYTES} 字节上限`), { statusCode: 413 }));
        return;
      }
      resolvePromise(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

export function createReviewServer(options: ServerOptions) {
  const transport = createLlmTransport(options.config, { fetchImpl: options.fetchImpl });
  const contextFor = makeContextFor(options.legalDir);
  const deps: HandlerDeps = { transport, contextFor, model: options.config.model };
  const allowedOrigins = options.allowedOrigins ?? [];
  const limiter = options.rateLimit ? new RateLimiter(options.rateLimit.max, options.rateLimit.windowMs) : null;
  const providerHost = (() => {
    try {
      return new URL(options.config.baseUrl).host;
    } catch {
      return 'unknown-host';
    }
  })();
  // 法条数量只在健康检查里展示，装载一次即可：不做每次请求读盘
  const kbSize = (() => {
    try {
      const { articles, riskMapping } = loadLegalData(options.legalDir);
      return { articles: articles.length, riskTypes: Object.keys(riskMapping).length };
    } catch {
      return null;
    }
  })();

  return createServer((req, res) => {
    const started = Date.now();
    const path = (req.url ?? '').split('?')[0];
    const cors = corsHeadersFor(req.headers.origin, allowedOrigins);
    const headers = cors ?? {};
    const log = (status: number) =>
      console.log(`${req.method} ${path} → ${status} (${Date.now() - started}ms)`);

    if (req.method === 'OPTIONS') {
      // 预检只对显式授权的来源回 CORS 头，其余一律 404，不给探测者信息
      if (cors) {
        res.writeHead(204, cors);
        res.end();
        log(204);
      } else {
        sendJson(res, 404, errorBody('invalid_request', '未知路径'), {});
        log(404);
      }
      return;
    }

    if (path === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, model: options.config.model, provider: providerHost, kb: kbSize, auth: Boolean(options.accessToken) }, cors ?? {});
      log(200);
      return;
    }
    if (path === '/api/ai-review') {
      if (req.method !== 'POST') {
        sendJson(res, 405, errorBody('invalid_request', '仅支持 POST'), headers);
        log(405);
        return;
      }
      // 鉴权先于限流与解析：未授权的调用不应消耗额度，也不应把请求体读进内存
      if (options.accessToken && !tokenMatches(req.headers['x-access-token'] as string | undefined, options.accessToken)) {
        sendJson(res, 401, errorBody('auth', '访问令牌缺失或无效'), headers);
        log(401);
        return;
      }
      const clientKey = req.socket.remoteAddress ?? 'unknown';
      if (limiter) {
        const verdict = limiter.take(clientKey);
        if (!verdict.allowed) {
          sendJson(res, 429, errorBody('rate_limit', `调用过于频繁，请 ${verdict.retryAfterSec} 秒后重试`), {
            ...headers,
            'Retry-After': String(verdict.retryAfterSec),
          });
          log(429);
          return;
        }
      }
      readBody(req)
        .then((text) => {
          let body: unknown;
          try {
            body = JSON.parse(text);
          } catch {
            return { httpStatus: 400, result: errorBody('invalid_request', '请求体不是合法 JSON') };
          }
          return handleAiReviewRequest(body, deps);
        })
        .then(({ httpStatus, result }) => {
          sendJson(res, httpStatus, result, headers);
          log(httpStatus);
        })
        .catch((e: unknown) => {
          const status = typeof e === 'object' && e !== null && 'statusCode' in e ? (e as { statusCode: number }).statusCode : 500;
          // 超限上行可能还在继续，响应写完就断开，不陪客户端无限收包
          if (status === 413) res.once('finish', () => req.destroy());
          sendJson(res, status, errorBody(status === 413 ? 'text_too_long' : 'network', e instanceof Error ? e.message : String(e)), headers);
          log(status);
        });
      return;
    }
    sendJson(res, 404, errorBody('invalid_request', `未知路径 ${path}`), headers);
    log(404);
  });
}

export interface EnvConfig {
  config: LlmConfig;
  /** 服务端单次审查的最坏耗时上限（启动时校验，必须容纳最坏超时+退避）。 */
  budgetMs: number;
  host: string;
  port: number;
  accessToken?: string;
  allowedOrigins: string[];
  rateLimit: { max: number; windowMs: number };
}

/** 数字型环境变量必须校验：`Number('abc')` 得到 NaN 会让超时立刻触发或让退避彻底失效。 */
function readInt(env: Record<string, string | undefined>, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} 非法：需要 ${min}–${max} 之间的整数，收到「${raw}」`);
  }
  return value;
}

/** 浏览器侧最多等 `AI_PROXY_TIMEOUT_MS`（见 src/app/aiProvider.ts），服务端最坏耗时必须落在预算内。 */
export const DEFAULT_BUDGET_MS = 45_000;

/**
 * 最坏墙钟耗时：每次尝试都跑满超时，再叠加重试前的指数退避。
 * 退避算法与 src/ai-review/client.ts 的 `400 * 2 ** (attempt - 1)` 保持一致，
 * 两处一旦漂移，这里算出的预算就会低估真实耗时。
 */
export function worstCaseLlmMs(config: Pick<LlmConfig, 'timeoutMs' | 'maxRetries'>): number {
  const attempts = (config.maxRetries ?? 1) + 1;
  let backoff = 0;
  for (let i = 1; i < attempts; i += 1) backoff += 400 * 2 ** (i - 1);
  return (config.timeoutMs ?? 20000) * attempts + backoff;
}

/** 从环境变量读取配置；缺少必需项时抛错（错误信息不含密钥值）。 */
export function configFromEnv(env: Record<string, string | undefined> = process.env): EnvConfig {
  const baseUrl = env['CG_LLM_BASE_URL'];
  const apiKey = env['CG_LLM_API_KEY'];
  const model = env['CG_LLM_MODEL'];
  const missing = [
    !baseUrl && 'CG_LLM_BASE_URL',
    !apiKey && 'CG_LLM_API_KEY',
    !model && 'CG_LLM_MODEL',
  ].filter(Boolean);
  if (missing.length > 0) throw new Error(`缺少必需环境变量: ${missing.join(', ')}（密钥只在服务端配置，勿写入前端）`);
  const host = env['CG_AI_REVIEW_HOST'] ?? '127.0.0.1';
  const accessToken = env['CG_AI_ACCESS_TOKEN']?.trim() || undefined;
  const publicBind = host !== '127.0.0.1' && host !== 'localhost' && host !== '::1';
  // 绑到公网地址却没有令牌，等于把付费额度对全网开放——宁可启动失败也不冒这个险
  if (publicBind && !accessToken) throw new Error(`CG_AI_REVIEW_HOST=${host} 对外可访问，必须先配置 CG_AI_ACCESS_TOKEN`);
  const config: LlmConfig = {
    baseUrl: baseUrl!,
    apiKey: apiKey!,
    model: model!,
    // 默认预算与浏览器侧 50s 等待对齐：单次 20s × 最多 2 次 + 1 次退避 ≈ 41s
    timeoutMs: readInt(env, 'CG_LLM_TIMEOUT_MS', 20000, 1000, 120000),
    maxRetries: readInt(env, 'CG_LLM_MAX_RETRIES', 1, 0, 3),
    maxTokens: readInt(env, 'CG_LLM_MAX_TOKENS', 4096, 256, 32768),
  };
  // 超时/重试配得比浏览器等待上限还长，等于用户已经看到「超时」而代理仍在消耗付费额度：宁可启动失败
  const budgetMs = readInt(env, 'CG_AI_BUDGET_MS', DEFAULT_BUDGET_MS, 5000, 600000);
  const worstCase = worstCaseLlmMs(config);
  if (worstCase > budgetMs) {
    throw new Error(
      `超时预算过大：CG_LLM_TIMEOUT_MS=${config.timeoutMs} × ${config.maxRetries! + 1} 次（含退避）最坏 ${worstCase}ms，` +
        `超过 CG_AI_BUDGET_MS=${budgetMs}。请降低超时或重试次数。`,
    );
  }
  return {
    config,
    budgetMs,
    host,
    port: readInt(env, 'CG_AI_REVIEW_PORT', 8787, 1, 65535),
    ...(accessToken ? { accessToken } : {}),
    allowedOrigins: (env['CG_AI_ALLOWED_ORIGINS'] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    rateLimit: {
      max: readInt(env, 'CG_AI_RATE_LIMIT_MAX', 10, 1, 10000),
      windowMs: readInt(env, 'CG_AI_RATE_LIMIT_WINDOW_MS', 60000, 1000, 86400000),
    },
  };
}

function main(): void {
  let envConfig: EnvConfig;
  try {
    envConfig = configFromEnv();
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
    return;
  }
  const server = createReviewServer({
    config: envConfig.config,
    ...(envConfig.accessToken ? { accessToken: envConfig.accessToken } : {}),
    allowedOrigins: envConfig.allowedOrigins,
    rateLimit: envConfig.rateLimit,
  });
  server.listen(envConfig.port, envConfig.host, () => {
    console.log(
      `AI 审查代理已启动: http://${envConfig.host}:${envConfig.port}（模型 ${envConfig.config.model}，` +
        `鉴权 ${envConfig.accessToken ? '已启用' : '未启用（仅本机）'}，限流 ${envConfig.rateLimit.max} 次/${Math.round(envConfig.rateLimit.windowMs / 1000)}s，` +
        `最坏耗时 ${worstCaseLlmMs(envConfig.config)}ms/预算 ${envConfig.budgetMs}ms）`,
    );
    console.log('端点: GET /api/health | POST /api/ai-review');
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();