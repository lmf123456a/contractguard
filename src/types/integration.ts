import type {
  AuditEvent,
  ContractType,
  Decision,
  Finding,
  FindingSource,
  PartySide,
  ReviewResult,
  RiskCategory,
  RuleTarget,
  Severity,
} from './contract';

/**
 * V0.5 集成契约：本地三层审查（A 已交付）与外部两个模块的接缝。
 *
 * 归属约定：
 * - 法律知识库由 **B** 实现（`src/legal/query.ts` + `data/legal/*.json`）。本文件只声明 A 侧消费的
 *   **结构化类型**（`LegalKb`），不 import B 的模块路径：B 的分支合入前本分支照样编译通过，
 *   合入后把 B 的 `searchLegal` / `getArticleById` 直接注入即可，双方互不重复实现。
 * - AI 增强审查由 **C** 实现（`AiReviewProvider`）。A 只负责调用、校验、合并与降级，不实现模型调用。
 * - 本文件不改 `src/types/contract.ts`（已冻结）。需要冻结文件配合的两处已单列在
 *   `docs/v05-integration-interfaces.md` 第 6 节。
 */

/* ========================= 1. 法律知识库查询接口（B） ========================= */

/** B 的 `LegalArticle` 在 A 侧的只读视图；字段名与 `src/legal/query.ts` 逐字一致。 */
export interface LegalArticleView {
  /** `lawId:中文条号`，如 `lct:十九`。 */
  id: string;
  lawId: string;
  /** 官方全称，如「中华人民共和国劳动合同法」。 */
  lawName: string;
  /** 中文序号全文，如「第十九条」。 */
  article: string;
  /** 逐字原文（官方页面核验）。 */
  text: string;
  effectiveDate: string;
  status: string;
  sourceUrl: string;
  verifyUrl: string;
  verifiedAt: string;
}

export interface LegalKbQuery {
  scenario?: ContractType;
  riskType?: string;
  lawName?: string;
  article?: string;
}

/** A 侧需要的最小知识库能力；B 的模块在形状上已满足（可选方法缺失时 A 自动降级为文本匹配）。 */
export interface LegalKb {
  searchLegal(query: LegalKbQuery): LegalArticleView[];
  articlesForRisk?(riskType: string): LegalArticleView[];
  getArticleById?(id: string): LegalArticleView | undefined;
}

/** 引擎输出的条文线索与知识库的核对结论分级。注意：`verified` 只代表「条文存在且现行有效」，不代表条款违法。 */
export type BasisLevel = 'verified' | 'stale' | 'unresolved';

export interface ResolvedBasis {
  /** 引擎原样输出的线索字符串，如「《劳动合同法》第19条」。 */
  ref: string;
  level: BasisLevel;
  /** 命中且唯一的知识库记录；多义或未命中时为空。 */
  article?: LegalArticleView;
  /** 可展示的官方链接，仅在 `level === 'verified'` 时给出，绝不凭猜测拼 URL。 */
  url?: string;
  note?: string;
}

/* ========================= 2. AI 审查输入输出结构（C） ========================= */

/** AI 层的执行状态。除 `ok` 之外都必须在前端给出显式能力受限声明，不得静默当作「无风险」。 */
export type AiLayerStatus =
  | 'off' // 开关关闭
  | 'no_provider' // 开关打开但未接入 provider
  | 'consent_required' // 需要上传文本但未取得同意
  | 'ok'
  | 'failed' // 抛异常 / 网络失败
  | 'timeout'
  | 'invalid' // 返回结构不符合契约
  | 'truncated'; // 返回被截断，结果可能不完整

/** 合同正文是否离开浏览器。C 必须如实声明，A 据此决定是否要求用户同意。 */
export type AiDataEgress = 'local' | 'server';

