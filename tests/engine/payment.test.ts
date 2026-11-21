import { describe, expect, it } from 'vitest';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import type { RulePack } from '../../src/types/contract';

const CONTRACT_75 = `第一条 验收
甲方于到货后 10 个工作日内完成验收。

第二条 付款
甲方于验收合格后 75 日内付款至乙方账户。

第三条 质保
乙方提供 12 个月质保。

第四条 交付
乙方于 2027 年 1 月 31 日前交付完毕。

第五条 违约
逾期方按日承担违约责任。`;

const CONTRACT_WORKDAYS = CONTRACT_75.replace('75 日内付款', '75 个工作日内付款');

function packWithThreshold(days: number): RulePack {
  const pack = loadDefaultRulePack();
  return {
    ...pack,
    rules: pack.rules.map((r) => (r.kind === 'payment_days_max' ? { ...r, thresholdDays: days } : r)),
  };
}

function paymentFindings(rawText: string, threshold: number) {
  const result = reviewContract({
    rawText,
    contractType: 'manufacturing_procurement',
    partySide: 'buyer',
    rulePack: packWithThreshold(threshold),
  });
  return {
    result,
    payment: result.findings.filter((f) => f.ruleId === 'R-PAY-001'),
  };
}

describe('付款期限规则 R-PAY-001', () => {
  it('75 天对 60 天上限命中风险', () => {
    const { payment } = paymentFindings(CONTRACT_75, 60);
    expect(payment.some((f) => f.decision === 'hit' && f.severity === 'high')).toBe(true);
  });

  it('75 天对 90 天上限不命中', () => {
    const { payment } = paymentFindings(CONTRACT_75, 90);
    expect(payment.some((f) => f.decision === 'hit')).toBe(false);
  });

  it('工作日口径不得按自然日计算', () => {
    const { payment } = paymentFindings(CONTRACT_WORKDAYS, 60);
    expect(payment.every((f) => f.decision === 'needs_review')).toBe(true);
  });

  it('引用原文与偏移一致，且定位到付款条款', () => {
    const { payment, result } = paymentFindings(CONTRACT_75, 60);
    const hit = payment.find((f) => f.decision === 'hit');
    expect(hit?.quote).toBe(CONTRACT_75.slice(hit?.start ?? -1, hit?.end ?? -1));
    expect(hit?.quote).toBe('75 日内付款'); // 不把发票、比例等无关文字圈进引用
    expect(hit?.clauseId).toBe(result.clauses[1].id);
  });

  it('同一句中的预付款与尾款分别报告，不相互覆盖', () => {
    const mixed = `第一条 付款方式
合同总价的 30% 作为预付款，于合同生效后 7 个工作日内支付；剩余 70% 价款由乙方开具全额增值税专用发票，甲方于验收合格后 75 日内付款至乙方指定账户。`;
    const { payment } = paymentFindings(mixed, 60);
    expect(payment).toHaveLength(2);
    expect(payment.map((f) => f.decision).sort()).toEqual(['hit', 'needs_review']);
    expect(payment.map((f) => f.quote).sort()).toEqual(['7 个工作日内支付', '75 日内付款']);
  });

  it('停用规则后不再产生该项结果', () => {
    const pack = packWithThreshold(60);
    pack.rules = pack.rules.map((r) => (r.kind === 'payment_days_max' ? { ...r, enabled: false } : r));
    const result = reviewContract({
      rawText: CONTRACT_75,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rulePack: pack,
    });
    expect(result.findings.filter((f) => f.ruleId === 'R-PAY-001')).toEqual([]);
  });
});
