# 合并后集成复核（2026-11-25）

基线：`main` = `601c0d3`（PR #10 合并提交），上一提交 `b654a65`（PR #11 合并提交）。
复核人：A。本轮**不改任何业务模块**，只改文档；缺陷按归属标注负责人。

## 1. 合并状态确认

| PR | 内容 | 状态 | merge commit | merged_at |
|---|---|---|---|---|
| #11 | `.github/workflows/ci.yml`（A-WAIT-01） | closed / merged=true | `b654a65` | 2026-11-25T14:56:02Z |
| #10 | 劳动合同演示样例 + 样例落点通道（A-P1-05） | closed / merged=true | `601c0d3` | 2026-11-25T15:00:26Z |

本地 `main` 已 fast-forward 到 `601c0d3`，与 `origin/main` 同一提交。

## 2. 命令实测（真实输出，未裁剪结论）

环境：Windows，Node `v24.18.0`，npm `11.16.0`。

```
npm ci         → added 60 packages in 6s
npm run test   → Test Files 21 passed (21) / Tests 236 passed (236) / Duration 2.14s
npm run build  → vite v8.3.8，51 modules transformed
                 dist/index.html                   0.48 kB │ gzip:  0.33 kB
                 dist/assets/index-DnTt4mZ2.css   24.80 kB │ gzip:  5.94 kB
                 dist/assets/index-BYu9Sira.js   308.16 kB │ gzip: 96.09 kB
                 ✓ built in 315ms
npm run lint   → oxlint：Found 0 warnings and 0 errors.（55 files，116 rules，60ms）
```

## 3. GitHub Actions 运行情况

| run | 事件 | 分支 | 结论 | 耗时 | 关键日志 |
|---|---|---|---|---|---|
| 45637718277 | `pull_request` | `ci/a-wait-01-quality-gate` | success | 25s | `Tests 216 passed`、`index-BnSaw0Y4.js 303.75 kB`、lint 0/0 |
| 45639487494 | `push` | `main`（#11 合并） | success | 24s | 同上基线 216 项 |
| 45640273818 | `push` | `main`（#10 合并） | success | 16s | `Test Files 21 passed` / `Tests 236 passed`、`index-BdwJbfAO.js 307.98 kB`、`index-DnTt4mZ2.css 24.80 kB`、lint 0/0 |

两个触发条件（对 `main` 的 PR、对 `main` 的 push）都已实测跑通。runner 为 `ubuntu-latest`，Node `24.22.3`（`Found in cache @ /opt/hostedtoolcache/node/24.22.3/x64`）。

**注意**：CI 是在 PR #10 开出之后才进 `main` 的，GitHub 不会给已存在的开放 PR 补跑 workflow，所以 PR #10 的 Checks 为空；其质量证据来自合并后 `main` 的 run 45640273818（236 项通过）。

## 4. 五项检查证据

### 4.1 单元/集成层（已在 236 项内）

`grep` 测试名确认五项均有用例覆盖，其中直接相关的：

- 通道隔离：「点劳动样例落在劳动模式，且不动采购草稿」「点采购样例仍落在采购模式，且不动劳动草稿」「每条样例的落点通道等于其分组声明的场景」「按落点通道走完审查，劳动样例不得出现采购的付款期限结论」「每条样例在自己的通道里只拿到本通道的规则」「跨模式混合历史：采购与劳动记录同存一份存储，导出与校验互不串线」
- 规则包匹配：「劳动合同 + employee 已由集成 PR 开放，缺省规则包绝不回落采购规则」「劳动合同输入显式塞采购规则包时拒绝」「规则包合同类型与输入不一致时拒绝」「立场与规则包声明不一致时拒绝」「两份劳动样例走的是劳动者规则包，绝不含采购规则编号」「rules_loaded 事件里的规则包 id 与版本等于结果字段」
- 原文定位：「引用原文与偏移一致，且定位到付款条款」「行首缩进不算入 start」「同一句出现两次：两条风险各按自己的偏移定位，不串位」「合同里没有该主题时给「未定位」而不是断言缺失」
- 审计历史：「历史不保存完整合同原文，但保留标题、偏移与风险引文」「摘要覆盖整条 record」「单条损坏的历史条目被跳过」「阻断不产生错误的历史记录」

