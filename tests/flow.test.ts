import { describe, expect, it } from 'vitest';
import { runReview } from '../src/app/reviewFlow';
import { loadDefaultRulePack } from '../src/data/rules/rules';
import type { RulePack } from '../src/types/contract';

const CONTRACT = `第一条 验收
甲方于到货后 10 日内完成验收。

第二条 付款
甲方于验收合格后 75 日内付款。`;

function packWithThreshold(days: number): RulePack {
  const pack = loadDefaultRulePack();
  return {
    ...pack,
    version: pack.version + 1,
    rules: pack.rules.map((r) => (r.kind === 'payment_days_max' ? { ...r, thresholdDays: days } : r)),
  };
}

describe('runReview 集成链路', () => {
  it('一次真实调用产生完整阶段事件与结果', () => {
    const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    expect(events.map((e) => e.stage)).toEqual(['intake', 'rules_loaded', 'parse', 'review', 'report']);
    expect(new Set(events.map((e) => e.reviewId)).size).toBe(1);
    expect(events[0].reviewId).toBe(result.reviewId);
    expect(events.every((e) => Date.parse(e.timestamp) > 0)).toBe(true);
    expect(result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(true);
  });

  it('事件时间戳单调不减，反映真实执行顺序', () => {
    const { events } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    const times = events.map((e) => Date.parse(e.timestamp));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThanOrEqual(times[i - 1]);
    expect(events.find((e) => e.stage === 'parse')?.meta?.durationMs).toBeTypeOf('number');
    expect(events.find((e) => e.stage === 'review')?.meta?.durationMs).toBeTypeOf('number');
  });

  it('供应商立场暂未开放，重标签规则包不能绕过', () => {
    const pack = loadDefaultRulePack(); // buyer
    expect(() => runReview({ rawText: CONTRACT, partySide: 'supplier', rulePack: pack })).toThrow(/供应商立场暂未开放/);
    const relabeled: RulePack = { ...pack, partySide: 'supplier' };
    expect(() => runReview({ rawText: CONTRACT, partySide: 'supplier', rulePack: relabeled })).toThrow(
      /供应商立场暂未开放/,
    );
  });

  it('阈值改为 90 天后付款超期告警消失，且规则版本被记录', () => {
    const shipped = loadDefaultRulePack().version;
    const before = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    expect(before.result.ruleVersion).toBe(shipped);

    const after = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: packWithThreshold(90) });
    expect(after.result.ruleVersion).toBe(shipped + 1);
    expect(after.result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(false);
  });

  it('脏规则包被拒绝进入引擎', () => {
    const broken = packWithThreshold(0);
    expect(() => runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: broken })).toThrow();
  });

  it('空文本给出警告事件与人工复核结论，不记为成功审查', () => {
    const { result, events } = runReview({ rawText: '   ', partySide: 'buyer' });
    expect(events.find((e) => e.stage === 'intake')?.status).toBe('warning');
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((f) => f.decision === 'needs_review')).toBe(true);
  });

  it('返回的规则包快照与界面后续编辑隔离', () => {
    const pack = loadDefaultRulePack();
    const { rulePack } = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: pack });
    pack.version = 42;
    expect(rulePack.version).toBe(loadDefaultRulePack().version);
    expect(rulePack).not.toBe(pack);
  });

  it('场景与立场随输入写入结果', () => {
    const { result } = runReview({ rawText: CONTRACT, contractType: 'manufacturing_procurement', partySide: 'buyer' });
    expect(result.contractType).toBe('manufacturing_procurement');
    expect(result.partySide).toBe('buyer');
  });
});
