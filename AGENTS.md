# ContractGuard 开发约定（供 Qoder 与所有成员读取）

开始任何编码任务前，先阅读：

1. `docs/ContractGuard_V0.1_三人分工与开发技术规范.md`（实施规范，含 P0 范围与验收清单）
2. `src/types/contract.ts`（三人首日冻结的接口契约）
3. `docs/task-board.md`（当前进度与已知限制）

## 硬性约束

- **一次只做一个小任务**，并明确本次允许修改的目录。禁止一键重建整个项目、禁止顺手重构别人的模块。
- `src/types/contract.ts` 已冻结。新增或修改字段须先在团队消息里取得三人同意，单独提 PR。
- 不得改动不属于本次任务的技术栈：不引入后端框架、向量库、状态管理库、UI 组件库或 `eval`。
- 禁止把风险结果写死在组件或引擎分支里，禁止针对某个演示样例特殊处理。
- 无法可靠判定时返回 `needs_review` 并给出人工复核建议，**不要**编造法律依据或断定条款缺失。规则依据只能是 `internal_policy`。
- `Clause.start/end` 与 `Finding.start/end` 必须能从未改写的 `rawText` 原样切回对应文本，`Finding.quote === rawText.slice(start, end)`。没有可靠位置时不要填 `start/end`。
- 不引入任何 API Key 到前端源码或浏览器可读的环境变量中。

## 目录归属

`src/engine/`、`src/data/rules/` 归 C；`src/pages/`、`src/components/` 归 B；`src/audit/`、`src/app/`、`docs/` 归 A。跨目录改动必须在 PR 中说明原因。

## 提交前必须执行

```bash
npm run test && npm run build && npm run lint
```

并在回复中列出：改动的文件、这些命令的结果、手动验收步骤、尚未对接的点。