### 4.2 浏览器实测（`npm run dev`，http://localhost:5173，DOM 取证）

**侧栏分组**：`企业采购合同 4` / `个人采购合同 0`（显示「暂无样例」占位）/ `个人劳动合同 2`（样例 E、F）。

**点击落点 + 规则包匹配**：在采购模式点侧栏「样例 F」→ 场景自动切到「个人劳动合同」、立场「劳动者立场」、文本框变为 F 正文（505 字）、页脚显示 `规则包 pack-employment-v1 · v1 · 启用 7/7 项`。

**草稿隔离**：用场景 `<select>` 切回「企业采购合同」→ 文本框仍是样例 A（640 字，`规则包 pack-mfg-demo · v1 · 启用 5/5 项`，立场「采购方立场」）；再切回「个人劳动合同」→ 仍是样例 F（505 字，`pack-employment-v1 7/7`）。两通道草稿互不覆盖。

**审查结果（样例 F，劳动通道）**：`劳动合同 · 劳动者立场 · 规则包 pack-employment-v1 v1`，命中 2 / 需复核 2 / 通过 3，共 7 项：

| 规则 | 结论 | 定位 |
|---|---|---|
| R-EMP-001 岗位与工作内容 | 通过 | 「第二条 工作内容与工作地点」 |
| R-EMP-002 合同期限 | 通过 | 「第一条 合同期限与试用期」 |
| R-EMP-003 劳动报酬 | 通过 | 「第三条 劳动报酬」 |
| R-EMP-004 工时与休息休假 | 需人工复核 | 未定位（页面明示「2 项结果没有可信原文位置，未高亮（不猜测位置…）」） |
| R-EMP-005 社会保险 | 需人工复核 | 未定位（同上） |
| R-EMP-006 试用期不超过 6 个月 | 命中（高） | 「9 个月」 |
| R-EMP-007 对劳动者约定违约金 | 命中（高） | 「乙方提前解除劳动关系的，应向甲方支付违约金人民币 20000 元」 |

**原文定位精确核验**（在真实 DOM 上量偏移，不靠肉眼）：源文容器 `textContent.length = 505`，与草稿长度一致（原文未被改写）；两个 `<mark class="contract-hit">` 的真实偏移分别为 **264** 与 **405**，`srcText.slice(offset, offset + quote.length) === quote` 均为 `true`。

偏移 264 的前文是「…本合同为固定期限两年，自 2026 年 4 月 1 日起，试用期 」、后文是「，试用期满经考核合格转正。」——即命中的是**第一条正文**，而不是样例开头「设计意图」段落里同样出现的「9 个月」（该诱饵串在源文中的首次出现位置是 136）。这一点专门量过，确认引擎没有定位到诱饵句。

**审查结果（样例 A，采购通道）**：`制造业采购合同 · 采购方立场 · 规则包 pack-mfg-demo v1`，命中 1 / 需复核 1 / 通过 4；结果区出现的规则编号为 `R-PAY-001`、`R-ACC-002`、`R-DEL-003`、`R-BRE-004`、`R-WAR-005`，**无任何 `R-EMP-*`**。

**审计历史**：点「保存审计记录」→ 提示「已保存到本机浏览器审计历史（不含完整合同原文）。」；审计历史页 `6/6 条`，最新一条 `2026/11/25 23:11:18 · 劳动合同 · 劳动者立场 · 规则 v1 · 命中 2 · 复核 2 · 通过 3`；详情展开为 7 条短引文与结论 + 六阶段事件（`接收输入 23:10:18 → 载入规则 pack-employment-v1 v1 → 条款解析 共 6 条 → 规则执行 产生 7 条结果 → 组装报告 → 写入历史 23:11:18`）。**刷新页面后记录仍在**（`6/6 条`，最新一条时间戳不变），确认 localStorage 持久化。

