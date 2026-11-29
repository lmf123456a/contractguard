# 任务板

状态含义：`Todo` 未开始 · `Doing` 开发中 · `Review` 待 PR 审查 · `Done` 已合入 `main` 且有运行截图或通过的测试。

标记 `Done` 必须有证据，不接受「代码已生成」。日期基准见规范第 8 节时间表。

## 11/21 首日闭环

| 任务 | 主责 | 状态 | 证据 / 待办 |
|---|---|---|---|
| A-01 仓库与工程脚手架 | A | Doing | `npm run test`（44 项通过）、`npm run build`、`npm run lint` 本地通过；待 B、C 各自 clone 后确认可运行，再转 Done |
| 接口契约 `src/types/contract.ts` | 三人 | Review | 已按规范第 3 节原文写入，**待 B、C 在 PR 上确认后冻结**；AuditRecord 与异步导出签名提案见 `docs/types-proposal-audit-record.md` |
| C-01~C-06 解析、规则、测试加固（含劳动合同规则包） | C | Done | `feature/engine-v02` 已合入 main（2026-11-23）；解析加固 + 付款/必备条款 + `pack-employment-v1`（试用期、违约金、必备条款）；employment.test 37 项通过 |
| 临时联调页面 | B | Done | PR #3 已将四个正式页面（`src/pages/`）合入 main，`src/App.tsx` 退化为编排双通道状态与路由的外壳 |
| A-02 `reviewFlow.runReview` | A | Done | 已合入 main（PR #1）；接通引擎与事件，立场与规则包不一致时抛错阻止审查 |
| A-03 真实审查事件 | A | Done | 已合入 main（PR #1）；intake→rules_loaded→parse→review→report 各阶段真实时间戳，saved 由写入存储时追加 |
| A-04 规则快照与历史存储 | A | Done | 已合入 main（PR #1）；localStorage 存 result+快照+events，条款正文脱敏，上限 50 条，配额/损坏兜底；9 项测试 |
| A-05 JSON 导出与 SHA-256 校验 | A | Done | 已合入 main（PR #1）；稳定序列化 + Web Crypto SHA-256，篡改检测；6+4 项测试；浏览器实测导出/校验/篡改失败 |

## V0.2 双模式架构（PR #1、#2 均已合入 main，2026-11-21）

> 合并决定：负责人 A 于 2026-11-21 指示先行合并；两份类型提案由 B/C **事后追认**，如有异议走后续 PR 调整。

| 任务 | 主责 | 状态 | 证据 / 待办 |
|---|---|---|---|
| A-08 公共类型双模式扩展 | A | Done | 已合入 main（PR #2）；`ContractType`、`PartySide+employee`、`RulePack.contractType`；提案见 `docs/types-proposal-contract-modes.md` |
| A-09 模式路由与运行时校验 | A | Done | 已合入 main（PR #2）；采购 buyer 正常；supplier / employment 明确拒绝；12 项路由测试 |
| A-10 审计快照兼容与历史适配 | A | Done | 已合入 main（PR #2）；`outcome.rulePack` 锁定快照；旧记录标「旧版本数据」；4 项兼容测试 + 浏览器实测 |
| A-11 事件唯一 ID 与失败反馈 | A | Done | 已合入 main（PR #2）；事件 ID 为 UUID；空文本 intake warning；唯一性测试 |
| A-12 回归、B/C 确认与集成 | A | Doing | 2026-11-23：PR #3（B 四页面）与 `feature/engine-v02`（C-01~C-06）合入 main，劳动合同集成 PR 开启 `OPEN_MODES`；205 项测试/构建/lint 通过；剩 B/C 事后追认类型提案 |

## V0.4 集成验收与上线前收口（基线 main `2ae527d`）

> 2026-11-27 进展：main 已前进到 `e94def6`，**PR #13~#27 全部按依赖顺序以 merge commit 合入**（A 的文档 #13、C 的引擎链 #14~#23、B 的功能与修复 #24~#27，顺序为 #13→14→15 / #16→17 / #18~21 / #22→23 / #27→24→25→26）。
>
> **质量基线（合并后 main 实测）**：`npm run test` 24 个文件 337 项通过；`npm run build` 产物 `index-BNKLrr6E.js` 315,624 B + `index-C6uEaWZM.css` 24,993 B；`npm run lint` 59 文件 0 警告 0 错误。四批 + B 批每批合并后均重跑三件套，均未出现冲突、测试失败或业务逻辑异常；CI run 45998423893（#27）、45998492487（#24）、45999436257（#25）、45999491275（#26）全绿。
>
> **缺陷收口**：P1-A、P1-B 关闭（PR #26 工作台样例按通道过滤并删除过期提示，390px 下劳动样例不再不可达）；P1-D 关闭（C 三个口径经 #14~#23 链条确认并合入）；P2-F 收口为「口径决策」——`pass` 不再携带 `severity`，通过项本就不该有等级。新增非阻塞项见本文末「已知限制」。**未做**：本轮按负责人指示未重新部署，线上仍是 2026-11-26 的 `c14c33d`，不含 #13~#27（即不含 DOCX 导入、样例通道过滤、审计筛选修复）；B-P1-04 的 `src/App.tsx` 修改窗口保持开放，A 本轮未动该文件。取证与逐项证据见下表各行为主，前序取证见 [`docs/qa-post-merge-2026-11-25.md`](./qa-post-merge-2026-11-25.md)。
>
> 2026-11-27 晚补记：负责人指示后已重新部署，线上产物更新为 `index-BNKLrr6E.js`（构建自 `4fdb6a4`，含 DOCX 导入、样例通道过滤、审计筛选修复），线上字节 SHA-256 与本地 dist 一致、旧产物 404、公网地址实测劳动通道端到端通过。
>
> 2026-11-28 进展：main 已前进到 `c127737`，**PR #29（B-P1-04 顶栏「查看上次审查结果」入口）与 #30（DOCX 解压体积上限）以 merge commit 依次合入**（`61075df` → `c127737`）。**质量基线**：`npm run test` 24 个文件 **339 项**通过（#30 新增 2 项 ZIP 炸弹防护用例）、`npm run build` 产物 `index-CaZc5Xeu.js` 316.47 kB + `index-BFcQahi7.css` 25.07 kB、`npm run lint` 59 文件 0 警告 0 错误；合并后 main 的 CI run 46091619128（#29）、46091670097（#30）全绿。**B-P1-04 完成 → `src/App.tsx` 修改窗口关闭**（见「跨目录修改窗口」节）。本轮按指示**不部署**：线上仍是 `4fdb6a4` 的 `index-BNKLrr6E.js`，不含 #29/#30。
>
> 2026-11-28 晚补记（最终验收）：已在 `c127737` 上完成 **V0.4 最终联合验收**（八个方向逐项实测，无 P0/P1，见 A-QA-11 与 [`docs/release-v04-final-acceptance.md`](./release-v04-final-acceptance.md)），**功能冻结**（A-FREEZE-01），并按负责人指示**重新部署**：线上产物更新为 `index-CaZc5Xeu.js` + `index-BFcQahi7.css`，字节 SHA-256 与本地 dist 一致、上一版产物 404、线上实测 #24/#25/#26/#29 均已生效（A-REL-09）。上一段的「不部署」只描述 #29/#30 合并当轮，现已过时。

