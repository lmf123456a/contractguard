import type { AuditEvent } from '../types/contract';

export function newEvent(
  reviewId: string,
  stage: AuditEvent['stage'],
  status: AuditEvent['status'],
  summary: string,
  meta?: AuditEvent['meta'],
): AuditEvent {
  return {
    // 模块级自增序号在跨页面/跨会话时会重复，改用随机 UUID
    id: crypto.randomUUID(),
    reviewId,
    timestamp: new Date().toISOString(),
    stage,
    status,
    summary,
    ...(meta ? { meta } : {}),
  };
}

/** reviewId 由引擎在 reviewContract 内生成，工作流先记真实时间戳、事后回填 id。 */
export function assignReviewId(events: AuditEvent[], reviewId: string): void {
  for (const event of events) event.reviewId = reviewId;
}
