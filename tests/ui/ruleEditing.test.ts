import { describe, expect, it } from 'vitest';
import { saveRuleDraft } from '../../src/components/ruleEditing';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import { runReview } from '../../src/app/reviewFlow';
import { contractSamples } from '../../src/data/samples/samples';
import type { Rule } from '../../src/types/contract';

const sample75 = contractSamples.find((s) => s.id === 'sample-payment-75')!;

function draftWithThreshold(days: number): Rule[] {
  return loadDefaultRulePack().rules.map((r) => (r.kind === 'payment_days_max' ? { ...r, thresholdDays: days } : r));
}

describe('B-03 规则编辑副本', () => {
  it('无变更的保存不产生新版本', () => {
    const pack = loadDefaultRulePack();
    const outcome = saveRuleDraft(pack, structuredClone(pack.rules));
    expect(outcome.changed).toBe(false);
    expect(outcome.pack).toBeNull();
    expect(outcome.error).toBeNull();
  });

  it('阈值 60→90：版本 +1，场景与立场保持不变', () => {
    const pack = loadDefaultRulePack();
    const outcome = saveRuleDraft(pack, draftWithThreshold(90));
    expect(outcome.error).toBeNull();
    expect(outcome.pack?.version).toBe(pack.version + 1);
    expect(outcome.pack?.contractType).toBe(pack.contractType);
    expect(outcome.pack?.partySide).toBe(pack.partySide);
    expect(outcome.pack?.rules.find((r) => r.kind === 'payment_days_max')?.thresholdDays).toBe(90);
  });

  it('非法阈值（0、负数、小数）被 validateRulePack 拒绝，不产生新版本', () => {
    const pack = loadDefaultRulePack();
    for (const days of [0, -5, 2.5]) {
      const outcome = saveRuleDraft(pack, draftWithThreshold(days));
      expect(outcome.pack).toBeNull();
      expect(outcome.error).toMatch(/thresholdDays/);
    }
  });

  it('启停切换算实际变更；草稿不污染当前包', () => {
    const pack = loadDefaultRulePack();
    const draft = structuredClone(pack.rules);
    draft[0].enabled = !draft[0].enabled;
    const outcome = saveRuleDraft(pack, draft);
    expect(outcome.pack?.version).toBe(pack.version + 1);
    expect(pack.rules[0].enabled).not.toBe(draft[0].enabled);
  });

  it('B-T03 闭环：75 天命中 60 上限 → 保存 90 重审风险消失 → 旧结果仍指向旧版本', () => {
    const before = runReview({
      rawText: sample75.text,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
    });
    expect(before.result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(true);

    const saved = saveRuleDraft(before.rulePack, draftWithThreshold(90));
    expect(saved.pack).not.toBeNull();

    const after = runReview({
      rawText: sample75.text,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rulePack: saved.pack!,
    });
    expect(after.result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(false);
    // 旧审查锁定的快照不受编辑影响，新版本只在保存草稿时 +1
    const shipped = loadDefaultRulePack().version;
    expect(before.rulePack.version).toBe(shipped);
    expect(after.rulePack.version).toBe(shipped + 1);
  });
});
