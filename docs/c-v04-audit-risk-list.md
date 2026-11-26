# C-P0-01 劳动合同引擎反例审计：失败用例与风险清单

作者：C（引擎与规则负责人）
日期：2026-11-24
分支：审计轮 `test/c-employment-edge-cases`，修复轮 `fix/c-payment-date-point`、`fix/c-penalty-scope-wording`、`fix/c-probation-boundary-wording`
基线：初次审计基于 `main` = `e5d4677`；2026-11-26 已把 `main` = `c14c33d`（含 A 的劳动样例 PR #10、CI 质量门禁 PR #11、合并后复核 PR #12）合并进审计与三个修复分支，两个引擎防护分支（`fix/c-engine-scenario-guard`、`fix/c-engine-zero-rule-guard`）叠在其后、同样含 `c14c33d`；无冲突、未改写已发布历史，门禁三项全绿。
性质：审计轮**只加测试与本清单，不改引擎行为**（任务书第 5 节：先报告实际失败用例与风险级别）；修复轮按「一个 Bug 一个小 PR」逐项处理，本清单同步标注状态。

## 0. 命令与数量

| 轮次 | 改动文件 | 新增用例 | `npm run test`（合并 `c14c33d` 后） | build / lint |
| --- | --- | --- | --- | --- |
| 审计 `test/c-employment-edge-cases` | 新增 `tests/engine/employment-adversarial.test.ts` 与本清单，引擎 0 行改动 | 52（43 反例行 + 3 结构不变量 + 6 缺陷锁定） | 22 文件 / **288 passed** | 通过 / 0 errors |
| P0-1 `fix/c-payment-date-point` | `src/engine/extractor.ts`、`src/engine/evaluators/payment.ts`、`tests/engine/payment.test.ts`、审计集、本清单 | 10（5 日期点行为 + 5 引用一致性） | 22 文件 / **298 passed** | 通过 / 0 errors |
| P0-2 `fix/c-penalty-scope-wording` | `src/engine/evaluators/employment.ts`（仅文案）、`tests/engine/employment.test.ts`、审计集、本清单 | 1 | 22 文件 / **299 passed** | 通过 / 0 errors |
| P1-1+P1-2 `fix/c-probation-boundary-wording` | `src/engine/evaluators/employment.ts`（仅文案）、`tests/engine/employment.test.ts`、审计集、本清单 | 3 | 22 文件 / **302 passed** | 通过 / 0 errors |
| P0-3 `fix/c-engine-scenario-guard` | `src/engine/reviewer.ts`、审计集、本清单 | 5 | 22 文件 / **307 passed** | 通过 / 0 errors |
| P0-4 `fix/c-engine-zero-rule-guard` | `src/engine/reviewer.ts`、审计集、本清单 | 2（另把 2 条缺陷锁定转正） | 22 文件 / **309 passed** | 通过 / 0 errors |
| 口径确认 `test/c-sample-caliber-confirm` | `tests/engine/employment.test.ts`、本清单（引擎 0 行改动） | 5 | 22 文件 / **314 passed** | 通过 / 0 errors |
| severity 口径 `fix/c-pass-severity-convention` | `src/engine/evaluators/payment.ts`、`employment.ts`、`tests/engine/required.test.ts`、`consistency.test.ts`、本清单 | 3 | 22 文件 / **317 passed** | 通过 / 0 errors |
| DOCX 兼容 `test/c-docx-compat` | 新增 `tests/engine/docx-compat.test.ts`、本清单（引擎 0 行改动） | 7（6 兼容 + 1 缺陷锁定） | 23 文件 / **324 passed** | 通过 / 0 errors |
| P1-4 `fix/c-docx-soft-break-hedge` | `src/engine/evaluators/payment.ts`、`tests/engine/docx-compat.test.ts`、本清单 | 2（另把 1 条缺陷锁定转正） | 23 文件 / **326 passed** | 通过 / 0 errors |

新 main 自身为 236 条（A 的样例与入口测试 +20）。`npm run build` 即 `tsc -b && vite build`，类型检查覆盖 `src` 与 `tests`；`npm run lint` 为 oxlint，四轮均 0 warnings / 0 errors。CI（`.github/workflows/ci.yml`，A-WAIT-01）跑的正是这三条命令。

