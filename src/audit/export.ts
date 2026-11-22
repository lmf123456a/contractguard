import type { AuditRecord, StorageLike } from './types';
import { getReviewRecord } from './history';
import { computeRecordDigest } from './integrity';

export const EXPORT_FORMAT = 'contractguard-audit-export';
export const EXPORT_VERSION = 1;

export interface ExportPayload {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  record: AuditRecord;
  digest: { algorithm: 'SHA-256'; value: string };
}

export async function buildExportPayload(record: AuditRecord): Promise<ExportPayload> {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    record,
    digest: { algorithm: 'SHA-256', value: await computeRecordDigest(record) },
  };
}

/**
 * 规范第 3 节约定为同步返回 string；SHA-256 走 Web Crypto 必须异步，
 * 故此处为 async，签名变更提案见 docs/types-proposal-audit-record.md。
 * 摘要只覆盖 record 本身，同一记录重复导出摘要不变。
 */
export async function exportReviewRecord(recordId: string, storage?: StorageLike): Promise<string> {
  const record = getReviewRecord(recordId, storage);
  if (!record) throw new Error(`找不到审查记录 ${recordId}，无法导出。`);
  return JSON.stringify(await buildExportPayload(record), null, 2);
}

/** 批量导出：JSON 数组，元素仍是单条 v1 payload，逐条带摘要，可整数组校验。 */
export async function exportReviewRecords(recordIds: string[], storage?: StorageLike): Promise<string> {
  if (recordIds.length === 0) throw new Error('未选择任何记录，无法导出。');
  const payloads = [];
  for (const recordId of recordIds) {
    const record = getReviewRecord(recordId, storage);
    if (!record) throw new Error(`找不到审查记录 ${recordId}，无法导出。`);
    payloads.push(await buildExportPayload(record));
  }
  return JSON.stringify(payloads, null, 2);
}

export type VerifyOutcome = { ok: true; records: AuditRecord[] } | { ok: false; reason: string };

async function verifyPayload(payload: ExportPayload): Promise<VerifyOutcome> {
  if (payload?.format !== EXPORT_FORMAT || payload?.version !== EXPORT_VERSION) {
    return { ok: false, reason: '导出格式或版本不受支持。' };
  }
  if (payload.digest?.algorithm !== 'SHA-256' || typeof payload.digest.value !== 'string') {
    return { ok: false, reason: '缺少 SHA-256 摘要字段。' };
  }
  const actual = await computeRecordDigest(payload.record);
  if (actual !== payload.digest.value) {
    return { ok: false, reason: '摘要与记录内容不一致：记录在导出后被修改过。' };
  }
  return { ok: true, records: [payload.record] };
}

/** 兼容单条对象与批量数组两种导出文本；数组中任一条被篡改则整体校验失败。 */
export async function verifyExportJson(text: string): Promise<VerifyOutcome> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: '导出内容不是合法 JSON。' };
  }
  const payloads = Array.isArray(parsed) ? parsed : [parsed];
  if (payloads.length === 0) return { ok: false, reason: '导出内容为空，没有可校验的记录。' };
  const records: AuditRecord[] = [];
  for (const item of payloads) {
    const outcome = await verifyPayload(item as ExportPayload);
    if (!outcome.ok) return outcome;
    records.push(...outcome.records);
  }
  return { ok: true, records };
}
