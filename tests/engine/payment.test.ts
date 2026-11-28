import { describe, expect, it } from 'vitest';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import { contractSamples } from '../../src/data/samples/samples';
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

/** 只支持单一清晰自然日期限；其余口径一律交人工，不做换算、不做推断。 */
describe('付款期限的口径边界', () => {
  const staged = `第一条 付款方式
合同总价的 30% 于合同生效后 30 日内支付；剩余 70% 于验收合格后 60 日内付款。`;

  const splitClauses = `第一条 预付款
甲方于合同生效后 30 日内付款。

第二条 尾款
甲方于验收合格后 75 日内付款。`;

  const withAttachment = `第一条 付款方式
甲方于验收合格后 30 日内支付首付款，其余款项按附件二《付款计划表》执行。`;

  const hedged = `第一条 付款
甲方于验收合格后约 75 日内付款。`;

  const approximate = `第一条 付款
甲方于验收合格后 75 日左右付款。`;

  const penaltyNoise = `第一条 付款
甲方于验收合格后 75 日内付款，乙方违约的按日支付违约金。`;

  const negotiated = `第一条 付款
付款时间由双方另行协商确定。`;

  it('期限等于上限不命中，超过一天即命中', () => {
    expect(paymentFindings('第一条 付款\n甲方于验收合格后 60 日内付款。', 60).payment.map((f) => f.decision)).toEqual([
      'pass',
    ]);
    expect(paymentFindings('第一条 付款\n甲方于验收合格后 61 日内付款。', 60).payment.map((f) => f.decision)).toEqual([
      'hit',
    ]);
  });

  it('同一条款列出多个自然日节点时交人工确认适用节点', () => {
    const { payment } = paymentFindings(staged, 60);
    expect(payment).toHaveLength(1);
    expect(payment[0].decision).toBe('needs_review');
    expect(payment[0].reason).toContain('2 个自然日节点');
    expect(payment[0].reason).toContain('30 日内支付');
    expect(payment[0].reason).toContain('60 日内付款');
  });

  it('多节点引用仍是原文连续切片', () => {
    const { payment } = paymentFindings(staged, 60);
    const f = payment[0];
    expect(f.start).toBeDefined();
    expect(f.end).toBeGreaterThan(f.start ?? 0);
    expect(f.quote).toBe(staged.slice(f.start ?? -1, f.end ?? -1));
  });

  it('不同条款各自只有一个期限时不套「同条款多节点」措辞，但须披露跨条款口径冲突', () => {
    const { payment } = paymentFindings(splitClauses, 60);
    // 30 日与 75 日分属两条：短的那条不再单独给「无需处理」的通过
    expect(payment.map((f) => f.decision).sort()).toEqual(['hit', 'needs_review']);
    const conflict = payment.find((f) => f.riskCategory === 'consistency_error');
    expect(conflict?.reason).toContain('个口径');
    expect(conflict?.reason).not.toContain('自然日节点');
    // 引用锚在最长账期那条，且仍是原文连续切片
    expect(conflict?.quote).toBe('75 日内付款');
    expect(splitClauses.slice(conflict?.start ?? -1, conflict?.end ?? -1)).toBe(conflict?.quote);
    // 超限命中不被冲突结论顶掉
    expect(payment.find((f) => f.decision === 'hit')?.reason).toContain('超过内部规则上限 60 天');
  });

  it('两条账期都不超上限但口径不同时，给复核而不是通过', () => {
    const twoClean = `第一条 预付款
甲方于合同生效后 30 日内付款。

第二条 尾款
甲方于验收合格后 45 日内付款。`;
    const { payment } = paymentFindings(twoClean, 60);
    expect(payment.map((f) => f.decision)).toEqual(['needs_review']);
    expect(payment[0].reason).toContain('30 天');
    expect(payment[0].reason).toContain('45 天');
  });

  it('两条账期口径一致时仍然正常通过，不编造冲突', () => {
    const sameValue = `第一条 预付款
甲方于合同生效后 45 日内付款。

第二条 尾款
甲方于验收合格后 45 日内付款。`;
    const { payment } = paymentFindings(sameValue, 60);
    expect(payment.every((f) => f.decision === 'pass')).toBe(true);
    expect(payment.some((f) => f.reason.includes('个口径'))).toBe(false);
  });

  it('付款条款引用附件时降级为需人工复核', () => {
    const { payment } = paymentFindings(withAttachment, 60);
    expect(payment).toHaveLength(1);
    expect(payment[0].decision).toBe('needs_review');
    expect(payment[0].reason).toContain('附件');
    expect(payment[0].quote).toBe('30 日内支付');
  });

  it('期限带不确定限定词时不比较上限', () => {
    const vague = paymentFindings(hedged, 60).payment;
    expect(vague.map((f) => f.decision)).toEqual(['needs_review']);
    expect(vague[0].reason).toContain('「约」');

    const approximateCase = paymentFindings(approximate, 60).payment;
    expect(approximateCase.map((f) => f.decision)).toEqual(['needs_review']);
    expect(approximateCase[0].reason).toContain('「75 日左右」');
  });

  it('同句中的「违约」二字不得污染期限判定', () => {
    const { payment } = paymentFindings(penaltyNoise, 60);
    expect(payment.map((f) => f.decision)).toEqual(['hit']);
    expect(payment[0].quote).toBe('75 日内付款');
  });

  it('没有可靠期限表述时只给需人工复核，不猜测天数', () => {
    const { payment } = paymentFindings(negotiated, 60);
    expect(payment).toHaveLength(1);
    expect(payment[0].decision).toBe('needs_review');
    expect(payment[0].clauseId).toBeUndefined();
    expect(payment[0].start).toBeUndefined();
    expect(payment[0].quote).toBeUndefined();
  });

  it.each(contractSamples)('$id 的每条引用都能从原文回查一致', (sample) => {
    const result = reviewContract({
      rawText: sample.text,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rulePack: loadDefaultRulePack(),
    });
    for (const finding of result.findings) {
      if (finding.start === undefined || finding.end === undefined) continue;
      expect(finding.quote).toBe(sample.text.slice(finding.start, finding.end));
      expect(finding.end).toBeGreaterThan(finding.start);
    }
  });
});