### 与 A 新增劳动样例的联合验收

用 `loadEmploymentRulePack()` 直跑 A 在 PR #10 加入的两份样例，全部结论的 `quote` 都能从原文切回：

| 样例 | 结果 |
| --- | --- |
| `sample-employment-clear-boundary.txt` | 7 条全 `pass`；R-EMP-006 理由已带「这只是与规则配置阈值的单项比较，不代表法律合规判断」，R-EMP-007 正确识别付款方向为用人单位→劳动者 |
| `sample-employment-risk-review.txt` | R-EMP-004／005 `needs_review`（未可靠定位，不断言缺失），R-EMP-006 `hit`（9 个月 > 6），R-EMP-007 `hit` 且理由限定在「该句及其所在条款内」 |

说明 P0-1／P0-2／P1 的改动与 A 的样例集一致，没有把演示样例写死进引擎。

反例行数据里 `expect` 列是任务书口径的**保守预期**。已确认不达预期的行带 `bug` 编号，注册成「缺陷锁定」用例：它断言的是「当前输出与保守预期不一致」，所以门禁可过、缺陷有可复现证据，而一旦有人修好，这条会立刻转红，逼着摘掉 `bug` 标记，测试集与风险清单不会脱节。

## 1. 风险清单

| 编号 | 级别 | 触发输入 | 当前输出 | 保守预期 | 归属 | 需他人确认 |
| --- | --- | --- | --- | --- | --- | --- |
| P0-1 | **P0 虚假通过** | 「甲方于每月 15 日支付乙方工资 8000 元。」／「甲方应于 3 月 15 日前支付货款」 | ~~`R-PAY-001` = `pass`「付款期限 15 天未超过内部规则上限 60 天。」+「无需处理。」~~ **已修复**，见 §2 | `needs_review` | C | 否 |
| P0-2 | **P0 错误陈述** | 违约金在第一条、`培训服务期` 在第二条 | ~~`hit` 理由写「文中……**未见于**培训服务期或竞业限制语境」~~ **已修复**，见 §2 | 只声明本句／本条款范围 | C | 否 |
| P0-3 | P1（现状等价 P0 的入口缺口） | 直调 `reviewContract`，采购规则包 + `contractType: 'employment'` | ~~照常产出采购结论~~ **已修复**，见 §2 | 拒绝或降级 | C | 否（按降级实现，A 入口抛错保留） |
| P0-4 | P2（用户路径已被 A 封堵） | 空规则包／全部规则停用后直调引擎 | ~~`findings: []`~~ **已修复**，见 §3 | 至少一条 `needs_review` | C | 否（占位沿用 `ruleId: '-'`，B 已有兜底读法） |
| P1-1 | P1 错漏提示 | 「试用期 3 个月。」（上限 6） | ~~`pass` 理由只说「未超过内部规则上限」~~ **已修复**，见 §4 | 明确「不构成法律合规判断」 | C | 否 |
| P1-2 | P1 错漏提示 | 同上 | ~~建议只提「试用期工资与录用条件」~~ **已修复**，见 §4 | 还应提示合同期限未被核对 | C | 否 |
| P1-3 | P1 错漏提示 | 「乙方违约的，应支付违约金贰万元。」 | 走「无数额」分支（`needs_review`，理由正确） | 保持 `needs_review`，但理由宜指出中文数字未被读取 | C | 否 |
| P2-1 | P2 表现 | 采购 `pass` 结论 | `suggestion: '无需处理。'` | 说明本项未覆盖的范围 | C | 否 |
| P2-2 | P2 表现 | 「3 月 15 日前支付」 | ~~`quote: '15 日前支付'`~~ **已随 P0-1 修复**：日期点引用只取「3 月 15 日」 | 引用止于日期成分 | C | 否 |
| P2-3 | P2 口径 | payment 缺阈值分支、reviewer 未登记 kind 分支 | `needs_review` 未写 severity，与其余 needs_review 不齐 | 写 `rule.severity` | C | 否 |
| P1-4 | P1 虚假通过 | DOCX 软换行把「约」／「另行协商」切到上一行 | ~~付款线 `pass`~~ **已修复**，见 §9 | `needs_review` | C | 否 |

