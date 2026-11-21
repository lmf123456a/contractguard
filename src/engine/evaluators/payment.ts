import type { Clause, Finding, Rule } from '../../types/contract';
import { extractPaymentTerms } from '../extractor';

export type DraftFinding = Omit<Finding, 'id'>;

const PAYMENT_HINT = /付款|支付|结算|价款/;

export function evaluatePaymentDays(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const limit = rule.thresholdDays;
  if (limit === undefined) {
    return [
      {
        ruleId: rule.id,
        decision: 'needs_review',
        reason: `规则「${rule.name}」缺少阈值配置，无法判定。`,
        suggestion: '请在规则中心为该规则填写内部上限天数。',
      },
    ];
  }

  const drafts: DraftFinding[] = [];
  for (const clause of clauses.filter((c) => PAYMENT_HINT.test(c.heading + c.text))) {
    for (const term of extractPaymentTerms(rawText, clause)) {
      const base = { clauseId: clause.id, quote: term.quote, start: term.start, end: term.end };
      if (term.unit === 'working_day') {
        drafts.push({
          ruleId: rule.id,
          decision: 'needs_review',
          severity: rule.severity,
          ...base,
          reason: `文中为「${term.days} 个工作日」，当前规则只支持自然日口径，不能直接换算比较。`,
          suggestion: '请人工确认工作日与自然日的折算方式后再判定。',
        });
      } else if (term.days > limit) {
        drafts.push({
          ruleId: rule.id,
          decision: 'hit',
          severity: rule.severity,
          ...base,
          reason: `付款期限 ${term.days} 天超过内部规则上限 ${limit} 天。`,
          suggestion: `建议将付款期限调整至不超过 ${limit} 天，或按内部流程提交例外审批。`,
        });
      } else {
        drafts.push({
          ruleId: rule.id,
          decision: 'pass',
          ...base,
          reason: `付款期限 ${term.days} 天未超过内部规则上限 ${limit} 天。`,
          suggestion: '无需处理。',
        });
      }
    }
  }

  if (drafts.length === 0) {
    drafts.push({
      ruleId: rule.id,
      decision: 'needs_review',
      severity: rule.severity,
      reason: '未能在合同中可靠定位到明确的付款期限表述（阿拉伯数字 + 日／天／工作日）。',
      suggestion: '请人工核查付款条款，或补充更明确的期限写法。',
    });
  }
  return drafts;
}