| 任务 | 主责 | 状态 | 证据 / 待办 |
|---|---|---|---|
| A-P0-01 V0.4 集成验收 | A | Done | PR #5 已合入 main（2026-11-24）；`docs/release-v04-acceptance.md` 记录命令实测（205 项）、采购 v1 命中→v2 通过、劳动六情形、双模式隔离、审计闭环与篡改失败样例；缺陷清单 F-01/F-02/F-03 |
| A-P0-02 零规则守卫 | A | Done | PR #4 已合入 main（2026-11-24）；`runReview` 在启用规则数为 0（含空数组）时抛错阻断，不发审查、不存空历史；`tests/app/zero-rule-guard.test.ts` 5 项；合并后 210 项测试 + build + lint 通过 |
| A-P0-03 审计接口兼容与历史回归 | A | Done | PR #7 已合入 main（2026-11-24，`f15fc19`，未改 `src/audit/` 实现）；调用方全部为复数 `records`，无单数旧形状回退；`tests/audit/v04-compat.test.ts` 6 项（形状锁定、摘要覆盖 record 全字段但不覆盖外层 `exportedAt`、跨模式混合历史不串线、旧/新/劳动三种历史并存、51→50 内容级上限）；合并后 216 项测试 + build + lint 通过。提案文档 `docs/types-proposal-audit-record.md` 的旧单数签名已加校正说明 |
| A-P0-04 公开部署与匿名访问验证 | A | Done | 2026-11-24：Qoder Sites 发布最新 main（actionId `904b6257…`，published:true，产物 `index-ByV4SieP.js`，`index.html` SHA-256 `446e961e…4e061a`）并把访问模式切为 **`public`**（`auth_integration_status: not_required`）。匿名验证：`curl` 首页 **200**（57,527 B）、JS 资源 **200**（303,943 B）；线上实测采购样例 A 命中1/需复核1/通过4、劳动合同 `pack-employment-v1` 7 项（试用期 9 个月与违约金 20000 命中、工时/社保需复核）、保存后刷新历史仍在且条款已脱敏、「导出选中 JSON → 校验最近导出」得「校验通过：1 条记录的 SHA-256 摘要与内容一致」、fetch/xhr/websocket 请求数 0（无后端）。地址与复现步骤见 README「部署」。**局限**：移动端未用真机验证（仅有 40/48/80rem 响应式断点作部分证据）；截图因内置浏览器面板隐藏不可用，证据为匿名 curl 输出 + DOM 文本 + localStorage，未附截图。 |
| A-P1-05 劳动合同演示样例（A 交付部分） | A | Done | PR #10 已合入 main（2026-11-25，`601c0d3`）：两份明确标注虚构的劳动样例 E（边界清晰）/ F（命中 + 人工复核），`samples.ts` 加 `employment_personal` 分组与 `samplesForContractType()`；落点收敛为 `sampleContractType()` + `src/app/sampleIntake.ts`（修掉侧栏写死采购通道的缺陷，`tests/app/sample-intake.test.ts` 4 项回归，写死即红已验证）；`tests/data/samples.test.ts` +12 项（含全 6 份样例 `Finding.quote === rawText.slice(start,end)` 不变量）。**验收证据**：合并后 main 的 CI run 45640273818 → 236 项通过；浏览器实测点击样例 F → 自动切劳动模式、`pack-employment-v1 · 7/7`、命中 2/需复核 2/通过 3，两个 `<mark>` 真实偏移 264 / 405 且 `slice(offset, offset+len) === quote`（命中的是第一条正文，不是「设计意图」里同样出现「9 个月」的诱饵句，位置 136）；采购通道只有 `R-PAY/ACC/DEL/BRE/WAR`，无 `R-EMP-*`。逐条预期见 `docs/demo-employment-samples.md`，完整取证见 `docs/qa-post-merge-2026-11-25.md` |
| A-P1-05b 工作台样例列表按通道过滤 | B | Done | **已合入 main（PR #26，`e94def6`，2026-11-27）**：`src/pages/WorkbenchPage.tsx:104` 改为 `samples={samplesForContractType(mode)}`（数据层函数复用 A 在 PR #10 交付的版本）并删除过期提示「劳动合同虚构样例将在审查引擎交付并验收后提供。」；`src/App.tsx` 侧栏同步改为 `sampleGroupsForMode(mode).map(...)`（2 行，见「跨目录修改窗口」节的范围说明）。**P1-A / P1-B 同时关闭**，验收证据（390×844 同源 iframe，`display:none` 的侧栏参与判定）：采购通道样例 chips 只有 A~D、劳动通道只有 E~F；侧栏在 390px 下确实 `display:none`，但输入区已按通道给出样例 → 窄屏劳动样例不再不可达；草稿隔离实测（劳动框 0 字符 vs 采购框 640 字符，互不覆盖）；合并后 337 项测试 + build + lint 全绿 |
| A-WAIT-01 GitHub Actions 质量检查 | A | Done | PR #11 已合入 main（2026-11-25，`b654a65`）：`.github/workflows/ci.yml`，对 `main` 的 push 与 PR 触发，Node 24 + `npm ci`，test / build / lint 各自独立成步骤，`permissions: contents: read`，`timeout-minutes: 15` + concurrency。**三次运行全绿**：45637718277（PR，216 项）、45639487494（#11 合并 push）、45640273818（#10 合并 push，236 项）。注意 CI 晚于 PR #10 开出，GitHub 不给已存在的开放 PR 补跑，故 #10 的 Checks 为空，其证据取自合并后 main 的运行 |
| A-QA-07 合并后集成复核 | A | Done | 2026-11-25，基线 `601c0d3`：`npm ci` / `test`（21 files, 236 passed, 2.14s）/ `build`（`index-BYu9Sira.js` 308.16 kB、`index-DnTt4mZ2.css` 24.80 kB）/ `lint`（55 files，0 警告 0 错误）全部实测通过；五项检查（通道隔离、规则包匹配、草稿隔离、原文定位、审计历史）在真实 DOM 上取证，含 localStorage 脱敏核验（记录 5,513 B、无 `rawText`、条款正文不入库、刷新后 6/6 条仍在）。**未发现 P0**；P1 四项（B 接线 ×2、站点待重发、C 口径未回）、P2 六项见 `docs/qa-post-merge-2026-11-25.md` 第 5 节。本轮只改文档，未动业务模块 |
| A-REL-08 Qoder Sites 重发（缺陷 P1-C） | A | Done | 2026-11-26 负责人指示后执行：`npm ci && npm run build` 自 main `c14c33d`，产物 `index-BYu9Sira.js` 308,169 B（SHA-256 `24aaae76…865c57`）+ `index-DnTt4mZ2.css` 24,808 B；`webDirectory: "dist"`、`spa: false`、沿用原 projectId，actionId `da3662c1-87da-446c-b3c9-3b54b91d8ddb`，发布操作 `01a21600-2680-78e7-ba28-e8fdc7d7c736`，`published: true` / `committed: true` / `readiness: publication_completed`，访问仍为 `public`。**线上取证**：首页 200（57,527 B，引用新 JS+CSS）、JS 200 且 SHA-256 与本地 dist 一致、CSS 200、旧产物 `index-ByV4SieP.js` 404；浏览器实测侧栏 4/0/2 三分组、样例 F 自动切劳动通道 `pack-employment-v1 · 7/7`、命中 2 / 需复核 2 / 通过 3、无站外请求。**线上仍含 P1-A/P1-B**（工作台输入区未按通道过滤），演示需如实说明；线上 `index.html` 含托管侧注入的水印脚本，故其哈希与本地不同属预期 |
| B-P0-02 浏览器本地 DOCX 导入 | B | Done | **已合入 main（PR #24，`81df74c`，2026-11-27）**：新增 `src/components/docxExtract.ts`（113 行，零新依赖：`localStorage` 式的 store 方法读取 + `DecompressionStream('deflate-raw')` 手解 ZIP，只取 `word/document.xml`）与 `ContractInput.tsx` 的导入 UI。**A 的验收（异常处理 + 本地隐私）**：`MAX_DOCX_BYTES = 5 MB` 上限、非 `.docx`/超限/损坏各有中文提示；实测「假 DOCX（非 ZIP）」「中央目录损坏」「本地文件头损坏」「数据超出文件边界」「空正文」五类失败路径均只提示、**不调用 `onChange`**，草稿里的哨兵字符串原样保留；`handleFile` 首行 `e.target.value=''` 可重复选同一文件；导入中按钮禁用；提示用 `role="status"` / `role="alert"`。**隐私**：新增代码内无 `fetch`/`XMLHttpRequest`/`WebSocket`/`navigator.sendBeacon`/`eval`，实时会话 144/144 网络请求全部指向 `localhost:5173`，站外请求 0。**与 C 引擎的兼容性（详见 A-QA-09）**：6 份样例转成 DOCX 后走真实导入链路，判定与直接粘贴逐条一致、`Finding.quote === rawText.slice(start,end)` 不变量成立；表格与 run 拆分的纯文本化无损；实体（`&amp;` 等）解码正确 |
| B-P1-03 首页输入层次重排 | B | Done | **已合入 main（PR #25，`d6ff160`，2026-11-27）**：`ContractInput.tsx` 输入区顺序改为 **DOCX 导入 → 粘贴正文 → 「体验虚构样例」（默认折叠，带 `aria-expanded`）**，把虚构样例与真实合同在视觉上分层，避免用户误把演示文本当自己的合同。合并后 336 项测试 + build + lint 全绿；390px 下无横向溢出 |
| B-P0-01 审计历史「全通过」筛选误判空结果 | B | Done | **已合入 main（PR #27，`7cfb464`，2026-11-27）**：`src/components/auditView.ts` 的 `matchRiskProfile` 由「无命中且无需复核即算 clean」改为 `counts.hit === 0 && counts.needsReview === 0 && counts.pass > 0`，空 findings 的失败/占位记录不再混入「全通过」；`src/pages/AuditHistoryPage.tsx` 对 `hit+needsReview+pass === 0` 的记录渲染「未形成有效审查结论」。**实测**：审计页筛选计数「全部 9 / 全通过 1 / 含命中 5 / 含需复核 7」，其中「全通过 1」确为真实全通过记录，占位记录显示为未形成结论而非通过 |
| C-V0.4 引擎收口链（反例基线 + 8 项修复） | C | Done | **已合入 main（PR #14~#23，merge commit `a9791fc`→`9339b4c`，2026-11-27 分三批合并）**：#14 劳动反例审计基线（43 反例 + `docs/c-v04-audit-risk-list.md`）、#15 C-P0-1 付款日期点误判账期（`DATE_POINT`/`datePoint` + 引用收窄）、#16 C-P0-2 违约金理由限定句/条款范围、#17 C-P1-1/2 试用期边界与未核对项文案、#18 C-P0-3 场景守卫、#19 C-P0-4 零规则守卫、#20 E/F 口径矩阵锁定、#21 `pass` 统一不带 `severity`（= 缺陷 P2-F 的口径决策）、#22 DOCX 输出形态兼容锁定（与 B 联调）、#23 C-P1-4 软换行切断限定词（`HARD_EDGE=/[。；;\r]/`、`PARA_BREAK`）。**A 的回归结论：六份虚构样例在合并前后逐条判定零回归**（唯一预期差异是 `pass` 不再带 `severity`）；`#18`/`#19` 的占位守卫把「场景不符 5 条判定 → 1 条占位 `needs_review`」「零启用规则 0 条 → 1 条占位」，**不做成假通过**，符合 AGENTS.md 的 `needs_review` 原则 |
| A-QA-09 V0.4 二批集成复核（PR #13~#27） | A | Done | 2026-11-27，基线 `e94def6`：分四批（#13~15 / #16~17 / #18~21 / #22~23）+ B 批（#27→24→25→26）以 merge commit 合入，每批后重跑 `npm run test && npm run build && npm run lint`，**无冲突、无测试失败、无业务逻辑异常**。终态 24 文件 / 337 项通过、`index-BNKLrr6E.js` 315,624 B、CSS 24,993 B、lint 59 文件 0/0。B 的总差异 `9339b4c..e94def6` 共 10 文件 +402/−43，落在 `src/components/`、`src/pages/`、`tests/ui/` 与 `src/App.tsx` 的 5 行，未触碰 `src/types/`、`src/engine/`、`src/audit/`、`src/data/`、`package.json`、`.github/`。五项重点检查（DOCX 异常与隐私、DOCX×引擎兼容、样例分类与草稿隔离、审计筛选与统计、390px 可用性）取证见上面各 B 行与本节引言。**新发现（非阻塞）**：DOCX 解压后体积无上限（zip-bomb，归 B）——**已于 2026-11-28 由 PR #30 修复**；条款编号只认「第X条」/`1.1`，真实排版 DOCX 会落到「未形成有效审查结论」（归 C/A，演示需说明）；`ContractInput` 的 `samplesNote` 属性已无调用方（归 B）；#26 顺带改了 `src/App.tsx` 侧栏 2 行（范围说明见「跨目录修改窗口」） |
| B-P1-04 顶栏「查看上次审查结果」入口 | B | Done | **已合入 main（PR #29，merge `61075df`，2026-11-28）**：`src/App.tsx` 顶栏 `nav` 内在 `NAV_ITEMS.map` 之后新增 11 行按钮，条件 `outcome !== null && view !== 'result'`，点击 `setView('result')`，`<640px` 显示短标签「上次结果」，带 `title` 说明与规则变更横幅的配合关系。**范围核对：完全落在批准窗口内**（仅顶栏 `NAV_ITEMS` 与 `view`/`outcome` 分支），未改 `src/types/`、`OPEN_MODES`、`src/app/`、`src/audit/`、`src/engine/`、`src/data/rules/`，无新依赖，`:307` 的 `view === 'result' && outcome` 回退原样保留。**功能实测（本地 dev，真实 DOM）**：无 outcome 时入口不渲染；审查后在结果页隐藏、在工作台/审计历史显示；点击回到同一份结果（`<mark>` 仍是「7 个工作日内支付」「75 日内付款」）；切换合同场景后 `outcome` 被清、入口消失。**遗留**：该按钮无自动化用例覆盖（#29 未带测试，UI 行为仅靠本轮手工取证） |
| B-P0-02b DOCX 解压体积上限（ZIP 炸弹防护） | B | Done | **已合入 main（PR #30，merge `c127737`，2026-11-28）**：`src/components/docxExtract.ts` 新增 `MAX_DOCX_UNCOMPRESSED_BYTES = 20MB` 并导出；`ZipEntry` 增记中央目录偏移 +24 的 `uncompressedSize`，声明超限即早拒；`inflateRaw` 由 `Response.arrayBuffer()` 整包缓冲改为 `reader.read()` 流式累计，实际解压量超限即 `reader.cancel()` 并抛错——**声明造假也拦得住**。`tests/ui/docxExtract.test.ts` +2 用例（声明 30MB 直拒、声明 1000B 实际 21MB 流式截断），测试总数 337→339。**UI 实测**：投喂 339 字节的「声明 30MB」DOCX → `role="alert"` 提示「解压后正文超过 20MB 上限：文件可能异常，已中止解析。原草稿未被覆盖。」，草稿哨兵串原样保留 |
| A-QA-10 B-P1-04 与 ZIP 炸弹修复复核（PR #29、#30） | A | Done | 2026-11-28，基线 `c127737`：两枚 PR 各自单 commit、均基于 `4fdb6a4`、改动文件互不重叠（#29 只动 `src/App.tsx`；#30 只动 `src/components/docxExtract.ts` + `tests/ui/docxExtract.test.ts`），按 #29 → #30 顺序以 merge commit 合入，**每次合并后重跑三件套**：#29 后 24 文件 / 337 项、`index-BRskWr_K.js` 316.09 kB、lint 59 文件 0/0；#30 后 24 文件 / **339 项**、`index-CaZc5Xeu.js` 316.47 kB + `index-BFcQahi7.css` 25.07 kB、lint 0/0。CI 46091619128、46091670097 全绿。**未发现 P0/P1**；本轮只改 `docs/`，未动业务模块，按指示未部署。遗留：#29 无自动化用例、`samplesNote` 死属性仍未清、README 与本文档的测试数/产物名待统一更正——**已于同日随 A-QA-11 更正** |
| A-QA-11 V0.4 最终联合验收（八个方向） | A | Done | 2026-11-28，基线 `main` `c127737`，报告 [`docs/release-v04-final-acceptance.md`](./release-v04-final-acceptance.md)。**门禁**：`npm ci` 干净、24 文件 / **339 项**通过、`index-CaZc5Xeu.js` 316,473 B + `index-BFcQahi7.css` 25,070 B、lint 59 文件 0/0。**八个方向逐项实测**：① 采购 A/B/C/D = 6 项(1/1/4)、5 项(0/0/5)、5 项(0/5/0)、5 项(0/1/4)，只有 `R-PAY/ACC/DEL/BRE/WAR`；② 劳动 E 7 项全通过、F 7 项(2/2/3)，两处高亮真实偏移 **264 / 405** 且 `slice` 一致（用 `Range` 量测，`indexOf` 的 136 是诱饵句假象），2 项无可信位置如实不高亮；③ DOCX 往返文本逐字符相同（505 字符）、判定与粘贴一致，5 类异常均只提示且草稿哨兵保留，站外请求 0；④ 规则中心停用全部→v2、旧结果锁快照 + 「用新规则重新审查」、零启用审查按钮禁用、刷新恢复默认（会话内存态）；⑤ 报告页三段结构与「定位原文」可用；⑥ 历史 7→8、无 `rawText`、`clauses[].text` 全空、筛选「全部 8 / 含命中 6 / 含需复核 8 / 全通过 0」、导出 70,311 字符校验通过、篡改 `severity` 后校验失败；⑦ 上次结果入口在工作台/规则/审计显示、结果页与无 outcome 时隐藏；⑧ 390×844 iframe `scrollWidth 371 ≤ 386` 无横向溢出、侧栏 `display:none` 但劳动样例 chips 可达、窄屏审查后 2 高亮 + 定位原文可用。**结论：通过，无 P0/P1**；7 项非阻塞观察记入报告第 10 节。清理：删除本轮测试记录（8→7）、清空校验文本框、移除测试 iframe、关闭 dev server；线上验证时保存的 1 条记录删除被权限策略拦下，已如实披露 |
| A-FREEZE-01 V0.4 功能冻结 | A | Done | 2026-11-28 负责人指示：验收通过后冻结功能。不再新增功能、不改 `src/types/contract.ts`、不新增依赖、不动 `OPEN_MODES` 语义；后续仅允许文档更正、演示材料（A-07）与经批准的 P0 修复。第 10 节 P2 项（`samplesNote` 死属性、#29 无自动化用例等）一律留到赛后。B 的 `src/App.tsx` 窗口已关闭，再改需重新申请 |
| A-REL-09 V0.4 冻结版本发布与线上一致性验证 | A | Done | 2026-11-28 负责人指示后执行：自 main `c127737` 的构建产物重发 Qoder Sites，沿用原 projectId，actionId `1c453208-da60-4f40-aa26-b048802923b6`、发布操作 `01a21fc9-9623-77cf-b503-f5e4736cd287`，`published: true` / `committed: true` / `readiness: publication_completed`，访问仍 `public`、`lifecycle: active`。**字节级一致性**：线上 `index-CaZc5Xeu.js` 200 / 316,473 B / SHA-256 `e746a9f5…29409eb`、`index-BFcQahi7.css` 200 / 25,070 B / SHA-256 `af985931…c7a740f`，**均与本地 dist 完全一致**；上一版 `index-BNKLrr6E.js` **404**；首页 200 / 57,527 B（含托管水印注入，与本地 485 B 不同属预期）。**线上实测**：DOCX 导入入口 + 折叠样例（#24/#25）、采购 chips 仅 A~D / 劳动仅 E~F（#26）、样例 F 命中 2/需复核 2/通过 3 且高亮偏移 264/405 切片一致、顶栏「查看上次审查结果」在工作台显示并能回到同一份结果（#29）、审计页正常、站外请求 0。文档改动不影响产物（改文档前后两次构建产物名与哈希相同）。详见 [`docs/release-v04-final-acceptance.md`](./release-v04-final-acceptance.md) 第 13 节 |

