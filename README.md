# ContractGuard 智审平台 · 比赛版 V0.5.1

面向合同的**风险初筛**工具：粘贴合同或导入 DOCX → 切分条款 → 按规则检查 → 定位原文并展示依据 → 修改规则后复查 → 记录真实审查事件并导出。开放**制造业采购合同（采购方立场）**与**劳动合同（劳动者立场）**两个通道。

> 本工具只做规则化初筛，依据是**模拟企业内部规则**（如「付款期限 ≤ 60 天」），不是法律法规，也不构成法律审核结论。无法可靠确认的内容一律返回「需人工复核」。仓库内所有合同样例均为虚构。

## 技术栈

React 19 + TypeScript + Vite 8 + Tailwind CSS 4，测试用 Vitest 5。单仓库、单个可构建的 Web 应用，规则在浏览器端执行，当前版本无后端。

## 快速开始

```bash
npm install
npm run dev      # 本地开发
npm run test     # 单元测试（Vitest，main 冻结版 534 项 / 1 skipped，36 文件）
npm run build    # 类型检查 + 生产构建
npm run lint     # oxlint
```

要求 Node.js 20 以上（CI 固定用 Node 24，见 `.github/workflows/ci.yml`；`package.json` 暂未声明 `engines`，本地版本与 CI 不一致时以 CI 为准）。首次拉取后请务必先跑通 `npm run test` 和 `npm run build`。

## 审查模式与统一入口

页面只调用 `src/app/reviewFlow.ts` 的 `runReview`，不自行拼装流程：

```ts
const { result, events, rulePack } = runReview({
  rawText,
  contractType: 'manufacturing_procurement', // 新 UI 必须显式传入
  partySide: 'buyer',
  rulePack, // 可选，缺省加载采购默认规则包
});
// 保存历史必须用 outcome.rulePack（审查时锁定的快照），不要用界面当前编辑中的规则包
saveReviewRecord(result, rulePack, events);
```

| 场景 | 立场 | 状态 |
|---|---|---|
| 制造业采购合同 | `buyer` 采购方 | ✅ 开放 |
| 制造业采购合同 | `supplier` 供应商 | ❌ 拒绝：无专属规则包，改规则包标签不能绕过 |
| 劳动合同 | `employee` 劳动者 | ✅ 开放（2026-11-23 集成 PR 开启，规则包 `pack-employment-v1`） |
| 劳动合同 | `buyer` / `supplier` | ❌ 拒绝：立场不适用 |

规则包必须声明 `contractType` 与 `partySide`，运行时校验不通过即阻止审查。类型扩展提案见 [`docs/types-proposal-contract-modes.md`](./docs/types-proposal-contract-modes.md)。

## 目录归属

| 目录 | 主责 | 说明 |
|---|---|---|
| `src/types/contract.ts` | 三人共管 | 接口契约，改动须先提案并走 PR |
| `src/engine/` | C | 条款切分、规则执行，纯函数不碰 DOM |
| `src/data/rules/` | C | 规则包与校验、模式路由；B 从界面编辑其副本 |
| `src/data/samples/` | A | 虚构样例合同与预期结论测试 |
| `src/pages/`、`src/components/` | B | 四个页面的正式实现 |
| `src/app/reviewFlow.ts` | A | 统一审查入口 `runReview` |
| `src/legal/`、`data/legal/` | B | 法条查询模块与运行时知识库（合并数据由 A 的 `scripts/merge-legal-kb.mjs` 生成） |
| `src/app/legalBasis.ts`、`src/app/legalKb.ts` | A | 条文线索核验接缝与知识库注入点 |
| `legal-kb/` | C | 官方快照存证源与确定性导入/校验脚本（合并时只读） |
| `src/audit/` | A | 事件、历史、导出、完整性校验 |
| `docs/` | A | 规范、任务板、提案、演示与测试记录 |

完整任务划分见 [`docs/ContractGuard_V0.1_三人分工与开发技术规范.md`](./docs/ContractGuard_V0.1_三人分工与开发技术规范.md) 与 [`docs/ContractGuard_A_V0.2_双模式架构开发任务书.md`](./docs/ContractGuard_A_V0.2_双模式架构开发任务书.md)。

## 法律知识库与依据核验

