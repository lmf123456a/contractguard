import { describe, expect, it } from 'vitest';
import { deleteReviewRecords, getReviewRecord, listReviewRecords, saveReviewRecord } from '../../src/audit/history';
import { runReview } from '../../src/app/reviewFlow';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import type { RulePack } from '../../src/types/contract';
import { memoryStorage, rawStorageText } from './memory-storage';

const CONTRACT = `第一条 验收
甲方于到货后 10 日内完成验收。

第二条 付款
甲方于验收合格后 75 日内付款。`;

function outcome(threshold = 60, version = 1) {
  const pack: RulePack = {
    ...loadDefaultRulePack(),
    version,
    rules: loadDefaultRulePack().rules.map((r) =>
      r.kind === 'payment_days_max' ? { ...r, thresholdDays: threshold } : r,
    ),
  };
  return { ...runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: pack }), pack };
}

describe('审计历史存储', () => {
  it('保存后可按 id 查询，列表按保存顺序倒序', () => {
    const store = memoryStorage();
    const first = outcome(60, 1);
    const second = outcome(90, 2);
    saveReviewRecord(first.result, first.pack, first.events, store);
    saveReviewRecord(second.result, second.pack, second.events, store);

    const list = listReviewRecords(store);
    expect(list).toHaveLength(2);
    expect(list[0].recordId).toBe(second.result.reviewId);
    expect(getReviewRecord(first.result.reviewId, store)?.rulePack.version).toBe(1);
    expect(getReviewRecord('not-exist', store)).toBeNull();
  });

  it('历史不保存完整合同原文，但保留标题、偏移与风险引文', () => {
    const store = memoryStorage();
    const { result, pack, events } = outcome();
    saveReviewRecord(result, pack, events, store);
    const stored = getReviewRecord(result.reviewId, store);
    expect(stored?.result.clauses.every((c) => c.text === '')).toBe(true);
    expect(stored?.result.clauses[0].heading).toBe(result.clauses[0].heading);
    expect(stored?.result.clauses[0].start).toBe(result.clauses[0].start);
    const hit = stored?.result.findings.find((f) => f.decision === 'hit');
    expect(hit?.quote).toContain('75 日内付款');
    expect(hit?.quote).toBe(CONTRACT.slice(hit?.start ?? -1, hit?.end ?? -1));
    // 条款正文整体不落盘，只允许风险短引文
    expect(rawStorageText(store)).not.toContain('甲方于到货后 10 日内完成验收');
  });

  it('规则快照与事件被深拷贝，后续编辑不污染历史', () => {
    const store = memoryStorage();
    const { result, pack, events } = outcome();
    saveReviewRecord(result, pack, events, store);
    pack.rules[0].thresholdDays = 999;
    pack.version = 42;
    events.length = 0;
    const stored = getReviewRecord(result.reviewId, store);
    expect(stored?.rulePack.version).toBe(1);
    expect(stored?.rulePack.rules[0].thresholdDays).toBe(60);
    expect(stored?.events.length).toBeGreaterThan(0);
    expect(stored?.events.at(-1)?.stage).toBe('saved');
    expect(stored?.events.every((e) => e.reviewId === result.reviewId)).toBe(true);
  });

  it('两次审查的规则版本与结论差异可分别查到', () => {
    const store = memoryStorage();
    const before = outcome(60, 1);
    const after = outcome(90, 2);
    saveReviewRecord(before.result, before.pack, before.events, store);
    saveReviewRecord(after.result, after.pack, after.events, store);
    const [newest, oldest] = listReviewRecords(store);
    expect(newest.rulePack.version).toBe(2);
    expect(oldest.rulePack.version).toBe(1);
    expect(oldest.result.findings.some((f) => f.decision === 'hit')).toBe(true);
    expect(newest.result.findings.some((f) => f.decision === 'hit')).toBe(false);
  });

  it('同一 reviewId 重复保存只保留一条', () => {
    const store = memoryStorage();
    const { result, pack, events } = outcome();
    saveReviewRecord(result, pack, events, store);
    saveReviewRecord(result, pack, events, store);
    expect(listReviewRecords(store)).toHaveLength(1);
  });

  it('超过上限时丢弃最旧记录', () => {
    const store = memoryStorage();
    for (let i = 0; i < 52; i++) {
      const { result, pack, events } = outcome(60, 1);
      saveReviewRecord(result, pack, events, store);
    }
    expect(listReviewRecords(store)).toHaveLength(50);
  });

  it('存储内容损坏时返回空列表而不是崩溃', () => {
    const store = memoryStorage();
    store.setItem('contractguard.audit.v1', '{broken json');
    expect(listReviewRecords(store)).toEqual([]);
    store.setItem('contractguard.audit.v1', '{"not":"an array"}');
    expect(listReviewRecords(store)).toEqual([]);
  });

  it('批量删除只移除指定记录并返回实际删除条数', () => {
    const store = memoryStorage();
    const a = outcome(60, 1);
    const b = outcome(90, 2);
    const c = outcome(60, 3);
    saveReviewRecord(a.result, a.pack, a.events, store);
    saveReviewRecord(b.result, b.pack, b.events, store);
    saveReviewRecord(c.result, c.pack, c.events, store);

    expect(deleteReviewRecords([a.result.reviewId, 'not-exist'], store)).toBe(1);
    expect(listReviewRecords(store).map((r) => r.recordId)).toEqual([c.result.reviewId, b.result.reviewId]);
    expect(deleteReviewRecords([], store)).toBe(0);
    expect(deleteReviewRecords([b.result.reviewId, c.result.reviewId], store)).toBe(2);
    expect(listReviewRecords(store)).toEqual([]);
  });

  it('写入失败（配额不足）时抛出明确错误', () => {
    const store = memoryStorage({ failOnWrite: true });
    const { result, pack, events } = outcome();
    expect(() => saveReviewRecord(result, pack, events, store)).toThrow(/本地存储/);
  });

  it('无 localStorage 的环境给出明确错误而不是静默失败', () => {
    const { result, pack, events } = outcome();
    expect(() => saveReviewRecord(result, pack, events)).toThrow(/本地存储/);
    expect(() => listReviewRecords()).toThrow(/本地存储/);
  });
});