## 2. P0 详述

### P0-1 日历日期／发款日被当成账期长度

复现（两条都是**采购规则包**，与劳动模式无关）：

```
虚构设备采购合同
第一条 付款
甲方应于 3 月 15 日前支付货款，账期另议。
→ R-PAY-001 pass，quote="15 日前支付"，reason="付款期限 15 天未超过内部规则上限 60 天。"
```

根因：`src/engine/extractor.ts:20` 的 `NUMBER_UNIT` 与 `src/engine/extractor.ts:24-25` 的 `PATTERNS` 只要求「数字 + 日／天」相邻，无法区分时长与日期点；`src/engine/evaluators/payment.ts:39-43` 的 `blockerOf` 只拦工作日、附件、含糊词三类，没有「这是日期不是账期」这一档，于是直落 `src/engine/evaluators/payment.ts:115-120` 的 `pass`。同一句里的「账期另议」也没能被识别。

同一类错误在劳动线已经修过一次：`src/engine/evaluators/employment.ts:19-20` 用显式 `DATE_SPAN` 区间剔除日期成分（不靠变长 lookbehind）。P0-1 的修复就是把同一口径搬到付款线，并新增 `date_point` 型 blocker，理由写成「『每月 15 日』是固定发款日／日历日期，不是账期长度，需人工确认真实账期」，**不改**任何现有 `hit` 判定。

影响面：采购线是已公开演示的主线，`pass` + 「无需处理」会让复核人直接跳过一条真实的付款条款，属于最危险的一类误报（虚假通过）。这是本轮唯一建议**优先于其他项**修复的缺陷。

#### 修复记录（分支 `fix/c-payment-date-point`）

审计时还发现一个更严重的变体：「甲方于 2026 年 3 月 1 日起 30 日内支付货款。」被读成 **1 天**账期（`quote: '1 日起 30 日内支付'`），因为提取器只取窗口里第一个「数字+日」，日期里的「1 日」抢在真实账期前面。

改动：`src/engine/extractor.ts` 新增 `DATE_POINT` 区间（年月日、月日、每月 N 日三种写法），逐个候选取第一个不落在日期区间里的「数字+单位」；窗口里只有日期点时保留位置并标记 `PaymentTerm.datePoint`。`src/engine/evaluators/payment.ts` 新增 `date_point` 型 blocker，走既有 `needs_review` 通道，不参与上限比较，也不进入多节点计数。

修复前后（同一输入、同一规则包）：

| 输入 | 修复前 | 修复后 |
| --- | --- | --- |
| 「甲方应于 3 月 15 日前支付货款，账期另议。」 | `pass`「付款期限 15 天未超过内部规则上限 60 天。」`quote='15 日前支付'` | `needs_review`「『3 月 15 日』是日历日期或固定发款日，不是账期长度，不能按 15 天与内部上限 60 天比较。」`quote='3 月 15 日'` |
| 「甲方于每月 15 日支付乙方工资 8000 元。」 | `pass` 同上 | `needs_review`，`quote='每月 15 日'` |
| 「甲方于 2026 年 3 月 1 日起 30 日内支付货款。」 | `pass`「付款期限 **1** 天……」`quote='1 日起 30 日内支付'` | `pass`「付款期限 **30** 天未超过内部规则上限 60 天。」`quote='30 日内支付'` |
| 「乙方于 2027 年 1 月 31 日前交付完毕，甲方于验收合格后 75 日内付款。」 | `pass`（75 天账期未被命中） | `hit`（75 天），日期成分被剔除且不额外产出复核噪声 |

已知限制：没有年月上下文的裸「15 日前支付」仍按时长处理——「N 日前」既可能是日期点也可能是期限，引擎不猜，留待后续单独提案；`pass` 建议仍是「无需处理。」（P2-1，未在本 PR 处理）。

### P0-2 命中理由断言了引擎没查过的范围

