import type {
  AiFindingDraft,
  AiReviewFailure,
  AiReviewProvider,
  AiReviewRequest,
  AiReviewResponse,
} from '../types/integration';
import type { AiErrorCode, AiFinding, AiLegalBasis, AiReviewResult } from '../ai-review/types';

/**
 * C 的 AI 增强审查模块 → A 的 `AiReviewProvider` 契约适配器（浏览器侧）。
 *
 * 为什么放在 A 侧：C 的模块只负责「拿到结构化结果并校验」，A 的接缝只认 `AiReviewProvider`。
 * 两边字段名不同（`AiFinding.riskType` vs `Finding.riskCategory`、`legalBasis` 是 articleId
 * 而 `basisRefs` 是条文线索），必须有一处唯一翻译，否则两边各写一份映射就会漂移。
 *
 * 三条硬约束：
 * 1. 浏览器只调用**本项目自己的代理**，绝不在这里出现模型 API Key——密钥只在服务端环境变量里。
 * 2. 合同正文会离开浏览器，因此 `egress` 恒为 `'server'`，A 的接缝据此强制用户同意。
 * 3. 一切失败都翻译成结构化的 `AiReviewFailure`，不抛异常、不返回空数组冒充「AI 说没问题」。
 */

/** C 的错误码 → A 的层状态。超时与结构非法要分开声明，用户看到的处置方式不同。 */
const STATUS_BY_ERROR: Record<AiErrorCode, AiReviewFailure['status']> = {
  invalid_request: 'invalid',
  text_too_long: 'truncated',
  not_configured: 'failed',
  timeout: 'timeout',
  network: 'failed',
  auth: 'failed',
  rate_limit: 'failed',
  http_error: 'failed',
  empty_response: 'invalid',
  invalid_json: 'invalid',
  invalid_schema: 'invalid',
};

/** 缺省代理端点：同源相对路径，本地由 vite 代理转发，线上由站点函数承接。 */
export const AI_REVIEW_ENDPOINT_DEFAULT = '/api/ai-review';

/** 界面展示的固定名称：真实模型名由服务端回传后拼在后面，绝不在前端硬编码冒充。 */
export const AI_PROVIDER_LABEL = 'AI 增强审查服务（第三方模型）';

/** C 的模块对正文的硬上限（超过直接拒），A 用同一个值才能提前给出一致的提示。 */
export const AI_REVIEW_MAX_INPUT_CHARS = 60_000;

/**
 * 代理调用的等待上限，必须大于服务端 `CG_AI_BUDGET_MS`（默认 45s，见 server/ai-review-server.ts）。
 * 否则浏览器先断开，用户看到「超时」，代理却还在向模型付费请求——既浪费额度也让人误判服务不可用。
 */
export const AI_PROXY_TIMEOUT_MS = 50_000;

export interface ProxyProviderOptions {
  /** 代理端点；缺省同源 `/api/ai-review`。 */
  endpoint?: string;
  /** 界面展示的模型/服务名称，不允许留空冒充本地能力。 */
  label?: string;
  /** 注入 fetch，便于单测与受控环境复用；缺省用浏览器全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** 代理自身的访问令牌（不是模型密钥）。缺失时仍可调用无鉴权的本地服务。 */
  accessToken?: string;
  maxInputChars?: number;
  /** 等待上限；缺省 `AI_PROXY_TIMEOUT_MS`，须覆盖服务端的超时+重试预算。 */
  waitMs?: number;
}

/**
 * 发布总闸：比赛版为纯前端部署，服务端形态尚未定稿，因此对外版本一律置灰。
 * 只闸住界面入口，不删代码——provider／接缝／校验／审计全部保留，翻转此常量即回到完整链路；
 * `npm run test:ai-live:run` 与 `tests/ai-review/*` 走显式注入，不受此闸影响。
 */
export const AI_ENHANCEMENT_OPEN = false;

/** 置灰原因有两种，用户能采取的处置不同：本版未开放 ≠ 部署漏配端点。 */
export function aiSwitchState(
  open = AI_ENHANCEMENT_OPEN,
  endpoint = aiEndpointFromEnv(),
): { available: boolean; notice: 'unopened' | 'not_configured' | null } {
  if (!open) return { available: false, notice: 'unopened' };
  return endpoint === null ? { available: false, notice: 'not_configured' } : { available: true, notice: null };
}

