import type { AuditEvent, ContractType } from '../types/contract';
import type { AuditRecord } from '../audit/types';
import { isLegacyRecord } from '../audit/history';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';

export type RecordFilter = 'all' | ContractType | 'legacy';

/** 风险构成筛选：按记录内真实结论分布快速定位「有问题的审查」。 */
export type RiskProfile = 'all' | 'has_hit' | 'has_review' | 'clean';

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

/** 单条记录的可搜索文本：类型/立场/规则包/结论引文与理由/事件摘要，全部小写便于包含匹配。 */
export function recordSearchText(record: AuditRecord): string {
  const legacy = isLegacyRecord(record);
  const parts: string[] = [
    record.recordId,
    record.savedAt,
    legacy ? '旧版本数据' : contractTypeLabel[record.result.contractType],
    legacy ? '' : partySideLabel[record.result.partySide],
    record.rulePack.id,
    `v${record.rulePack.version}`,
    ...record.result.findings.flatMap((f) => [f.ruleId, f.quote ?? '', f.reason, f.suggestion]),
    ...record.events.map((e) => `${STAGE_LABEL[e.stage]} ${e.summary}`),
  ];
  return parts.join(' ').toLowerCase();
}

/** 关键词匹配；空关键词视为匹配全部。 */
export function recordMatchesQuery(record: AuditRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return recordSearchText(record).includes(q);
}

/** 风险构成匹配：只依据记录内真实结论计数，不做推断。clean 要求至少一项真实「通过」，空 findings 不算全通过。 */
export function matchRiskProfile(record: AuditRecord, profile: RiskProfile): boolean {
  if (profile === 'all') return true;
  const counts = countDecisions(record);
  if (profile === 'has_hit') return counts.hit > 0;
  if (profile === 'has_review') return counts.needsReview > 0;
  return counts.hit === 0 && counts.needsReview === 0 && counts.pass > 0;
}

/** 类型筛选 + 风险构成 + 关键词的组合视图（AND）；不改动入参数组。 */
export function applyRecordView(
  records: AuditRecord[],
  filter: RecordFilter,
  profile: RiskProfile,
  query: string,
): AuditRecord[] {
  return filterRecords(records, filter).filter((r) => matchRiskProfile(r, profile) && recordMatchesQuery(r, query));
}