## V0.5 P0：合同审查核心能力修复与升级（分支 `feature/core-review-upgrade-v05`，基线 `892b599`）

> 任务书：「P0任务：合同审查核心能力修复与升级」——真实工业设备采购合同只出 5 条结论，根因是系统只查条款存在性、不查风险。
> 完整交付报告：[`docs/p0-core-review-upgrade-report.md`](./p0-core-review-upgrade-report.md)；冻结类型文件的增量提案：[`docs/types-proposal-core-review-v05.md`](./types-proposal-core-review-v05.md)；五个集成接口约定：[`docs/v05-integration-interfaces.md`](./v05-integration-interfaces.md)。
> **当前状态：代码与测试完成，未提交、未推送、未开 PR、未部署**，等负责人指令。
>
> **质量基线（工作区实测，2026-11-28）**：`npm run test` 26 个文件 **381 项**通过；`npm run build` tsc 通过 + `index-CFjKsI0u.js` 414.71 kB（gzip 130.99 kB）+ `index-BFcQahi7.css` 25.07 kB；`npm run lint` 78 文件 0 警告 0 错误。回归 8 场景 72 条人工预期风险：检出 72 / 漏报 0 / 误报 0 / 未对照命中 0 → 召回 1.000、精确 1.000、定位 1.000。同一批用例在 HEAD 代码上跑：**检出 9 / 漏报 63 / 召回 0.125**。集成接缝尚未被页面 import，因此产物哈希与接缝加入前一致（`index-CFjKsI0u.js`），本地链路零影响。