/**
 * C-P0-01 P0-1：日历日期与固定发款日不是账期长度。
 * 「3 月 15 日前支付」里的 15 日是日期点，「每月 15 日」是发薪日，
 * 都不能读成「15 天账期」去和内部上限比较，否则报告给出虚假通过。
 */
describe('日历日期与发款日不得当成账期（P0-1）', () => {
  const calendarDate = `第一条 付款
甲方应于 3 月 15 日前支付货款，账期另议。`;

  const payday = `虚构劳动合同

第三条 劳动报酬
甲方于每月 15 日支付乙方工资 8000 元。`;

  const fullDate = `第一条 付款
乙方于 2027 年 1 月 31 日前交付完毕，甲方于验收合格后 75 日内付款。`;

  const durationAfterDate = `第一条 付款
甲方于 2026 年 3 月 1 日起 30 日内支付货款。`;

  const paydayAndTerm = `第一条 付款
甲方于每月 15 日支付乙方工资；货款于验收合格后 75 日内支付。`;

  it('「3 月 15 日前支付」降级为人工复核，引用只取日期成分', () => {
    const { payment } = paymentFindings(calendarDate, 60);
    expect(payment.map((f) => f.decision)).toEqual(['needs_review']);
    expect(payment[0].quote).toBe('3 月 15 日');
    expect(payment[0].reason).toMatch(/日历日期|发款日|发薪日/);
    expect(payment[0].reason).not.toContain('未超过内部规则上限');
  });

  it('「每月 15 日」发薪日不被读成 15 天账期', () => {
    const { payment } = paymentFindings(payday, 60);
    expect(payment.map((f) => f.decision)).toEqual(['needs_review']);
    expect(payment[0].quote).toBe('每月 15 日');
  });

  it('同句里的交付日期被剔除后，真实账期仍照常判定', () => {
    const { payment } = paymentFindings(fullDate, 60);
    // 同一窗口里已有真实账期时，日期成分只被剔除，不再额外产出复核噪声
    expect(payment.map((f) => f.decision)).toEqual(['hit']);
    expect(payment[0].quote).toBe('75 日内付款');
    expect(payment[0].reason).toContain('75 天');
  });

  it('日期之后紧跟的真实时长不受影响', () => {
    const { payment } = paymentFindings(durationAfterDate, 60);
    expect(payment.map((f) => f.decision)).toEqual(['pass']);
    expect(payment[0].quote).toBe('30 日内支付');
  });

  it('发款日与账期并存时分别报告，不互相覆盖', () => {
    const { payment } = paymentFindings(paydayAndTerm, 60);
    expect(payment.map((f) => f.decision).sort()).toEqual(['hit', 'needs_review']);
    expect(payment.find((f) => f.decision === 'hit')?.quote).toBe('75 日内支付');
    expect(payment.find((f) => f.decision === 'needs_review')?.quote).toBe('每月 15 日');
  });

  it.each([calendarDate, payday, fullDate, durationAfterDate, paydayAndTerm])('引用与偏移一致 %#', (text) => {
    const { payment } = paymentFindings(text, 60);
    for (const f of payment) {
      expect(f.quote).toBe(text.slice(f.start ?? -1, f.end ?? -1));
      expect(f.end).toBeGreaterThan(f.start ?? 0);
    }
  });
});
