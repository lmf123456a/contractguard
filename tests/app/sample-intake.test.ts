import { describe, expect, it } from 'vitest';
import { loadSampleIntoChannel, type DraftMap } from '../../src/app/sampleIntake';
import { runReview } from '../../src/app/reviewFlow';
import { contractSamples, sampleGroupContractType } from '../../src/data/samples/samples';
import { modeInfo } from '../../src/components/modes';

const EMPTY_DRAFTS: DraftMap = { manufacturing_procurement: '采购通道原有文本', employment: '劳动通道原有文本' };

function byId(id: string) {
  const sample = contractSamples.find((s) => s.id === id);
  if (!sample) throw new Error(`缺少样例 ${id}`);
  return sample;
}

// PR #10 审查缺陷回归：侧栏 loadSample 曾写死 setMode('manufacturing_procurement')，
// 点劳动样例会把劳动合同塞进采购通道，「每月 15 日支付上月工资」被 R-PAY-001 判成付款期限合规。
describe('点击合同样例的落点（PR #10 审查回归）', () => {
  it('点劳动样例落在劳动模式，且不动采购草稿', () => {
    const { mode, drafts } = loadSampleIntoChannel(EMPTY_DRAFTS, byId('sample-employment-clear-boundary'));
    expect(mode).toBe('employment');
    expect(drafts.employment).toBe(byId('sample-employment-clear-boundary').text);
    expect(drafts.manufacturing_procurement).toBe(EMPTY_DRAFTS.manufacturing_procurement);
  });

  it('点采购样例仍落在采购模式，且不动劳动草稿', () => {
    const { mode, drafts } = loadSampleIntoChannel(EMPTY_DRAFTS, byId('sample-payment-75'));
    expect(mode).toBe('manufacturing_procurement');
    expect(drafts.manufacturing_procurement).toBe(byId('sample-payment-75').text);
    expect(drafts.employment).toBe(EMPTY_DRAFTS.employment);
  });

  it('每条样例的落点通道等于其分组声明的场景', () => {
    for (const sample of contractSamples) {
      expect(loadSampleIntoChannel(EMPTY_DRAFTS, sample).mode).toBe(sampleGroupContractType[sample.group]);
    }
  });

  it('按落点通道走完审查，劳动样例不得出现采购的付款期限结论', () => {
    for (const id of ['sample-employment-clear-boundary', 'sample-employment-risk-review']) {
      const sample = byId(id);
      const { mode, drafts } = loadSampleIntoChannel(EMPTY_DRAFTS, sample);
      const { result } = runReview({
        rawText: drafts[mode],
        contractType: mode,
        partySide: modeInfo(mode).partySide,
      });
      expect(result.rulePackId).toBe('pack-employment-v1');
      expect(result.findings.some((f) => f.ruleId === 'R-PAY-001')).toBe(false);
      expect(result.findings.some((f) => f.quote === '15 日支付')).toBe(false);
    }
  });
});
