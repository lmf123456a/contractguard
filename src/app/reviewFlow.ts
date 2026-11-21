import type { AuditEvent, PartySide, ReviewInput, ReviewResult, RulePack } from '../types/contract';
import { reviewContract } from '../engine/reviewer';
import { parseContract } from '../engine/parser';
import { loadDefaultRulePack, validateRulePack } from '../data/rules/rules';
import { newEvent } from '../audit/events';

export interface RunReviewOutcome {
  result: ReviewResult;
  events: AuditEvent[];
}

export interface RunReviewOptions {
  rawText: string;
  partySide: PartySide;
  rulePack?: RulePack;
}

/** 三人共用的唯一审查入口：页面只调用这里，不自行拼装流程。 */
export function runReview(options: RunReviewOptions): RunReviewOutcome {
  const { rawText, partySide } = options;
  const events: AuditEvent[] = [];

  const rulePack = validateRulePack(options.rulePack ?? loadDefaultRulePack());
  const input: ReviewInput = {
    rawText,
    contractType: 'manufacturing_procurement',
    partySide,
    rulePack,
  };

  const parseStart = performance.now();
  const clauseCount = parseContract(rawText).length;
  const parseMs = Math.round(performance.now() - parseStart);

  const reviewStart = performance.now();
  const result = reviewContract(input);
  const reviewMs = Math.round(performance.now() - reviewStart);

  const reviewId = result.reviewId;
  events.push(
    newEvent(reviewId, 'intake', 'success', '接收合同文本并完成输入校验', {
      characters: rawText.length,
      partySide,
    }),
    newEvent(reviewId, 'parse', clauseCount > 0 ? 'success' : 'warning', `条款切分完成，共 ${clauseCount} 条`, {
      clauses: clauseCount,
      durationMs: parseMs,
    }),
    newEvent(reviewId, 'rules_loaded', 'success', `载入规则包 ${rulePack.id} v${rulePack.version}`, {
      rulePackId: rulePack.id,
      ruleVersion: rulePack.version,
      enabledRules: rulePack.rules.filter((r) => r.enabled).length,
    }),
    newEvent(reviewId, 'review', 'success', `规则执行完成，产生 ${result.findings.length} 条结果`, {
      durationMs: reviewMs,
    }),
    newEvent(reviewId, 'report', 'success', '审查结果已组装为 ReviewResult', {
      hits: result.findings.filter((f) => f.decision === 'hit').length,
      needsReview: result.findings.filter((f) => f.decision === 'needs_review').length,
    }),
  );

  return { result, events };
}
