# 接口变更提案：劳动合同规则类型与检查项（C-05）

提案人：C（引擎与规则负责人）
日期：2026-11-23
影响文件：`src/types/contract.ts`（**纯增量**，请 A、B 追认）
授权依据：`ContractGuard_A_V0.2_双模式架构开发任务书.md` 第 111、256 行「不在此任务凭空定义劳动合同的全部 `Rule.kind`、`Rule.target`；由 C 在确定规则算法后提出必要的类型扩展」；`types-proposal-contract-modes.md` 第 37 行「劳动合同需要的新 `Rule.kind`（试用期、违约金等）由 C 在确定算法后另行提案」。

> 说明：本文件放在 `docs/` 下，是沿用 A 已有的 `types-proposal-*.md` 命名与位置惯例，只新增文件、不改动 A 的既有文档。

## 1. 为什么必须动类型

冻结契约目前只允许

- `Rule.kind`：`payment_days_max | required_clause`
- `Rule.target`：`payment | acceptance | delivery | breach | warranty`

这五个 target 的判定线索（验收单、仓库／车间、违约金按日计罚等）是采购语义。把它套到劳动合同上，会在报告里写出「验收」「交付地点」这类劳动者根本关心的不是同一件事的结论，属于任务书第 75 行明令禁止的「把采购规则复制成劳动合同规则并声称已支持劳动合同审查」。因此劳动模式需要自己的 target 与两个数值型 kind。

## 2. 变更清单（全部为增量，不删除、不改名、不改语义）

```ts
export interface Rule {
  // ...
  kind: 'payment_days_max' | 'required_clause' | 'probation_months_max' | 'employee_penalty_flag';
  target:
    | 'payment' | 'acceptance' | 'delivery' | 'breach' | 'warranty'            // 采购，保持不变
    | 'job_duties_location' | 'contract_term' | 'wage_remuneration'            // 劳动，新增
    | 'working_hours_leave' | 'social_insurance' | 'probation' | 'penalty';
  thresholdDays?: number;   // 仅 payment_days_max 使用（不变）
  thresholdMonths?: number; // 仅 probation_months_max 使用，新增
}
```

`Finding`、`Clause`、`ReviewInput`、`ReviewResult`、`AuditEvent` 一律不动；`reviewContract(input)` 签名不变。

## 3. 新增执行器的判定口径

### 3.1 `probation_months_max`（R-EMP-006，试用期长度）

| 文中写法 | 结论 | 依据 |
| --- | --- | --- |
| 「试用期 6 个月」，阈值 6 | `pass` | 数字 + 个月，口径清晰 |
| 「试用期 8 个月」，阈值 6 | `hit` | 同上 |
| 「试用期三个月」 | `pass`/`hit` | 只读 `一 二 两 三…九 十 十一 十二` 这张显式字面表，表外的中文写法落 `needs_review` |
| 「试用期 90 天」 | `needs_review` | 阈值单位是月，引擎不换算 90 天≈3 个月 |
| 「试用期待定／视考核结果」 | `needs_review` | 含糊期限 |
| 只出现「试用期」字样，无时长 | `needs_review` | 关键词不构成证据 |
| 找不到试用期条款 | `needs_review` | 不判定为「没有约定」 |

命中与需复核都附原文 `quote/start/end`，且 `quote === rawText.slice(start, end)`；「找不到」这一档不填位置。日期成分（`2026 年 3 月 1 日`）由显式的日期区间匹配剔除，不靠 lookbehind 猜测。

### 3.2 `employee_penalty_flag`（R-EMP-007，由劳动者承担的违约金）

判定全部在同一句窗口内完成，避免跨句污染：

1. 先定位含 `违约|赔偿|责任|解除|服务期|竞业` 的编号条款；定位不到 → `needs_review`（不声称合同没有违约金约定）。
2. 在该条款内找「句中出现乙方／劳动者／员工／个人，且出现违约金／赔偿，且句首方向不是 `向乙方支付`」的句子，再看数额：
   - 有数额（`数字 + 元/%/‰`）且同句或同条款**没有** `培训服务期|竞业限制|专项培训费用` 语境 → `hit`（severity 取规则配置）。
   - 有该语境 → `needs_review`：是否属于允许约定的两类情形只能人工判断。
   - 无数额 → `needs_review`：请人工确认数额或计算方式。
