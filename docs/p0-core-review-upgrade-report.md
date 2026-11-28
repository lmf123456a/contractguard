# P0 交付报告：合同审查核心能力修复与升级（V0.5）

编写人：A　　日期：2026-11-28　　分支：`feature/core-review-upgrade-v05`（基线 `892b599`，即 V0.4 冻结版本）
状态：**代码与测试已完成，未提交、未推送、未合并、未部署**，等负责人指令。
关联文档：`docs/types-proposal-core-review-v05.md`（冻结类型文件的增量提案，请 B、C 追认）

---

## 一、根因分析

原始问题：一份风险密集的真实工业设备采购合同（价款、验收、违约、免责、争议俱全），只产出 5～6 条结论，其中 0～1 条命中。

用 V0.4 代码（HEAD）跑同一份合同取证，结论如下（数据见第六节测量方法）：

| # | 症状 | 根因 | 证据 |
|---|---|---|---|
| 1 | 「只有 5 项」 | 规则包本来只有 5 条采购规则、7 条劳动规则；链路没有断：五个阶段事件全部 `success`，5 条规则全部有产出 | HEAD `src/data/rules/default-pack.json` v1；探针输出 `findings=6 rules=5 enabled=5 answeredRules=5 stages=intake/success rules_loaded/success parse/success review/success report/success` |
| 2 | R-ACC-002 存在即通过 | `required_clause` 只做主题词存在性核对，命中字样即 `pass`：该合同验收条款写「按甲方企业内部标准执行、随时复检、复检次数不限」，一个字都没查 | 探针输出 `R-ACC-002:pass` |
| 3 | R-DEL-003 错误锚定付款条款 | 解析器按行首编号切分，父标题「第三条 交付」自成一个只有几字的空条款，正文落在 3.1/3.2；旧执行器取「第一个提到该主题的条款」，于是付款条款里的「验收合格后」被当成验收证据，交付段本身没被读 | `src/engine/sections.ts:1-10` 记录该缺陷；探针输出 `R-DEL-003:needs_review`（合同明写 2026-06-30 前交付并安装调试） |
| 4 | R-BRE-004 无失衡检测 | 只判断有没有「违约金」字样，不比双方比率（乙方 0.5%/日、甲方 0.01%/日差 50 倍）、不比上限、不查「乙方不得解除合同」这类单方剥夺 | 探针输出 `R-BRE-004:needs_review` 且无任何均衡性结论 |
| 5 | 金额一致性缺失 | 没有任何数值勾稽：947,000 + 123,110 = 1,070,110 ≠ 合同总价 1,000,500（与大写「壹佰万零伍佰元整」也不一致），预付款 300,150 与 30% 也不核对 | 探针输出无金额类结论 |
| 6 | 「AI 语义审查是否真的执行」 | **从未执行，也不存在**：`src/` 全仓无 `fetch` / `XMLHttpRequest` / `WebSocket`（只有 `localStorage`，见 `src/audit/history.ts:9`）。三层里确定性层和语义层都不存在，报告里出现的「AI」只是文案 | grep 结果：仅 `src/audit/history.ts` 两处 `localStorage` |
| 7 | 结果聚合与审计 | 结论按规则声明顺序直出，没有「高风险优先」；没有来源层与风险性质，界面无法区分「涉嫌违规线索」与「商业风险」；`report` 事件只记「组装完成」，历史里看不出执行了几条规则、哪些层跑过 | V0.4 `src/engine/reviewer.ts` 无排序与层字段；`src/app/reviewFlow.ts` 的 report 事件原本无计数 meta |

一句话根因：**这不是「AI 没调好」，而是产品只做了一层关键词存在性核对，且规则数量与检查维度都不足。**

---

## 二、修复前后架构对比

### 修复前（V0.4，HEAD）

```
rawText → parser（行首编号切条款）
        → numbered clauses[]
        → 4 种 kind（payment_days_max / required_clause / probation_months_max / employee_penalty_flag）
             └─ required_clause：主题词命中 → pass，否则 needs_review
        → findings[]（无来源层、无风险性质、无条文线索）
        → ResultPage 按规则声明顺序渲染
        → 审计事件：5 个阶段 success，无执行细节
```

### 修复后（V0.5）

