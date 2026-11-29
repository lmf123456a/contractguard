import type { ContractType, PartySide, Severity } from '../types/contract.ts';

/** 独立 AI 增强审查模块的输入输出契约。不修改冻结的 src/types/contract.ts，仅只读复用其枚举。 */

export type AiScenario = ContractType;
export type AiPartySide = PartySide;
export type AiSeverity = Severity;

export interface AiReviewRequest {
  rawText: string;
  scenario: AiScenario;
  partySide?: AiPartySide;
}

/** LLM 对话消息（OpenAI 兼容格式）。 */
export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** 模型应输出的结构化 JSON（解析前）。 */
export interface LlmFindingPayload {
  riskType?: unknown;
  title?: unknown;
  severity?: unknown;
  quote?: unknown;
  suggestion?: unknown;
  legalBasis?: unknown;
  needsReview?: unknown;
}

export interface LlmPayload {
  findings: LlmFindingPayload[];
  summary: string | null;
}

/** 通过知识库校验的法条引用。 */
export interface AiLegalBasis {
  articleId: string;
  lawName: string;
  article: string;
  status: string;
  effectiveDate: string;
  sourceUrl: string;
}

/** 通过原文校验的风险发现：quote === rawText.slice(start, end) 恒成立。 */
export interface AiFinding {
  riskType: string | null;
  title: string;
  severity: AiSeverity;
  quote: string;
  start: number;
  end: number;
  suggestion: string;
  legalBasis: AiLegalBasis[];
  needsReview: boolean;
  reviewNote?: string;
}

export type AiErrorCode =
  | 'invalid_request'
  | 'text_too_long'
  | 'not_configured'
  | 'timeout'
  | 'network'
  | 'auth'
  | 'rate_limit'
  | 'http_error'
  | 'empty_response'
  | 'invalid_json'
  | 'invalid_schema';

export interface AiReviewResult {
  status: 'ok' | 'needs_review' | 'error';
  findings: AiFinding[];
  summary: string | null;
  warnings: string[];
  error: { code: AiErrorCode; message: string } | null;
  model: string | null;
  usage: { promptTokens: number; completionTokens: number } | null;
  durationMs: number;
}

export const MAX_TEXT_CHARS = 60000;
export const MAX_FINDINGS = 50;