复现（`tests/engine/employment-adversarial.test.ts` 的「服务期写在另一条款」行）：

```
第一条 违约责任：乙方提前离职的，应向甲方支付违约金 20000 元。
第二条 培训服务期：甲方出资送乙方专项培训，双方约定服务期 3 年。
→ R-EMP-007 hit，reason="文中对劳动者一方约定违约金 20000 元，且未见于培训服务期或竞业限制语境……"
```

`quote` 本身是准确的原文切片（`src/engine/evaluators/employment.ts:303-334` 按句取窗口，防跨句污染，这点是对的），但 `SERVICE_CONTEXT` 只在**该句 + 该条款**内查找（`src/engine/evaluators/employment.ts:305`），理由却用了「文中……未见于」这种全文口径的表述。合同里明明存在服务期条款，报告却说没有——这是错误陈述，会误导劳动者以为自己不属于允许约定违约金的情形。

修复方案（措辞级，不改判定）：理由改为「该句及其所在条款内未见培训服务期或竞业限制表述，却对劳动者约定违约金 X」，建议补「请与用人方确认合同**其他条款**是否约定服务期或竞业限制」。
待我确认的一个规则口径问题：这种情况是否更应直接降级为 `needs_review`（全文出现服务期／竞业字样即不再给 `hit`）？我倾向**保留 `hit` 但限定范围**——否则任何合同只要出现过「竞业」二字就永远不会命中，规则形同失效；但这属于规则语义变更，先在清单里提出，不在测试轮里动。

#### 修复记录（分支 `fix/c-penalty-scope-wording`）

只改文案，不改判定、不改引用范围（`quote` 仍是该句的原文精确切片）：

| 位置 | 修复前 | 修复后 |
| --- | --- | --- |
| `hit` 理由 | 「**文中**对劳动者一方约定违约金 20000 元，且**未见于**培训服务期或竞业限制语境……」 | 「**该句及其所在条款内**未见培训服务期或竞业限制表述，却对劳动者约定违约金 20000 元……」 |
| `hit` 建议 | 「请与用人方书面确认该约定的适用情形……」 | 「请与用人方确认合同**其他条款**是否约定服务期或竞业限制；若不属这两类情形……」 |
| 服务期语境的 `needs_review` 理由 | 「**合同在**「培训服务期」语境下……」 | 「**该句或其所在条款出现**「培训服务期」表述……」 |

判定仍为 `hit`（范围限定方案），上面那个「是否改判 `needs_review`」的口径问题保留为待决项，不在本 PR 里擅自改规则语义。

### P0-3 纯引擎不校验规则包与场景是否匹配

`src/engine/reviewer.ts:31-55` 只按 `rule.kind` 分派，不看 `input.contractType` 与 `rulePack.contractType` 是否一致。应用层已被 A 拦住：`src/app/reviewFlow.ts:54-60` 抛「合同类型不匹配」，`tests/app/modes.test.ts:37-46` 有测试。所以**当前用户路径无法触发**，登记为 P1 而不是 P0。

是否要在引擎内再加一道守卫，需要 A 表态：A 在 `src/app/reviewFlow.ts:68-69` 的注释写的是「入口层防护……不替代 C 在引擎纯函数内的单独防护」，按这句理解为需要加；但加了之后 `reviewContract` 的契约从「纯计算」变成「会抛错」，调用方必须 try/catch。请 A 确认希望**抛错**还是**返回一条 `needs_review` 占位结论**，我按回复单独出 PR。

复现输入已换成「甲方于验收合格后 75 日内支付乙方报酬。」：原先用的发薪日文本会被 P0-1 的修复顺带变成 `needs_review`，掩盖场景守卫缺失这一独立问题。

#### 修复记录（分支 `fix/c-engine-scenario-guard`）

任务板把「完善底层引擎防护」列为 C 的 P0 后实施。语义选**降级**而非抛错：`reviewContract` 保持「只返回数据」的纯函数契约，调用方不需要 try/catch；用户路径仍由 A 在 `src/app/reviewFlow.ts:54-67` 抛错阻断，两层不互相替代。若 A 后续要求引擎抛错，另出 PR 改语义。