```
rawText → parser（不变，仍产出可回查偏移的 Clause[]）
        → sections：buildSections 把「第X条 + 3.1/3.2」合并成一个检查段
                    locateSections 用「标题命中 ≫ 正文顺带提及」打分锚定主题   ← 修复根因 3
        → 三层并行
           L1 确定性逻辑校验   logic/amounts.ts  分项×数量、价税合计、大写金额、附件清单
                              logic/dates.ts    交付·验收·付款先后关系、起止日期倒挂   ← 修复根因 5
           L2 规则引擎        patterns/riskPatterns.ts 风险模式表（含 basisType / statuteRefs）
                              evaluators/required.ts   存在性 + 明确性 + 实质安排       ← 修复根因 2
                              evaluators/clauseBalance.ts 双方责任均衡性               ← 修复根因 4
                              evaluators/statuteCeiling.ts 法定上限数值比对（劳动）
           L3 跨条款关联      semantic/crossCheck.ts 义务↔救济、含税口径冲突、仲裁∥诉讼、开放表述与签署栏
        → reviewer.aggregate  ①只去真重复（ruleId+decision+偏移+结论前缀）
                             ②存在性 pass 不吞同条款实质风险
                             ③命中 → 需复核 → 通过，同级按风险等级、原文位置
                             ④补 source / riskCategory / 通过结论不标等级             ← 修复根因 7
        → ReviewResult（新增 coverage: 三层各执行了多少项）
        → ResultPage / FindingCard：层标签、风险性质标签、依据线索行、semantic=0 时显式能力受限提示
        → 审计事件：review 阶段写明「执行 N 条启用规则，产生 M 条结果（确定性 x · 规则 y · 跨条款 z）」
```

关于「AI 语义升级」的取舍（必须如实说明）：本项目约束是纯浏览器、不引入后端框架、不引入任何 API Key、合同文本不上传。所以语义层落成**确定性的跨条款关联分析**（规则化、可回归测试、结论可定位回原文），而不是调用外部大模型。它补上了「单条款看不出、跨条款才暴露」的那类风险（义务无救济、口径冲突、争议方式并存），但**不等同于真模型的语义理解**，对外表述统一写「跨条款关联」，不写「AI 审查」。

---

## 三、改动文件与核心函数清单

基线 `892b599`，工作区未提交。统计：`git diff --stat` 21 个已跟踪文件 +1181/−207，另有 8 个新增文件约 3026 行。

### 新增文件

| 文件 | 行数 | 核心导出 | 归属 |
|---|---|---|---|
| `src/engine/sections.ts` | 85 | `buildSections` / `scoreSection` / `locateSections` | C 的目录，A 代写（跨目录，见第八节） |
| `src/engine/numbers.ts` | 299 | `parseCnNumber` / `extractMoney` / `extractCnMoney` / `extractLineItems` / `extractTotals` / `extractRatioNodes` / `sentenceSpan` / `moneyEqual` | C |
| `src/engine/patterns/riskPatterns.ts` | 514 | `RiskPattern` / `riskPatternsFor` / `RISK_PATTERN_COUNT`（主题词、排除词、救济词、条文线索集中声明） | C |
| `src/engine/logic/amounts.ts` | 335 | `evaluateAmountConsistency` / `evaluateAttachmentManifest` | C |
| `src/engine/logic/dates.ts` | 204 | `evaluateDateLogic` | C |
| `src/engine/semantic/crossCheck.ts` | 268 | `evaluateSemanticCrossCheck` | C |
| `src/engine/evaluators/clauseBalance.ts` | 168 | `evaluateClauseBalance` | C |
| `src/engine/evaluators/statuteCeiling.ts` | 389 | `evaluateStatuteCeiling`（试用期分档、工资 80%、竞业期限、加班上限） | C |
| `tests/engine/statuteRefs.ts` | 32 | `declaredStatuteRefs()`（Vite 原文模块扫描静态条文声明）/ `REF_SHAPE` | A |
| `tests/regression/harness.ts`、`metrics.test.ts`、`cases/*.ts` | 675 | `evaluateCase` / `summarize` / `isLocatable` + 8 个场景 | A |

### 修改文件（要点）

