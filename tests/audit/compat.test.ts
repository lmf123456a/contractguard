import { describe, expect, it } from 'vitest';
import { runReview } from '../../src/app/reviewFlow';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import { getReviewRecord, isLegacyRecord, listReviewRecords, saveReviewRecord } from '../../src/audit/history';
import { exportReviewRecord, verifyExportJson } from '../../src/audit/export';
import { AUDIT_KEY, memoryStorage } from './memory-storage';

const CONTRACT = `第一条 付款
甲方于验收合格后 75 日内付款。`;

describe('A-10 审查快照锁定与旧历史兼容', () => {
  it('A-T07 审查后修改规则但不重审，保存的仍是审查时的旧快照', () => {
    const storage = memoryStorage();
    const shipped = loadDefaultRulePack();
    const pack = loadDefaultRulePack();
    const outcome = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: pack });

    pack.version = 99;
    pack.rules[0].thresholdDays = 999;

    // 快照取的是发布版本（规则包升级后仍要能回放），且必须与界面上被改过的对象脱钩
    expect(outcome.rulePack.version).toBe(shipped.version);
    expect(outcome.rulePack.rules[0].thresholdDays).toBe(shipped.rules[0].thresholdDays);

    saveReviewRecord(outcome.result, outcome.rulePack, outcome.events, storage);
    const record = getReviewRecord(outcome.result.reviewId, storage);
    expect(record?.rulePack.version).toBe(shipped.version);
    expect(record?.rulePack.rules[0].thresholdDays).toBe(shipped.rules[0].thresholdDays);
    expect(record?.result.ruleVersion).toBe(shipped.version);

    const again = getReviewRecord(outcome.result.reviewId, storage);
    expect(again?.rulePack.rules[0].thresholdDays).toBe(shipped.rules[0].thresholdDays);
    expect(pack.rules[0].thresholdDays).toBe(999);
  });

  it('A-T08 保存后重新读取并导出，摘要校验通过且场景字段齐全', async () => {
    const storage = memoryStorage();
    const { result, events, rulePack } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    saveReviewRecord(result, rulePack, events, storage);

    const listed = listReviewRecords(storage);
    expect(listed).toHaveLength(1);

    const text = await exportReviewRecord(result.reviewId, storage);
    const outcome = await verifyExportJson(text);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const record = outcome.records[0];
      expect(record.result.contractType).toBe('manufacturing_procurement');
      expect(record.rulePack.contractType).toBe('manufacturing_procurement');
      expect(record.result.partySide).toBe('buyer');
      expect(record.events.map((e) => e.stage)).toContain('saved');
    }
  });

  it('A-T11 旧记录不丢失、不被误归类为劳动合同，仍可导出校验', async () => {
    const storage = memoryStorage();
    const first = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    saveReviewRecord(first.result, first.rulePack, first.events, storage);

    const legacyList = JSON.parse(storage.getItem(AUDIT_KEY)!) as Array<{
      result: Record<string, unknown>;
      rulePack: Record<string, unknown>;
    }>;
    delete legacyList[0].result.contractType;
    delete legacyList[0].rulePack.contractType;
    storage.setItem(AUDIT_KEY, JSON.stringify(legacyList));

    const listed = listReviewRecords(storage);
    expect(listed).toHaveLength(1);
    expect(isLegacyRecord(listed[0])).toBe(true);
    expect(listed[0].result.contractType).toBeUndefined();

    const text = await exportReviewRecord(listed[0].recordId, storage);
    expect((await verifyExportJson(text)).ok).toBe(true);

    const second = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    saveReviewRecord(second.result, second.rulePack, second.events, storage);
    const both = listReviewRecords(storage);
    expect(both).toHaveLength(2);
    expect(isLegacyRecord(both[0])).toBe(false);
    expect(isLegacyRecord(both[1])).toBe(true);
    expect(both[1].result.contractType).toBeUndefined();
  });

  it('单条损坏的历史条目被跳过，不连累其余记录', () => {
    const storage = memoryStorage();
    const { result, events, rulePack } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    saveReviewRecord(result, rulePack, events, storage);

    const list = JSON.parse(storage.getItem(AUDIT_KEY)!) as unknown[];
    list.push({ garbage: true }, null);
    storage.setItem(AUDIT_KEY, JSON.stringify(list));

    const listed = listReviewRecords(storage);
    expect(listed).toHaveLength(1);
    expect(listed[0].recordId).toBe(result.reviewId);
  });
});