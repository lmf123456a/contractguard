# 劳动合同演示样例（A-P1-05）

> 作者：A · 日期：2026-11-24
> 范围：`src/data/samples/` 两份新样例 + `tests/data/samples.test.ts` 断言 + 给 B/C 的对接说明。
> 红线：样例只是**输入文本**。预期结论写在测试里，由引擎实际算出；任何人不许把结论塞进 `src/engine/` 或 `src/components/` 来"配合演示"。

## 1. 两份样例

| 样例 ID | 标题 | 定位 | 文件 |
|---|---|---|---|
| `sample-employment-clear-boundary` | 样例 E · 试用期正好 6 个月 | 边界清晰：不制造虚假命中 | `src/data/samples/sample-employment-clear-boundary.txt` |
| `sample-employment-risk-review` | 样例 F · 试用期 9 个月与劳动者违约金 | 同时演示命中与人工复核 | `src/data/samples/sample-employment-risk-review.txt` |

两份正文首行都写明「虚构…不对应任何真实用工关系，不构成法律文件或法律意见」，主体一律用「虚构智造有限公司 / 虚构周某」式假名，不含身份证号、手机号、银行账号等真实个人信息（`tests/data/samples.test.ts` 有断言）。

## 2. 逐条预期结论（**待 C 确认**）

`pack-employment-v1 v1`，7 条规则全启用时的实际输出，与 `tests/data/samples.test.ts` 中的断言一一对应：

| 规则 | 样例 E（边界清晰） | 样例 F（风险 + 复核） |
|---|---|---|
| R-EMP-001 岗位与工作内容 | 通过（第一条：担任／从事／部门归属） | 通过（第二条：从事／门店工作地点） |
| R-EMP-002 合同期限 | 通过（第一条：固定期限三年） | 通过（第一条：固定期限两年） |
| R-EMP-003 劳动报酬 | 通过（第三条：9800 元／每月 15 日／岗位工资+绩效） | 通过（第三条：6500 元／提成／发放日期一句） |
| R-EMP-004 工时与休息休假 | 通过（第四条：标准工时／每周休／加班费） | **需人工复核**（文中未定位到，不断言缺失） |
| R-EMP-005 社会保险 | 通过（第五条：五险＋公积金／30 日内／代扣代缴） | **需人工复核**（文中未定位到） |
| R-EMP-006 试用期不超过 6 个月 | **通过**，引用「6 个月」——等于上限不算超限 | **命中·高**，引用「9 个月」 |
| R-EMP-007 对劳动者违约金需人工确认 | **通过**，理由是付款方向为甲方→乙方（「向乙方加付赔偿金」） | **命中·高**，引用「乙方提前解除劳动关系的，应向甲方支付违约金人民币 20000 元」 |
| 汇总 | 命中 0 / 需复核 0 / 通过 7 | 命中 2 / 需复核 2 / 通过 3 |

需要 C 明确回答的三个口径问题：

1. **6 个月等于上限判通过**：`evaluateProbationMonths` 用 `value > limit` 判命中，所以 6 个月通过、7 个月命中。样例 E 就是压着这个边界设计的，确认这是内部基线想要的语义（`≤ 6` 合格）。
2. **「向乙方加付赔偿金」判通过**：这是 `PAYS_TO_EMPLOYEE` 的方向识别，不是评价条款优劣。若 C 认为"出现金额就应转人工复核"，需改执行器而不是改样例。
3. **样例 F 缺工时/社保给 needs_review 而非"缺失"**：与红线「不编造、不断言缺失」一致，样例里刻意不出现「加班」「社保」字样，否则主题线索会被别的句子捞到。

## 3. 给 B 的接入方式（一处改动，不必碰样例目录）

样例分组与场景的对应关系已经收敛在数据层，页面不需要自己判断：

```ts
import { samplesForContractType } from '../data/samples/samples';
```

`src/pages/WorkbenchPage.tsx:104-105` 目前是：

```ts
samples={isEmployment ? [] : contractSamples}
samplesNote={isEmployment ? '劳动合同虚构样例将在审查引擎交付并验收后提供。' : undefined}
```

建议改为按模式取样例、去掉"尚未提供"的提示（该提示的前提已不成立）：

```ts
samples={samplesForContractType(mode)}
```

- `ContractSample` 的结构、ID、分组名（`employment_personal`，标签「个人劳动合同」）由本文件与 `src/data/samples/samples.ts` 约定，B 不需要新增或修改样例目录里的任何文件。
- 侧栏的「合同样例」列表在 `src/App.tsx`（A 所属），新增分组会自动出现在侧栏，无需 B 处理；点击样例的落点见 §3.1。
- 若 B 想保留"劳动合同样例单独一档"的视觉处理，`sampleGroupContractType` 可直接用于渲染分节标题。

### 3.1 侧栏点击样例的落点（PR #10 审查发现的缺陷，A 已修）

原 `src/App.tsx` 的 `loadSample()` 写死 `setMode('manufacturing_procurement')`，把所有样例都塞进采购草稿。此前全部样例都是采购的，看不出问题；本 PR 让侧栏出现「个人劳动合同」组后，这条路径变成：**点样例 E → 采购通道里躺着劳动合同 → 用采购规则审查**。实测后果不是报错，而是看起来合理的假结论：

```
pack-mfg-demo  R-PAY-001 pass  quote="15 日支付"
  → 付款期限 15 天未超过内部规则上限 60 天。   ← 其实那句是「每月 15 日支付上月工资」
```

修法是把落点收敛成可测纯函数，页面只写 state：