/** 条文线索写成「《官方全称》第X条」，交由 A 的解析器对 B 的知识库二次核验后才进 basisRefs。 */
export function toBasisRef(finding: AiFinding): string[] {
  return finding.legalBasis.map((b) => `《${b.lawName}》${b.article}`);
}

/**
 * 单条转换。刻意不在此处放行任何结论：
 * - `needsReview` 一律映射成 `needs_review`，模型说「不确定」就是不确定；
 * - 有法条引用的标 `legal_suspect`，但能否坐实由 A 的知识库核验决定；
 * - 缺 suggestion 时给出固定占位文案，避免整条风险因为少一句话而被接缝丢弃。
 */
export function toDraft(finding: AiFinding, index: number): AiFindingDraft {
  const basisRefs = toBasisRef(finding);
  // C 的结论只有「标题 + 建议」两个自由文本字段；模型没写 reviewNote 时不替它编一段分析
  const reason = finding.reviewNote
    ? `${finding.title}：${finding.reviewNote}`
    : `${finding.title}（模型未给出进一步分析依据，请结合原文与修改建议人工判断）`;
  return {
    clientKey: `ai-${index + 1}`,
    title: finding.title,
    decision: finding.needsReview ? 'needs_review' : 'hit',
    severity: finding.severity,
    quote: finding.quote,
    start: finding.start,
    end: finding.end,
    reason,
    suggestion: finding.suggestion.trim() || '请人工复核该条款表述，并补充具体修改建议。',
    riskCategory: basisRefs.length > 0 ? 'legal_suspect' : 'commercial_risk',
    claimedBasisRefs: basisRefs,
  };
}

/** 代理返回体 → A 的响应结构。`error` 分支绝不落进 findings。 */
export function toIntegrationResult(result: AiReviewResult): { response?: AiReviewResponse; failure?: AiReviewFailure } {
  if (result.status === 'error') {
    const code = result.error?.code ?? 'network';
    return {
      failure: {
        status: STATUS_BY_ERROR[code] ?? 'failed',
        message: result.error?.message ?? 'AI 增强审查服务未返回可用结果',
      },
    };
  }
  // C 用 needs_review 表达「部分结论存疑」或「结论全部被校验器丢弃」；
  // 后者若原样放行，界面会显示「AI 增强已完成，新增 0 条」，与「模型没问题」几乎无法区分。
  if (result.status === 'needs_review' && result.findings.length === 0) {
    return {
      failure: {
        status: 'invalid',
        message: 'AI 返回的风险项全部未通过原文/法条校验，本次增强审查没有产出可用结论',
      },
    };
  }
  const truncated = (result.warnings ?? []).some((w) => typeof w === 'string' && w.includes('上限'));
  return {
    response: {
      status: 'ok',
      findings: result.findings.map(toDraft),
      ...(typeof result.summary === 'string' && result.summary ? { summary: result.summary } : {}),
      ...(result.model ? { model: result.model } : {}),
      ...(result.durationMs ? { durationMs: result.durationMs } : {}),
      // 服务端自己按字符上限拒过正文时，即便仍有返回也要按「可能不完整」声明
      ...(truncated ? { truncated: true } : {}),
    },
  };
}

const SEVERITIES: readonly unknown[] = ['high', 'medium', 'low'];