3. 出现违约金数额但同一句未写明承担主体 → `needs_review`，不猜测是对劳动者的约定。
4. 违约金方向是 `向乙方/劳动者支付` → `pass`，`reason` 说明付款方向属于用人单位赔给劳动者。
5. 条款存在但完全没有对劳动者的违约金表述 → `pass`，`reason` 只说「未发现对劳动者一方约定违约金的表述」，suggestion 保留「赔偿范围与数额是否公平仍需人工复核」。


### 3.3 `required_clause` 的 7 个新劳动 target

沿用现有三级证据分级（无线索 / 只有关键词 / 线索是否定式或「另行约定」→ 全部 `needs_review`；命中可枚举实质线索才 `pass`）。每个 target 的实质线索固定 3 条，与代码里的标签一一对应：

| target | 主题线索 | 允许判 `pass` 的实质线索 |
| --- | --- | --- |
| `job_duties_location` | 岗位、工作内容、职务、工种、工作地点 | 具体职责、工作地点、部门归属 |
| `contract_term` | 合同/协议/聘用期限、固定期限、无固定期限、以完成一定工作任务、有效期、起止、自 4 位年 | 起止年月、期限类型、约定年限 |
| `wage_remuneration` | 工资、劳动报酬、薪酬、薪资、月薪、薪金 | 工资数额、支付日期、工资构成 |
| `working_hours_leave` | 工作时间、工时、休息休假、休假、加班 | 工时制度、休假安排、加班补偿 |
| `social_insurance` | 社会保险、社保、五险、公积金、医保、工伤 | 参保险种、办理时点、费用承担 |
| `probation` | 试用期 | 约定月数、试用起止、录用条件 |
| `penalty` | 违约、赔偿、责任、解除 | 责任承担、违约金或数额、按日计罚 |

`probation`、`penalty` 两个 target 在 `required_clause` 下也可用（例如只查「是否约定试用期」），默认规则包把它们交给上方两个专属 kind。
劳动 target 的实质线索刻意避开各自的主题关键词本身，否则「第三条 社会保险\n双方按国家规定办理」这种只有标题的条款会因为标题重复命中而虚假通过。

`pass` 的措辞统一为「形式核对通过，不评价内容是否公平或合规」，与采购线一致。

## 4. 规则包与开关

- 新增 `src/data/rules/employment-pack.json`：`pack-employment-v1`，`contractType: employment`，`partySide: employee`，7 条规则，`basisType` 全部为 `internal_policy`。
- 规则文案一律写成「企业内部合规基线」，不引用任何法条编号、不写「根据《…》第 X 条」。
- **本提案不打开 `OPEN_MODES`。** 劳动模式仍由 `assertReviewModeSupported` 拒绝，A 的 `tests/app/modes.test.ts` 拒绝路径保持绿。待 A 的集成 PR 确认后才对用户开放，符合任务书第 157、259 行。

## 5. 兼容性与回滚

- 采购规则包、采购执行器、`extractPaymentTerms`、`parseContract` 行为零改动；现有 138 项测试全部保持通过。
- 代码里唯一穷举 `Rule['target']` 的 `Record` 在 `src/engine/evaluators/required.ts`（C 自己维护），`src/App.tsx` 与 A/B 的测试都用 `kind === '…'` 条件式，不做穷举匹配，因此新增成员不会破坏他们的编译。
- 若三人有异议，回滚方式：还原 `contract.ts` 的 2 个 union 成员 + 1 个可选字段，删除 `employment-pack.json`、`evaluators/employment.ts` 与其测试即可，采购链路无残留依赖。

## 6. 需要 A、B 明确回答的问题

1. A：`thresholdMonths` 用「新增可选字段」还是复用 `thresholdDays` + 单位字段？我倾向前者，因为把 90 天换算成 3 个月属于推断，违反「证据不足即 `needs_review`」。
2. A：集成 PR 打开 `OPEN_MODES` 的前置条件，除本提案外还要什么证据（截图／跑通的样例合同）？
3. B：规则中心若允许手工新建规则，target 下拉需要补这 7 个劳动项与中文标签；标签文案我可以直接提供，是否需要以常量形式导出到 `src/data/` 供页面共用？
