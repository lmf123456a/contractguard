import type { AuditEvent, ReviewResult, RulePack } from '../types/contract';
import type { AuditRecord, StorageLike } from './types';
import { newEvent } from './events';

const STORAGE_KEY = 'contractguard.audit.v1';
const MAX_RECORDS = 50;

export function browserStorage(): StorageLike | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function resolveStorage(storage?: StorageLike): StorageLike {
  const resolved = storage ?? browserStorage();
  if (!resolved) throw new Error('当前环境没有可用的本地存储（localStorage），无法保存或读取审计历史。');
  return resolved;
}

function readAll(storage: StorageLike): AuditRecord[] {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AuditRecord[]) : [];
  } catch {
    // 存储内容被外部改坏时返回空列表，不崩溃也不静默覆盖
    return [];
  }
}

function writeAll(storage: StorageLike, records: AuditRecord[]): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    throw new Error('浏览器本地存储空间不足或不可写，本次审查记录未保存。');
  }
}

/** 历史不保存完整合同原文：条款只留标题与偏移，风险引用保留短引文。 */
function redactResult(result: ReviewResult): ReviewResult {
  const clone = structuredClone(result);
  clone.clauses = clone.clauses.map((c) => ({ ...c, text: '' }));
  return clone;
}

export function saveReviewRecord(
  result: ReviewResult,
  rulesSnapshot: RulePack,
  events: AuditEvent[],
  storage?: StorageLike,
): void {
  const target = resolveStorage(storage);
  const record: AuditRecord = {
    recordId: result.reviewId,
    savedAt: new Date().toISOString(),
    result: redactResult(result),
    rulePack: structuredClone(rulesSnapshot),
    events: [
      ...structuredClone(events),
      newEvent(result.reviewId, 'saved', 'success', '审查记录已写入浏览器本地存储', {
        recordId: result.reviewId,
        ruleVersion: rulesSnapshot.version,
      }),
    ],
  };
  const rest = readAll(target).filter((r) => r.recordId !== record.recordId);
  writeAll(target, [record, ...rest].slice(0, MAX_RECORDS));
}

export function listReviewRecords(storage?: StorageLike): AuditRecord[] {
  return readAll(resolveStorage(storage));
}

export function getReviewRecord(recordId: string, storage?: StorageLike): AuditRecord | null {
  return readAll(resolveStorage(storage)).find((r) => r.recordId === recordId) ?? null;
}