| 文件 | 改动 |
|---|---|
| `src/types/contract.ts` | 纯增量：`RuleKind` +5、`RuleTarget` +10、`Rule.thresholdRatio?` / `statuteRefs?`、`basisType` 加宽为联合、`Finding.source?` / `riskCategory?` / `basisRefs?`、`ReviewResult.coverage?`、新增别名 `FindingSource` / `RiskCategory`。**冻结文件，需 B、C 追认** |
| `src/engine/reviewer.ts` | +114：`aggregate()`（真重复去重、高风险优先排序、层标注、`categoryOf` 兜底）、`add(layer, drafts)`、9 分支 kind 分派 + `default` 显式 `needs_review` |
| `src/engine/evaluators/required.ts` | +307：存在性 → 存在性 + 明确性 + 实质安排（单方标准、无限复检、无救济分别给结论），保留「未可靠定位 ⇒ 不判定缺失」 |
| `src/engine/evaluators/employment.ts` | +13：与新增 target/依据线索对齐 |
| `src/data/rules/rules.ts` | +87：`RULE_KINDS` / `TARGETS` / `TARGETS_BY_TYPE` / `KINDS_BY_TYPE` / `KIND_TARGETS` / `RATIO_KINDS` 登记表与 `validateRulePack` 新守卫（`statute_reference` 必须带可核验 `statuteRefs`、`statuteRefs` 不得挂在 `internal_policy` 上、ratio 必须为正数） |
| `src/data/rules/default-pack.json` | v1 5 条 → v2 18 条 |
| `src/data/rules/employment-pack.json` | v1 7 条 → v2 18 条 |
| `src/app/reviewFlow.ts` | report 事件补 `hits/needsReview/passes/total`；review 事件摘要与 meta 写明「执行 N 条启用规则 + 三层各产出」 |
| `src/components/FindingCard.tsx` | 层标签、风险性质标签、依据线索行（带「需核对现行有效文本，不构成违法认定」限定语） |
| `src/pages/ResultPage.tsx` | 三层执行计数条；`coverage.semantic === 0` 时的能力受限提示；无 `coverage` 的旧结果显式说明 |
| `src/components/RuleEditor.tsx` | 5 个新 kind 的中文名与说明、`thresholdRatio` 编辑（仅 ratio 类）、`statuteRefs` 只读展示 |
| `tests/**`（9 个文件） | 见第五节 |

---

## 四、新增与修复的规则

### 采购包 `pack-mfg-demo` v1（5 条）→ v2（18 条）

修复原有 4 条：

| 规则 | 修复内容 |
|---|---|
| R-PAY-001 | 工作日口径与「90 个自然日」「分阶段付款」并存时给 hit + 独立 needs_review，不再二选一 |
| R-ACC-002 | 从「有字样即通过」改为存在性 + 明确性 + 实质安排：单方标准、随时复检且次数不限、无整改期限、无救济配对分别成条 |
| R-DEL-003 | 按段锚定（标题命中优先），交付段时间/地点/方式分别核对，不再被付款条款里的「验收合格后」抢走锚点 |
| R-BRE-004 | 存在性之外增加失衡检测（比率差、上限差、单方解除权剥夺），并保留「违约金已约定但仍需人工核对数额」的限定 |

（R-WAR-005 同批改为「存在性 + 实质安排」，与质保金/保修范围联动。）

新增 13 条：

| 规则 | kind / target | 检查什么 | 依据类型 |
|---|---|---|---|
| R-AMO-006 | amount_consistency / price_total | 分项×数量、含税与不含税与税额、大写金额与阿拉伯数字、比例付款与金额是否自洽 | internal_policy |
| R-DAT-007 | date_logic / schedule_dates | 交付·验收·付款的先后与倒挂、起止日期书写 | internal_policy |
| R-BAL-008 | clause_balance / breach | 双方违约金比率与上限是否对等（`thresholdRatio` 可调） | internal_policy |
| R-CHG-009 | required_clause / change_rights | 单方变更交付时间/数量/规格且费用另议 | statute_reference |
| R-EXM-010 | required_clause / exemption | 免责范围是否被扩大（概括免除一方责任、订单可随时取消） | statute_reference |
| R-DSP-011 | required_clause / dispute_resolution | 争议条款是否可执行 | statute_reference |
| R-ATT-012 | amount_consistency / attachment_manifest | 正文引用的附件编号与附件清单是否一致 | internal_policy |
| R-PAY-017 | required_clause / payment | 预付比例、付款节点、扣款权 | internal_policy |
| R-PRC-018 | required_clause / price_total | 价格与结算：口径、单方审定权、调整机制 | internal_policy |
| R-SEM-013 | semantic_cross_check / breach | 设定「应当/必须」义务但全文无违约金·赔偿·解除 → 救济缺失 | internal_policy |
| R-SEM-014 | semantic_cross_check / price_total | 含税口径与不含税口径跨条款冲突 | internal_policy |
| R-SEM-015 | semantic_cross_check / dispute_resolution | 仲裁与诉讼并存 | statute_reference |
| R-SEM-016 | semantic_cross_check / contract_term | 开放表述、主体指代、签署栏 | internal_policy |