**脱敏核验**（直接读 `localStorage['contractguard.audit.v1']`）：最新记录 JSON 长度 5,513 B，无 `rawText` 字段；第二条正文「乙方在甲方位于宁波市的门店从事设备销售工作」、第三条正文「转正后月基本工资 6500 元」均**不在**存储中（`false`）；保留的是 `result.clauses[].heading`（如「第一条 合同期限与试用期」，`clauses[0].heading` 是文档标题行）、偏移、以及命中项的短引文与结论。与 README「条款正文脱敏」的表述一致。

**刷新后的草稿**：草稿是组件状态、不持久化，刷新后采购通道回到默认的样例 A（640 字），劳动通道草稿清空。这是既有设计，非缺陷，但演示时需注意「刷新后要重新点样例」。

## 5. 缺陷与待办清单（P0 / P1 / P2）

### P0（阻断演示或结论正确性）

本轮**未发现 P0**。236 项测试、构建、lint、CI 三轮运行全绿；五项检查在真实 DOM 上均成立，未发现规则串线、假通过或定位错位。

### P1（影响可用性/对外一致性，需在演示前处理）

| 编号 | 问题 | 归属 | 证据 | 建议修法 |
|---|---|---|---|---|
| P1-A | 工作台输入区样例列表未按通道过滤：`src/pages/WorkbenchPage.tsx:104` 传 `isEmployment ? [] : contractSamples`，劳动模式下**没有任何样例**且第 105 行仍显示过期提示「劳动合同虚构样例将在审查引擎交付并验收后提供。」（实测 `staleNote: true`），与样例已交付、文本已填入的事实矛盾；采购模式下则平铺全部 6 条（含 E/F 劳动样例，无分组标签，实测 chips 12 = 侧栏 6 + 输入区 6） | B（`src/pages/`） | 本轮浏览器实测 | 改为 `samples={samplesForContractType(mode)}` 并删除该 `samplesNote`；数据层函数已在 `main`，无需改 A 的文件 |
| P1-B | **窄屏下劳动样例完全不可达**：侧栏是 `<aside class="hidden … md:block">`，而工作台输入区在劳动模式下样例为空（P1-A）→ 视口 < 768px 时用户无法一键填入任何劳动样例，只能手动粘贴 | B | `App.tsx:227` 侧栏 class + P1-A 实测 | 修好 P1-A 即自动解决；移动端仍未真机验证 |
| P1-C | 线上站点落后 `main`：线上产物仍是 `index-ByV4SieP.js`（构建自 `72e4fd2`），不含劳动样例与 CI；`main` 本地产物为 `index-BYu9Sira.js`（308.16 kB） | A（发布动作需负责人指示） | README「部署」+ 本轮构建 | 重新发布 Qoder Sites，并同步更新 README 部署段的产物与 actionId。**已闭环（2026-11-26，负责人指示后执行）**：构建自 `c14c33d`，actionId `da3662c1-87da-446c-b3c9-3b54b91d8ddb`、发布操作 `01a21600-2680-78e7-ba28-e8fdc7d7c736`，`published: true` / `committed: true`；线上 JS SHA-256 `24aaae76…865c57` 与本地 `dist` 一致，旧产物 `index-ByV4SieP.js` 已 404；线上实测样例 F → `pack-employment-v1 · 7/7`、命中 2 / 需复核 2 / 通过 3、无站外请求。README「部署」段已同步（本 PR） |
| P1-D | C 的三个口径未回、且 C 的分支未开 PR：`docs/demo-employment-samples.md` §2 的「=6 个月判通过」「向乙方加付赔偿金判 pass」「needs_review 措辞」待确认；远端已有 `fix/c-probation-boundary-wording`（4 commits，改 `tests/engine/employment.test.ts`、`tests/engine/payment.test.ts`）但**未开 PR**，与 A 在 `tests/engine/parser.test.ts` 登记的 E=7 / F=5 可能撞行 | C | `git ls-remote` + `git diff --stat` | C 开 PR 后由 A 复核冲突；A 不代改 `src/engine/`、`src/data/rules/` |

