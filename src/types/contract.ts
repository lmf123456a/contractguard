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

// 类型扩展提案见 docs/types-proposal-employment-rule-kinds.md，纯增量：采购线 5 个 target 与 2 个 kind 原样保留
export type RuleKind = 'payment_days_max' | 'required_clause' | 'probation_months_max' | 'employee_penalty_flag';
export type RuleTarget =
  | 'payment'
  | 'acceptance'
  | 'delivery'
  | 'breach'
  | 'warranty'
  | 'job_duties_location'
  | 'contract_term'
  | 'wage_remuneration'
  | 'working_hours_leave'
  | 'social_insurance'
  | 'probation'
  | 'penalty';

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  kind: RuleKind;
  target: RuleTarget;
  thresholdDays?: number; // 仅 payment_days_max 规则使用
  thresholdMonths?: number; // 仅 probation_months_max 规则使用，与天不换算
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