### 劳动包 `pack-employment-v1` v1（7 条）→ v2（18 条）

修复 R-EMP-001～005（存在性 → 存在性 + 实质安排：岗位单方调整、期限写法不确定、工资单方定薪与构成留白、加班报酬排除性表述、社保替代安排）。

新增 11 条：R-EMP-008 试用期分档上限（第19条）、R-EMP-009 试用期工资不低于 80%（第20条）、R-EMP-010 竞业限制期限与经济补偿（第23、24条）、R-EMP-011 延长工作时间限度（第36、41、44条）、R-EMP-012 解除与经济补偿是否排除劳动者权利、R-EMP-013 押金·证件（第9条）、R-EMP-014 劳动保护与工伤责任（第54条）、R-EMP-015 劳动报酬数值与大写一致性（确定性）、R-EMP-016 双方责任是否对等（均衡性）、R-EMP-017／018 跨条款一致性与解除·补偿矛盾。

### 法律依据的处理口径

- 全部 `statute_reference` 规则的条文线索以**静态声明**写在 `riskPatterns.ts` / 执行器 / 规则包 JSON 里，措辞统一为「依据线索（需核对现行有效文本，不构成违法认定）」。
- 引擎不在运行时拼接法名与条号。`tests/engine/reviewer.test.ts`、`tests/engine/employment.test.ts` 用 `declaredStatuteRefs()` 扫描 `src/engine` + `src/data` 的全部源码，逐字核对每条结论的 `basisRefs`，并用 `REF_SHAPE` 卡住「《某法》相关规定」这类无法核对的写法。
- 普通商业风险（付款期限偏长、验收无期限、双方不对等）标 `commercial_risk` / `consistency_error`，`basisType` 为 `internal_policy`，绝不写成违法认定；触及法条的只写「涉嫌」并给人工核对动作。

---

## 五、自动化测试结果

命令与输出（2026-11-28，工作区状态）：

```
npm run test   → Test Files 25 passed (25) / Tests 350 passed (350)
npm run build  → tsc -b 通过；vite build 成功（60 modules，dist/assets/index-*.js 约 414.7 kB / gzip 131 kB）
npm run lint   → Found 0 warnings and 0 errors（74 files, 116 rules）
```

分文件（节选，均为通过）：

| 测试文件 | 用例数 | 本次新增/改动的关键断言 |
|---|---|---|
| `tests/regression/metrics.test.ts` | 9 | 8 场景逐条召回 + 汇总表；硬条件：偏移可原样回查、禁用写法零命中 |
| `tests/engine/employment-adversarial.test.ts` | 59 | 逐规则正/反用例、未定位不编造、无 A00 证据、依据措辞必须带限定语 |
| `tests/engine/employment.test.ts` | 46 | 依据逐字来自静态声明、三层 coverage、齐备合同 ≥15 条规则有结论 |
| `tests/engine/payment.test.ts` | 30 | 工作日/自然日、90 日与分阶段付款并存不丢结论 |
| `tests/engine/parser.test.ts` | 27 | 条款偏移与新增分段不破坏原 `Clause.start/end` 回查 |
| `tests/engine/required.test.ts` | 20 | R-ACC-002 存在性 pass 不掩盖实质风险（P0 四·1 回归） |
| `tests/engine/reviewer.test.ts` | 20 | 聚合排序、真重复合并、同条款独立风险保留、不虚构法条（P0 四·2/3、五） |
| `tests/app/modes.test.ts` | 14 | 新增：V0.4 形状旧规则包仍可校验并出结论，`coverage.logic/semantic = 0`，引擎不凭空补 `basisRefs` |
| `tests/engine/consistency.test.ts` | 11 | 新增：review 事件写明执行规则数与三层产出；report 事件三类计数等于实际分布 |
| `tests/data/samples.test.ts` | 17 | 6 条样例预期结论、通道不串线、全部引文可原样切回 |
| `tests/audit/*`（5 个文件） | 31 | 快照锁定、旧记录兼容、导出校验、事件唯一 ID |
| `tests/ui/*`（4 个文件）+ `tests/flow.test.ts` | 33 | 规则编辑副本与版本、高亮可定位、审计视图筛选 |