| 任务 | 主责 | 状态 | 证据 / 待办 |
|---|---|---|---|
| P0-1 全链路架构审计与根因定位 | A | Review | 七项根因逐条附证据（`docs/p0-core-review-upgrade-report.md` 第一节）；关键取证：HEAD 跑密集合同 6 条结论且 5 阶段事件全 `success`、5 条规则全部有产出 → **「只有 5 项」不是链路丢失，是规则包只有 5 条且维度不足**；全仓 `src/` 无 `fetch`/`XHR`/`WebSocket` → 语义层此前根本不存在 |
| P0-2 确定性逻辑校验层 | C（A 代写） | Review | 新增 `src/engine/numbers.ts`（阿拉伯+中文数字、大写金额、量级、行项目抽取）、`src/engine/logic/amounts.ts`（分项×数量、价税合计、大写与数字互校、付款比例勾稽、附件清单一致性）、`src/engine/logic/dates.ts`（交付-验收-付款先后与倒挂、起止日期）。密集合同实证：947,000+123,110 ≠ 1,000,500 且与大写不符 → R-AMO-006 命中（`tests/engine/reviewer.test.ts` + 回归 A/H 系列） |
| P0-3 规则引擎升级（含四点名缺陷） | C（A 代写） | Review | 新增 `src/engine/sections.ts`（「第X条 + 3.1/3.2」合并成段 + 标题命中优先锚定，修 R-DEL-003 错锚付款条款）、`src/engine/patterns/riskPatterns.ts`（514 行风险模式表）、`evaluators/required.ts` 改造（存在性 → 存在性+明确性+实质安排，修 R-ACC-002）、`evaluators/clauseBalance.ts`（双方比率/上限/单方解除权，修 R-BRE-004）、`evaluators/statuteCeiling.ts`（试用期分档、工资 80%、竞业期限、加班上限）。回归测试逐项守：`tests/engine/required.test.ts` 20 项、`tests/engine/reviewer.test.ts` 20 项、`tests/engine/payment.test.ts` 30 项 |
| P0-4 跨条款关联层（任务书「AI 语义升级」的落地口径） | C（A 代写） | Review | 新增 `src/engine/semantic/crossCheck.ts`（义务无救济、含税口径冲突、仲裁∥诉讼并存、开放表述与签署栏）。**如实说明**：受「纯浏览器、无后端、无 API Key、文本不上传」约束，本层是确定性跨条款规则而非大模型调用，界面与文档统一称「跨条款关联」，不写「AI 审查」；报告第二节记录该取舍 |
| P0-5 结果聚合、去重与可追溯 | A/C | Review | `src/engine/reviewer.ts` `aggregate()`：只合并真重复（`ruleId+decision+偏移+结论前缀`）、存在性 pass 不吞同条款实质风险、命中→需复核→通过 + 同级按风险等级/原文位置、补 `source`/`riskCategory`、pass 不携带 `severity`。`src/app/reviewFlow.ts`：review 事件摘要与 meta 写明「执行 N 条启用规则，产生 M 条结果（确定性 x · 规则 y · 跨条款 z）」，report 事件补三类计数。测试：`tests/engine/consistency.test.ts` 11 项（含三层之和等于结论数）、`tests/app/modes.test.ts` 14 项（含 V0.4 形状旧规则包仍可加载） |
| P0-6 结果页展示全部后端结论与能力声明 | B（A 代写） | Review | `src/components/FindingCard.tsx` 层标签 + 风险性质标签 + 「依据线索（需核对现行有效文本，不构成违法认定）」行；`src/pages/ResultPage.tsx` 三层执行计数条、`coverage.semantic === 0` 时 amber 能力受限提示「不能据此认为合同不存在其他风险」、无 `coverage` 的旧结果显式说明；`src/components/RuleEditor.tsx` 新 kind 中文名 + `thresholdRatio` 编辑 + `statuteRefs` 只读。**浏览器实测**：密集合同 33 条结论全部渲染（13 命中/11 需复核/9 通过，与计数之和一致，前端未截断），22 个「定位原文」可用、24 处 `<mark>`，控制台无 error/warning |
| P0-7 独立回归测试目录与指标体系 | A | Review | 新增 `tests/regression/`（`harness.ts` 判定函数 + 8 个场景 + `metrics.test.ts`）。硬条件：偏移可原样回查、已声明禁用写法零命中；优化目标（内部口径，不对外宣称成果）：召回 ≥0.90、精确 ≥0.85。反编造守卫：`tests/engine/statuteRefs.ts` 用 Vite `?raw` 模块扫描引擎与规则包源码，逐字核对每条结论的 `basisRefs`，`REF_SHAPE` 拦住「《某法》相关规定」这类无法核对的写法 |
| P0-8 规则包扩容 | C（A 代写） | Review | `pack-mfg-demo` v1 5 条 → **v2 18 条**（修复 R-PAY-001/ACC-002/DEL-003/BRE-004/WAR-005，新增 R-AMO-006、R-DAT-007、R-BAL-008、R-CHG-009、R-EXM-010、R-DSP-011、R-ATT-012、R-PAY-017、R-PRC-018、R-SEM-013~016）；`pack-employment-v1` v1 7 条 → **v2 18 条**（修复 R-EMP-001~005，新增 R-EMP-008~018）。`rules.ts` 加 `RULE_KINDS`/`TARGETS`/`TARGETS_BY_TYPE`/`KINDS_BY_TYPE`/`KIND_TARGETS`/`RATIO_KINDS` 登记表与跨场景复制守卫 |
| P0-9 冻结类型文件的增量提案 | A 提案，B/C 待追认 | Todo | `src/types/contract.ts` 纯增量（+5 RuleKind、+10 RuleTarget、`Rule.thresholdRatio?`/`statuteRefs?`、`basisType` 加宽、`Finding.source?`/`riskCategory?`/`basisRefs?`、`ReviewResult.coverage?`）。`docs/types-proposal-core-review-v05.md` 第 4 节列出请 B、C 复核的具体位置（`rules.ts` 登记表与 `validateRulePack:163-215`、`reviewer.ts` 的 `default` 分支）。任一字段不接受可单独回退类型改动，不影响其余修复 |
| P0-10 集成接口①：法律知识库查询接口 | A 定接缝，B 提供实现 | Review | A 侧只声明结构化类型 `LegalKb`（`src/types/integration.ts` 第 1 节），**不 import** B 的 `src/legal/query.ts`，因此本分支在 B 合入前后都能编译。适配器 `src/app/legalBasis.ts` 统一口径：简称→全称、阿拉伯条号→中文条号（`toCnArticleNumber`）、`RISK_TYPE_BY_TARGET` 把引擎 15 个 target 对齐 B 的 19 个 riskType。实测覆盖度：引擎 39 条去重条文线索中 **23 条可在 B 库唯一命中、16 条命中不到**，逐条清单已写进 `docs/v05-integration-interfaces.md` 第 1.3 节交 B 处理。发现并规避 B 侧真实缺陷：`searchLegal` 是**包含**匹配，「第十九条」会同时命中「第二十九条」，A 改为精确等值 |
| P0-11 集成接口②③：AI 输入输出结构与开关 | A 定契约，C 实现 provider | Review | `AiReviewProvider{ egress, label, review(req), maxInputChars? }` + `AiFindingDraft`（收紧：无 `pass`、无 `basisRefs`，模型自述法条走 `claimedBasisRefs`）。开关 `AiIntegrationProfile{ mode, provider?, consent?, timeoutMs?, kb? }` 默认 `off`：关闭时 provider 调用次数为 0、列表与本地逐条一致（测试锁定）。`egress==='server'` 未同意 → `consent_required` 直接降级；正文超过 `maxInputChars` → **不静默截断再调用**，按 `truncated` 显式声明。超时 `AbortController` + `Promise.race`，provider 挂起不拖住本地结果 |
| P0-12 集成接口④：本地与 AI 结果合并去重 | A | Review | `mergeAiFindings()` 七条规则（`docs/v05-integration-interfaces.md` 第 4 节）：区间重叠**且**同风险性质/同结论主干才算重复；`pass` 不掩盖 AI 的实质风险；同一条款的独立风险各自保留；折叠时 AI 建议以「（AI 补充：…）」并入而不丢信息；排序为 命中→需复核→通过、同级高风险优先、**同级本地在 AI 之前**、再按原文位置；丢弃条目逐条带中文原因计入 `merge.aiRejected`，不静默过滤。`tests/app/integration.test.ts` 覆盖全部 7 条 + 顺序断言 `['L1','AI-2','AI-1','L3','L2']` |
| P0-13 集成接口⑤：依据/证据/审计兼容 | A | Review | 三级核验 `verified`（可给链接+核验日期，仍不写「违法」）/`stale`（效力状态变化，警示不给链接）/`unresolved`（库里没有或未注入，明示人工核对，**绝不拼造 URL**）；AI 结论沿用同一偏移不变量 `rawText.slice(start,end)===quote`（实测把 `start` 改成错误偏移后仍被拒绝，不产生错位高亮）；`IntegratedReview.result` 与本地 `outcome.result` 是**同一对象引用**，历史保存、时间轴、SHA-256 导出链路零改动，AI 结论只在旁路 `findings` 与 `coverage.ai`；AI 事件复用冻结的 `stage:'review'` 并把 `aiStatus`/`aiAccepted`/`aiRejected`/`aiEgress` 写入标量 `meta`。**接缝尚未接页面**：`App.tsx` 开关状态与 `ResultPage` 改读 `integrated.findings` 留给集成 PR（等 B 的 KB 与 C 的 provider 到位） |


