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
