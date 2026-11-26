import type { Finding, ReviewInput, ReviewResult } from '../types/contract';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';
import { isNumberedClause, parseContract } from './parser';
import { evaluatePaymentDays, type DraftFinding } from './evaluators/payment';
import { evaluateRequiredClause } from './evaluators/required';
import { evaluateEmployeePenalty, evaluateProbationMonths } from './evaluators/employment';

/** 纯函数：只返回数据，不接触任何页面 DOM。 */
export function reviewContract(input: ReviewInput): ReviewResult {
  const { rawText, rulePack } = input;
  const clauses = parseContract(rawText);
  // 规则只依据编号条款判定。`A00` 结构区（合同名称、甲乙双方抬头）仍返回给 A/B 做原文定位，
  // 但它常出现「本合同缺少验收条款」这类否定措辞，当成关键词证据会产出虚假 pass。
  const numbered = clauses.filter(isNumberedClause);
  const drafts: DraftFinding[] = [];

  // 入口层（runReview）已对场景不一致抛错；纯函数直调同样不能拿别场景的规则包出结论，
  // 这里降级为占位复核而不是抛错，保持「只返回数据」的契约。
  if (rulePack.contractType !== input.contractType || rulePack.partySide !== input.partySide) {
    drafts.push({
      ruleId: '-',
      decision: 'needs_review',
      reason:
        `规则包 ${rulePack.id} v${rulePack.version} 面向「${contractTypeLabel[rulePack.contractType]}·${partySideLabel[rulePack.partySide]}」，` +
        `与本次审查场景「${contractTypeLabel[input.contractType]}·${partySideLabel[input.partySide]}」不一致，引擎未执行任何规则。`,
      suggestion: '请改用与本次场景匹配的规则包后重跑；本条不代表合同已通过审查。',
    });
  } else if (!rawText.trim()) {
    drafts.push({
      ruleId: '-',
      decision: 'needs_review',
      reason: '合同文本为空，无法开展任何检查。',
      suggestion: '请粘贴合同正文或加载虚构样例合同。',
    });
  } else if (numbered.length === 0) {
    drafts.push({
      ruleId: '-',
      decision: 'needs_review',
      reason: '未能识别出条款结构（需要「第X条」或「1.1」式行首编号）。',
      suggestion: '请人工核查合同排版，或按可识别格式补充编号。',
    });
  } else {
    const enabled = rulePack.rules.filter((r) => r.enabled);
    // 整包无启用规则时不能返回空 findings：界面会把「没有结论」读成「全部通过」。
    // 单条规则停用仍不产出该条结论，占位只针对整包，不破坏既有约定。
    if (enabled.length === 0) {
      drafts.push({
        ruleId: '-',
        decision: 'needs_review',
        reason: `规则包 ${rulePack.id} v${rulePack.version} 没有启用任何规则，引擎未执行任何检查。`,
        suggestion: '请在规则中心至少启用一条规则后重跑；本条不代表合同已通过审查。',
      });
    }
    for (const rule of enabled) {
      // 按 kind 显式分派，新增规则类型时必须在此登记，不能悄悄落到别的执行器上
      switch (rule.kind) {
        case 'payment_days_max':
          drafts.push(...evaluatePaymentDays(rule, numbered, rawText));
          break;
        case 'required_clause':
          drafts.push(...evaluateRequiredClause(rule, numbered));
          break;
        case 'probation_months_max':
          drafts.push(...evaluateProbationMonths(rule, numbered, rawText));
          break;
        case 'employee_penalty_flag':
          drafts.push(...evaluateEmployeePenalty(rule, numbered, rawText));
          break;
        default:
          drafts.push({
            ruleId: rule.id,
            decision: 'needs_review',
            reason: `规则「${rule.name}」的类型「${String(rule.kind)}」没有对应的执行器，引擎未做任何推断。`,
            suggestion: '请在规则中心改选已支持的规则类型，该项暂由人工复核。',
          });
      }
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
