# 接口变更提案：核心审查能力升级新增字段（A，V0.5）

提案人：A（审计、入口、样例与文档负责人）
日期：2026-11-28
影响文件：`src/types/contract.ts`（**纯增量**，请 B、C 追认）
关联分支：`feature/core-review-upgrade-v05`（未提交、未推送，等本提案通过后再单独提类型 PR）
背景：P0 任务「合同审查核心能力修复与升级」要求把审查从「条款存在性核对」升级为「三层风险审查」，其中三处信息无法在冻结契约里表达：结论来自哪一层、结论的风险性质、结论引用的外部条文线索。

> 命名与位置沿用 A 已有的 `docs/types-proposal-*.md` 惯例。本文件只新增，不改动既有提案文档。

## 1. 为什么必须动类型

冻结契约里 `Rule.basisType` 只有 `'internal_policy'` 一个字面量，`Finding` 没有任何「这条结论是谁产出的、算什么性质、依据在哪」的字段。P0 的三条硬要求都落不了地：

1. 「确定性逻辑校验／规则引擎／AI 语义」三层必须可区分，否则界面无法声明本次到底执行了什么，审计也无法回放（任务书第五节「AI 失败必须显式给出能力受限提示」）。
2. 「法律依据必须可核验、不得把普通商业风险直接认定为违法」——需要把「条文线索」和「企业内部基线」在类型层分开，界面上才可能统一挂「需核对现行有效文本，不构成违法认定」的限定语。
3. 「存在性 pass 不得掩盖同一条款的实质风险」「高风险优先」需要聚合层保留每条结论的来源与性质，去重时才能判断是不是真重复。

## 2. 变更清单（全部为增量；不删除字段、不改名、不改既有字段语义）

```ts
// 2.1 规则类型：原 4 个保持不变，新增 5 个
export type RuleKind =
  | 'payment_days_max' | 'required_clause' | 'probation_months_max' | 'employee_penalty_flag'  // 原有
  | 'amount_consistency' | 'date_logic' | 'clause_balance' | 'statute_ceiling' | 'semantic_cross_check'; // 新增

// 2.2 检查落点：原有 11 个不变，新增 10 个（采购 6 + 劳动 4）
//   新增：price_total, schedule_dates, attachment_manifest, change_rights, exemption,
//        dispute_resolution, non_compete, termination_severance, labor_protection, deposit_documents

// 2.3 Rule：两个可选字段 + basisType 取值范围加宽
export interface Rule {
  thresholdRatio?: number;                                   // 仅 statute_ceiling / clause_balance 使用
  basisType: 'internal_policy' | 'statute_reference';        // 原为单一字面量 'internal_policy'
  statuteRefs?: string[];                                    // basisType 为 statute_reference 时必填（由 validateRulePack 强校验）
}

// 2.4 Finding：三个可选字段
export interface Finding {
  source?: 'logic' | 'rule' | 'semantic';      // 结论来源层；缺省按 'rule' 呈现（旧记录）
  riskCategory?: 'legal_suspect' | 'commercial_risk' | 'missing_info' | 'consistency_error' | 'suggestion';
  basisRefs?: string[];                        // 待核对的条文线索，不是「已认定违法」
}

// 2.5 ReviewResult：一个可选字段
export interface ReviewResult {
  coverage?: { logic: number; rule: number; semantic: number }; // 各层实际执行的检查项数；缺省=旧版本结果
}

// 2.6 新增导出类型别名：FindingSource、RiskCategory
```

`Clause`、`ReviewInput`、`AuditEvent`、`ContractType`、`PartySide`、`Severity`、`Decision` 一律不动；`reviewContract(input)`、`runReview(options)`、`saveReviewRecord(...)`、`exportReviewRecord(...)` 的签名不变。

## 3. 兼容性核对（逐条给证据，不写「应该没问题」）

| 影响面 | 结论 | 证据 |
|---|---|---|
| 旧 localStorage 审计记录（无 `source`/`riskCategory`/`coverage`/`contractType`） | 仍可读、仍标为「旧版本数据」，不会被误判为新结构 | `tests/audit/compat.test.ts` A-T11、`tests/audit/v04-compat.test.ts` 全绿；`src/audit/history.ts` 不校验新增可选字段 |
| 旧规则包（V0.4 的 5 条采购规则、7 条劳动规则，无 `thresholdRatio`/`statuteRefs`/新 kind） | 继续通过 `validateRulePack` 并正常出结论；新增字段全部可选，没有一条旧规则被新守卫拒收 | `tests/app/modes.test.ts`「V0.4 形状的旧规则包…」用逐字段照抄 HEAD 的规则包跑通校验 + `runReview`，并断言旧包 `coverage.logic/semantic = 0`、引擎不会凭空补出 `basisRefs` |
| `basisType` 从字面量加宽为联合类型 | 对读方安全（只做等值比较），对「把值赋给类型为 `'internal_policy'` 的变量」的写法是破坏性的 | 全仓检索现有引用：`src/data/rules/rules.ts:168`、`src/engine/reviewer.ts`（`categoryOf`）、`src/components/RuleEditor.tsx`，均为等值比较或联合类型接收，无收窄赋值 |
| 结论条数与顺序变化 | 属于本次升级目标（存在性 pass 不再掩盖风险、高风险优先），不是类型破坏 | 见 `docs/p0-core-review-upgrade-report.md` 第六节检出前后对比 |
| 历史导出 JSON 的 SHA-256 校验 | 旧导出文件仍校验通过（校验只覆盖整条记录字节，不解析新增字段） | `tests/audit/compat.test.ts` A-T08、`tests/audit/export.test.ts` |

新增字段的默认值策略：缺失即代表「旧版本产物」，界面必须显式说明（`src/pages/ResultPage.tsx`：无 `coverage` 时显示「本结果由较早版本的引擎产出」），不得用默认值把旧结果伪装成新结果。

## 4. 请 B、C 确认的点

- **C（引擎与规则）**：`src/engine/` 新增执行器全部按本提案的 `kind`/`target` 命名落地。`src/data/rules/rules.ts` 的登记表已同步扩：`RULE_KINDS`、`TARGETS`、`TARGETS_BY_TYPE`、`KINDS_BY_TYPE`、`KIND_TARGETS`、`RATIO_KINDS`，`validateRulePack`（`rules.ts:163-215`）逐条拒掉「kind 未登记 / target 与 kind 不匹配 / target 属于另一场景 / `statute_reference` 没给条文线索」这类脏包。后续新增 kind 必须同时改 `reviewer.ts` 的 `switch`——`default` 分支已经把无执行器的规则显式落成 `needs_review`（「该类型没有对应的执行器，引擎未做任何推断」），不会静默丢结果。
- **B（页面与组件）**：`Finding.source`/`riskCategory`/`basisRefs` 与 `ReviewResult.coverage` 的展示口径已在 `src/components/FindingCard.tsx`、`src/pages/ResultPage.tsx` 按现有 UI 风格实现（标签 + 能力受限提示），如要调整措辞或位置请直接改这两个文件，不要改类型。
- 任何一条不接受，请在 PR 评论里指出，本提案对应的类型改动会拆成独立提交回退，不影响其余修复合入。

## 5. 本提案不做的事

- 不引入后端框架、向量库、状态管理库、UI 组件库或 `eval`；不新增任何依赖。
- 不新增「已认定违法」这类结论枚举值：涉嫌违法统一走 `legal_suspect` + 待核对限定语。
- 不改动 `src/audit/` 存储键与结构版本（仍是 `contractguard.audit.v1`），旧记录不做迁移、不删除。