改动只在 `src/engine/reviewer.ts`：分派规则前先比对 `rulePack.contractType/partySide` 与 `input.contractType/partySide`，不一致时只产出一条 `ruleId: '-'` 的 `needs_review` 占位（沿用空文本／无结构两处既有占位约定），不执行任何规则、不填位置。

| 输入 | 修复前 | 修复后 |
| --- | --- | --- |
| 采购规则包 + `contractType: 'employment'` | 照常产出 `R-PAY-001` 等采购结论 | 1 条 `needs_review`，`ruleId: '-'`，理由「规则包 … 面向「企业采购合同·采购方立场」，与本次审查场景「劳动合同·劳动者立场」不一致，引擎未执行任何规则。」 |
| 劳动规则包 + `contractType: 'manufacturing_procurement'` | 照常产出劳动结论 | 同上占位 |
| 类型一致但 `partySide` 不一致 | 照常产出结论 | 同上占位，理由含「立场」 |
| 场景匹配 | 七条规则照常 | 不变（守卫不越权拦截，断言 7 条且无 `-`） |

B 的读法已核对：`src/pages/ResultPage.tsx:42,172` 用 `ruleNames.get(f.ruleId) ?? f.ruleId` 兜底，`FindingCard.tsx:46` 直接渲染 `ruleId`，`'-'` 占位不会打崩界面；A 的 `report` 事件把它计入 `needsReview`，不会误读成全通过。

## 3. P0-4 零规则／全停用：兼容性分析（提交给 A、B）

现状（修复前基线，修复见本节末）：`reviewContract` 对空 `rules` 或全停用返回 `findings: []`，不产出任何结论。

已核对的影响面：

1. 用户路径已被 A 封堵：`src/app/reviewFlow.ts:70-75` 在 `rules.every(r => !r.enabled)` 时抛「没有启用任何规则」，`tests/app/zero-rule-guard.test.ts` 5 条测试覆盖（含空数组、含不落历史）。
2. 除我新增的锁定用例外，仓库里没有任何测试依赖「引擎返回空 findings」：`tests/engine/payment.test.ts:78`、`tests/engine/required.test.ts:119`、`tests/engine/employment.test.ts:310`、`tests/engine/consistency.test.ts:51` 都只是**部分停用**，停用后仍有其他规则产出结论，加一条占位 `needs_review` 不影响它们的断言。
3. 唯一外部调用点是 `src/app/reviewFlow.ts:103`（已 grep 全仓确认）。

结论：加引擎侧占位提示**不会**破坏「停用规则意味着该规则不产生结论」的既有约定（该约定针对单条规则，不是整个规则包为空），但会影响两处读法，需要确认：
- A：报告区的 hits／needsReview 统计与 `report` 事件 meta（`src/app/reviewFlow.ts:107-110`，注意目前仍没有 `passes` 字段）；
- B：规则中心／报告页对 `ruleId: '-'` 这类无规则归属结论的筛选与展示（我按不自行改 B 的筛选逻辑处理）。

请 A、B 回复后再决定是否实施；本轮只登记。

#### 修复记录（分支 `fix/c-engine-zero-rule-guard`）

任务板把「完善底层引擎防护」列为 C 的 P0 后实施。上面第 2 点的兼容性核对结论不变：仓库里没有任何测试依赖「整包为空时引擎返回空 findings」，占位不破坏「单条规则停用即不产出该条结论」的约定——占位只针对**整包**无启用规则，部分停用照常只产出启用规则的结论（新增用例锁定）。

改动只在 `src/engine/reviewer.ts`：有文本且有编号条款时，若 `rules.filter(r => r.enabled)` 为空，产出一条 `ruleId: '-'` 的 `needs_review` 占位，理由「规则包 … 没有启用任何规则，引擎未执行任何检查。」，不填位置。空文本／无结构两条既有占位优先级不变，零规则不重复堆占位（新增用例锁定空文本 + 空包仍只 1 条）。