## V0.5 最终交付收口（2026-11-29，B 代管，A 授权）

| 编号 | 负责 | 状态 | 备注 |
|---|---|---|---|
| D-01 PR #36 审查与合入 | B | Done | 独立复核合并结果：752 条 / 13 部 / 0 重复 / c-kb 655 条全部带 sha256+快照且文件存在 / b-core 97 条 verifiedAt 完整 / risk-mapping 82 引用全部可解析。发现并修复阻塞缺陷 `f2f7020`（`audit-legal-coverage.mjs` 在干净检出写 `test-output/` ENOENT，导致 coverage.test 在 CI 必挂）后以 fast-forward 合入集成分支。**跨目录修改追认**：`src/legal/query.ts` 仅追加可选类型字段（无行为变化，注入契约 `LegalKb` 不变），`tests/legal/*` 为新增测试，均在授权范围内。 |
| D-02 全量门禁（修复后 HEAD `f2f7020`） | B | Done | `npm ci` 干净安装；`node legal-kb/scripts/validate-legal-kb.mjs` 18 快照哈希全过；`npm run verify:legal` = 数据 schema + merge:check（97+655=752，重复 85/85 文本一致）；`npm run test` **36 文件 512 passed / 1 skipped**；`npm run lint` 108 文件 0 警告 0 错误；`npm run build` 通过。 |
| D-03 引擎能力回归确认 | B | Done | 8 份独立虚构合同加严验收与 PR #35 基线逐项一致：**recall 0.839 / precision 0.875 / 定位率 0.962 / 违禁断言 0**；既有 72 条回归门槛全绿。知识库合并不触碰 `src/engine/` 判定路径，无回退。 |
| D-04 功能面验证（生产构建） | B | Done | 首屏 mount 103ms、样例审查提交→结果渲染 22ms、390px 无横向溢出；产物 JS 1.06MB（**gzip 0.22MB**）+ CSS 27KB（gzip 6KB），法条库随包本地加载、零网络请求。法律依据链取证：劳动样例 5/5 `basisRefs` 对合并库全部 `verified`（含 2025 修订新条文与嵌套书名号司法解释），`FindingCard` verified 才渲染外链、stale/unresolved 只给文字，全 external 链接 `noopener noreferrer`。DOCX/规则中心/审计历史由对应测试套件锁定。 |
| D-05 AI 禁用与不外发确认 | B | Done | `AI_ENHANCEMENT_OPEN = false` 为编译期常量（`src/app/aiProvider.ts:72`），构建产物中 AI 入口恒为置灰「暂未开放」，无路径可开启；`src/` 全量扫描无 `fetch/XHR/sendBeacon` 业务调用（dist 中唯一 fetch 是 vite 模块预加载 polyfill，同源）；合同正文仅 localStorage，隐私文案「浏览器本地处理 · 不上传」与实现一致。 |
| D-06 文档口径统一与本表更新 | B | Done | README 已为 512 项 / 752 条口径（A 于 #36 内更新，B 复核数字与实测一致）；最终验收报告 `docs/b-v05-final-delivery-acceptance.md`；PR #34 描述稿 `docs/pr-34-final-description.md`。 |
| D-07 合并 main、发布原站点与线上取证 | A | Done | PR #34 标题与描述改为最终交付口径后合并 `main`（`1161bad`，树 = `f8d86d0`）；CI 在 `f8d86d0` 与 `main` push 双双全绿。在 `main` 上 `npm ci && npm run build` 发布**原站点**（同 projectId/siteId/host，未新建、未改访问策略）：线上 `index-BmZkDCnd.js` 与 `index-DXm5NXxd.css` 的 SHA-256、字节数与本地 dist 逐字节一致；线上产物内 `verifiedAt=2026-11-28` 命中 752 次、`c-kb` 655 次，752 条库确认随包发布。浏览器实测双通道（采购样例 A → 20 项；个人劳动合同样例 F → 18 项，立场「劳动者立场 · 可用」），法律依据卡带 flk.npc.gov.cn verified 外链，AI 开关置灰「暂未开放」，两轮审查后按 xhr/fetch/websocket 过滤网络请求为 **0**。差异登记见 `docs/final-integration-report.md` §14.3（样例 F 社保卡是「未定位原文」的 needs_review，按不伪造引用约束不带法律依据行）。 |