> 下表数字为 `main` 冻结版（`b2c60cf`，含 PR #35、#36、#38）状态：13 部 / 752 条，线上产物与本地逐字节一致（核验记录见 [`docs/final-integration-report.md`](./docs/final-integration-report.md) §14 与 [`docs/release-v051-acceptance.md`](./docs/release-v051-acceptance.md) §4）。

审查结论卡的法律依据来自仓库内**已存证的结构化法条库**，不经网络、不含 AI 生成内容：

| 项 | 数据 |
|---|---|
| 运行时库 | `data/legal/`：**13 部法源 / 752 条条文**（B 的 97 条基线 + C 互补条文 655 条，重复 85 条已去重） |
| 存证源 | `legal-kb/`：18 份官方 HTML 快照（`*.gov.cn` / flk）逐份 sha256 固化，结构化导入 740 条 |
| 风险映射 | `data/legal/risk-mapping.json`：19 类风险 → 82 个条文引用（本次合并未改动） |
| 引用核验 | 引擎线索经 `src/app/legalBasis.ts` 逐条核对，只分 `verified` / `stale` / `unresolved` 三档 |
| 界面口径 | 已核验才给「官方来源」外链（含效力状态与现行文本施行日）；未核验/已失效一律标「未能在法律知识库中核验」，**不拼 URL** |
| 覆盖率 | 源码声明线索 38 条：接入前可核验 23（60.5%）→ 接入后 32（84.2%）；引擎实发线索 40 条：23 → 33。明细见 [`docs/legal-coverage.md`](./docs/legal-coverage.md) |
| 已知缺口 | 《安全生产法》《民事诉讼法》〈仲裁法〉解释 3 部法源未收录；《仲裁法》《民法典》总则编部分条号未导入 |

```bash
npm run merge:legal     # 从 legal-kb/ 存证源确定性重建 data/legal/（同输入必同字节）
npm run verify:legal    # 数据 schema 核验 + 与「B 基线 + C 库」合并结果逐字节比对
node legal-kb/scripts/validate-legal-kb.mjs   # 快照哈希与导入确定性校验
```

合并规则、版本/效力冲突处理与限制见 [`docs/legal-kb-merge.md`](./docs/legal-kb-merge.md)。
法条引用**只证明条文存在与效力状态**，是否适用于该合同仍需人工判断，不构成违法认定。

## 当前状态

**V0.5.1 为最终冻结版**（2026-11-29，`main` = `b2c60cf`，标签 `v0.5.1-competition-freeze`）。负责人批准 PR #38 的试用期热修后合入 `main` 并重新发布至原站点，线上 JS/CSS 与本地 `dist` 逐字节一致；此版本起不再新增功能、不再做非阻塞性缺陷修复。验收与线上取证记录：[`docs/release-v051-acceptance.md`](./docs/release-v051-acceptance.md)。

V0.5.1 相对 V0.5 只改《劳动合同法》第19条试用期判定（PR #38，`src/engine/evaluators/statuteCeiling.ts` + `employment.ts`）：

- **禁止档口径修正**：不得约定试用期的期限由「不满二个月」改为**不满三个月**，并与「合同期限未识别」分成两态（前者命中、后者转人工），消除 `期限 2 个月 + 试用期 1 个月` 的错误通过。
- **期限类型识别加排除**：勾选模板只认已勾选项，「不属于／未选择」等否定表述不采信；固定期限与任务期限同时勾选时判为歧义转人工。
- **试用期长度加排除**：「不设试用期／无需约定试用期」判本项不适用而非缺数据；培训期、服务期、考核期等其他期限的数字不再被当作试用期长度。
- **起止日期按日数定档**：含首尾日历差（3 年＝36 个月、满一年跳档），日号缺失且跨档时转人工不给通过；同时不再把「自 2026 年 3 月…」误读成 26 年。
- 回归与独立验收指标逐项未变（72 条：召回 1 / 精确 0.976 / 定位 1；加严口径 8 份：26/31 检出、recall 0.839 / precision 0.875 / 定位率 0.962、违禁断言 0）。

