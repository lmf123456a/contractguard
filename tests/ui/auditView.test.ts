import { describe, expect, it } from 'vitest';
import {
  applyRecordView,
  matchRiskProfile,
  recordMatchesQuery,
  recordSearchText,
} from '../../src/components/auditView';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import type { AuditRecord, RecordedResult } from '../../src/audit/types';
import type { Decision, Finding, ReviewResult } from '../../src/types/contract';
import type { IntegratedFinding } from '../../src/types/integration';

function mkFinding(id: string, decision: Decision, quote?: string): Finding {
  return { id, ruleId: `R-${id}`, decision, quote, reason: `${id} 的理由说明`, suggestion: `${id} 的建议` };
}

function mkRecord(id: string, decisions: Decision[], quote?: string): AuditRecord {
  const result: RecordedResult = {
    reviewId: id,
    createdAt: '2026-11-22T00:00:00.000Z',
    contractType: 'manufacturing_procurement',
    partySide: 'buyer',
    rulePackId: 'pack-mfg-demo',
    ruleVersion: 1,
    clauses: [],
    findings: decisions.map((d, i) => mkFinding(`${id}-f${i}`, d, quote)).map((f): IntegratedFinding => ({ ...f, source: 'rule' })),
  };
  return {
    recordId: id,
    savedAt: '2026-11-22T00:00:00.000Z',
    result,
    rulePack: loadDefaultRulePack(),
    events: [{ id: `${id}-e1`, reviewId: id, timestamp: '2026-11-22T00:00:00.000Z', stage: 'saved', status: 'success', summary: '写入本地历史' }],
  };
}

function mkLegacyRecord(id: string): AuditRecord {
  const base = mkRecord(id, ['hit']);
  return { ...base, result: { ...base.result, contractType: undefined as unknown as ReviewResult['contractType'] } };
}

describe('B-04 审计历史视图纯函数', () => {
  const hit = mkRecord('rec-hit', ['hit', 'pass'], '付款期限 75 天');
  const review = mkRecord('rec-review', ['needs_review']);
  const clean = mkRecord('rec-clean', ['pass', 'pass']);
  const legacy = mkLegacyRecord('rec-legacy');
  const all = [hit, review, clean, legacy];

  it('关键词匹配规则 ID / 引文 / 事件摘要，且大小写不敏感', () => {
    expect(recordMatchesQuery(hit, 'R-rec-hit-f0')).toBe(true);
    expect(recordMatchesQuery(hit, '付款期限')).toBe(true);
    expect(recordMatchesQuery(hit, '写入本地历史')).toBe(true);
    expect(recordMatchesQuery(hit, 'PACK-MFG-DEMO')).toBe(true);
    expect(recordMatchesQuery(clean, '付款期限')).toBe(false);
  });

  it('空关键词匹配全部记录', () => {
    expect(all.every((r) => recordMatchesQuery(r, '   '))).toBe(true);
  });

  it('旧版本数据可被「旧版本数据」关键词搜到', () => {
    expect(recordMatchesQuery(legacy, '旧版本数据')).toBe(true);
    expect(recordSearchText(legacy)).toContain('旧版本数据');
  });

  it('风险构成只依据真实结论计数', () => {
    expect(matchRiskProfile(hit, 'has_hit')).toBe(true);
    expect(matchRiskProfile(hit, 'clean')).toBe(false);
    expect(matchRiskProfile(review, 'has_review')).toBe(true);
    expect(matchRiskProfile(review, 'has_hit')).toBe(false);
    expect(matchRiskProfile(clean, 'clean')).toBe(true);
    expect(matchRiskProfile(clean, 'has_review')).toBe(false);
    expect(all.every((r) => matchRiskProfile(r, 'all'))).toBe(true);
  });

  it('组合视图为 AND：类型 + 风险构成 + 关键词', () => {
    expect(applyRecordView(all, 'all', 'all', '')).toHaveLength(4);
    expect(applyRecordView(all, 'manufacturing_procurement', 'all', '')).toHaveLength(3);
    expect(applyRecordView(all, 'legacy', 'all', '')).toEqual([legacy]);
    expect(applyRecordView(all, 'all', 'has_hit', '')).toEqual([hit, legacy]);
    expect(applyRecordView(all, 'all', 'clean', '')).toEqual([clean]);
    expect(applyRecordView(all, 'manufacturing_procurement', 'has_hit', '付款期限')).toEqual([hit]);
    expect(applyRecordView(all, 'manufacturing_procurement', 'has_hit', '不存在的词')).toEqual([]);
    expect(applyRecordView(all, 'legacy', 'has_hit', '写入本地历史')).toEqual([legacy]);
  });

  it('组合视图不改动入参数组', () => {
    const before = [...all];
    applyRecordView(all, 'manufacturing_procurement', 'has_hit', '付款');
    expect(all).toEqual(before);
  });

  it('B-P0-01：findings 为空不是「无风险」，clean 必须有真实通过项', () => {
    const empty = mkRecord('rec-empty', []);
    expect(matchRiskProfile(empty, 'clean')).toBe(false);
    expect(matchRiskProfile(empty, 'has_hit')).toBe(false);
    expect(matchRiskProfile(empty, 'has_review')).toBe(false);
    expect(matchRiskProfile(empty, 'all')).toBe(true);
    const passOnly = mkRecord('rec-pass', ['pass']);
    expect(matchRiskProfile(passOnly, 'clean')).toBe(true);
    expect(applyRecordView([clean, passOnly, empty], 'all', 'clean', '')).toEqual([clean, passOnly]);
    expect(applyRecordView([clean, passOnly, empty], 'all', 'all', '')).toHaveLength(3);
  });
});