| D-08 V0.5.1 试用期热修合并、重发与正式冻结 | A | Done | 负责人批准以 `3436476` 为验收基线后：PR #38 合并 `main`（`b2c60cf`，CI run `46272979966` success）。在 `main` 上重跑五道门禁：`npm run test` **534 passed / 1 skipped（36 文件）**、`npm run build`、`npm run lint`（108 文件 0/0）、`npm run verify:legal`（`laws=13 articles=752 risks=19` + `merge:check ok`）、`validate-legal-kb`（18 快照 / 740 条文 / 183 引用）。发布**原站点**（同 projectId/siteId，未新建、访问仍 `public`），actionId `d49e38b0-…`、发布操作 `01a227b6-c47f-7c34-b86b-e1bdab454a8f`、`published: true` / `committed: true`。**线上一致性**：`index-DjOD4XFh.js` 200 / 1,113,837 B / SHA-256 `d79e3273…7d11ea` 与本地 dist 逐字节一致，CSS 同 V0.5 哈希，旧 `index-BmZkDCnd.js` 404；线上 JS 内 `verifiedAt=2026-11-28` 命中 752 次、`c-kb` 655 次。**双通道**：粘贴与 DOCX 导入同一份 335 字合同均得「检查结果（18 项）= 命中 0 / 需复核 12 / 通过 6」，收口一/二/三逐项复现；站外请求 0、AI 仍「暂未开放」。回归 72 条（召回 1 / 精确 0.976 / 定位 1）与 B 的 8 份加严验收（0.839 / 0.875 / 0.962 / forbiddenHits 0）**逐项未漂移**。**正式冻结**：测试数量口径 512→534 已写入 README，标签 `v0.5.1-competition-freeze` 指向本次文档提交后的 `main` HEAD；此后不再新增功能、不做非阻塞修复（已知局限 4 项见验收报告第 7 节）。取证全文见 [`docs/release-v051-acceptance.md`](./release-v051-acceptance.md) |

## 未开始

| 任务 | 主责 |
|---|---|
| A-07 演示材料 | A |
| 两次审查结果差异对比视图 | A/B |
| I-1 把接缝接进页面（开关 UI + `ResultPage` 读 `integrated.findings` + 保存历史时追加 `integrated.events`） | A（UI 需 B 的页面配合） |
| I-2 注入 B 的 `searchLegal` / `articlesForRisk`，把第 1.3 节的 16 条未命中条文补齐或明确「不收录」 | B |
| I-3 按 `AiReviewProvider` 契约交付 provider + 自带假响应单测（不联网） | C |
| I-4 定「AI 从哪里调用」：Qoder Sites Function + Secret（正文离开浏览器，隐私声明需改写）／浏览器内本地模型／本版把「AI 增强」定义为 C 的本地深度分析模块 | **负责人决策** |

