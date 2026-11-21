import type { AuditEvent, ReviewResult, RulePack } from '../types/contract';

/**
 * 审计记录 = 审查结果 + 规则包快照 + 真实执行事件。
 * 暂放在审计模块内：并入 src/types/contract.ts 需三人同意，
 * 提案见 docs/types-proposal-audit-record.md。
 */
export interface AuditRecord {
  recordId: string; // 与 result.reviewId 相同
  savedAt: string; // ISO 8601，写入本地存储的时刻
  result: ReviewResult; // clauses[].text 已脱敏，见 history.ts
  rulePack: RulePack; // 审查时锁定的快照（runReview 返回），后续界面编辑不影响它
  events: AuditEvent[]; // 含 saved 阶段
}

/** 最小存储接口，便于测试注入内存实现，不依赖 jsdom。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
