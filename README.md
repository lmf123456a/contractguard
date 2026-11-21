# ContractGuard 智审平台 · 比赛版 V0.1

面向制造业采购合同的**风险初筛**工具：粘贴合同 → 切分条款 → 按企业内部规则检查 → 定位原文并展示依据 → 修改规则后复查 → 记录真实审查事件。

> 本工具只做规则化初筛，依据是**模拟企业内部规则**（如「付款期限 ≤ 60 天」），不是法律法规，也不构成法律审核结论。无法可靠确认的内容一律返回「需人工复核」。仓库内所有合同样例均为虚构。

## 技术栈

React 19 + TypeScript + Vite 8 + Tailwind CSS 4，测试用 Vitest 5。单仓库、单个可构建的 Web 应用，规则在浏览器端执行，当前版本无后端。

## 快速开始

```bash
npm install
npm run dev      # 本地开发
npm run test     # 单元测试（Vitest）
npm run build    # 类型检查 + 生产构建
npm run lint     # oxlint
```

要求 Node.js 20 以上。首次拉取后请务必先跑通 `npm run test` 和 `npm run build`。

## 目录归属

| 目录 | 主责 | 说明 |
|---|---|---|
| `src/types/contract.ts` | 三人共管 | **接口契约，首日冻结**，改动须先讨论并走 PR |
| `src/engine/` | C | 条款切分、规则执行，纯函数不碰 DOM |
| `src/data/rules/` | C | 规则包；B 从界面编辑其副本 |
| `src/data/samples/` | A | 虚构样例合同与预期结论测试 |
| `src/pages/`、`src/components/` | B | 四个页面的正式实现 |
| `src/app/reviewFlow.ts` | A | 统一审查入口 `runReview`，页面只调这里 |
| `src/audit/` | A | 事件、历史、导出、完整性校验 |
| `docs/` | A | 规范、任务板、演示与测试记录 |

完整任务划分见 [`ContractGuard_V0.1_三人分工与开发技术规范.md`](./ContractGuard_V0.1_三人分工与开发技术规范.md)。

## 当前状态（首日最小闭环）

已跑通：`runReview()` → `parseContract` → 付款期限规则 + 4 项必备条款检查 → `ReviewResult` + 真实审计事件；页面可展示结果、点击定位原文、改阈值存新版本后重跑；审查记录可保存到本机 localStorage、导出带 SHA-256 摘要的 JSON 并校验篡改。

`src/App.tsx` 是**首日联调用的临时页面**，B 的正式页面落在 `src/pages/` 后替换掉它。引擎目前是首日基线实现，付款规则之外按 C 的任务单（C-01/C-06）继续加测试与边界处理。

审计模块（`src/audit/`）：`history.ts` 历史存储与查询、`export.ts` JSON 导出、`integrity.ts` 稳定序列化与 SHA-256、`events.ts` 事件生成。历史不保存完整合同原文（条款正文脱敏），上限 50 条；摘要仅用于导出文件完整性校验，不是法律存证。`AuditRecord` 类型与异步导出签名的变更提案见 [`types-proposal-audit-record.md`](./types-proposal-audit-record.md)，待三人确认后迁入共享契约。

尚未开始：审计中心正式页面（B-05）、规则中心正式页面（B-04）、两次结果差异的对比视图（A-06 验收项）。

## 协作约定

- 分支：`main` 随时可运行；日常开发走 `feature/audit`、`feature/frontend`、`feature/engine`。
- PR 说明必须包含：改了哪些文件、功能演示、测试结果、**是否修改公共类型**。
- 改 `src/types/`、全局依赖或路由方案需三人同意。
- 状态流转记录在 [`docs/task-board.md`](./docs/task-board.md)，任务标 `Done` 必须有运行截图或通过的测试。

## 部署

以 Qoder Sites 公网部署为准，计划 11 月 28 日前完成试部署。注意：静态站点**不得**把任何 LLM API Key 放进前端源码或浏览器可读的环境变量。
