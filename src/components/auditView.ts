import type { AuditEvent, ContractType } from '../types/contract';
import type { AuditRecord } from '../audit/types';
import { isLegacyRecord } from '../audit/history';

export type RecordFilter = 'all' | ContractType | 'legacy';

export interface DecisionCounts {
  hit: number;
  needsReview: number;
  pass: number;
}

export const STAGE_LABEL: Record<AuditEvent['stage'], string> = {
  intake: '接收输入',
  rules_loaded: '载入规则',
  parse: '条款解析',
  review: '规则执行',
  report: '组装报告',
  saved: '写入历史',
};

export const STAGE_ORDER: AuditEvent['stage'][] = ['intake', 'rules_loaded', 'parse', 'review', 'report', 'saved'];

/** 结论统计只数真实 findings，不做任何推断。 */
export function countDecisions(record: AuditRecord): DecisionCounts {
  return {
    hit: record.result.findings.filter((f) => f.decision === 'hit').length,
    needsReview: record.result.findings.filter((f) => f.decision === 'needs_review').length,
    pass: record.result.findings.filter((f) => f.decision === 'pass').length,
  };
}

/** 类型筛选：旧数据单独归为「旧版本数据」，不猜测其原始合同类型。 */
export function filterRecords(records: AuditRecord[], filter: RecordFilter): AuditRecord[] {
  if (filter === 'all') return records;
  if (filter === 'legacy') return records.filter(isLegacyRecord);
  return records.filter((r) => !isLegacyRecord(r) && r.result.contractType === filter);
}

/** 按保存时间倒序（最新在前）；不改动入参数组。 */
export function sortBySavedAtDesc(records: AuditRecord[]): AuditRecord[] {
  return [...records].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
}
