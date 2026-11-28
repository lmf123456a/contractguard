import type { AuditEvent, ReviewResult, RulePack } from '../types/contract';
import type { AiLayerStatus, CapabilityNotice, IntegratedFinding, MergeReport } from '../types/integration';

/**
 * AI 增强层落到历史记录里的聚合口径。之所以不并进 `ReviewResult`：那个类型已冻结，
 * 而「有没有跑 AI、合并掉几条、丢弃了哪些」只属于审计与展示层，引擎不需要知道。
 */
export interface AiAggregate {
  aiStatus: AiLayerStatus;
  /** 实际调用的模型（provider 标签 + 响应回传的模型名）。 */
  aiLabel?: string;
  /** 模型给出的整体概括，界面须标注为模型生成内容。 */
  aiSummary?: string;
  merge: MergeReport;
  capability: CapabilityNotice[];
}

/**
 * 保存后的审查结果。`Finding.source` 在冻结类型里没有「ai」这个取值，所以合并列表不能塞回
 * `ReviewResult.findings`——这里改用接缝层的 `IntegratedFinding`，历史与导出只认这一种形状。
 */
export interface RecordedResult extends Omit<ReviewResult, 'findings' | 'coverage'> {
  findings: IntegratedFinding[];
  coverage?: { logic: number; rule: number; semantic: number; ai?: number };
  /** AI 增强层的聚合口径；纯本地审查的记录没有该字段。 */
  ai?: AiAggregate;
}

/**
 * 审计记录 = 审查结果 + 规则包快照 + 真实执行事件。
 * 暂放在审计模块内：并入 src/types/contract.ts 需三人同意，
 * 提案见 docs/types-proposal-audit-record.md。
 */
export interface AuditRecord {
  recordId: string; // 与 result.reviewId 相同
  savedAt: string; // ISO 8601，写入本地存储的时刻
  result: RecordedResult; // clauses[].text 已脱敏，见 history.ts
  rulePack: RulePack; // 审查时锁定的快照（runReview 返回），后续界面编辑不影响它
  events: AuditEvent[]; // 含 saved 阶段
}

/** 最小存储接口，便于测试注入内存实现，不依赖 jsdom。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
