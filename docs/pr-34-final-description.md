# B｜V0.5 最终集成 → main 交付（可合并 · 可部署）

base: `feature/final-integration-v05`（`f2f7020` 起）→ `main`

## 摘要

- **引擎三层升级**：确定性勾稽（金额/日期）、18+18 规则包、跨条款语义层；两处 P0 已知漏报修复（质保期正文/附件冲突、数量调整总价不变）。
- **法律知识库 97 → 752 条 / 13 部**（PR #36 合入）：B 基线 97 + C 互补 655，去重 85 条全部文本一致；18 份官方快照 sha256 存证，`verify:legal` 已并入 merge:check 字节级漂移检测。
- **独立验收**（PR #35 合入）：8 份全新虚构合同加严口径 recall 0.839 / precision 0.875 / 定位率 0.962 / 违禁断言 0；既有 72 条回归的宽松面已披露。
- **比赛版 AI 关闭**：`AI_ENHANCEMENT_OPEN=false` 编译期常量，入口置灰「暂未开放」；无任何合同正文外发路径（dist 仅同源预加载 fetch）。
- **B 收尾修复**：`audit-legal-coverage.mjs` 干净检出写 `test-output/` ENOENT（CI 必挂）→ 写出前建目录。

## 门禁证据（HEAD `f2f7020` 实测，B 2026-11-29）

`npm ci` ✓ · `validate-legal-kb.mjs` 18/18 ✓ · `verify:legal`（schema + merge:check 752/85）✓ · `npm run test` **512 passed / 1 skipped（36 文件）** ✓ · `npm run lint` 108 文件 0/0 ✓ · `npm run build` ✓

## 部署要点

合并后在 main 上 `npm ci && npm run build`，发布 `dist/`（Qoder Sites 静态，沿用原 projectId）；线上产物以 JS/CSS SHA-256 与本地对账；核对清单见 `docs/b-v05-final-delivery-acceptance.md` §7。

## 边界（演示必须如实说明）

条款切分只认「第X条 / 1.1」；法律依据=线索非认定；供应商立场与 AI 增强未开放；回归召回 1.000 为内部宽松自评口径，对外引用请加注。

验收全文：`docs/b-v05-final-delivery-acceptance.md` · `docs/b-v05-independent-acceptance.md`