P0 第四节点名的四项修复各有专门回归测试：R-ACC-002（`tests/engine/required.test.ts`）、R-DEL-003 锚定（`tests/engine/reviewer.test.ts` 的交付段 + `tests/regression` D 系列）、R-BRE-004 失衡（`tests/engine/reviewer.test.ts` + 回归 B 系列）、金额一致性（`tests/engine/reviewer.test.ts` 金额用例 + 回归 A/H 系列），外加「只有 5 项」的链路问题（`tests/engine/consistency.test.ts` 的事件与 coverage 断言）。

浏览器实测（`npm run dev`，视口 1114×772，2026-11-28 11:14–11:26）：

1. 粘贴密集采购合同 → 结果页顶部「命中 13 / 需复核 11 / 通过 9」，执行计数条「确定性计算 5 项 · 规则引擎 24 项 · 跨条款关联 4 项」，结论卡 33 张（与三条计数之和一致，前端未截断）。
2. 排序：前 9 张为「命中风险 · 风险等级：高」，随后中风险命中、需复核、通过；同一规则 R-ACC-002 同时出现高风险 hit 与中风险 hit，另有 pass 结论共存 → 存在性 pass 没有掩盖同条款实质风险。
3. 标签：每张卡显示「确定性计算／规则引擎／跨条款关联」与「涉嫌违规线索／商业风险／信息缺失／一致性问题」；带条文线索的卡底部出现「依据线索（需核对现行有效文本，不构成违法认定）：《劳动合同法》第19条」这类行。
4. 「定位原文」按钮 22 个可点，点击后原文区滚动并高亮（`<mark>` 24 处）。
5. 切到劳动合同 + 样例 F → 18 条结论（命中 4 / 需复核 11 / 通过 3），执行计数「确定性 0 · 规则 16 · 跨条款 2」；能力受限提示只在 `semantic === 0` 时出现。
6. 保存审计记录后进「审计历史 → 查看详情」，执行事件显示「执行 18 条启用规则，产生 18 条结果（确定性 0 · 规则 16 · 跨条款 2）」。
7. 规则中心：18 条规则全部渲染，5 个新 kind 有中文名与说明，`clause_balance` 出现「阈值（倍）」输入框、`statute_ceiling` 出现比例输入框，`statute_reference` 规则显示只读条文线索；「全部停用 → 保存」生成 v3 且启用 0/18，工作台「开始合同审查」按钮变为禁用（API 层同样拒绝，见 `tests/app/zero-rule-guard.test.ts`）。
8. 控制台无 error / warning（仅 vite 连接与 React DevTools 提示）。
9. 未做项：本轮只在桌面视口实测，移动端断点未重新截图；in-app 浏览器不提供可见视口，无法出截图，以上为 DOM 结构与交互实测。

---

## 六、检出能力前后对比

测量方法：把 HEAD 代码复制到临时目录（`git worktree add --detach ../cg-baseline HEAD`），用**同一份回归清单与同一套判定函数**（`tests/regression/harness.ts` 原样复制）跑 V0.4 引擎，跑完删除 worktree 与探针。预期风险清单是从合同文本本身推出的审查目标，不是引擎输出回抄。

### 汇总（8 场景 / 72 条人工预期风险）