| 输入 | 修复前 | 修复后 |
| --- | --- | --- |
| 有编号条款 + `rules: []` | `findings: []` | 1 条 `needs_review`，`ruleId: '-'` |
| 有编号条款 + 全部 `enabled: false` | `findings: []` | 同上 |
| 部分停用（仅 R-EMP-006 启用） | 只产出 R-EMP-006 | 不变，且无 `-` 占位 |
| 空文本 + `rules: []` | 1 条「合同文本为空」占位 | 不变（不堆第二条） |

读法影响按 §3 已核对的落地：A 的 `report` 事件把占位计入 `needsReview`（`src/app/reviewFlow.ts:107-110` 仍无 `passes` 字段，该字段归 A）；B 的 `ResultPage.tsx:42,172` 与 `FindingCard.tsx:46` 对未知 `ruleId` 有兜底，`'-'` 与空文本占位同形，不需要 B 改筛选。两条原「缺陷锁定 P0-4」用例已转正为上述行为断言。

## 4. P1 措辞：内部基线与法律合规的边界

`src/engine/evaluators/employment.ts:241-250` 的试用期 `pass` 输出：

```
reason: 试用期 3 个月未超过内部规则上限 6 个月。
suggestion: 本项只核对约定长度，试用期工资与录用条件仍需人工复核。
```

措辞没有越界（没说「合法」「符合规定」），这点由结构不变量测试守住：任何分句出现「法律／合法／违法／依法／无效／有效／合规」都必须同句带「仍需人工／请人工／不代表／不构成／无法确认」等限定，采购线与劳动线全部通过。

缺口是**没说清能力边界**：
- P1-1 未声明这只是与规则包里一个可编辑数字的比较，不是法律判断。`thresholdMonths` 在规则中心可被改成任意值（`src/data/rules/rules.ts:135-140` 只校验正整数），把「6」改成「12」结论就跟着变，报告必须把这一点摊开。
- P1-2 未提示合同期限未被核对。法定试用期上限随合同期限档位变化，而本规则只看单一年数，不查合同期限——不提这一句，`pass` 容易被读成「法定上限已满足」。

修复是纯文案：理由补「仅与本规则配置的阈值比较，不代表法律合规判断」，建议补「本项未核对合同期限档位、试用期工资与录用条件」。不改判定、不改 `Decision`，属 C 独立范围。

#### 修复记录（分支 `fix/c-probation-boundary-wording`）

| 位置 | 修复前 | 修复后 |
| --- | --- | --- |
| `pass`／`hit` 理由 | 「试用期 3 个月未超过内部规则上限 6 个月。」 | 「试用期 3 个月未超过内部规则上限 6 个月；**这只是与规则配置阈值的单项比较，不代表法律合规判断**。」 |
| `pass` 建议 | 「本项只核对约定长度，试用期工资与录用条件仍需人工复核。」 | 「本项未核对**合同期限**、试用期工资与录用条件，这些仍需人工复核。」 |
| `hit` 建议 | 「建议与用人方协商将试用期调整至不超过 6 个月，并确认约定的起算日。」 | 同上并补「**合同期限**、试用期工资与录用条件本项未核对，仍需人工复核。」 |

措辞刻意避开「法定」二字：引擎没有核对合同期限档位，任何「法定上限已满足」的暗示都不成立。新增测试同时锁定「同一文本把 `thresholdMonths` 从 6 改成 2，结论由 `pass` 变 `hit`」，用行为证明这是可编辑的内部数字而不是法律结论。判定、引用与偏移均未改动。

## 5. 已被反例证明有效的既有防护（无需改动）

43 条反例全部按保守预期通过（审计时 40 条，P0-1 修复后 41 条，P0-3 修复后 43 条；`rows[].bug` 标记已全部摘除），零规则两条原缺陷锁定在 §3 转正。覆盖：