> 协作现状（2026-11-28）：B 的知识库在 `origin/feat/b-legal-kb`（commit `c720807`，10 部法源 / 97 条已核验原文 / 19 类风险映射，10 项测试，**尚未开 PR**）；C 的 AI 模块**尚无分支推送**，`docs/v05-integration-interfaces.md` 第 2 节即为其接口约定。A 侧接缝已按「不重复开发 B/C」原则用结构化类型 + 注入完成，双方合入前本分支照样编译通过。

> B-P1-04 审查结果返回入口已于 2026-11-28 随 PR #29（merge `61075df`）合入 main，移出未开始列表；`src/App.tsx` 修改窗口同步关闭。

> B-01~B-06 四页面（PR #3）与 C-01~C-06（`feature/engine-v02`）已于 2026-11-23 合入 main，移出未开始列表。
> A-06 集成测试与部署已于 2026-11-24 随 A-P0-03（216 项测试全绿）与 A-P0-04（公网地址 + 匿名访问实测）完成，移出未开始列表。

## 跨目录修改窗口（负责人批准）

`src/App.tsx` 由 A 建立、PR #3 之后退化为「顶栏 + 侧栏 + 页面编排」的外壳，AGENTS.md 的目录归属表没有把它划给任何一方，因此非 A 的改动需先取得窗口批准。本节是批准记录，也是 A 在同一时间不碰该文件的承诺。

| 编号 | 申请人 | 批准 | 允许改动范围 | 状态 |
|---|---|---|---|---|
| B-P1-04 审查结果返回入口与规则变更提醒 | B（`n3xlz`） | 负责人 A，2026-11-26 | `src/App.tsx` **仅限**与「上次结果入口 / 场景切换清理 / 重审提醒」相关的编排代码（顶栏 `NAV_ITEMS`、`view` 与 `outcome` 的分支）；`src/pages/ResultPage.tsx`、`src/pages/RuleCenterPage.tsx` 按 B 任务书原范围 | **已关闭（2026-11-28）**：PR #29 已合入 main（merge `61075df`），改动仅 `src/App.tsx` +11/−0 且全部落在批准范围内（顶栏 `NAV_ITEMS` 之后的 `outcome`/`view` 分支），A 已复核并实测通过。窗口关闭后 A 恢复对 `src/App.tsx` 的修改权；B 若需再改该文件，须在本表新增一行重新申请 |

**窗口内的约束**（沿用 AGENTS.md，不因批准而放宽）：不改 `src/types/contract.ts`（已冻结）、`OPEN_MODES` 语义、`src/app/`、`src/audit/`、`src/engine/`、`src/data/rules/`；不新增依赖；PR 描述里写明跨目录原因；合并前在最新 `main` 上 rebase 并跑 `npm run test && npm run build && npm run lint`。

**A 的对等承诺**：窗口期内 A 不修改 `src/App.tsx`，A 的改动限于 `docs/`、`src/app/`、`src/audit/`、`tests/app|audit|data`。若 A 必须先动 `App.tsx`，会在上表追加日期并提前说明。**窗口已于 2026-11-28 随 PR #29 合入而关闭**，该承诺同时解除；此表保留为历史记录，后续任何非 A 的 `App.tsx` 改动需新增一行重新申请。

**已核对的现状，B 不必重复实现**：

- 「切换合同场景后清除旧结果」已由 `src/App.tsx:126-134` 的 `switchMode` 做到（清 `outcome` / `reviewedText` / `reviewError` 并回工作台），输入草稿仍按通道各自保留。
- 「规则已变更需重新审查」已由 `src/App.tsx:117-120` 计算 `rulesChangedSinceReview`、`src/pages/ResultPage.tsx:82-91` 渲染提示；旧结果按审查时锁定的规则快照原样保留、不自动重算。
- 因此 B-P1-04 的实际缺口是顶栏没有「查看上次审查结果」入口：从结果页点「规则中心」或「审查工作台」后 `outcome` 仍在，但结果页不可达，只能重新审查。请在有 `outcome` 时给出入口、无 `outcome` 时隐藏或禁用，并保持 `view === 'result' && outcome` 的现有回退。
- 撞车提醒已落地：`feature/b-sample-channel-filter`（PR #26）于 2026-11-27 合入 main，同样改了 `src/App.tsx`——侧栏样例分组由 `sampleGroups.map(...)` 换成 `sampleGroupsForMode(mode).map(...)`（`src/App.tsx` 的 import 增删 2 行 + `:228` 的渲染 1 行，该文件净 +2/−3）。**过程记录（不追责，仅留痕）**：当时批准的范围写的是「仅限上次结果入口 / 场景切换清理 / 重审提醒」，#26 这两行不在字面范围内，但改动最小、与 B-P1-04 无功能重叠、且是修 P1-A/P1-B 的必要接线，A 验收通过未要求回退。**对 B-P1-04 的影响**：`switchMode` 从 `:127-135` 平移到 `:126-134`、`rulesChangedSinceReview` 从 `:118-121` 到 `:117-120`、`<aside>` 从 `:227` 到 `:226`，B 请在最新 `main`（`e94def6`）上 rebase 后重新定位行号；窗口本身仍开放，范围不变。

## 已知限制（演示时必须如实说明）

