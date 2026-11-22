import { describe, expect, it } from 'vitest';
import { contractSamples, sampleGroupLabel, sampleGroups } from '../../src/data/samples/samples';
import { runReview } from '../../src/app/reviewFlow';

function findings(sampleId: string) {
  const sample = contractSamples.find((s) => s.id === sampleId);
  if (!sample) throw new Error(`缺少样例 ${sampleId}`);
  return runReview({ rawText: sample.text, partySide: 'buyer' }).result;
}

describe('演示样例的预期结论', () => {
  it('样例 A 命中 60 天付款上限', () => {
    const result = findings('sample-payment-75');
    const hit = result.findings.find((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit');
    expect(hit?.quote).toBe('75 日内付款');
  });

  it('样例 B 不命中付款超期', () => {
    const result = findings('sample-payment-45');
    expect(result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(false);
  });

  it('样例 C 对缺失主题只给需人工复核提示', () => {
    const result = findings('sample-incomplete');
    const warranty = result.findings.find((f) => f.ruleId === 'R-WAR-005');
    expect(warranty?.decision).toBe('needs_review');
    expect(result.findings.some((f) => f.decision === 'hit')).toBe(false);
  });

  it('样例 D 的「75 个工作日」不按自然日判违规', () => {
    const result = findings('sample-payment-75-workdays');
    const payment = result.findings.filter((f) => f.ruleId === 'R-PAY-001');
    expect(payment.every((f) => f.decision === 'needs_review')).toBe(true);
  });

  it('切换样例确实改变结果（验收清单 T02）', () => {
    const a = findings('sample-payment-75');
    const b = findings('sample-payment-45');
    expect(a.findings.map((f) => f.decision)).not.toEqual(b.findings.map((f) => f.decision));
  });
});

describe('侧栏样例二级目录分组', () => {
  it('每条样例都归属已声明的分组', () => {
    for (const s of contractSamples) expect(sampleGroups).toContain(s.group);
  });

  it('现有 4 条样例归入企业采购合同，个人采购合同为空组待交付', () => {
    expect(contractSamples.filter((s) => s.group === 'enterprise_procurement')).toHaveLength(4);
    expect(contractSamples.filter((s) => s.group === 'personal_procurement')).toHaveLength(0);
    expect(sampleGroupLabel.enterprise_procurement).toBe('企业采购合同');
    expect(sampleGroupLabel.personal_procurement).toBe('个人采购合同');
  });
});
