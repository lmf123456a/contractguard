# ContractGuard 智审平台 · 比赛版 V0.4（功能已冻结）

面向合同的**风险初筛**工具：粘贴合同或导入 DOCX → 切分条款 → 按规则检查 → 定位原文并展示依据 → 修改规则后复查 → 记录真实审查事件并导出。开放**制造业采购合同（采购方立场）**与**劳动合同（劳动者立场）**两个通道。

> 本工具只做规则化初筛，依据是**模拟企业内部规则**（如「付款期限 ≤ 60 天」），不是法律法规，也不构成法律审核结论。无法可靠确认的内容一律返回「需人工复核」。仓库内所有合同样例均为虚构。

## 技术栈

React 19 + TypeScript + Vite 8 + Tailwind CSS 4，测试用 Vitest 5。单仓库、单个可构建的 Web 应用，规则在浏览器端执行，当前版本无后端。

## 快速开始

```bash
npm install
npm run dev      # 本地开发
npm run test     # 单元测试（Vitest，339 项）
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
| `src/audit/` | A | 事件、历史、导出、完整性校验 |
| `docs/` | A | 规范、任务板、提案、演示与测试记录 |

完整任务划分见 [`docs/ContractGuard_V0.1_三人分工与开发技术规范.md`](./docs/ContractGuard_V0.1_三人分工与开发技术规范.md) 与 [`docs/ContractGuard_A_V0.2_双模式架构开发任务书.md`](./docs/ContractGuard_A_V0.2_双模式架构开发任务书.md)。

## 当前状态

**V0.4 已完成最终联合验收并冻结功能**（2026-11-28，基线 `main` = `c127737`，含 PR #1~#30）。验收报告：[`docs/release-v04-final-acceptance.md`](./docs/release-v04-final-acceptance.md)。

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

**功能冻结**：不再新增功能、不改公共类型、不新增依赖、不动 `OPEN_MODES` 语义；后续只允许文档更正、演示材料与经负责人批准的 P0 修复。B 的 `src/App.tsx` 跨目录修改窗口已关闭。

尚未完成（冻结期外）：两次结果差异对比视图、演示材料（A-07）。已知限制与非阻塞 P2 项见验收报告第 10 节与 [`docs/task-board.md`](./docs/task-board.md)「已知限制」。

边界提醒：SHA-256 摘要仅用于导出文件完整性校验，且只覆盖记录内容、不覆盖外层导出时间戳，**不是法律存证**；历史不同步云端，换电脑或无痕模式看不到；「工作日」不换算为自然日，直接转人工复核。

## 协作约定

- 从**最新 main** 拉分支开发（`feature/audit`、`feature/contract-modes` 已合并）；`main` 随时可运行。
- PR 说明必须包含：改了哪些文件、功能演示、测试结果、**是否修改公共类型**。
- 改 `src/types/`、全局依赖或路由方案需先提案；两份在途提案由 B/C 追认，异议走后续 PR。
- 状态流转记录在 [`docs/task-board.md`](./docs/task-board.md)，任务标 `Done` 必须有运行截图或通过的测试。

## 部署

最近一次发布（Qoder Sites，2026-11-26，构建自 main `c14c33d`）：<https://contractguard-demo-qwdvjr3wsd9.qoder.zone>

- 发布记录：actionId `da3662c1-87da-446c-b3c9-3b54b91d8ddb`，发布操作 `01a21600-2680-78e7-ba28-e8fdc7d7c736`，状态 `published: true`、`operation.state: succeeded`、`committed: true`、`readiness: publication_completed`；产物 `dist/assets/index-BYu9Sira.js`（308,169 B，SHA-256 `24aaae76ef533b02ad0d3f5a94f51ad37f3cd918f198e371285fe4431c865c57`）、`dist/assets/index-DnTt4mZ2.css`（24,808 B）。
- 上一版发布（2026-11-24，actionId `904b6257-3e26-44c3-ad07-24c9728bdbb8`，产物 `index-ByV4SieP.js` + `index-BEMvgg2e.css`，构建自 `72e4fd2`，`index.html` SHA-256 `446e961e…4e061a`）已被本次发布替换；线上请求旧产物 `assets/index-ByV4SieP.js` 返回 **404**。此前「`f15fc19` 只增加测试与文档、构建产物完全相同、无需重新发布」的说法已被实测推翻（产物名与大小均变化），本次即按新产物重发。
- 本次发布包含的内容：相对 `72e4fd2` 增加 PR #10（劳动样例 E/F、`samplesForContractType`、样例落点收敛）、PR #11（GitHub Actions CI）、PR #12（A-QA-07 复核记录与文档更正）。**不包含**缺陷 P1-A/P1-B（`src/pages/WorkbenchPage.tsx` 输入区样例列表未按通道过滤，归 B）：线上「劳动合同」模式下输入区仍没有样例、且显示已过期的提示语，样例只能从左侧栏点击，而侧栏是 `hidden md:block`，窄屏不可达。演示时需如实说明。
- 产物哈希**跨平台不可比**：同一提交下 Windows 与 ubuntu-latest 的 JS 产物名与大小不同（差约 180 B），CSS 相同；已排除样例行尾（6 份样例 blob 全为 CRLF、仓库无 `.gitattributes`）与 Tailwind 扫描 Markdown 两种猜测，成因未查明。因此本仓库**不以产物哈希作为跨环境一致性判定**，README 记录的产物名只用于标识「哪一次发布」。
- 访问模式：2026-11-24 起为 **`public`**（`get_site_access` → `mode: public`、`auth_integration_status: not_required`），任何人无需 Qoder 登录即可打开，满足比赛验收 T01「公网可访问」；本次重发后复核仍为 `public`、站点 `lifecycle: active`。
- 匿名验证（可复现，2026-11-26）：`curl https://contractguard-demo-qwdvjr3wsd9.qoder.zone/` → **200**，57,527 B 且引用 `index-BYu9Sira.js` + `index-DnTt4mZ2.css`；`curl .../assets/index-BYu9Sira.js` → **200**，308,169 B，**SHA-256 与本地 `dist` 完全一致**；`curl .../assets/index-DnTt4mZ2.css` → **200**，24,808 B。
- **线上 `index.html` 与本地不同属预期**：本地 485 B（SHA-256 `81d86f53…5ae8471`），线上 57,527 B（SHA-256 `0f5687f0…61132c`）；差异来自托管侧在 HTML 末尾注入的站点水印脚本（`<script>` 由 1 段变 2 段，角标可点击「隐藏水印」、不写持久存储，刷新后重现）。因此一致性判定以 JS/CSS 产物哈希为准，不要拿线上 `index.html` 的哈希与本地比对；演示时页面会出现该水印角标。
- 线上功能实测（2026-11-26）：左侧栏三个分组显示「企业采购合同 4 / 个人采购合同 0 / 个人劳动合同 2」；点击「样例 F · 试用期 9 个月与劳动者违约金」→ 自动切到劳动合同通道，规则包显示 `pack-employment-v1 · v1 · 启用 7/7 项`、审查立场「劳动者立场」；审查后结果为「命中 2 / 需复核 2 / 通过 3」，规则 ID 为 R-EMP-001~R-EMP-007，正文两处高亮为「9 个月」与「乙方提前解除劳动关系的，应向甲方支付违约金人」；页面未加载任何站外资源（fetch / xhr / websocket 请求数 **0**），确认线上仍是无后端纯前端运行。2026-11-24 首发的实测记录（含审计保存、刷新后历史仍在、导出 JSON 校验通过）见 `docs/release-v04-acceptance.md` 与 `docs/qa-post-merge-2026-11-25.md`。
- 复现方式：`git clone` 本仓库 → `npm ci` → `npm run build` → `npm run preview`（或 `npm run dev`）；纯前端静态应用，无后端依赖。**产物哈希不保证与线上或 CI 相同**（见上一条跨平台说明），复现应以 `npm run test` / `build` / `lint` 的退出码与页面行为为准。应用不使用 URL 路由（视图由页面内状态切换），因此 `/rules` 之类的深链接返回 404 属预期，不是缺陷。
- 已知局限：移动端关键路径**未用真机验证**（构建 CSS 含 40rem / 48rem / 80rem 响应式断点可作部分证据）；本轮证据以匿名 `curl` 输出与页面 DOM 文本、localStorage 内容记录，未附截图。
- 静态站点**不得**把任何 LLM API Key 放进前端源码或浏览器可读的环境变量。