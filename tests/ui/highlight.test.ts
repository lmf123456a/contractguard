import { describe, expect, it } from 'vitest';
import { buildHighlightPlan, getLocatableIds, markTone } from '../../src/components/highlight';
import type { Finding } from '../../src/types/contract';

function finding(patch: Partial<Finding> & { id: string }): Finding {
  return { ruleId: 'R-PAY-001', decision: 'hit', reason: '原因', suggestion: '建议', ...patch };
}

/** 不变量：分段按序拼接必须逐字还原原文，不重复、不丢字。 */
function expectRestores(raw: string, findings: Finding[]) {
  const plan = buildHighlightPlan(raw, findings);
  expect(plan.segments.map((s) => s.text).join('')).toBe(raw);
  return plan;
}

describe('B-02 原文精确定位', () => {
  const raw = '第一条 付款\n甲方于验收合格后 75 日内付款。\n第二条 补充\n乙方也应于 75 日内付款。';

  it('同一句出现两次：两条风险各按自己的偏移定位，不串位', () => {
    const quote = '75 日内付款';
    const i1 = raw.indexOf(quote);
    const i2 = raw.indexOf(quote, i1 + 1);
    expect(i2).toBeGreaterThan(i1);

    const plan = expectRestores(raw, [
      finding({ id: 'F1', quote, start: i1, end: i1 + quote.length }),
      finding({ id: 'F2', quote, start: i2, end: i2 + quote.length }),
    ]);
    const marked = plan.segments.filter((s) => s.findingIds.length > 0);
    expect(marked).toHaveLength(2);
    expect(marked[0].findingIds).toEqual(['F1']);
    expect(marked[1].findingIds).toEqual(['F2']);
    expect(plan.locatableIds).toEqual(new Set(['F1', 'F2']));
  });

  it('重叠区间：原子切分后两条风险都保留、都可定位，文字不重复', () => {
    const q1 = '验收合格后 75 日内付款';
    const q2 = '75 日内付款';
    const s1 = raw.indexOf(q1);
    const s2 = raw.indexOf(q2);
    const plan = expectRestores(raw, [
      finding({ id: 'F1', quote: q1, start: s1, end: s1 + q1.length }),
      finding({ id: 'F2', quote: q2, start: s2, end: s2 + q2.length }),
    ]);
    expect(plan.locatableIds).toEqual(new Set(['F1', 'F2']));
    // 重叠核心段同时携带两条风险
    const shared = plan.segments.find((s) => s.findingIds.includes('F1') && s.findingIds.includes('F2'));
    expect(shared?.text).toBe(q2);
    expect(plan.failures).toHaveLength(0);
  });

  it('完全相同的区间：两条风险共享标记，不丢第二条', () => {
    const quote = '75 日内付款';
    const s = raw.indexOf(quote);
    const plan = expectRestores(raw, [
      finding({ id: 'F1', quote, start: s, end: s + quote.length }),
      finding({ id: 'F2', ruleId: 'R-ACC-001', quote, start: s, end: s + quote.length }),
    ]);
    expect(plan.locatableIds.size).toBe(2);
    expect(plan.segments.some((seg) => seg.findingIds.length === 2)).toBe(true);
  });

  it('quote 与切片不一致 / 偏移非法：安全降级，不高亮也不出定位按钮', () => {
    const bad = [
      finding({ id: 'mismatch', quote: '90 日内付款', start: raw.indexOf('75'), end: raw.indexOf('75') + 7 }),
      finding({ id: 'negative', quote: 'x', start: -1, end: 2 }),
      finding({ id: 'overflow', quote: 'x', start: 0, end: raw.length + 5 }),
      finding({ id: 'reversed', quote: 'x', start: 6, end: 3 }),
      finding({ id: 'float', quote: 'x', start: 1.5, end: 4 }),
    ];
    const plan = expectRestores(raw, bad);
    expect(plan.locatableIds.size).toBe(0);
    expect(plan.failures).toHaveLength(5);
    expect(plan.segments.every((s) => s.findingIds.length === 0)).toBe(true);
  });

  it('pass 项与无偏移的复核项不参与高亮', () => {
    const plan = expectRestores(raw, [
      finding({ id: 'p', decision: 'pass', quote: '75 日内付款', start: raw.indexOf('75'), end: raw.indexOf('75') + 7 }),
      finding({ id: 'n', decision: 'needs_review' }),
    ]);
    expect(plan.locatableIds.size).toBe(0);
    expect(getLocatableIds(raw, [finding({ id: 'n', decision: 'needs_review' })]).size).toBe(0);
  });

  it('中文与 emoji 的 UTF-16 偏移：切片一致即可高亮', () => {
    const text = '备注📌：甲方应于 75 日内付款✅。';
    const quote = '75 日内付款✅';
    const start = text.indexOf(quote);
    const plan = expectRestores(text, [finding({ id: 'E1', quote, start, end: start + quote.length })]);
    expect(plan.locatableIds.has('E1')).toBe(true);
  });

  it('标记视觉优先级：选中 > 命中 > 需复核', () => {
    const findings = [
      finding({ id: 'H', decision: 'hit' }),
      finding({ id: 'N', decision: 'needs_review' }),
    ];
    expect(markTone(['H', 'N'], findings, null)).toBe('hit');
    expect(markTone(['N'], findings, null)).toBe('review');
    expect(markTone(['H', 'N'], findings, 'N')).toBe('selected');
  });
});
