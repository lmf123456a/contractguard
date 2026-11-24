import { describe, expect, it } from 'vitest';
import { exportReviewRecord, exportReviewRecords, verifyExportJson } from '../../src/audit/export';
import { getReviewRecord, isLegacyRecord, listReviewRecords, saveReviewRecord } from '../../src/audit/history';
import { runReview } from '../../src/app/reviewFlow';
import { AUDIT_KEY, memoryStorage } from './memory-storage';
import type { AuditRecord, StorageLike } from '../../src/audit/types';

const PROCUREMENT = `第一条 付款
甲方于验收合格后 75 日内付款。`;

const EMPLOYMENT = `第一条 合同期限
固定期限三年，试用期 9 个月。

第二条 劳动报酬
月基本工资 6500 元。`;

type ExportJson = { exportedAt: string; record: AuditRecord; digest: { algorithm: string; value: string } };

function parseExport(text: string): ExportJson {
  return JSON.parse(text) as ExportJson;
}

function procurementRecord(storage: StorageLike): AuditRecord {
  const outcome = runReview({ rawText: PROCUREMENT, partySide: 'buyer' });
  saveReviewRecord(outcome.result, outcome.rulePack, outcome.events, storage);
  const record = getReviewRecord(outcome.result.reviewId, storage);
  if (!record) throw new Error('测试前置：记录未保存');
  return record;
}

describe('A-P0-03 V0.4 审计接口兼容与历史回归', () => {
  it('单条与批量的校验成功结果都是复数 records 数组，不存在旧版单数 record', async () => {
    const storage = memoryStorage();
    const first = procurementRecord(storage);
    const second = procurementRecord(storage);

    const single = await verifyExportJson(await exportReviewRecord(first.recordId, storage));
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(Array.isArray(single.records)).toBe(true);
      expect(single.records.map((r) => r.recordId)).toEqual([first.recordId]);
      expect('record' in single).toBe(false);
    }

    const batch = await verifyExportJson(await exportReviewRecords([first.recordId, second.recordId], storage));
    expect(batch.ok).toBe(true);
    if (batch.ok) {
      expect(batch.records.map((r) => r.recordId)).toEqual([first.recordId, second.recordId]);
      expect('record' in batch).toBe(false);
    }
  });

  it('摘要覆盖整条 record：改 savedAt、事件、规则包快照都判为被篡改', async () => {
    const storage = memoryStorage();
    const record = procurementRecord(storage);
    const text = await exportReviewRecord(record.recordId, storage);

    const mutations: Array<(payload: ExportJson) => void> = [
      (p) => {
        p.record.savedAt = '2020-01-01T00:00:00.000Z';
      },
      (p) => {
        p.record.events[0].summary = '被改写过的阶段说明';
      },
      (p) => {
        p.record.rulePack.version += 1;
      },
    ];

    for (const mutate of mutations) {
      const payload = parseExport(text);
      mutate(payload);
      const verified = await verifyExportJson(JSON.stringify(payload));
      expect(verified.ok).toBe(false);
      if (!verified.ok) expect(verified.reason).toContain('摘要与记录内容不一致');
    }
  });

  it('摘要只覆盖 record 本身：外层 exportedAt 改动不影响校验（已知限制，不宣称保护导出时间）', async () => {
    const storage = memoryStorage();
    const record = procurementRecord(storage);
    const payload = parseExport(await exportReviewRecord(record.recordId, storage));
    payload.exportedAt = '2020-01-01T00:00:00.000Z';
    const verified = await verifyExportJson(JSON.stringify(payload));
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.records[0].recordId).toBe(record.recordId);
  });

  it('跨模式混合历史：采购与劳动记录同存一份存储，导出与校验互不串线', async () => {
    const storage = memoryStorage();
    const buy = runReview({ rawText: PROCUREMENT, partySide: 'buyer' });
    saveReviewRecord(buy.result, buy.rulePack, buy.events, storage);
    const emp = runReview({ rawText: EMPLOYMENT, contractType: 'employment', partySide: 'employee' });
    saveReviewRecord(emp.result, emp.rulePack, emp.events, storage);

    const listed = listReviewRecords(storage);
    expect(listed).toHaveLength(2);
    expect(listed.map((r) => r.result.contractType).sort()).toEqual(['employment', 'manufacturing_procurement']);
    expect(listed.every((r) => isLegacyRecord(r) === false)).toBe(true);

    const verified = await verifyExportJson(await exportReviewRecords(listed.map((r) => r.recordId), storage));
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    const byId = new Map(verified.records.map((r) => [r.recordId, r]));
    const empRecord = byId.get(emp.result.reviewId)!;
    const buyRecord = byId.get(buy.result.reviewId)!;
    // 各自的规则包快照随行随附，劳动记录绝不带采购规则，反之亦然
    expect(empRecord.result.contractType).toBe('employment');
    expect(empRecord.rulePack.id).toBe('pack-employment-v1');
    expect(empRecord.rulePack.rules.every((r) => r.kind !== 'payment_days_max')).toBe(true);
    expect(buyRecord.result.contractType).toBe('manufacturing_procurement');
    expect(buyRecord.rulePack.rules.every((r) => r.kind !== 'probation_months_max')).toBe(true);
  });

  it('旧版本、采购、劳动三种历史并存：标记与校验各归各，旧记录仍可导出', async () => {
    const storage = memoryStorage();
    const legacy = procurementRecord(storage);
    const raw = JSON.parse(storage.getItem(AUDIT_KEY)!) as Array<{ result: Record<string, unknown> }>;
    delete raw[0].result.contractType;
    storage.setItem(AUDIT_KEY, JSON.stringify(raw));

    const emp = runReview({ rawText: EMPLOYMENT, contractType: 'employment', partySide: 'employee' });
    saveReviewRecord(emp.result, emp.rulePack, emp.events, storage);
    const modern = procurementRecord(storage);

    const listed = listReviewRecords(storage);
    expect(listed).toHaveLength(3);
    expect(isLegacyRecord(listed.find((r) => r.recordId === legacy.recordId)!)).toBe(true);
    expect(isLegacyRecord(listed.find((r) => r.recordId === emp.result.reviewId)!)).toBe(false);
    expect(isLegacyRecord(listed.find((r) => r.recordId === modern.recordId)!)).toBe(false);

    const verified = await verifyExportJson(await exportReviewRecords(listed.map((r) => r.recordId), storage));
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.records).toHaveLength(3);
  });

  it('存储上限按内容生效：51 条只留最新 50，最旧一条彻底查不到', () => {
    const storage = memoryStorage();
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) ids.push(procurementRecord(storage).recordId);

    const listed = listReviewRecords(storage);
    expect(listed).toHaveLength(50);
    expect(getReviewRecord(ids[0], storage)).toBeNull();
    expect(listed.map((r) => r.recordId)).toEqual(ids.slice(51 - 50).reverse());
  });
});
