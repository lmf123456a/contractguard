import type { Finding, ReviewInput, ReviewResult } from '../types/contract';
import { parseContract } from './parser';
import { evaluatePaymentDays, type DraftFinding } from './evaluators/payment';
import { evaluateRequiredClause } from './evaluators/required';

/** 纯函数：只返回数据，不接触任何页面 DOM。 */
export function reviewContract(input: ReviewInput): ReviewResult {
  const { rawText, rulePack } = input;
  const clauses = parseContract(rawText);
  const drafts: DraftFinding[] = [];

  if (!rawText.trim()) {
    drafts.push({
      ruleId: '-',
      decision: 'needs_review',
      reason: '合同文本为空，无法开展任何检查。',
      suggestion: '请粘贴合同正文或加载虚构样例合同。',
    });
  } else if (clauses.length === 0) {
    drafts.push({
      ruleId: '-',
      decision: 'needs_review',
      reason: '未能识别出条款结构（需要「第X条」或「1.1」式行首编号）。',
      suggestion: '请人工核查合同排版，或按可识别格式补充编号。',
    });
  } else {
    for (const rule of rulePack.rules) {
      if (!rule.enabled) continue;
      drafts.push(
        ...(rule.kind === 'payment_days_max'
          ? evaluatePaymentDays(rule, clauses, rawText)
          : evaluateRequiredClause(rule, clauses)),
      );
    }
  }

  const findings: Finding[] = drafts.map((d, i) => ({
    id: `F${String(i + 1).padStart(3, '0')}`,
    ...d,
  }));

  return {
    reviewId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    contractType: input.contractType,
    partySide: input.partySide,
    rulePackId: rulePack.id,
    ruleVersion: rulePack.version,
    clauses,
    findings,
  };
}
