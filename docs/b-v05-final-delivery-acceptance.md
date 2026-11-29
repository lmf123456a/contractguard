# B｜V0.5 最终交付验收报告

- 验收人：B同学（最终技术收尾，A 授权 2026-11-29）
- 验收对象：`feature/final-integration-v05` @ `f2f7020`（含 PR #35、PR #36 及 B 的阻塞修复）
- 结论：**达到可合并（→ main）、可部署（Qoder Sites 静态）状态**。合并与发布由 A 执行。

## 1. PR #36（752 条知识库合并）审查结论：通过

独立复核（不依赖 A 的脚本自证）：

| 检查项 | 方法 | 结果 |
|---|---|---|
| 合并结果不变量 | 自写脚本全量扫描 `data/legal/articles.json` | 752 条 / 13 部，`(lawId,article)` 重复 **0** |
| C 侧存证完整性 | 655 条 `origin:'c-kb'` 记录 | sha256/snapshot/sourceUrl/verifyUrl 字段缺失 **0**；快照文件缺失 **0** |
| B 侧基线未被改写 | 97 条 `verifiedAt` 核对 | 全保留，risk-mapping 82 引用全部仍可解析 |
| 官方源与效力 | 13 部法逐条 | 12 部现行有效（含 2025 修订×2），仅劳动争议解释（一）标「部分失效」且第 32 条带废止依据 |
| 接缝修复实证 | 直接调 `resolveBasisRef`（注入真实 `legalKb`） | 《民法典》510/618、《劳动合同法》43/72 全部 verified；嵌套书名号司法解释全称解析 verified（修复前永远解析失败） |
| 端到端 | 劳动样例全量 runReview + 核验 | 样例实发 basisRefs **5/5 verified，0 unresolved** |
| 阻塞缺陷 | fresh `npm ci` 后跑门禁 | **发现 `tests/legal/coverage.test.ts` 必挂**：审计脚本写 gitignore 的 `test-output/` 目录不存在（ENOENT）。B 修复 `f2f7020`（写出前 `mkdirSync`），已在 #36 分支与集成分支双侧生效 |

合并方式：#36 head 是集成分支直接子提交，fast-forward 合入（GitHub 自动标记 #36 merged），未重复合入 #32/#33（`legal-kb/` 目录以只读存证源整体引入，运行时库由 `merge:legal --check` 字节级锁定）。

## 2. 最终质量门禁（在 `f2f7020` 全部重跑）

| 门禁 | 结果 |
|---|---|
| `npm ci` | 通过（无新依赖，依赖树与 lockfile 一致） |
| `node legal-kb/scripts/validate-legal-kb.mjs` | 18 快照 / 10 法律 / 740 条文 / sha256 全对 |
| `npm run verify:legal` | 数据核验 + merge:check：97 + 655 = 752，重复 85/85 文本一致 |
| `npm run test` | **36 文件 · 512 passed / 1 skipped** |
| `npm run lint` | 108 文件 · 0 警告 0 错误 |
| `npm run build` | 通过 |

## 3. 引擎能力回归：无回退

- 8 份独立虚构合同（加严口径）复跑：recall **0.839** / precision **0.875** / 定位率 **0.962** / 违禁断言 **0**——与 PR #35 验收基线逐项一致。
- 既有 8 场景 72 条回归门槛全绿（对外表述仍须注明「自评宽松口径」，见 B 独立验收报告 §2 宽严复核）。

## 4. 功能面与性能（生产构建实测）

| 项 | 证据 |
|---|---|
| 首屏 | preview 起服，headless 实测 mount **103ms**；产物 JS gzip **0.22MB**（知识库 752 条已内联，无网络依赖） |
| 审查响应 | 点「开始合同审查」→ 结果区渲染 **22ms**（本地同步三层引擎） |
| 原文定位 | 5 处 `<mark>` + 全链路 25 条 `quote===rawText.slice(start,end)` 断言通过 |
| 法律依据展示 | `ResultPage→FindingCard` 注入 `legalKb`；verified 渲染「全称+条号+（效力,施行日）+flk 外链」，stale/unresolved 纯文字不给链接；外链全部 `noopener noreferrer` |
| DOCX 导入 | 测试套件锁定（往返逐字符一致、5MB/20MB 双上限、失败不覆盖草稿） |
| 规则中心 | 批量/单条启停 + 规则包版本快照，事件计数一致性断言通过 |
| 审计历史 | localStorage 50 条上限、脱敏、SHA-256 导出校验，兼容回归通过 |
| 移动端 | 390×844 视口 scrollWidth 无溢出（截图 `/tmp/cg-v05-mobile.png`） |

## 5. AI 禁用与数据不出浏览器：确认

- `src/app/aiProvider.ts:72` `AI_ENHANCEMENT_OPEN = false` 为**编译期常量**，`aiSwitchState()` 恒返回 `unopened`：开关置灰 + 「暂未开放」标注，UI 无任何路径可启用（不受 env 影响）。
- `src/` 全量扫描：无 `fetch/XMLHttpRequest/sendBeacon` 业务调用；dist 中唯一 `fetch` 为 vite 模块预加载 polyfill（同源资源）。
- 生产产物外部主机串仅 react.dev 文档链接与 `flk.npc.gov.cn` 法条核验外链；合同正文只进 localStorage（脱敏、上限 50 条）。
- 隐私文案「浏览器本地处理 · 不上传」与实现一致。

## 6. 口径统一（本报告的对外数字以此为准）

- 知识库：**13 部法源 / 752 条条文**（B 基线 97 + C 互补 655，去重 85 全部文本一致）；存证快照 18 份 sha256 固化。
- 测试：**512 passed / 1 skipped**（36 文件）；lint 108 文件 0/0。
- 检出指标：内部回归 72 条口径 recall 1.000（宽松自评）；**独立加严口径 recall 0.839 / precision 0.875 / 定位 0.962**——对外展示建议用后者并注明口径。
- 功能边界：条款切分只认「第X条 / 1.1」；AI 增强未开放；供应商立场关闭；法律依据=线索非认定。

## 7. 发布准备（留给 A 的操作）

1. **合并 PR #34**（`feature/final-integration-v05` → `main`），描述稿见 `docs/pr-34-final-description.md`；无文件冲突（集成分支含 main 全部历史）。
2. **部署**（Qoder Sites 纯静态，沿用原 projectId）：
   ```bash
   git checkout main && git pull
   npm ci && npm run verify:legal && npm run test && npm run build && npm run lint
   # 发布 dist/（构建需在合并后的 main 上执行，产物哈希才能对账）
   ```
3. **发布后核对**：线上 `index-*.js` 字节数与 SHA-256 与本地 dist 一致；工作台样例 A 出 20 条结论、劳动样例 F 的「社会保险」卡带《社会保险法》第五十八条 verified 外链；390px 无溢出；DevTools Network 除同源资源外 0 请求。
4. 发布记录补进 `docs/task-board.md` D 系列表（新增 D-07 行）。

## 8. 遗留（赛后优化登记）

- B 独立验收报告缺陷 D-01~D-04（费率对等 / 解除对价 / 保密单向 / 无编号排版）。
- 回归门槛 48/72 宽松标注的收严；`parseBasisRef` 多条款号串只核验首个；`partitionClaimedBasis` 回写全称在嵌套书名号下不可再解析（AI 链路，比赛版关闭）。
- 仲裁法 2025 修订第 5/16/18 条、安全生产法、民事诉讼法、工时审批办法未入库（需官方快照存证，超出本次范围）。
