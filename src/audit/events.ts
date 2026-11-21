import type { AuditEvent } from '../types/contract';

let counter = 0;

export function newEvent(
  reviewId: string,
  stage: AuditEvent['stage'],
  status: AuditEvent['status'],
  summary: string,
  meta?: AuditEvent['meta'],
): AuditEvent {
  counter += 1;
  return {
    id: `E${String(counter).padStart(4, '0')}`,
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