**V0.5 曾于 2026-11-29 冻结并上线**，后因《劳动合同法》第十九条试用期缺陷热修复为 **V0.5.1**（见上，V0.5.1 才是最终冻结版）。负责人批准最终交付后，PR #34 以 `docs/pr-34-final-description.md` 的口径合入 `main`（合并提交 `1161bad`，验收基线 `f8d86d0`，CI 全绿），构建产物发布至原站点 <https://contractguard-demo-qwdvjr3wsd9.qoder.zone>，线上 JS/CSS 与本地 SHA-256 逐字节一致（该产物 `index-BmZkDCnd.js` 已被 V0.5.1 替换，请求返回 404）。最终验收报告：[`docs/b-v05-final-delivery-acceptance.md`](./docs/b-v05-final-delivery-acceptance.md)；独立验收与缺陷清单：[`docs/b-v05-independent-acceptance.md`](./docs/b-v05-independent-acceptance.md)；发布与线上取证记录：[`docs/final-integration-report.md`](./docs/final-integration-report.md) §14。

V0.5 新增（相对 V0.4）：

- **三层审查引擎**：确定性逻辑层（金额大小写/分项合计/价税/比例勾稽、日期先后与相对-绝对口径）、规则模式层（32 类实质风险模式 + 18+18 条规则包 v2）、跨条款层（义务↔救济、含税口径、或裁或审、开放表述）。
- **法律知识库 13 部 / 752 条**（97 基线 + 655 互补，去重 85）：18 份官方快照 sha256 存证，结论卡依据行 verified/stale/unresolved 三档，见下节。
- **独立验收口径**：8 份全新虚构合同加严标注，recall 0.839 / precision 0.875 / 定位率 0.962 / 违禁断言 0；既有 72 条回归的宽松面已披露（`docs/b-v05-independent-acceptance.md` §2）。
- **AI 增强保持关闭**：`AI_ENHANCEMENT_OPEN=false` 编译期常量，入口置灰「暂未开放」，合同正文无任何外发路径。
- 质量门禁（V0.5 冻结时 `f2f7020` 实测）：`npm run test` **512 项通过 / 1 跳过（36 文件）**；lint 108 文件 0/0；`npm run build` 通过；`npm run verify:legal` 含 merge:check 字节级漂移检测。（V0.5.1 起为 **534 项 / 1 跳过**，见上。）

以下为 V0.4 冻结时的历史记录（`main` = `c127737`，含 PR #1~#30；验收报告 [`docs/release-v04-final-acceptance.md`](./docs/release-v04-final-acceptance.md)）。

已合入 main 的能力：

- 采购闭环：`runReview()` → 条款切分 → 付款期限规则 + 4 项必备条款检查 → `ReviewResult` + 真实审计事件；结果定位原文、改阈值存新版本重跑。
- 劳动合同闭环（2026-11-23 集成 PR 开启）：劳动者视角规则包 `pack-employment-v1`（试用期上限、违约金、5 项必备条款）；采购规则与劳动规则在运行时互相隔离，混包直接拒绝。
- 审计：历史存本机 localStorage（键 `contractguard.audit.v1`，上限 50 条，条款正文脱敏）+ 规则包锁定快照 + 真实阶段事件；JSON 导出带 SHA-256 摘要（覆盖记录本身，不含导出时间戳），可校验篡改。旧版历史记录标「旧版本数据」，不丢失、不误归类。
- 模式路由：不支持的场景/立场组合在引擎执行前明确拒绝；事件 ID 为 UUID，跨会话不重复。
- B 的四个正式页面（工作台/结果/规则中心/审计历史）已替换临时页。
- 零规则守卫（2026-11-24 PR #4）：规则包启用数为 0 时 `runReview` 抛错阻断，不发审查、不保存空历史、界面不会显示「全部通过」，直接调用 API 同样被拦。
- 审计兼容回归（2026-11-24 PR #7）：导出/校验接口固定为复数 `records`，摘要覆盖整条记录但不含外层导出时间戳；跨模式混合历史、旧版本历史与 50 条上限均有测试。
- 测试 **339 项**（24 个文件）、构建、lint 全部通过（2026-11-28 在 `main` `c127737` 实测；CI run 46091670097 同样全绿）。构建产物 `index-CaZc5Xeu.js` 316,473 B + `index-BFcQahi7.css` 25,070 B。
- CI（2026-11-25 PR #11）：`.github/workflows/ci.yml` 对 `main` 的 push 与 PR 自动跑 `npm ci` + `npm run test` / `build` / `lint`（Node 24，`permissions: contents: read`），任一步失败即在 PR Checks 显示红叉与被命名的失败步骤。
- DOCX 导入（PR #24 / #30）：浏览器本地手解 ZIP + `DecompressionStream`，只读 `word/document.xml`，零新依赖；5 MB 文件上限 + 20 MB 解压后上限（含声明值造假的流式熔断）；异常只提示、不污染草稿。
- 引擎收口（PR #14~#23）：付款日期点误判、违约金限定句范围、试用期边界、场景守卫、零规则守卫、软换行切断限定词等 8 项修复 + 43 条劳动反例基线；`pass` 统一不带 `severity`。
- 工作台样例按通道过滤（PR #26）、输入层次重排（PR #25，DOCX → 粘贴 → 折叠的虚构样例）、审计「全通过」筛选修正（PR #27）、顶栏「查看上次审查结果」入口（PR #29）。