- 日期成分不当试用期时长（「试用期自 2026 年 3 月 1 日起至 2026 年 8 月 31 日止」→ `needs_review`）；
- 含糊时长（「约 3 个月」「另行商定」「不超过 6 个月」「延长 3 个月」「指向公司制度」）→ `needs_review`；
- 多时长共存 → `needs_review`，引用为首末跨度的原文连续切片；
- 天／工作日不换算成月（90 天、20 个工作日）→ `needs_review`；
- 付款方向：「应向乙方支付违约金」→ `pass` 且理由说明付款方向；「违约方向守约方支付」未指明主体 → `needs_review`；
- 服务期／竞业语境内出现违约金 → `needs_review`，不声称允许或禁止；
- 只有标题、只有关键词、否定式表述（「本合同不涉及养老、医疗……保险」）一律 `needs_review`，不给虚假通过；
- 前言 `A00` 未被任何结论用作条款证据；空文本、无编号排版均降级；
- `Finding.quote === rawText.slice(start, end)` 对全部 43 行成立，无位置的结论也不带 `quote`；
- 中文数字「六个月」可读，「贰万元」不被当成数额（保守落 `needs_review`）；
- 劳动规则包遇到采购文本 → `needs_review`（主题线索不匹配，不假装通过）；
- 未登记的 `kind` 落到 `reviewer.ts:69-75` 的显式降级分支，不悄悄复用别的执行器。

## 6. 建议的修复顺序（一个 Bug 一个小 PR）

1. ~~**P0-1** 付款线日期点误判~~ **已完成**（`fix/c-payment-date-point`，含 P2-2 的日期引用收窄）；
2. ~~**P0-2** 违约金命中理由限定范围~~ **已完成**（`fix/c-penalty-scope-wording`，纯文案）；
3. ~~**P1-1 + P1-2** 试用期边界声明~~ **已完成**（`fix/c-probation-boundary-wording`，纯文案）；
4. ~~**P0-3** 引擎场景守卫~~ **已完成**（`fix/c-engine-scenario-guard`，降级为占位复核）；~~**P0-4** 零规则占位~~ **已完成**（`fix/c-engine-zero-rule-guard`）；
5. **P2-1**：`pass` 建议「无需处理。」待与 A/B 的报告文案口径一起定，不单独立项。

每个 PR 附：允许改动文件、误判复现输入、修复前后 `reason`／`Decision` 对比、测试证据、剩余限制。摘掉 `rows[].bug` 标记与该行的「缺陷锁定」用例同 PR 完成。

## 7. 边界声明

- 全部规则依据仍为 `internal_policy`，本清单与新增测试不引入任何法条编号或「根据《…》第 X 条」表述；第 3、4 节提到法定档位只为说明引擎**未覆盖**该判断，不作为结论依据。
- 修复不以硬编码某份演示合同为目标：新增断言全部走规则包 + 场景参数，措辞类断言用范围词与限定词的正则约束，不锁死整句文案。

## 8. 回复 A-P1-05：E/F 样例口径确认与解析登记复核

作者：C · 日期：2026-11-26 · 分支 `test/c-sample-caliber-confirm`（门禁 22 文件 / 314 passed，build 通过，lint 0 errors）

1. **6 个月等于上限判通过：确认**。语义是「不超过」（`value > limit` 才命中），即 `≤ 上限` 合格；这是规则包里可编辑的内部基线，不是法定档位。新增用例锁定「约定 3 个月、上限 3 个月 → pass」，样例 E 的 6 个月通过成立。
2. **「向乙方加付赔偿金」判通过：确认**。R-EMP-007 认的是付款方向（用人单位→劳动者），不评价条款优劣；方向相反命中、主体不明转复核，均有反例锁定。不改成「出现金额就转人工」——那会让规则失去识别对劳动者设违约金的能力。
3. **样例 F 缺工时/社保给 `needs_review`：确认**。与「不断言缺失」红线一致；理由用「可能缺失，也可能因写法不同未被识别」双可能措辞，建议请人工核查。新增用例锁定 `clauseId` 无定义 + 「未在文中可靠定位」。
4. **解析登记复核：E=7 / F=5 成立**。独立数两份 txt 的行首编号（7 / 5），与 A 在 `tests/engine/parser.test.ts:252-253` 补的两行一致；偏移回切 it.each 全绿。
5. **汇总矩阵锁定**：新增引擎级断言（E 命中 0／复核 0／通过 7；F 2／2／3，逐规则 decision 矩阵），结论由引擎实算，样例只是输入文本。
6. **A 留给 C 的观察（required 的 pass 不写 severity）按跨线口径统一处理**：`tests/engine/required.test.ts:88` 既有锁定断言 pass 无 severity，说明既有约定是「通过不带风险等级」；真正不一致的是 payment／employment 在 pass 里写了 `severity`（导出里会出现「通过却标高风险」）。修复方向为**统一成 pass 不写 severity**：改 `payment.ts` 的 `verdictDraft` 与 `employment.ts` 的 `draft()` 两处，required 保持原样，不翻转既有锁定测试。新增跨线口径用例（采购／劳动各一条：pass 必 undefined、hit 必等于规则配置等级）。界面无影响（`FindingCard.tsx:43` 只在 hit 显示等级）。剩余口径差异登记 P2：payment 缺阈值分支与 reviewer 未登记 kind 分支的 `needs_review` 也未写 severity，留后续小 PR。

