import { describe, expect, it } from 'vitest';
import { buildExportPayload, exportReviewRecord, exportReviewRecords, verifyExportJson } from '../../src/audit/export';
import { getReviewRecord, saveReviewRecord } from '../../src/audit/history';
import { runReview } from '../../src/app/reviewFlow';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import { memoryStorage } from './memory-storage';

const CONTRACT = `第一条 付款
甲方于验收合格后 75 日内付款。`;

async function savedRecord() {
  const store = memoryStorage();
  const pack = loadDefaultRulePack();
  const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: pack });
  saveReviewRecord(result, pack, events, store);
  const record = getReviewRecord(result.reviewId, store);
  if (!record) throw new Error('保存失败');
  return { store, record };
}

describe('JSON 导出与完整性校验', () => {
  it('导出内容可解析且校验通过', async () => {
    const { store, record } = await savedRecord();
    const text = await exportReviewRecord(record.recordId, store);
    const payload = JSON.parse(text);
    expect(payload.format).toBe('contractguard-audit-export');
    expect(payload.digest.algorithm).toBe('SHA-256');
    expect(payload.digest.value).toMatch(/^[0-9a-f]{64}$/);
    const verified = await verifyExportJson(text);
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.records[0].recordId).toBe(record.recordId);
  });

  it('同一记录重复导出摘要不变', async () => {
    const { store, record } = await savedRecord();
    const a = JSON.parse(await exportReviewRecord(record.recordId, store));
    const b = JSON.parse(await exportReviewRecord(record.recordId, store));
    expect(a.digest.value).toBe(b.digest.value);
    expect(Date.parse(b.exportedAt)).toBeGreaterThanOrEqual(Date.parse(a.exportedAt));
  });

  it('篡改记录内容后校验失败', async () => {
    const { store, record } = await savedRecord();
    const payload = JSON.parse(await exportReviewRecord(record.recordId, store));
    payload.record.result.findings[0].reason = '被人为改过的结论';
    const verified = await verifyExportJson(JSON.stringify(payload));
    expect(verified.ok).toBe(false);
    if (!verified.ok) expect(verified.reason).toContain('修改');
  });

  it('篡改摘要本身后校验失败', async () => {
    const { store, record } = await savedRecord();
    const payload = JSON.parse(await exportReviewRecord(record.recordId, store));
    payload.digest.value = '0'.repeat(64);
    const verified = await verifyExportJson(JSON.stringify(payload));
    expect(verified.ok).toBe(false);
  });

  it('非法 JSON、错误格式、缺摘要都有明确失败原因', async () => {
    expect((await verifyExportJson('not json')).ok).toBe(false);
    expect((await verifyExportJson('{"format":"other","version":1}')).ok).toBe(false);
    const { record } = await savedRecord();
    const payload = await buildExportPayload(record);
    const withoutDigest = structuredClone(payload) as Partial<typeof payload>;
    delete withoutDigest.digest;
    expect((await verifyExportJson(JSON.stringify(withoutDigest))).ok).toBe(false);
  });

  it('导出不存在的记录时抛出明确错误', async () => {
    const store = memoryStorage();
    await expect(exportReviewRecord('missing-id', store)).rejects.toThrow(/找不到审查记录/);
  });
});

describe('批量导出（JSON 数组）', () => {
  async function twoRecords() {
    const store = memoryStorage();
    const pack = loadDefaultRulePack();
    const first = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: pack });
    saveReviewRecord(first.result, pack, first.events, store);
    const second = runReview({ rawText: `${CONTRACT}\n第二条 验收\n双方未约定验收方式。`, partySide: 'buyer', rulePack: pack });
    saveReviewRecord(second.result, pack, second.events, store);
    return { store, ids: [first.result.reviewId, second.result.reviewId] };
  }

  it('批量导出为数组，整组校验通过并返回多条记录', async () => {
    const { store, ids } = await twoRecords();
    const text = await exportReviewRecords(ids, store);
    const parsed = JSON.parse(text);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
    const verified = await verifyExportJson(text);
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.records.map((r) => r.recordId)).toEqual(ids);
  });

  it('数组中任一条被篡改则整组校验失败', async () => {
    const { store, ids } = await twoRecords();
    const parsed = JSON.parse(await exportReviewRecords(ids, store));
    parsed[1].record.result.findings[0].reason = '被人为改过的结论';
    const verified = await verifyExportJson(JSON.stringify(parsed));
    expect(verified.ok).toBe(false);
    if (!verified.ok) expect(verified.reason).toContain('修改');
  });

  it('空数组校验失败，空选择导出抛出明确错误', async () => {
    expect((await verifyExportJson('[]')).ok).toBe(false);
    const { store } = await twoRecords();
    await expect(exportReviewRecords([], store)).rejects.toThrow(/未选择任何记录/);
  });
});