### P2（记录在案，不阻塞演示）

| 编号 | 问题 | 归属 | 说明 |
|---|---|---|---|
| P2-A | 「保存审计记录」按钮点击后无状态变化（实测按钮文案仍是「保存审计记录」，仅正文出现已保存提示），可重复点击产生重复历史记录 | B | 是否加「已保存」禁用态由 B 决定；演示时避免连点 |
| P2-B | 文档记录与实测不符（本 PR 已更正）：README 写 216 项（实际 236）、已合入 PR 列表停在 #7、部署段称「其后只增加测试与文档，构建产物完全相同，无需重新发布」（实测已被推翻）；`docs/demo-employment-samples.md:87` 称样例 txt 以 **LF** 入库（实测 6 份样例 blob 全为 **CRLF**：27/24/18/24/29/23 行含 `\r`，仓库无 `.gitattributes`） | A | 见本 PR 的 README 与 demo 文档改动 |
| P2-C | 构建产物哈希**跨平台不可比**：同一 `main` 提交，本地 Windows 为 `index-BYu9Sira.js` 308.16 kB，CI（ubuntu-latest）为 `index-BdwJbfAO.js` 307.98 kB，CSS 两端同为 `index-DnTt4mZ2.css` 24.80 kB。已排除两项猜测：样例行尾（blob 全 CRLF、无 `.gitattributes`，两端检出一致）、Tailwind 扫描仓库 Markdown（CSS 完全同名）。剩余可疑点是 rolldown 平台原生二进制与 Node 版本差（本地 24.18.0 / runner 24.22.3），**未验证** | A/C | 结论：不得以产物哈希做跨环境一致性判定；README 中的产物名只作为「哪一次发布」的本地证据 |
| P2-D | 条款计数口径易被误读：样例 F 有 5 条编号条款，但事件写「条款切分完成，共 6 条」——`clauses[0]` 是文档标题行（`heading` = 「虚构劳动合同（样例 F · …）」）。不是缺陷，但演示话术要说明 | C | 与 `tests/engine/parser.test.ts` 里 A 登记的 `expectedNumbered`（E=7 / F=5）口径一致 |
| P2-E | CI 固定 Node 24，README 写「Node.js 20 以上」，`package.json` 无 `engines` → 本地 20/22 的结论可能与 CI 不同 | A/B/C 共同定基线 | 加 `engines` 或矩阵会动 `package.json`，需三人同意 |
| P2-F | `engine.evaluateRequiredClause` 的 pass 分支不写 `severity`（实测 `sev=undefined`），审计详情里通过项没有等级字段 | C | 仅记录，A 不改引擎 |

## 6. 状态区分（本轮结论）

- **已合并**：PR #10（`601c0d3`）、PR #11（`b654a65`）。
- **已验收**：A-WAIT-01 CI（三次运行全绿，两个触发条件均实测）；A-P1-05 的 A 交付部分（数据层分组、落点纯函数、审查链路、五项检查的浏览器实测证据）。
- **待联调**：P1-A / P1-B（B 的工作台接线，**本次重发未包含**，线上劳动模式输入区仍无样例且提示语过期）、P1-D（C 的口径确认与 PR）、P2-A（保存态）、P2-E（Node 基线）。
- **已发布**：P1-C 于 2026-11-26 闭环（负责人指示后重发 Qoder Sites，构建自 `c14c33d`，证据见上表与 README「部署」段）。
- **未开始**：A-P2-06 两次结果差异对比视图（先出 `docs/result-diff-proposal.md`）、A-07 演示材料。