- 条款切分只认「第X条」「1.1」式行首编号（`src/engine/parser.ts:19-20` 的 `HEADING_RE`），其他排版返回 `needs_review`。**2026-11-27 与 DOCX 导入的实际后果**：真实合同常见的「一、」「（一）」「1、」编号在 `HEADING_RE` 里不认，若整篇一个编号都不匹配，`src/engine/reviewer.ts` 的 `numbered.length === 0` 守卫会产出一条 `ruleId: '-'` 的占位 `needs_review`，界面显示「未形成有效审查结论」——**不会假装通过**，但演示用 DOCX 必须带「第X条」式编号，否则拿不到逐条结果。**V0.5 改善**：父标题「第三条 交付」与其 3.1/3.2 子条款现由 `src/engine/sections.ts` 合并成一个检查段，主题锚定改为「标题命中 ≫ 正文顺带提及」打分，不再出现「把付款条款里的『验收合格后』当成验收条款」的错锚；但中文序号编号仍不支持。
- 期限数字：付款天数仍只认阿拉伯数字，「柒拾伍日」不识别。**V0.5 已扩**：大写金额（壹佰万零伍佰元整）已参与金额勾稽与「大小写不一致」判定，「元/万元」量级不换算、量级可疑时转人工复核。
- 「工作日」与「自然日」不换算，工作日口径直接转人工复核（V0.5 会同时给出「口径不明」与「90 个自然日超阈」两条独立结论，不再二选一）。
- ~~必备条款检查是关键词形式检查~~ **V0.5 已改**：`required_clause` 从「命中字样即通过」升级为「存在性 + 明确性 + 实质安排」——单方标准、随时复检且次数不限、无整改期限、设定义务却无救济，都会给出独立结论；同一条款的 pass 不再掩盖实质风险。仍须如实说明：这是模式匹配，**不代表条款完整合法**，命中只说明「文中有相应表述且安排可执行性存疑」，最终定性仍需人工。
- **「跨条款关联」不是大模型**（V0.5）：第三层是本项目自研的确定性跨条款分析（义务↔救济、含税口径冲突、仲裁∥诉讼并存、开放表述与签署栏），不调用任何外部模型、不上传文本。它能覆盖已预设的关联模式，**不能**理解自由文本的隐含语义；未覆盖的语义风险由 `coverage.semantic` 计数与界面能力受限提示如实暴露，绝不把未审查的内容标记为安全。
- **法律依据只是线索，不是认定**（V0.5）：`statute_reference` 规则的条文号全部静态声明在 `src/engine/patterns/riskPatterns.ts`、执行器与规则包 JSON 里，运行时不拼接、不生成；项目不内置条文文本，也不判断时效与司法解释适用。所有 `legal_suspect` 结论必须人工核对现行有效文本，界面固定显示限定语，本版绝不输出「已认定违法」。普通商业风险（付款期限偏长、验收无期限、双方不对等）标为 `commercial_risk` / `consistency_error`，`basisType` 为 `internal_policy`。
- **回归指标是自评口径**（V0.5）：`tests/regression/` 的 8 场景 72 条预期风险由本项目人工撰写，判定函数允许几种等价表述（放宽片段会让召回率虚高）；90%／85% 是内部优化目标，**不是对外宣称的成果**。V0.4 基线召回 0.125 与 V0.5 的 1.000 用同一份清单、同一套判定函数测得，B、C 可直接复核或加严。
- **劳动通道的确定性层偏薄**（V0.5）：只有 R-EMP-015 一条数值核对（劳动报酬大小写/分项一致），无可比数额时不产出，因此样例 F 与四个劳动回归场景显示「确定性计算 0 项」——这是如实显示，不是缺陷掩盖。
- **AI 增强尚未真正可用**（V0.5，2026-11-28）：接口、开关、校验、合并、降级与 31 项契约测试都在本分支，但**没有任何页面 import 这条链路**（构建产物哈希与接缝加入前一致即为证据），且 C 的 provider 未推分支。当前版本对外仍是「本地三层审查」，界面不得出现「AI 已审查」字样。更根本的阻塞是**部署形态**：站点是纯静态托管，AGENTS.md 与 V0.1 规范都禁止把 API Key 放进前端源码或浏览器可读环境变量，而「文本只在浏览器本地处理、不上传」是已写进 README 与结果页的隐私承诺——要接外部模型就必须选一条路线（见上表 I-4），这属负责人决策，不由 A 单方面改写隐私声明。
- 与 B 的知识库对接口径存在**已量化的缺口**（V0.5）：引擎 39 条条文线索中 16 条在 B 的 97 条原文里命中不到（4 条法律未收录 + 12 条条文未收录），未命中一律按 `unresolved` 显示「未能在法律知识库中核验」，不给链接、不冒充已核验；另需注意 B 的 `searchLegal` 对 `lawName`/`article` 是包含匹配，A 侧已改精确等值以免「第十九条」误配「第二十九条」，建议 B 收口。
- 审查模式：比赛版开放「制造业采购合同 + 采购方立场」与「劳动合同 + 劳动者立场」（`OPEN_MODES`，2026-11-23 集成 PR 开启）。供应商立场无专属规则包，`runReview` 直接拒绝，改规则包立场标签不能绕过；采购与劳动规则在运行时互相隔离，混包直接拒绝，绝不套用对方规则。~~劳动规则依据仍是模拟企业内部规则~~ **V0.5**：劳动包已挂《劳动合同法》第9/19/20/23/24/36/41/44/54 条等可核验线索，但仍是「依据线索 + 人工核对」口径，不构成违法认定；采购包多数规则仍是 `internal_policy`（企业内部模板要求）。
- 规则包必须声明 `contractType` 与 `partySide`，运行时校验不通过即阻止审查；界面必须显示所用规则包名称与版本，不能声称已适配所有立场。
- 审计历史存于本机 localStorage（键 `contractguard.audit.v1`，上限 50 条），不保存完整合同原文、不同步云端；换电脑或无痕模式看不到历史。
- 导出 JSON 的 SHA-256 摘要只能证明「导出后文件未被改动」，不是法律意义上的可信存证，也不防导出前的伪造。摘要范围为整条记录（含事件与规则包快照），**不含外层导出时间戳 `exportedAt`**。
- 站点已切为公网可访问：任何拿到链接的人都能打开页面。审查文本只在浏览器本地处理、不上传服务器，服务器侧也不保存历史记录；对外分享时仍应提醒使用者粘贴前隐去姓名、证号等个人信息。
- 托管侧会在线上页面注入一个站点水印角标（可点击隐藏、不写持久存储，刷新后重现），因此线上 `index.html` 比本地构建大约 57 kB、哈希与本地不同；这是托管平台行为，不是应用代码，演示时可提前说明。
- DOCX 导入只在浏览器本地解析（`src/components/docxExtract.ts`，手解 ZIP + `DecompressionStream`，只读 `word/document.xml`），有 5 MB 文件上限；**2026-11-28（PR #30）起另有 20 MB「解压后体积」上限**：中央目录声明超限即早拒，声明造假时也在流式解压中累计到上限就中止，zip-bomb 内存放大风险已收口。仍需说明：解析失败或超限时不会覆盖已输入的草稿，界面会提示「原草稿未被覆盖」。
- DOCX 纯文本化会丢掉 Word 里的排版语义（分栏、文本框、脚注、批注、修订痕迹、表格结构以外的对齐关系），提取出的正文顺序不保证与视觉阅读顺序完全一致；因此导入后界面要求用户**人工确认正文完整**再审查，审查结论仍以粘贴/导入的那段文本为准。
- `src/components/ContractInput.tsx` 的 `samplesNote` 属性在 PR #26 删除过期提示后已无调用方传入，属实际无效的死属性（P2，归 B）：下次改动该组件时可一并清掉，勿在演示前单独为此开 PR。
- ~~线上版本已对齐冻结版本：2026-11-28 发布 `c127737` 的构建（`index-CaZc5Xeu.js` + `index-BFcQahi7.css`）~~ → ~~2026-11-29 已由 V0.5 取代（`main` @ `1161bad` / `index-BmZkDCnd.js`）~~ → **2026-11-29 晚再由 V0.5.1 取代**：线上为 `main` @ `b2c60cf` 的构建（`index-DjOD4XFh.js` + `index-DXm5NXxd.css`），线上字节与 SHA-256 与本地 dist 逐字节一致，`index-BmZkDCnd.js` 已 404（D-08 / `docs/release-v051-acceptance.md`）。线上与 `main` 一致这条限制仍成立；**V0.5.1 起为正式冻结**，赛后若再改动源码，须重新走三件套 + 重发 + 线上取证流程。
- ~~**V0.5 已集成、未合 main、未上线**~~（2026-11-29 更新）：三层引擎、规则包扩容、知识库 97→752 条合并（PR #35、#36）已合入集成分支 `feature/final-integration-v05`（`f2f7020`），**PR #34（集成分支 → main）待 A 审批合并**。线上与 `main` 仍是 V0.4 冻结版；演示 V0.5 能力须跑集成分支本地构建（`npm run build && npm run preview` 或 `npm run dev`），不能引用公网地址；公网版本仍是 6 条结论那份，演示时需说明差异。
  → **该条已失效并解除（2026-11-29 D-07）**：PR #34 按最终交付口径合并 `main`（`1161bad`），V0.5 已发布至原站点公网地址，`main` / 线上 / 冻结 tag 三者对齐，演示可直接用公网站点，无需本地构建。仍需在演示中说明的边界改为：条款切分只认「第X条 / 1.1」、法律依据=线索非认定、供应商立场与 AI 增强未开放、对外召回指标用加严口径 0.839 并注明口径。
