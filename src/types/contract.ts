export type ContractType = 'manufacturing_procurement' | 'employment';
// supplier 暂留以兼容旧代码，比赛版不开放供应商规则；employee 只与 employment 配对
export type PartySide = 'buyer' | 'supplier' | 'employee';
export type Decision = 'hit' | 'pass' | 'needs_review';
export type Severity = 'high' | 'medium' | 'low';

export interface ReviewInput {
  rawText: string;
  contractType: ContractType;
  partySide: PartySide;
  rulePack: RulePack;
}

export interface Clause {
  id: string; // 如 A03
  heading: string;
  text: string;
  start: number; // 在 rawText 中的 UTF-16 起点（包含）
  end: number; // 在 rawText 中的 UTF-16 终点（不包含）
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  kind: 'payment_days_max' | 'required_clause';
  target: 'payment' | 'acceptance' | 'delivery' | 'breach' | 'warranty';
  thresholdDays?: number; // 仅付款期限规则使用
  severity: Severity;
  basisType: 'internal_policy';
  description: string;
}

export interface RulePack {
  id: string;
  version: number; // 每次保存修改后递增
  contractType: ContractType; // 适用合同场景，必填
  partySide: PartySide;
  rules: Rule[];
}

export interface Finding {
  id: string;
  ruleId: string;
  decision: Decision;
  severity?: Severity; // 命中风险时填写
  clauseId?: string; // 缺失条款可不填写
  quote?: string; // 必须与原文一致
  start?: number; // 原文偏移，仅有可靠位置时填写
  end?: number;
  reason: string;
  suggestion: string;
}

export interface ReviewResult {
  reviewId: string;
  createdAt: string; // ISO 8601
  contractType: ReviewInput['contractType'];
  partySide: PartySide;
  rulePackId: string;
  ruleVersion: number;
  clauses: Clause[];
  findings: Finding[];
}

export interface AuditEvent {
  id: string;
  reviewId: string;
  timestamp: string;
  stage: 'intake' | 'parse' | 'rules_loaded' | 'review' | 'report' | 'saved';
  status: 'success' | 'warning' | 'error';
  summary: string;
  meta?: Record<string, string | number | boolean>;
}