| 指标 | V0.4（HEAD） | V0.5（本次） |
|---|---|---|
| 结论总数 | 47（8 个场景合计） | 216 |
| 检出预期风险 | 9 | **72** |
| 漏报 | 63 | **0** |
| 召回率 | **0.125** | 1.000 |
| 命中结论 | 3 | 40（全部对应预期风险） |
| 精确率 | 1.000（命中少所以没机会过报） | 1.000 |
| 定位准确率 | 1.000 | 1.000 |
| 确认误报（禁用写法） | 0 | 0 |
| 规则数（采购/劳动） | 5 / 7 | 18 / 18 |

> 口径提醒：90%／85% 是**内部优化目标**，不是对外宣称的成果。V0.4 的精确率看起来也是 1，但那是因为它几乎什么都不报（只 3 条命中）；召回率 0.125 才是真实水平。

### 分场景

| 场景 | V0.4 结论/风险/检出/命中 | V0.5 结论/风险/检出/命中 |
|---|---|---|
| procurement-heavy | 6 / 18 / 2 / 1 | 33 / 18 / 18 / 13 |
| procurement-delivery-acceptance | 5 / 13 / 0 / 0 | 28 / 13 / 13 / 6 |
| procurement-clean | 5 / 2 / 0 / 0 | 17 / 2 / 2 / 0 |
| employment-risk | 7 / 16 / 2 / 2 | 30 / 16 / 16 / 13 |
| employment-boundary | 7 / 5 / 0 / 0 | 21 / 5 / 5 / 1 |
| employment-noncompete-hours | 7 / 6 / 0 / 0 | 21 / 6 / 6 / 6 |
| employment-clean | 7 / 3 / 1 / 0 | 19 / 3 / 3 / 0 |
| shell-clauses | 5 / 9 / 4 / 0 | 17 / 9 / 9 / 1 |

「干净合同」场景（procurement-clean、employment-clean）命中数为 0，即没有为了刷召回率而滥报；shell-clauses（主题齐全但无实质内容）只有 1 条命中，其余全部转人工复核。

### 同一段密集采购合同的逐条对比

| 风险 | V0.4 | V0.5 |
|---|---|---|
| 不含税 947,000 + 税额 123,110 与总价 1,000,500 不符；大写与数字也不符 | 无结论 | R-AMO-006 命中（高，一致性问题，确定性计算） |
| 验收：单方内部标准 + 随时复检且次数不限 | R-ACC-002 判「通过」 | R-ACC-002 命中（高）+ 另一条中风险，pass 与 hit 共存 |
| 交付：2026-06-30 前交付并安装调试（原本被错锚到付款条款） | R-DEL-003 需人工复核 | 交付段按段锚定，另有 R-DAT-007 时间逻辑结论 |
| 违约：乙方 0.5%/日（上限 5%）vs 甲方 0.01%/日，且乙方不得解除合同 | 只报「有违约金字样」 | R-BAL-008 命中（双方责任不均衡）+ R-BRE-004 需复核（救济配对） |
| 免责：不可抗力下甲方不承担任何责任且退款，乙方单向承担 | 无结论 | R-EXM-010 命中（涉嫌违规线索 + 条文线索） |
| 争议：「提交仲裁委员会仲裁，或向人民法院起诉」并存 | 无结论 | R-DSP-011 + R-SEM-015 命中（条文线索《仲裁法》第5、16、18 条） |
| 附件：正文引用附件一/二/三，文中无附件清单 | 无结论 | R-ATT-012 需人工复核，且显式标注「未在文中可靠定位对应原文」 |

---

## 七、仍未解决的限制