/** 只接受形状正确的单条结论；字段缺失或类型不符即丢弃，由服务端层面的统计披露，不做修补式猜测。 */
function readFinding(value: unknown): AiFinding | null {
  if (value === null || typeof value !== 'object') return null;
  const f = value as Record<string, unknown>;
  if (typeof f.title !== 'string' || !f.title.trim()) return null;
  if (typeof f.quote !== 'string' || !f.quote) return null;
  if (!SEVERITIES.includes(f.severity)) return null;
  if (!Array.isArray(f.legalBasis)) return null;
  const legalBasis: AiLegalBasis[] = [];
  for (const item of f.legalBasis) {
    if (item === null || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    if (typeof b.lawName !== 'string' || typeof b.article !== 'string') continue;
    legalBasis.push(b as unknown as AiLegalBasis);
  }
  return {
    riskType: typeof f.riskType === 'string' ? f.riskType : null,
    title: f.title,
    severity: f.severity as AiFinding['severity'],
    quote: f.quote,
    start: typeof f.start === 'number' ? f.start : -1,
    end: typeof f.end === 'number' ? f.end : -1,
    suggestion: typeof f.suggestion === 'string' ? f.suggestion : '',
    legalBasis,
    needsReview: f.needsReview === true,
    ...(typeof f.reviewNote === 'string' ? { reviewNote: f.reviewNote } : {}),
  };
}

/** 只读取响应里允许展示的安全字段，绝不把上游原始响应体透传给用户。 */
async function readResult(response: Response): Promise<AiReviewResult | null> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return null;
  }
  if (payload === null || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const status = obj.status;
  if (status !== 'ok' && status !== 'needs_review' && status !== 'error') return null;
  if (!Array.isArray(obj.findings)) return null;
  const findings: AiFinding[] = [];
  for (const item of obj.findings) {
    const finding = readFinding(item);
    if (finding) findings.push(finding);
  }
  const error = obj.error;
  const code = error !== null && typeof error === 'object' ? (error as Record<string, unknown>).code : undefined;
  return {
    status,
    findings,
    summary: typeof obj.summary === 'string' ? obj.summary : null,
    warnings: Array.isArray(obj.warnings) ? obj.warnings.filter((w): w is string => typeof w === 'string') : [],
    error: typeof code === 'string' ? (error as unknown as AiReviewResult['error']) : null,
    model: typeof obj.model === 'string' ? obj.model : null,
    usage: null,
    durationMs: typeof obj.durationMs === 'number' ? obj.durationMs : 0,
  };
}

export function createProxyProvider(options: ProxyProviderOptions = {}): AiReviewProvider {
  const endpoint = options.endpoint ?? AI_REVIEW_ENDPOINT_DEFAULT;
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    egress: 'server',
    label: options.label ?? AI_PROVIDER_LABEL,
    maxInputChars: options.maxInputChars ?? AI_REVIEW_MAX_INPUT_CHARS,
    waitMs: options.waitMs ?? AI_PROXY_TIMEOUT_MS,
    async review(request: AiReviewRequest): Promise<AiReviewResponse | AiReviewFailure> {
      // C 的服务端按场景自建法条白名单，正文与场景/立场是它需要的全部输入
      const body = JSON.stringify({ rawText: request.rawText, scenario: request.contractType, partySide: request.partySide });
      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(options.accessToken ? { 'X-Access-Token': options.accessToken } : {}),
          },
          body,
          ...(request.signal ? { signal: request.signal } : {}),
        });
      } catch (error) {
        if (request.signal?.aborted) return { status: 'timeout', message: 'AI 增强审查请求已超时或被取消' };
        const detail = error instanceof Error ? error.message : String(error);
        return { status: 'failed', message: `无法连接 AI 审查服务：${detail}` };
      }
      const result = await readResult(response);
      if (!result) {
        // 代理自身的 5xx 且响应体不是约定结构，几乎都是服务没起来或上游不可达：
        // 说「服务不可用」比「返回不符合约定」更贴近用户能采取的处置。
        if ([500, 502, 503, 504].includes(response.status)) {
          return { status: 'failed', message: `AI 审查服务不可用（HTTP ${response.status}），请确认代理服务已启动` };
        }
        return {
          status: response.status === 401 || response.status === 403 ? 'failed' : 'invalid',
          message:
            response.status === 401 || response.status === 403
              ? 'AI 审查服务拒绝了本次请求（访问令牌缺失或无效）'
              : response.status === 429
                ? 'AI 审查服务触发调用额度限制，请稍后重试'
                : `AI 审查服务返回了不符合约定的响应（HTTP ${response.status}）`,
        };
      }
      const { response: ok, failure } = toIntegrationResult(result);
      if (failure) return failure;
      return ok!;
    },
  };
}

/** 站点是否配置了 AI 代理：未配置时界面只显示「未接入」，不假装可以开启。`source` 仅用于测试注入。 */
export function aiEndpointFromEnv(source?: Record<string, string | undefined>): string | null {
  const env = source ?? (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  // 空串与全空白都算未配置：`.env` 里留空是「没接入」，不是「请求当前页面」
  const configured = env['VITE_AI_REVIEW_ENDPOINT']?.trim();
  if (configured) return configured;
  return env['MODE'] === 'development' ? AI_REVIEW_ENDPOINT_DEFAULT : null;
}