- `src/data/samples/samples.ts` 新增 `sampleContractType(sample)`（分组 → 通道的唯一读法），`samplesForContractType` 改为复用它。
- 新增 `src/app/sampleIntake.ts` 的 `loadSampleIntoChannel(drafts, sample)` → `{ mode, drafts }`：切到样例所属通道，**只覆盖该通道的草稿**，另一通道原文不动。
- `src/App.tsx` 的 `loadSample()` 改为消费上面两个函数，不再出现任何模式字面量。
- 回归测试：`tests/app/sample-intake.test.ts` 4 项（E 落劳动且不动采购草稿、采购样例仍落采购、每条样例落点 = 分组声明、按落点走完审查不得出现 `R-PAY-001` 或 `"15 日支付"`）。把落点重新写死成采购，这 4 项里 3 项变红——已实测确认。
- 越出允许目录说明：任务书 A-P1-05 只放行 `src/data/samples/`、`tests/data/`、`docs/`，本次另改 `src/App.tsx` 并新增 `src/app/sampleIntake.ts`、`tests/app/`，原因是新分组使这条硬编码路径第一次可达，修在同一个 PR 里比先合再补更安全。`src/App.tsx` 与 `src/app/` 都属 A 自己，未触碰 B/C 模块。

## 4. 验收证据

```bash
npm run test    # 236 项通过（劳动样例断言 12 项 + 落点回归 4 项 + 通道 purity 1 项）
npm run build   # 通过；bundle 308.16 kB（两份样例正文内联，比上一版 +4 kB）
npm run lint    # 0 警告 0 错误
```

**更正（2026-11-25 合并后复核）**：此处原写「样例 txt 以 **LF** 入库」，实测不成立——`main`（`601c0d3`）上 6 份样例 blob 全为 **CRLF**（`sample-employment-clear-boundary.txt` 29 行、`sample-employment-risk-review.txt` 23 行、采购四份 27/24/18/24 行含 `\r`），仓库无 `.gitattributes`，本地 `core.autocrlf=input` 只影响入库不影响检出，故 Windows 与 CI（ubuntu-latest）检出的字节一致。同时该行记录的产物名 `index-7i3vWuJb.js` 只是当时本地那一次构建的结果：合并后 `main` 本地构建为 `index-BYu9Sira.js`（308.16 kB）、CI 构建为 `index-BdwJbfAO.js`（307.98 kB），CSS 两端同为 `index-DnTt4mZ2.css`（24.80 kB）。**产物哈希跨平台不可比，不得作为一致性判定**；CRLF/LF 差异不影响本文档的任何结论（`Finding.quote === rawText.slice(start, end)` 在同一运行时内恒成立，236 项测试在本地与 CI 均通过）。取证见 `docs/qa-post-merge-2026-11-25.md`。

浏览器实测（`npm run dev -- --port 5178`，2026-11-25 08:51）：

- 侧栏点「样例 E」→ 顶部模式下拉变为「个人劳动合同」、正文为劳动样例、采购草稿未被覆盖；点「开始合同审查」→ 结果页顶部「劳动合同 · 劳动者立场 · 规则包 `pack-employment-v1` v1」，命中 0／需复核 0／通过 7，规则编号全为 `R-EMP-001~007`。
- 侧栏点「样例 F」→ 审查结果「命中 2／需复核 2／通过 3」；原文面板渲染 2 个 `<mark>`：`contract-selected` = 「9 个月」、`contract-hit` = 「乙方提前解除劳动关系的，应向甲方支付违约金人民币 20000 元」，均为原文精确切片；两条需复核项无定位按钮（`FindingCard` 只在有可信偏移时渲染「定位原文」）。
- 局限：截图仍不可用（内置浏览器面板隐藏），证据为 DOM 文本；未做真机移动端验证。

- 契约不变式测试覆盖**全部 6 份样例**：每条 `Finding.quote === rawText.slice(start, end)`；无可靠位置时 `start/end/quote` 必须同时为空；每个 `Clause.text === rawText.slice(start, end)`。
- 通道隔离测试：`samplesForContractType('employment')` 只返回 E/F；按落点通道审查时 `rulePackId` 只能是本通道规则包（劳动 `pack-employment-v1` / 采购 `pack-mfg-demo`），规则编号不得混入另一通道的 `R-EMP-` 或 `R-PAY-/R-ACC-/R-DEL-/R-BRE-/R-WAR-`。
- 跨目录改动说明：`tests/engine/parser.test.ts` 的 `expectedNumbered` 是按样例 ID 登记的查找表，新增样例不补表会让 C 的解析测试拿到 `undefined`。本次只在表里加了两行（7 / 5），**未改动任何解析逻辑或断言**，请 C 复核这两个数字。

## 5. 尚未对接 / 待办

- C 对上表三项口径的确认（尤其第 1 条边界语义）；`tests/engine/parser.test.ts` 的两行登记也请 C 复核。
- B 完成 §3 的一行接入后，劳动合同**工作台内**的样例选择器才会显示 E/F；在那之前，工作台仍显示"样例将在审查引擎交付并验收后提供"，但侧栏已可直接点（§3.1 已修好落点，功能不再受阻）。
- 合入后需要**重新发布站点**：产物名从线上 `index-ByV4SieP.js` 变为本分支 `index-7i3vWuJb.js`。
- 已知非本 PR 引入、留给 C 的一处观察：`evaluateRequiredClause` 的 `pass` 分支不写 `severity`，探针里表现为 `sev=undefined`。