1. **没有真正的大模型语义层**：受「纯浏览器、无后端、无 API Key、文本不上传」约束，第三层是确定性跨条款关联规则，能查「义务无救济、口径冲突、仲裁∥诉讼、指代与签署栏」，但不能理解自由文本的隐含语义，也不能覆盖未预设的模式。界面与文档统一称「跨条款关联」，不称「AI 审查」。
2. **法条只是线索**：不内置条文文本、不判断时效与司法解释适用，所有 `legal_suspect` 结论必须人工核对现行有效文本，本版绝不输出「已认定违法」。
3. **条款结构仍依赖行首编号**：「第X条」「1.1/2.3」式编号可识别，并新增父标题与子条款的段合并；整篇无编号时只出占位需复核结论（`ruleId: '-'`），不做猜测切分。「一、」「（一）」式中文编号仍不支持。
4. **数值口径缺口**：工作日与自然日不换算（一律转人工）；付款期限仍只认阿拉伯数字（「柒拾伍日」不识别），大写金额已可用于金额勾稽；「元/万元」量级不换算，量级可疑时转人工。
5. **劳动通道的确定性层偏薄**：只有 R-EMP-015 一条数值核对，无可比数额时不产出（实测样例 F 显示「确定性计算 0 项」），这是如实显示而非缺陷掩盖。
6. **回归数字是自评**：8 场景 72 条预期风险由本项目人工撰写，部分匹配片段允许几种等价表述（如 D8 接受「订单可随时取消」或「概括免除一方责任」），放宽片段会让召回率虚高；清单和判定函数都在 `tests/regression/` 里，B、C 可直接复核或加严。
7. **规则编辑与会话生命周期**：规则包版本、编辑副本只在本次会话内存中，刷新回默认；历史最多 50 条、不保存合同原文、不跨设备。
8. **供应商立场仍未开放**：`OPEN_MODES` 不变，改规则包立场标签不能绕过（`tests/flow.test.ts` 守着）。
9. **移动端未重新取证**：本轮改动只新增标签行与提示块，沿用既有 `flex-wrap` 与断点，但没在窄视口实测截图。
10. **DOCX 链路未回归到新增层**：导入仍是纯文本化后走同一入口，`tests/engine/docx-compat.test.ts` 覆盖了兼容性，但真实合同 DOCX 的分栏/表格在纯文本化后可能丢失对齐关系，这类风险仍靠人工确认。

---

## 八、提交与 PR 方案（等指令执行，尚未推送）

分支 `feature/core-review-upgrade-v05`，基线 `892b599`。建议两个提交、一个 PR：

1. `feat(engine): 三层审查链路与规则引擎升级` —— `src/types/contract.ts`（增量）、`src/engine/**`、`src/data/rules/**`
2. `feat(audit,ui): 执行层可追溯与结果页能力声明` —— `src/app/reviewFlow.ts`、`src/components/**`、`src/pages/ResultPage.tsx`、`tests/**`、`docs/**`

PR 标题：`P0 核心审查能力修复与升级：三层审查链路 + 18×2 规则包 + 回归指标体系`

PR 描述要点（草稿）：

> **做了什么**：把审查从「单条关键词存在性核对」升级为「确定性逻辑校验 + 规则引擎 + 跨条款关联」三层，新增聚合与展示层的能力声明；规则包从 5+7 条扩到 18+18 条。8 场景 72 条人工预期风险的召回从 0.125 提到 1.000，误报 0，定位准确率 1.000（自评标口径，非对外宣称）。
>
> **跨目录改动（需负责人复核）**：
> - `src/types/contract.ts` 是冻结文件，本次为纯增量（新增可选字段与枚举值，不删不改语义）。逐字段兼容证据见 `docs/types-proposal-core-review-v05.md`，请 B、C 追认；任一字段不接受，类型改动可单独回退不影响其余修复。
> - `src/engine/**` 属 C。本次新增 8 个引擎文件与 `required.ts`/`reviewer.ts` 改造由 A 代写，原因是 P0 任务书要求「立即实施修复」且改动彼此耦合；C 可直接重构这些文件，接口口径以 `docs/types-proposal-core-review-v05.md` 为准。
> - `src/components/FindingCard.tsx`、`RuleEditor.tsx`、`src/pages/ResultPage.tsx`、`tests/ui/ruleEditing.test.ts` 属 B。改动限于：新增标签与提示块（沿用现有 Tailwind 风格，未引入组件库）、新 kind 的编辑器分支、把测试里写死的规则包版本号改成从 `loadDefaultRulePack()` 取（规则包已升 v2，硬编码 1/2 会随包变动误报）。B 可直接调整措辞与位置，不必回退类型。
>
> **验证**：`npm run test` 25 files / 350 tests 全绿；`npm run build` 通过；`npm run lint` 0 warning 0 error；浏览器双通道实测记录见 `docs/p0-core-review-upgrade-report.md` 第五节。
>
> **未做**：未合并、未部署；移动端视口未重新截图；真模型语义层未接入（约束所限）。