**功能冻结**：不再新增功能、不改公共类型、不新增依赖、不动 `OPEN_MODES` 语义；后续只允许文档更正、演示材料与经负责人批准的 P0 修复。B 的 `src/App.tsx` 跨目录修改窗口已关闭。（V0.5 即按此机制推进：三层引擎与知识库合并为负责人批准的 P0 交付，PR #31~#36，无新增依赖。）

尚未完成（冻结期外）：两次结果差异对比视图、演示材料（A-07）。已知限制与非阻塞 P2 项见验收报告第 10 节与 [`docs/task-board.md`](./docs/task-board.md)「已知限制」。

边界提醒：SHA-256 摘要仅用于导出文件完整性校验，且只覆盖记录内容、不覆盖外层导出时间戳，**不是法律存证**；历史不同步云端，换电脑或无痕模式看不到；「工作日」不换算为自然日，直接转人工复核。

## 协作约定

- 从**最新 main** 拉分支开发（`feature/audit`、`feature/contract-modes` 已合并）；`main` 随时可运行。
- PR 说明必须包含：改了哪些文件、功能演示、测试结果、**是否修改公共类型**。
- 改 `src/types/`、全局依赖或路由方案需先提案；两份在途提案由 B/C 追认，异议走后续 PR。
- 状态流转记录在 [`docs/task-board.md`](./docs/task-board.md)，任务标 `Done` 必须有运行截图或通过的测试。

## 部署

最近一次发布（Qoder Sites，2026-11-29，构建自 main `b2c60cf`，即 **V0.5.1 试用期热修复版 · 正式冻结**）：<https://contractguard-demo-qwdvjr3wsd9.qoder.zone>

- 发布记录：沿用**原站点**（`projectId 01a1fcb4-0775-71be-ae26-d830dc41f3be`、`siteId 01a1fcb4-0778-7766-b96a-2d1ad20c336c`，未新建、未改访问策略，仍为 `public`）；actionId `d49e38b0-5753-4225-a7f8-d0f40859e17a`，校验操作 `01a227b6-8f70-7c34-bf95-ac64d3691438`，发布操作 `01a227b6-c47f-7c34-b86b-e1bdab454a8f`，状态 `published: true`、`operation.state: succeeded`、`committed: true`、`readiness: publication_completed`、`blockers: []`；产物 `dist/assets/index-DjOD4XFh.js`（**1,113,837 B**，SHA-256 `d79e3273de7ec602348bbfbf42dd51cd3f7fb144400044961e0a525e877d11ea`）、`dist/assets/index-DXm5NXxd.css`（**28,045 B**，SHA-256 `08fc29284e50f7c0842c90879e511d70d4680aefc8ad26bd618e9619b1c9cfec`，与 V0.5 逐字节相同）。
- **线上与本地一致性实测（2026-11-29）**：`curl` 首页 **200**（57,527 B，引用上述 JS + CSS）；线上 JS 与 CSS 下载后字节数和 SHA-256 **与本地 `dist` 逐字节相同**；上一版产物 `assets/index-BmZkDCnd.js` 请求返回 **404**（已被替换）。
- **双通道线上实测（2026-11-29，浏览器）**：粘贴通道 3 份自造合同分别打中收口一（勾选「以完成一定工作任务为期限」+ 试用期 2 个月 → 命中「依法不得约定试用期」；「本合同不属于以完成一定工作任务为期限」→ 不触发禁止档）、收口二（「不设试用期」→ 通过并原样引用、「培训期 3 个月」不被当作试用期长度）、收口三（「3 年（2026-03-01 至 2029-02-28）」→ 36 个月整、上限 6 个月判通过；未写日号跨档 → 需人工核对）；DOCX 导入通道 335 字合同与同文粘贴结论一致（命中 0 / 需复核 12 / 通过 6）；内置样例 E 边界结论未变。两轮审查按 xhr/fetch/websocket/eventsource 过滤网络请求为 **0 条**，AI 开关仍 `disabled` + 「暂未开放」，页面提示「AI 增强未启用 · 正文未离开本机」；结果页无「已构成违法／认定违法」类定性表述。取证细节见 [`docs/release-v051-acceptance.md`](./docs/release-v051-acceptance.md)。

