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

// 类型扩展提案见 docs/types-proposal-core-review-v05.md（纯增量，旧记录与旧规则包继续可读）
export type RuleKind =
  | 'payment_days_max'
  | 'required_clause'
  | 'probation_months_max'
  | 'employee_penalty_flag'
  | 'amount_consistency'
  | 'date_logic'
  | 'clause_balance'
  | 'statute_ceiling'
  | 'semantic_cross_check';
export type RuleTarget =
  | 'payment'
  | 'acceptance'
  | 'delivery'
  | 'breach'
  | 'warranty'
  | 'price_total'
  | 'schedule_dates'
  | 'attachment_manifest'
  | 'change_rights'
  | 'exemption'
  | 'dispute_resolution'
  | 'job_duties_location'
  | 'contract_term'
  | 'wage_remuneration'
  | 'working_hours_leave'
  | 'social_insurance'
  | 'probation'
  | 'penalty'
  | 'non_compete'
  | 'termination_severance'
  | 'labor_protection'
  | 'deposit_documents';

/** 结论来源层：确定性逻辑校验 / 规则引擎 / 语义分析，用于界面标注与审计追溯。 */
export type FindingSource = 'logic' | 'rule' | 'semantic';

/** 风险性质：明确违法不在本版输出，涉嫌违法统一按 legal_suspect 交人工核对。 */
export type RiskCategory =
  | 'legal_suspect'
  | 'commercial_risk'
  | 'missing_info'
  | 'consistency_error'
  | 'suggestion';

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  kind: RuleKind;
  target: RuleTarget;
  thresholdDays?: number; // 仅 payment_days_max 规则使用
  thresholdMonths?: number; // 仅 probation_months_max 规则使用，与天不换算
  thresholdRatio?: number; // 仅 statute_ceiling / clause_balance 使用，如试用期工资占比 0.8、违约金比率倍数 3
  severity: Severity;
  /** internal_policy 为企业内部规则；statute_reference 表示结论引用外部法律条文线索，须人工核对现行有效文本。 */
  basisType: 'internal_policy' | 'statute_reference';
  /** basisType 为 statute_reference 时的条文线索，仅用于提示核对，界面不得据此宣称「已认定违法」。 */
  statuteRefs?: string[];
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
  /** 结论来源层；旧记录缺省按规则引擎处理。 */
  source?: FindingSource;
  /** 风险性质分类，界面据此区分「涉嫌违法／商业风险／信息缺失／一致性错误／优化建议」。 */
  riskCategory?: RiskCategory;
  /** 外部依据线索（法律条文名称+条号），仅代表待核对的线索，不构成违法认定。 */
  basisRefs?: string[];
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
  /** 各审查层实际执行的检查项数，用于界面声明能力范围；缺省表示旧版本结果。 */
  coverage?: { logic: number; rule: number; semantic: number };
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
