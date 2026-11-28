/** 独立 AI 增强审查服务端代理（零依赖，node:http）。
 *  运行：node server/ai-review-server.ts（Node ≥ 24，原生 TS 类型剥离）。
 *  密钥只从服务端环境变量读取，绝不写入前端源码、响应体或日志。
 *  法律数据用 fs 装载 data/legal/*.json（与 B 的 src/legal/query.ts 同构；
 *  query.ts 的 JSON import 无 attribute，Node 原生运行无法直接 import）。 */

import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
const MAX_BODY_BYTES = 1_048_576;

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
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体超过 1MB 上限'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createReviewServer(options: ServerOptions) {
  const transport = createLlmTransport(options.config, { fetchImpl: options.fetchImpl });
  const contextFor = makeContextFor(options.legalDir);
  const deps: HandlerDeps = { transport, contextFor, model: options.config.model };
  const providerHost = (() => {
    try {
      return new URL(options.config.baseUrl).host;
    } catch {
      return 'unknown-host';
    }
  })();

  return createServer((req, res) => {
    const started = Date.now();
    const path = (req.url ?? '').split('?')[0];
    const log = (status: number) =>
      console.log(`${req.method} ${path} → ${status} (${Date.now() - started}ms)`);

    if (path === '/api/health' && req.method === 'GET') {
      const { articles, riskMapping } = loadLegalData(options.legalDir);
      sendJson(res, 200, { ok: true, model: options.config.model, provider: providerHost, kb: { articles: articles.length, riskTypes: Object.keys(riskMapping).length } });
      log(200);
      return;
    }
    if (path === '/api/ai-review') {
      if (req.method !== 'POST') {
        sendJson(res, 405, errorBody('invalid_request', '仅支持 POST'));
        log(405);
        return;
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
          sendJson(res, httpStatus, result);
          log(httpStatus);
        })
        .catch((e: unknown) => {
          const status = typeof e === 'object' && e !== null && 'statusCode' in e ? (e as { statusCode: number }).statusCode : 500;
          sendJson(res, status, errorBody(status === 413 ? 'invalid_request' : 'network', e instanceof Error ? e.message : String(e)));
          log(status);
        });
      return;
    }
    sendJson(res, 404, errorBody('invalid_request', `未知路径 ${path}`));
    log(404);
  });
}

export interface EnvConfig {
  config: LlmConfig;
  host: string;
  port: number;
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
  const port = Number(env['CG_AI_REVIEW_PORT'] ?? 8787);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('CG_AI_REVIEW_PORT 非法');
  return {
    config: {
      baseUrl: baseUrl!,
      apiKey: apiKey!,
      model: model!,
      timeoutMs: Number(env['CG_LLM_TIMEOUT_MS'] ?? 60000),
      maxRetries: Number(env['CG_LLM_MAX_RETRIES'] ?? 2),
      maxTokens: Number(env['CG_LLM_MAX_TOKENS'] ?? 4096),
    },
    host: env['CG_AI_REVIEW_HOST'] ?? '127.0.0.1',
    port,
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
  const server = createReviewServer({ config: envConfig.config });
  server.listen(envConfig.port, envConfig.host, () => {
    const { articles } = loadLegalData();
    console.log(`AI 审查代理已启动: http://${envConfig.host}:${envConfig.port}（模型 ${envConfig.config.model}，法条 ${articles.length} 条）`);
    console.log('端点: GET /api/health | POST /api/ai-review');
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();