/** A 传给 C 的上下文：本地结论与已核验条文都带上，避免 C 重复实现规则引擎和知识库。 */
export interface AiReviewRequest {
  requestId: string;
  contractType: ContractType;
  partySide: PartySide;
  /** 合同正文。`egress === 'server'` 且未取得同意时，A 不会调用 provider，本字段也就不会外发。 */
  rawText: string;
  /** 条款索引（只给标题与偏移，正文可用 rawText 切片还原，避免重复传输）。 */
  clauses: Array<{ id: string; heading: string; start: number; end: number }>;
  /** 本地三层已产出的结论摘要，供模型避免重复、聚焦补充。 */
  localFindings: Array<Pick<Finding, 'ruleId' | 'decision' | 'start' | 'end'> & { riskCategory?: RiskCategory }>;
  /** B 的知识库里与本次场景/风险类型相关的条文（已由 A 注入，C 不要自带法条文本）。 */
  legalArticles: Array<{ id: string; citation: string; text: string; status: string }>;
  egress: AiDataEgress;
  signal?: AbortSignal;
}

/**
 * C 返回的单条 AI 结论。刻意收紧：
 * - 不提供 `pass`：AI 只能补充风险或提示复核，不能把本地命中改判为通过。
 * - 不提供 `basisRefs`：模型自述的法条走 `claimedBasisRefs`，由 A 用 B 的库逐字核对后才可能变成 `basisRefs`。
 */
export interface AiFindingDraft {
  /** C 侧稳定标识，仅用于审计与日志对齐。 */
  clientKey?: string;
  /** 风险标题；缺省时界面只能退回规则编号，读者看不到「这条在说什么」。 */
  title?: string;
  /**
   * 允许 `'pass'` 出现在入参里，是因为模型确实可能这么返回；A 的校验器会拒绝并计入丢弃原因，
   * 而不是让编译期类型替运行时装作不可能。缺省按 `needs_review` 处理。
   */
  decision?: Decision;
  severity?: Severity;
  /** 必须能从未改写的 rawText 原样切回；切不回时 A 丢弃偏移并降级为需人工核对。 */
  quote?: string;
  start?: number;
  end?: number;
  clauseId?: string;
  reason: string;
  suggestion: string;
  riskCategory?: RiskCategory;
  /** 模型声称的依据线索；未经知识库核对仅作「待核对声明」，不进入 basisRefs。 */
  claimedBasisRefs?: string[];
  /** 自评把握度，仅用于同层排序，界面不得渲染成「出错概率」。 */
  confidence?: number;
}

export interface AiReviewResponse {
  status: 'ok';
  findings: AiFindingDraft[];
  /** 正文过长被截断时为 true：即使有返回，也要按「可能不完整」声明。 */
  truncated?: boolean;
  model?: string;
  promptVersion?: string;
  durationMs?: number;
  /**
   * 模型给出的总体概括。界面只能作为「AI 摘要（模型生成，不构成结论）」展示，
   * 不得据此写「未发现风险」——它既不受原文校验约束，也可能被合同正文里的诱导语句影响。
   */
  summary?: string;
}

export interface AiReviewFailure {
  status: Exclude<AiLayerStatus, 'off' | 'no_provider' | 'consent_required' | 'ok'>;
  /** 面向用户的中文说明（不含密钥、不含原始响应体）。 */
  message: string;
}

/** C 实现的接口。A 只做超时、结构校验、证据核对与合并，不关心模型与提示词内部。 */
export interface AiReviewProvider {
  /** 必须如实声明是否把合同文本送出浏览器。 */
  egress: AiDataEgress;
  /** 界面展示用名称与版本，如「规则语义模型 · v1」。 */
  label: string;
  review(request: AiReviewRequest): Promise<AiReviewResponse | AiReviewFailure>;
  /** 正文超过该长度时 A 先提示，避免静默截断（缺省由 A 用保守值）。 */
  maxInputChars?: number;
  /**
   * 该 provider 期望的等待上限。代理要在服务端超时+重试跑完之前保持连接，
   * 比页面内 mock 长得多；缺省仍由 A 的 `timeoutMs` / `AI_DEFAULT_TIMEOUT_MS` 决定。
   */
  waitMs?: number;
}