上一版发布（Qoder Sites，2026-11-29，构建自 main `1161bad`，V0.5 冻结版）：<https://contractguard-demo-qwdvjr3wsd9.qoder.zone>

- 发布记录：沿用**原站点**（`projectId 01a1fcb4-0775-71be-ae26-d830dc41f3be`、`siteId 01a1fcb4-0778-7766-b96a-2d1ad20c336c`，未新建、未改访问策略）；actionId `5d595372-1037-4d86-9894-6d65c9c4164d`，校验操作 `01a22789-cd9a-7683-95a2-4a51f3160fea`，发布操作 `01a2278b-45ab-7f3b-ac39-283e88432e3a`，状态 `published: true`、`operation.state: succeeded`、`committed: true`、`blockers: []`；产物 `dist/assets/index-BmZkDCnd.js`（**1,107,869 B**，SHA-256 `54ab5f5a6c09a1cca9da40880bef2d03b7ca9adcf918484aa55b45cf2028a914`）、`dist/assets/index-DXm5NXxd.css`（**28,045 B**，SHA-256 `08fc29284e50f7c0842c90879e511d70d4680aefc8ad26bd618e9619b1c9cfec`）。其 JS 产物已于 V0.5.1 发布后被替换，请求返回 **404**。
- **线上与本地一致性实测（2026-11-29）**：`curl` 首页 **200**（57,527 B，引用上述 JS + CSS）；两份产物下载后字节数与 SHA-256 **与本地 `dist` 逐字节相同**。线上产物内含 752 条知识库（`verifiedAt: 2026-11-28` 命中 752 次、`origin: c-kb` 655 次），并抽样命中 C 侧独有记录 `mfd:六百零五`、`cgi:五十三` 与 `jd1:三十二` 的部分失效标注。
- 线上功能实测（2026-11-29，浏览器）：采购通道样例 A → 「检查结果（20 项）」（命中 2 / 需复核 9 / 通过 9）；切「个人劳动合同」后立场为「劳动者立场 · 可用」，样例 F → 「检查结果（18 项）」，试用期超限与劳动者违约金均命中；法律依据卡渲染「中华人民共和国劳动合同法第十九条（现行有效，施行 2013-07-01）」+ flk.npc.gov.cn 外链（另有一处第三十条同型）。AI 开关 `disabled` + 「暂未开放」；两轮审查后按 xhr/fetch/websocket/eventsource 过滤网络请求为 **0 条**，仅 2 条同源静态资源，确认无合同正文外发。取证详情与差异登记见 [`docs/final-integration-report.md`](./docs/final-integration-report.md) §14.3。

上一版发布（2026-11-28，构建自 main `c127737`，V0.4 冻结版）：

