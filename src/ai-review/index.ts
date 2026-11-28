/** 独立 AI 增强审查模块公共入口（浏览器/测试侧）。
 *  法律数据优先经 B 的 src/legal/query.ts 接口获取；服务端入口见 server/ai-review-server.ts。
 *  本模块不导入 src/engine、src/app，不修改任何核心审查链路。 */

import { articlesForScenario, formatArticleCitation, legalRiskMapping } from '../legal/query.ts';
import type { LegalScenario } from '../legal/query.ts';
import { buildLegalContext } from './legal.ts';
import type { LegalContext } from './legal.ts';

export function legalContextForScenario(scenario: LegalScenario): LegalContext {
  return buildLegalContext(articlesForScenario(scenario), legalRiskMapping, scenario, formatArticleCitation);
}

export { buildLegalContext, articlesForScenarioLike, formatArticleCitationLike } from './legal.ts';
export type { LegalArticleLike, LegalContext, LegalRiskEntryLike } from './legal.ts';
export { buildMessages } from './prompt.ts';
export { extractJsonText, parseLlmPayload, AiParseError } from './parse.ts';
export { validateFindings } from './validate.ts';
export { createLlmTransport, LlmError } from './client.ts';
export type { LlmConfig, LlmTransport, LlmCompletion, TransportDeps } from './client.ts';
export { runAiReview } from './review.ts';
export type { AiReviewDeps } from './review.ts';
export { MAX_FINDINGS, MAX_TEXT_CHARS } from './types.ts';
export type {
  AiErrorCode,
  AiFinding,
  AiLegalBasis,
  AiPartySide,
  AiReviewRequest,
  AiReviewResult,
  AiScenario,
  AiSeverity,
  LlmMessage,
  LlmPayload,
} from './types.ts';