/* ========================= 3. AI 增强审查开关（A） ========================= */

/** 开关默认 off：AI 不可用或被移除时，本地三层链路的行为必须与未接入时逐字节一致。 */
export interface AiIntegrationProfile {
  mode: 'off' | 'on';
  provider?: AiReviewProvider;
  /** 文本将离开浏览器时必须为 true，否则 A 拒绝调用并降级为本地结果。 */
  consent?: boolean;
  timeoutMs?: number;
  kb?: LegalKb;
  /** 页面级取消信号：用户改文本/切场景后不再需要这份回包，A 立刻中断在途请求而不只是丢弃结果。 */
  signal?: AbortSignal;
}

export const AI_DEFAULT_TIMEOUT_MS = 20_000;
export const AI_MAX_INPUT_CHARS = 200_000;

/* ========================= 4. 合并与去重（A） ========================= */

/** 待 `src/types/contract.ts` 追认后，`FindingSource` 直接并入 `'ai'`，本别名可删除。 */
export type IntegratedFindingSource = FindingSource | 'ai';

export interface IntegratedFinding extends Omit<Finding, 'source'> {
  source: IntegratedFindingSource;
  /**
   * 风险标题。本地结论不携带——它的标题就是规则名，由页面从规则包快照取，避免两处口径不一致；
   * AI 结论没有规则名，必须自带标题，否则界面只能显示 `AI:ai-3` 这类读者看不懂的编号。
   */
  title?: string;
  /** AI 结论的溯源信息；本地结论不携带。 */
  aiProvenance?: {
    provider: string;
    clientKey?: string;
    confidence?: number;
    /** 声称但未能用知识库核验的条文线索，界面须标注「未能核验」。 */
    unverifiedClaims?: string[];
  };
}

export interface AiRejection {
  clientKey?: string;
  /** 中文拒绝原因，同时写入审计事件，便于 C 调试 provider。 */
  reason: string;
}

export interface MergeReport {
  localFindings: number;
  aiRawFindings: number;
  aiAccepted: number;
  /** 与本地结论判为同一风险而合并掉的条数。 */
  aiFoldedIntoLocal: number;
  /** 保留下来的 AI 结论中判定为「需人工复核」的条数，界面据此区分 AI 的确信程度。 */
  aiNeedsReview: number;
  aiRejected: AiRejection[];
  finalFindings: number;
}

/* ========================= 5. 能力声明（A） ========================= */

export interface CapabilityNotice {
  level: 'info' | 'warn';
  text: string;
}

/** 集成后的整体产物。`result` 保持本地原样，`findings` 才是界面应渲染的列表。 */
export interface IntegratedReview {
  /** 本地三层审查结果，未被 AI 层改动：历史保存与回归比对继续以它为准。 */
  result: ReviewResult;
  /** 合并后的结论列表（本地优先、高风险优先）。 */
  findings: IntegratedFinding[];
  coverage: { logic: number; rule: number; semantic: number; ai: number };
  aiStatus: AiLayerStatus;
  aiLabel?: string;
  /** 模型返回的总体概括，仅在 `aiStatus === 'ok' | 'truncated'` 且非空时存在；界面必须标注为模型生成内容。 */
  aiSummary?: string;
  merge: MergeReport;
  capability: CapabilityNotice[];
  /** 需要追加进本次审查时间轴的事件（AI 层状态、合并计数）。保存历史时与 `runReview` 的事件一并写入。 */
  events: AuditEvent[];
}

/** A 侧内部使用：把 B 的 riskType 口径与引擎的 target 对齐，避免两个模块各写一份映射。 */
export type RiskTypeMap = Partial<Record<RuleTarget, string[]>>;
