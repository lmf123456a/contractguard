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
- 侧栏的「合同样例」列表在 `src/App.tsx`（A 所属），新增分组会自动出现在侧栏，无需 B 处理。
- 若 B 想保留"劳动合同样例单独一档"的视觉处理，`sampleGroupContractType` 可直接用于渲染分节标题。

## 4. 验收证据

```bash
npm run test    # 231 项通过（新增 12 项劳动样例断言）
npm run build   # 通过；bundle 307.95 kB（两份样例正文内联，比上一版 +4 kB）
npm run lint    # 0 警告 0 错误
```

样例 txt 以 **LF** 入库（仓库 `core.autocrlf=input`），构建产物为 `index-BLb5wh0A.js`；若本地编辑器把新建的 txt 转成 CRLF，产物哈希会变（曾测得 `index-BXKxT2BN.js` / 308.06 kB），结论不受影响，但按仓库现状以 LF 为准。

- 契约不变式测试覆盖**全部 6 份样例**：每条 `Finding.quote === rawText.slice(start, end)`；无可靠位置时 `start/end/quote` 必须同时为空；每个 `Clause.text === rawText.slice(start, end)`。
- 通道隔离测试：`samplesForContractType('employment')` 只返回 E/F，且劳动样例文本里不含「付款期限」；`runReview` 结果 `rulePackId` 必须是 `pack-employment-v1`、规则编号必须全部以 `R-EMP-` 开头。
- 跨目录改动说明：`tests/engine/parser.test.ts` 的 `expectedNumbered` 是按样例 ID 登记的查找表，新增样例不补表会让 C 的解析测试拿到 `undefined`。本次只在表里加了两行（7 / 5），**未改动任何解析逻辑或断言**，请 C 复核这两个数字。

## 5. 尚未对接 / 待办

- C 对上表三项口径的确认（尤其第 1 条边界语义）。
- B 完成 §3 的一行接入后，劳动合同工作台才会显示 E/F 两个样例按钮；在那之前，线上页面仍显示"样例将在审查引擎交付并验收后提供"。
- B 接入合入后需要**重新发布站点**：本次 `npm run build` 产物名已从 `index-ByV4SieP.js` 变为 `index-BLb5wh0A.js`，线上仍是无劳动样例的版本。
