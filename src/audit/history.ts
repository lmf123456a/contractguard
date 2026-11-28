import type { AuditEvent, Finding, ReviewResult, RulePack } from '../types/contract';
import type { IntegratedFinding } from '../types/integration';
import type { AiAggregate, AuditRecord, RecordedResult, StorageLike } from './types';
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

function isRecordShape(value: unknown): value is AuditRecord {
  const r = value as AuditRecord;
  return (
    typeof r?.recordId === 'string' &&
    typeof r.savedAt === 'string' &&
    r.result !== null &&
    typeof r.result === 'object' &&
    r.rulePack !== null &&
    typeof r.rulePack === 'object' &&
    Array.isArray(r.events)
  );
}

function readAll(storage: StorageLike): AuditRecord[] {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    // 单条损坏只丢弃该条，不连累整份历史
    return Array.isArray(parsed) ? parsed.filter(isRecordShape) : [];
  } catch {
    // 存储内容被外部改坏时返回空列表，不崩溃也不静默覆盖
    return [];
  }
}

/** 双模式升级前的旧记录缺少 contractType：只标记为「旧版本数据」，不改写、不猜测其场景。 */
export function isLegacyRecord(record: AuditRecord): boolean {
  return record.result.contractType == null;
}

function writeAll(storage: StorageLike, records: AuditRecord[]): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    throw new Error('浏览器本地存储空间不足或不可写，本次审查记录未保存。');
  }
}

/** 结论补齐来源层后写入记录：本地结论按规则引擎记，AI 补充项原样保留。 */
function toRecorded(result: ReviewResult | RecordedResult, ai?: AiAggregate): RecordedResult {
  const findings: readonly (Finding | IntegratedFinding)[] = result.findings;
  return {
    ...result,
    findings: findings.map((f): IntegratedFinding => ({ ...f, source: f.source ?? 'rule' })),
    ...(ai ? { ai } : {}),
  };
}

/** 历史不保存完整合同原文：条款只留标题与偏移，风险引用保留短引文。 */
function redactResult(result: RecordedResult): RecordedResult {
  const clone = structuredClone(result);
  clone.clauses = clone.clauses.map((c) => ({ ...c, text: '' }));
  return clone;
}

export function saveReviewRecord(
  result: ReviewResult | RecordedResult,
  rulesSnapshot: RulePack,
  events: AuditEvent[],
  storage?: StorageLike,
  ai?: AiAggregate,
): void {
  const target = resolveStorage(storage);
  const record: AuditRecord = {
    recordId: result.reviewId,
    savedAt: new Date().toISOString(),
    result: redactResult(toRecorded(result, ai)),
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

/** 批量删除本地记录；返回实际删除条数，不存在的 id 不计入。 */
export function deleteReviewRecords(recordIds: string[], storage?: StorageLike): number {
  const target = resolveStorage(storage);
  const ids = new Set(recordIds);
  const all = readAll(target);
  const rest = all.filter((r) => !ids.has(r.recordId));
  const removed = all.length - rest.length;
  if (removed > 0) writeAll(target, rest);
  return removed;
}