- 发布记录：actionId `1c453208-da60-4f40-aa26-b048802923b6`，发布操作 `01a21fc9-9623-77cf-b503-f5e4736cd287`，状态 `published: true`、`operation.state: succeeded`、`committed: true`、`readiness: publication_completed`；产物 `dist/assets/index-CaZc5Xeu.js`（**316,473 B**，SHA-256 `e746a9f59f89c8b2e90c4195def1a6651717b942a76da39b9a3784faf29409eb`）、`dist/assets/index-BFcQahi7.css`（**25,070 B**，SHA-256 `af985931d9de7c2535da2249375c3b48850b060bbbf0e62436278abe6c7a740f`）。
- **线上与本地一致性实测（2026-11-28）**：`curl` 首页 **200**（57,527 B，引用上述 JS + CSS）；`curl .../assets/index-CaZc5Xeu.js` → **200**，316,473 B，SHA-256 **与本地 `dist` 逐字节一致**；`curl .../assets/index-BFcQahi7.css` → **200**，25,070 B，SHA-256 同样一致；上一版产物 `assets/index-BNKLrr6E.js` → **404**（已被替换）。
- 该版发布内容 = PR #1~#30 全部，相对上一版线上（`4fdb6a4`）新增 **PR #29 顶栏「查看上次审查结果」入口**与 **PR #30 DOCX 20 MB 解压上限**。DOCX 导入、样例通道过滤、审计「全通过」筛选修正均已在线上。其产物 `index-CaZc5Xeu.js` 已于 2026-11-29 被 V0.5 构建替换，请求返回 **404**。
- 线上功能实测（2026-11-28）：工作台有「选择 DOCX 文件」（`accept=".docx,…"`）与默认折叠的「体验虚构样例」；采购通道样例 chips 仅 A~D、切到个人劳动合同后仅 E/F，规则包显示 `pack-employment-v1 · v1 · 启用 7/7 项`；样例 F 审查得「命中 2 / 需复核 2 / 通过 3」，两处高亮真实偏移 **264 / 405** 且 `rawText.slice(start,end)` 与高亮文本一致；点「工作台」后顶栏出现「查看上次审查结果」，点击回到同一份结果（仍 2 处高亮）；审计历史页筛选与导出校验区正常；`performance` 资源条目仅 2 条（JS + CSS），**站外请求 0**，确认仍是无后端纯前端运行。
- 历史发布：2026-11-27 晚 actionId `80db4cf4-1d6c-4640-94d2-868adbd9f502`（构建自 `4fdb6a4`，产物 `index-BNKLrr6E.js` 315,624 B + `index-C6uEaWZM.css` 24,993 B）；2026-11-26 actionId `da3662c1-87da-446c-b3c9-3b54b91d8ddb`（`c14c33d`，`index-BYu9Sira.js`）；2026-11-24 首发 actionId `904b6257-3e26-44c3-ad07-24c9728bdbb8`（`72e4fd2`，`index-ByV4SieP.js`）。均已被后续发布替换，旧产物请求返回 404。
- 产物哈希**跨平台不可比**：同一提交下 Windows 与 ubuntu-latest 的 JS 产物名与大小不同（差约 180 B），CSS 相同；已排除样例行尾（6 份样例 blob 全为 CRLF、仓库无 `.gitattributes`）与 Tailwind 扫描 Markdown 两种猜测，成因未查明。因此「线上 == 本地」的判定只在**同一台构建机**内成立（本轮即如此），不与 CI 产物比对。
- 访问模式：2026-11-24 起为 **`public`**（`auth_integration_status: not_required`），任何人无需 Qoder 登录即可打开，满足比赛验收 T01「公网可访问」；本次重发后复核仍为 `public`、站点 `lifecycle: active`。
- **线上 `index.html` 与本地不同属预期**：本地 485 B（SHA-256 `b2c5bf46…4d7c2c`），线上 57,527 B；差异来自托管侧在 HTML 末尾注入的站点水印脚本（角标可点击隐藏、不写持久存储，刷新后重现）。一致性判定以 JS/CSS 产物哈希为准，不要拿线上 `index.html` 的哈希与本地比对。
- 复现方式：`git clone` 本仓库 → `npm ci` → `npm run build` → `npm run preview`（或 `npm run dev`）；纯前端静态应用，无后端依赖。复现应以 `npm run test` / `build` / `lint` 的退出码与页面行为为准。应用不使用 URL 路由（视图由页面内状态切换），因此 `/rules` 之类的深链接返回 404 属预期，不是缺陷。
- 已知局限：移动端**未用真机验证**（本轮以 390×844 同源 iframe 实测无横向溢出、关键路径可达，见验收报告第 9 节）；证据为匿名 `curl` 输出 + 页面 DOM 文本 + Range 量测 + localStorage 内容，未附截图。
- 静态站点**不得**把任何 LLM API Key 放进前端源码或浏览器可读的环境变量。