## 9. C-P1-04 与 B 的 DOCX 解析联调记录

日期：2026-11-26 · B 分支 `feature/b-docx-import`（`1065dfa`，尚未开 PR）· C 分支 `test/c-docx-compat`、`fix/c-docx-soft-break-hedge`

B 的实现为零依赖 ZIP 解析 + WordprocessingML 抽取（`src/components/docxExtract.ts`），只读 `w:t`／`w:tab`／`w:br`。C 侧不导入 B 的组件（B 未合并前引擎测试不能依赖它），只用 `tests/engine/docx-compat.test.ts` 锁定其**输出形态**：LF 换行、段间空行归一为 `\n\n`、`w:br` 软换行变单个 `\n`、`w:tab` 变 `\t`、Word 自动编号不在 XML 文本里。

B 分支门禁实测：22 文件 / 245 passed、build 通过、lint 0 errors（含 B 新增 `tests/ui/docxExtract.test.ts`）。

引擎兼容结论（6 条绿用例）：

- LF 与 CRLF 切分与结论一致，偏移回切不变量成立；
- 编号前与数字单位间的制表符不影响识别与命中；
- 软换行续行被解析器并入同一条款（非编号行吸收），账期照常命中；
- 空行归一不产生多余条款；
- 自动编号丢失 → 无行首编号 → `parseContract` 返回空 → 占位 `needs_review`，不假装通过；
- 劳动线句子被软换行切断时保守降级（试用期句滤要求主题词、违约金句要求主体与数额同句），不产出虚假通过。

### P1-4 修复记录（分支 `fix/c-docx-soft-break-hedge`）

唯一虚假通过在付款线：`sentenceOf` 原以单个 `\n` 为句界，软换行把「约」／「另行协商」切到上一行后限定词窗口看不见，落 `pass`。修复把句界改为**硬边界**（`。；;`、CR、空行即连续换行），单个 LF 视为软换行可跨行查找限定词；引用仍只取期限成分（`term.quote`），不圈进上一行。

| 输入 | 修复前 | 修复后 |
| --- | --- | --- |
| 「甲方于验收合格后约\n75 日内付款。」 | `pass` | `needs_review`，理由含「约」 |
| 「付款时间另行协商\n甲方于验收合格后 75 日内付款。」 | `pass` | `needs_review`，理由含「另行协商」 |
| 「…75 日\n左右付款。」 | 提取器不认期限 → 未定位 `needs_review` | 不变（保守降级，单独用例锁定） |
| 空行隔开的上一段限定词 | 不污染 | 不变（空行仍是硬边界，用例锁定） |

留给 B 的两点（不改 B 的文件，只在联调记录里提出）：

1. **自动编号丢失**：Word 列表自动编号（`w:numPr`）不在 `w:t` 里，抽取后行首编号消失，引擎只能给占位复核。建议导入提示里明确「自动编号的条款需人工补编号或改用手动编号」，与现有「复杂排版需人工检查」提示并列。
2. **表格／文本框／页眉页脚**：B 注释已声明可能丢失或顺序变化；引擎侧对缺主题一律 `needs_review` 不断言缺失，两边口径一致，无需改引擎。
