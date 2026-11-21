import { describe, expect, it } from 'vitest';
import { assignReviewId, newEvent } from '../../src/audit/events';

describe('A-11 事件 ID 唯一性', () => {
  it('A-T10 大量生成事件 ID 不冲突，且不再是可预测的模块级序号', () => {
    const ids = Array.from({ length: 500 }, () => newEvent('', 'intake', 'success', '测试事件').id);
    expect(new Set(ids).size).toBe(500);
    expect(ids.every((id) => !/^E\d+$/.test(id))).toBe(true);
  });

  it('审查前阶段事件先以空 reviewId 记录，事后统一回填', () => {
    const events = [newEvent('', 'intake', 'success', '接收'), newEvent('', 'parse', 'success', '切分')];
    expect(events.every((e) => e.reviewId === '')).toBe(true);
    assignReviewId(events, 'review-123');
    expect(events.every((e) => e.reviewId === 'review-123')).toBe(true);
  });
});