# ContractGuard 智审平台 · 比赛版 V0.2

面向合同的**风险初筛**工具：粘贴合同 → 切分条款 → 按规则检查 → 定位原文并展示依据 → 修改规则后复查 → 记录真实审查事件并导出。开放**制造业采购合同（采购方立场）**与**劳动合同（劳动者立场）**两个通道。

> 本工具只做规则化初筛，依据是**模拟企业内部规则**（如「付款期限 ≤ 60 天」），不是法律法规，也不构成法律审核结论。无法可靠确认的内容一律返回「需人工复核」。仓库内所有合同样例均为虚构。

## 技术栈

React 19 + TypeScript + Vite 8 + Tailwind CSS 4，测试用 Vitest 5。单仓库、单个可构建的 Web 应用，规则在浏览器端执行，当前版本无后端。

## 快速开始

```bash
npm install
npm run dev      # 本地开发
npm run test     # 单元测试（Vitest，236 项）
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

已合入 main（PR #1 审计模块、PR #2 双模式架构、PR #3 B 前端正式页面、C 引擎加固 `feature/engine-v02` 含劳动合同规则包、PR #4 零规则守卫、PR #5 V0.4 验收记录、PR #7 审计兼容回归测试、PR #8 / #9 文档与发布记录、PR #10 劳动合同演示样例与样例落点通道、PR #11 GitHub Actions 质量检查）：

- 采购闭环：`runReview()` → 条款切分 → 付款期限规则 + 4 项必备条款检查 → `ReviewResult` + 真实审计事件；结果定位原文、改阈值存新版本重跑。
- 劳动合同闭环（2026-11-23 集成 PR 开启）：劳动者视角规则包 `pack-employment-v1`（试用期上限、违约金、5 项必备条款）；采购规则与劳动规则在运行时互相隔离，混包直接拒绝。
- 审计：历史存本机 localStorage（键 `contractguard.audit.v1`，上限 50 条，条款正文脱敏）+ 规则包锁定快照 + 真实阶段事件；JSON 导出带 SHA-256 摘要（覆盖记录本身，不含导出时间戳），可校验篡改。旧版历史记录标「旧版本数据」，不丢失、不误归类。
- 模式路由：不支持的场景/立场组合在引擎执行前明确拒绝；事件 ID 为 UUID，跨会话不重复。
- B 的四个正式页面（工作台/结果/规则中心/审计历史）已替换临时页。
- 零规则守卫（2026-11-24 PR #4）：规则包启用数为 0 时 `runReview` 抛错阻断，不发审查、不保存空历史、界面不会显示「全部通过」，直接调用 API 同样被拦。
- 审计兼容回归（2026-11-24 PR #7）：导出/校验接口固定为复数 `records`，摘要覆盖整条记录但不含外层导出时间戳；跨模式混合历史、旧版本历史与 50 条上限均有测试。
- 测试 236 项、构建、lint 全部通过（2026-11-25 合并 PR #10 后在 `main` `601c0d3` 复测；CI run 45640273818 同样 236 项通过）。
- CI（2026-11-25 PR #11）：`.github/workflows/ci.yml` 对 `main` 的 push 与 PR 自动跑 `npm ci` + `npm run test` / `build` / `lint`（Node 24，`permissions: contents: read`），任一步失败即在 PR Checks 显示红叉与被命名的失败步骤。三次运行全绿（45637718277 / 45639487494 / 45640273818）。

尚未完成：两次结果差异对比视图、演示材料（A-07）、工作台样例列表按通道过滤（B，`src/pages/WorkbenchPage.tsx:104-105`，见缺陷 P1-A/P1-B）、站点按最新 main 重新发布（P1-C）。站点已公开可匿名访问，白名单不再是阻塞项。完整缺陷清单（P0/P1/P2）见 [`docs/qa-post-merge-2026-11-25.md`](./docs/qa-post-merge-2026-11-25.md)。

边界提醒：SHA-256 摘要仅用于导出文件完整性校验，且只覆盖记录内容、不覆盖外层导出时间戳，**不是法律存证**；历史不同步云端，换电脑或无痕模式看不到；「工作日」不换算为自然日，直接转人工复核。

## 协作约定

- 从**最新 main** 拉分支开发（`feature/audit`、`feature/contract-modes` 已合并）；`main` 随时可运行。
- PR 说明必须包含：改了哪些文件、功能演示、测试结果、**是否修改公共类型**。
- 改 `src/types/`、全局依赖或路由方案需先提案；两份在途提案由 B/C 追认，异议走后续 PR。
- 状态流转记录在 [`docs/task-board.md`](./docs/task-board.md)，任务标 `Done` 必须有运行截图或通过的测试。

## 部署

最近一次发布（Qoder Sites，2026-11-24，构建自 main `72e4fd2`）：<https://contractguard-demo-qwdvjr3wsd9.qoder.zone>

- 发布记录：actionId `904b6257-3e26-44c3-ad07-24c9728bdbb8`，`published: true`；产物 `dist/assets/index-ByV4SieP.js`（303.94 kB）、`dist/assets/index-BEMvgg2e.css`；`index.html` SHA-256 `446e961e1de4107ab9f87048fdba707ba7ab26879907836d5c4016577b4e061a`。
- **线上已落后于 main（2026-11-25 复核）**：线上仍是构建自 `72e4fd2` 的 `index-ByV4SieP.js`，不含 PR #10 的劳动样例与 PR #11 的 CI；当前 `main`（`601c0d3`）本地构建为 `index-BYu9Sira.js`（308.16 kB）+ `index-DnTt4mZ2.css`（24.80 kB），CI 构建为 `index-BdwJbfAO.js`（307.98 kB）+ 同名 CSS。此前「`f15fc19` 只增加测试与文档、构建产物完全相同、无需重新发布」的说法**已被实测推翻**（产物名与大小均变化），需重新发布后再更新本段。
- 产物哈希**跨平台不可比**：同一提交下 Windows 与 ubuntu-latest 的 JS 产物名与大小不同（差约 180 B），CSS 相同；已排除样例行尾（6 份样例 blob 全为 CRLF、仓库无 `.gitattributes`）与 Tailwind 扫描 Markdown 两种猜测，成因未查明。因此本仓库**不以产物哈希作为跨环境一致性判定**，README 记录的产物名只用于标识「哪一次发布」。
- 访问模式：2026-11-24 起为 **`public`**（`get_site_access` → `mode: public`、`auth_integration_status: not_required`），任何人无需 Qoder 登录即可打开，满足比赛验收 T01「公网可访问」。
- 匿名验证（可复现）：`curl https://contractguard-demo-qwdvjr3wsd9.qoder.zone/` → **200**，HTML 57,527 B 且引用 `index-ByV4SieP.js`；`curl .../assets/index-ByV4SieP.js` → **200**，303,943 B。
- 线上功能实测（2026-11-24，见 `docs/release-v04-acceptance.md` 同法记录）：采购样例 A → 命中 1 / 需复核 1 / 通过 4；切「个人劳动合同」粘贴虚构文本 → 规则包 `pack-employment-v1 v1`，7 项检查为命中 2（试用期 9 个月超 6 个月基线、对劳动者约定违约金 20000 元）/ 需复核 2（工时休假、社会保险未可靠定位）/ 通过 3；保存后**刷新页面**审计历史仍在 1 条（条款正文已脱敏、`intake>rules_loaded>parse>review>report>saved` 六阶段完整）；「导出选中 JSON」→「校验最近导出」得「校验通过：1 条记录的 SHA-256 摘要与内容一致」。浏览器网络面板 fetch / xhr / websocket 请求数为 **0**，确认无后端环境运行。
- 复现方式：`git clone` 本仓库 → `npm ci` → `npm run build` → `npm run preview`（或 `npm run dev`）；纯前端静态应用，无后端依赖。**产物哈希不保证与线上或 CI 相同**（见上一条跨平台说明），复现应以 `npm run test` / `build` / `lint` 的退出码与页面行为为准。应用不使用 URL 路由（视图由页面内状态切换），因此 `/rules` 之类的深链接返回 404 属预期，不是缺陷。
- 已知局限：移动端关键路径**未用真机验证**（构建 CSS 含 40rem / 48rem / 80rem 响应式断点可作部分证据）；本轮证据以匿名 `curl` 输出与页面 DOM 文本、localStorage 内容记录，未附截图。
- 静态站点**不得**把任何 LLM API Key 放进前端源码或浏览器可读的环境变量。