import type { Clause, Rule } from '../../types/contract';
import type { DraftFinding } from './payment';

const TARGET_HINTS: Record<Rule['target'], RegExp> = {
  payment: /付款|支付|结算|价款/,
  acceptance: /验收|检验合格|到货确认/,
  delivery: /交付|交货|供货期限|发货/,
  breach: /违约|赔偿责任|逾期责任/,
  warranty: /质保|质量保证|保修|三包/,
};

const TARGET_LABEL: Record<Rule['target'], string> = {
  payment: '付款结算',
  acceptance: '验收',
  delivery: '交付',
  breach: '违约责任',
  warranty: '质量保修',
};

export function evaluateRequiredClause(rule: Rule, clauses: Clause[]): DraftFinding[] {
  const pattern = TARGET_HINTS[rule.target];
  const match = clauses.find((c) => pattern.test(c.heading + c.text));

  if (match) {
    return [
      {
        ruleId: rule.id,
        decision: 'pass',
        clauseId: match.id,
        quote: match.heading,
        start: match.start,
        end: match.start + match.heading.length,
        reason: `文中存在与「${TARGET_LABEL[rule.target]}」相关的表述，形式检查通过。`,
        suggestion: '本项仅为形式检查，条款实质内容仍需人工复核。',
      },
    ];
  }

  return [
    {
      ruleId: rule.id,
      decision: 'needs_review',
      severity: rule.severity,
      reason: `未在文中可靠定位到「${TARGET_LABEL[rule.target]}」相关表述，可能缺失，也可能因条款写法不同未被识别。`,
      suggestion: '请人工核查该主题是否已在合同其他部分约定，勿据此直接认定条款缺失。',
    },
  ];
}
