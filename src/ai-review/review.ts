import type { AiErrorCode, AiReviewRequest, AiReviewResult } from './types.ts';
import { MAX_TEXT_CHARS } from './types.ts';
import type { LegalContext } from './legal.ts';
import type { LlmTransport } from './client.ts';
import { LlmError } from './client.ts';
import { buildMessages } from './prompt.ts';
import { AiParseError, parseLlmPayload } from './parse.ts';
import { validateFindings } from './validate.ts';

export interface AiReviewDeps {
  transport: LlmTransport;
  context: LegalContext;
  model?: string;
  now?: () => number;
}

const SCENARIOS = ['manufacturing_procurement', 'employment'];
const PARTY_SIDES = ['buyer', 'supplier', 'employee'];

function errorResult(code: AiErrorCode, message: string, durationMs: number, model: string | null): AiReviewResult {
  return { status: 'error', findings: [], summary: null, warnings: [], error: { code, message }, model, usage: null, durationMs };
}

/** 独立 AI 增强审查入口：全文审查 → 结构化 JSON → 原文校验 → 法条校验。
 *  任何失败都返回结构化 error/needs_review 结果，不抛异常、不编造引用。 */
export async function runAiReview(request: AiReviewRequest, deps: AiReviewDeps): Promise<AiReviewResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  const model = deps.model ?? null;
  const elapsed = () => now() - started;

  if (typeof request.rawText !== 'string' || !request.rawText.trim())
    return errorResult('invalid_request', 'rawText 不能为空', elapsed(), model);
  if (request.rawText.length > MAX_TEXT_CHARS)
    return errorResult('text_too_long', `合同全文超过 ${MAX_TEXT_CHARS} 字符上限（实际 ${request.rawText.length}）`, elapsed(), model);
  if (!SCENARIOS.includes(request.scenario))
    return errorResult('invalid_request', `scenario 非法: ${String(request.scenario)}`, elapsed(), model);
  if (request.partySide != null && !PARTY_SIDES.includes(request.partySide))
    return errorResult('invalid_request', `partySide 非法: ${String(request.partySide)}`, elapsed(), model);

  const messages = buildMessages(request, deps.context);
  let completion;
  try {
    completion = await deps.transport.complete(messages);
  } catch (e) {
    const code: AiErrorCode = e instanceof LlmError ? e.code : 'network';
    const message = e instanceof Error ? e.message : String(e);
    return errorResult(code, message, elapsed(), model);
  }

  let payload;
  try {
    payload = parseLlmPayload(completion.content);
  } catch (e) {
    const code: AiErrorCode = e instanceof AiParseError ? e.code : 'invalid_json';
    return errorResult(code, e instanceof Error ? e.message : String(e), elapsed(), model);
  }

  const { findings, warnings, allDropped } = validateFindings(payload, request.rawText, deps.context);
  const status = findings.some((f) => f.needsReview) || allDropped ? 'needs_review' : 'ok';
  return {
    status,
    findings,
    summary: payload.summary,
    warnings,
    error: null,
    model,
    usage: completion.usage,
    durationMs: elapsed(),
  };
}