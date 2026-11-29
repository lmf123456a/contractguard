# ContractGuard V0.5 最终集成报告（A）

- 集成分支：`feature/final-integration-v05`（本地，尚未推送）
- 基线：`origin/main` = `c720807`（B 的法律知识库 P0）；V0.4 冻结点 = `892b599`
- 本报告所有数字均来自本次实际执行的命令与浏览器操作，未接入的能力一律不写「已支持」。
- 核验时间：2026-11-28；§13 与 §1/§7/§9/§12 的知识库数字于 2026-11-29 在 `feat/legal-kb-merge-v05`（基线 `dd47084`）复跑更新。

## 1. B / C 交付物审查结果

| 交付物 | 来源 | 审查结论 | 处理 |
| --- | --- | --- | --- |
| 法律知识库（10 部法源 / 97 条核验原文 / 19 类风险映射 + `src/legal` 查询模块） | B，已在 `origin/main`（`c720807`） | `npm run verify:legal` 通过：`laws=10 articles=97 risks=19`；条文含 `status`、`effectiveDate`、`sourceUrl`、`verifiedAt`，可支撑「官方来源」展示 | 已接入，唯一注入点 `src/app/legalKb.ts:14`；查询接口保持 B 的原样，未改名 |
| PR #33 独立 AI 增强模块（`src/ai-review/` + `server/ai-review-server.ts`） | C，分支 `feat/c-ai-review`，GitHub 状态 **OPEN** | 服务端调用、Prompt 构造、JSON 解析、原文逐字校验、法条白名单、超时与降级、密钥管理均实现且可用；**合同正文中的提示词注入已有围栏**（`buildMessages` 每次调用生成不同围栏、正文声明为数据、法条白名单排在正文之前，见 `tests/ai-review/server-hardening.test.ts:185` 起） | 已合并进集成分支（merge `e14bd74`）并追加加固提交（`eaef3d2` + 本次 2 处修复），详见 §2 |
| PR #32 独立法律知识库（自称 740 条 / 40 类风险映射） | C，分支 `feat/c-legal-kb`，GitHub 状态 **OPEN** | 快照 sha256 校验报 20 项 mismatch，根因是 C 首次提交时 `core.autocrlf=input` 把 10 份快照的 CRLF 归一化成 LF 存进 blob（`legal-kb/.gitattributes` 的 `* -text` 晚一个提交加入且未 renormalize），而 `sources.json` 固化的是原始下载字节。修复：9 份按原 URL 重抓即逐字节命中，`presidential-order-25` 原页已改版，穷举「唯一缺 CR 的那一行」365 种候选命中清单 sha256；逐份核验去 CR 后正文一字未改。**校验逻辑一行未改、未放宽** | **A 已接管并完成数据层合并**（见 §13）：运行时库 97 → **752 条 / 13 部**，只收录互补条文；`src/legal/query.ts` 接口未改名、`risk-mapping.json` 未改。GitHub 上的 PR #32 仍 OPEN，未直接合并该 PR |
| PR #35 B 的 V0.5 独立验收（8 份全新合同 + 引擎修复 + 验收报告） | B，分支 `accept/b-v05-final`，GitHub 状态 **MERGED**（`82eb8d0`） | 改动严格限定在 `src/engine/` + `tests/` + `docs/`，未触碰 App.tsx / AI 模块 / 共享类型 / 部署配置；6 处引擎修复全部是通用正则与校验维度（附件期限冲突、数量调整×总价静态、ISO 日期与交付↔签订先后、行金额前缀、比例合计排除非付款百分比、4 处措辞窗口放宽），无样例硬编码；把此前宽松的既有断言改为限定 ruleId 的更严写法；A 独立复跑验收脚本得到同一组数字，并验证**回退 `src/engine/` 到修复前同一批用例即失败、召回从 0.839 降到 0.581 且 B7 干净合同出现 1 处误报**——证明修复真实生效而非标注放水 | 已合入集成分支；D-01～D-04 四项剩余漏报作为公开边界保留，不强行补齐 |

## 2. PR #33 审查中发现并修复的问题

| 问题 | 证据 | 修复 |
| --- | --- | --- |
| 请求体持续超限时先 `req.destroy()` 再发响应，客户端拿到连接重置而不是 413，前端无法区分「正文太大」和「服务不可用」 | 桩上游 + 真实代理，5.7MB 正文：修复前 `HTTP 100` 且无响应体 | `server/ai-review-server.ts:294` 只拒绝不抢先断开，`res.once('finish', …)` 写完后断开；错误码改用 `text_too_long`。修复后 1.2MB / 5.7MB 均返回 `HTTP 413 {"status":"error","error":{"code":"text_too_long"}}`，随后正常调用仍 200 |
| 代理自身 5xx 且响应体不是约定结构（例如 vite 转发失败返回纯文本）被标成「AI 返回结构不符合约定」 | 浏览器实测：未启动代理时结果为「返回不可用」 | `src/app/aiProvider.ts:229` 起，500/502/503/504 且结构非法一律降级为「调用失败：AI 审查服务不可用，请确认代理服务已启动」；400 一类的结构非法仍报「不符合约定」 |
| AI 结论折叠进本地卡片时丢弃模型谎称的法条 | 已在上一个提交修复 | `6176915`：折叠后仍在卡面保留「未能核验的法条」披露 |

已核对通过、无需改动的部分：密钥只从 `CG_LLM_API_KEY` 读取（`configFromEnv` 缺项即拒绝启动，错误信息不含密钥值）；`/api/health` 只回模型名、provider 主机与知识库条数；访问令牌用 `timingSafeEqual` 常量时间比较；未配置白名单时不下发任何 CORS 头；绑定非本机地址却无令牌时拒绝启动。

## 3. 实际合并与提交记录

`origin/main..HEAD` 共 23 个提交（含 3 个 merge）。首份报告（`09b14f0`）之后新增的 13 个提交列在下半段，其中 `82eb8d0` 为 B 的 PR #35 独立验收合入：

```
82eb8d0 Merge pull request 'origin/accept/b-v05-final'             ← B 的 PR #35（独立验收 + 引擎修复）
655b422 docs: B V0.5 最终独立验收报告（P0-1/2/3、8 份新合同加严指标、72 条回归宽严复核）
1b1eae8 test+fix(engine): 独立验收暴露的 7 处漏报/误报修复 + 8 份全新合同加严标注
12dffcc docs: 登记 AI 开放前的 accessToken 待办与站点描述文件的入库判定
e2d87a5 feat(ai): 比赛版纯前端交付——AI 入口置灰标注「暂未开放」，模块代码全量保留
d0b6395 docs: V0.5 部署形态评估（Sites 支持平台 Secret，但运行时是 Deno edge）
f7a0dfe docs: 第 7 项真实联调延后至部署环境自填密钥
f18129e chore(ai): 真实联调验收入口，缺变量或被跳过一律判失败
79fe595 fix(engine): 质保期正文/附件冲突、数量调整总价不变两处跨文本漏报
09b14f0 docs: V0.5 最终集成报告
7f1e51a fix(server): 超限上行先回 413 再断开
8fe3533 fix(audit): AI 合并结果与增强层统计写入历史
2130200 fix(engine): 具名附件引用计入附件核对
6176915 fix(app): AI 结论折叠进本地卡片时保留「未能核验的法条」披露
9527960 fix(engine): 试用期工资的比例写法按 80% 下限实算，分句窗口不再串句
a643d47 fix(engine): 识别「最长可延至 N 日」上限写法并披露跨条款账期冲突
eaef3d2 fix(server): AI 代理加固——令牌鉴权、主动限流、包体上限与提示注入围栏
d05caf5 feat(integration): 混合审查链路落地（AI 开关、结果聚合、法条核验与来源标识）
e14bd74 Merge remote-tracking branch 'origin/feat/c-ai-review'   ← C 的 PR #33
f434b1f Merge branch 'feature/core-review-upgrade-v05'           ← A 的 P0 引擎修复
eacee0a feat(ai-review): 独立 AI 增强审查模块（服务端 LLM 代理 + 原文/法条双校验）
1f7ec48 feat: 定稿 V0.5 五项集成接口（知识库／AI 契约／开关／合并去重／审计兼容）
ebfe24b feat: V0.5 P0 合同审查核心能力修复与三层链路升级
```

本次报告之前的未提交改动见 §4。

## 4. 本轮修改文件清单

| 文件 | 改动 |
| --- | --- |
| `src/engine/logic/amounts.ts` | 具名附件引用（`附件《质保卡》约定：…`）计入附件核对，不再误报「未识别到任何附件引用」 |
| `src/engine/semantic/crossCheck.ts` | 跨条款附件引用识别同上（`REF_RE`），引用位置可切回原文 |
| `src/audit/types.ts` | 新增 `AiAggregate` / `RecordedResult`：历史记录承载合并后的结论列表与各层计数（冻结的 `ReviewResult` 不改） |
| `src/audit/history.ts` | `saveReviewRecord` 接受可选 AI 聚合层并统一补齐结论来源层；纯本地记录形状不变 |
| `src/pages/ResultPage.tsx` | 保存的是用户当时看到的合并列表（含 AI 补充项、`coverage.ai`、丢弃统计）；关闭态新增「AI 增强未启用 · 正文未离开本机」；AI 状态短标签改由 `aiIntegration` 统一导出 |
| `src/pages/AuditHistoryPage.tsx` | 记录行展示 AI 增强条数、状态、实际调用的模型名与丢弃条数 |
| `src/app/aiIntegration.ts` | 导出 `AI_LAYER_LABEL`（结果页与历史页共用，避免同一状态两处写法不同） |
| `src/app/aiProvider.ts` | 代理不可达与结构非法分档报告；新增发布总闸 `AI_ENHANCEMENT_OPEN = false` 与纯函数 `aiSwitchState()`（§11） |
| `src/App.tsx` | AI 可用性改由总闸决定：`aiSwitchState()` → `aiAvailable` / `aiNotice` |
| `src/pages/WorkbenchPage.tsx` | **跨目录改动（B 的目录）**：只加一个可选 `aiNotice` 属性，用于显示「暂未开放」标记与对应说明文案，不改任何审查逻辑 |
| `tests/engine/consistency.test.ts` | 新增 2 例：具名附件引用及其与清单一致的场景 |
| `tests/app/integration.test.ts` | 新增 2 例：合并结果写入历史、导出摘要覆盖 AI 统计字段 |
| `tests/app/aiProvider.test.ts` | 新增 4 例并调整 2 例：5xx 不可达 / 网关错误 / 结构非法的降级口径；总闸关闭时一律置灰（与是否配置端点无关），总闸打开后恢复「配了才可用」的原语义 |
| `tests/ai-review/server-hardening.test.ts` | 新增 1 例：超限上行仍拿到 413 且服务随后仍可用 |
| `tests/ui/auditView.test.ts` | 夹具改用 `RecordedResult`（记录列表形状变更） |
| `server/ai-review-server.ts` | 见 §2 第一行 |

## 5. 最终系统架构

```
浏览器（唯一入口 src/App.tsx）
├─ src/engine/            本地确定性三层：logic → rule → semantic（+ coverage 计数）
│  └─ src/data/rules/     pack-mfg-demo（采购）、pack-employment-v1（劳动）
├─ src/legal/ (B)  ── src/app/legalKb.ts ── src/app/legalBasis.ts   条文核验与官方来源
└─ src/app/aiIntegration.ts  开关 / 授权 / 超时 / 校验 / 合并 / 能力声明
                 │ （仅在用户开启且同意后）
                 ▼  POST /api/ai-review（同源相对路径，无密钥）
      Node 代理 server/ai-review-server.ts  ── 环境变量 CG_LLM_* ──▶  第三方模型
                 │  src/ai-review：JSON 解析 + 原文逐字校验 + 法条白名单
                 ▼
      结构化结论 → A 侧二次核验（知识库）→ 与本地结论合并 → 统一报告 / 审计 / 导出
```

## 6. 本地规则覆盖范围（实测）

| 规则包 | 规则数 | 启用 | 检查目标 | 规则种类 |
| --- | --- | --- | --- | --- |
| `pack-mfg-demo`（企业采购，采购方立场） | 18 | 18 | 12 | 6 |
| `pack-employment-v1`（劳动合同，劳动者立场） | 18 | 18 | 11 | 7 |
| 合计去重 | 36 | 36 | — | 9 种 `kind` |

9 种判定器覆盖：账期上限、必备条款、金额一致性、日期逻辑、条款失衡、跨条款关联、试用期月数、对劳动者违约金、法定上限（试用期／工资比例／竞业限制／工时加班／解除补偿）。无法可靠判定时一律 `needs_review` 并说明缺哪一项数据；条款存在不等于条款合法合理（存在性 `pass` 与实质风险 `hit` 可在同一条款并列）。

## 7. 实际使用的知识库规模

> 本节数字在 A 接管法律知识库集成后更新（2026-11-29），合并规则、冲突处理与逐条覆盖率见
> [`docs/legal-kb-merge.md`](docs/legal-kb-merge.md) 与 [`docs/legal-coverage.md`](docs/legal-coverage.md)。

- 已接入并参与核验：**752 条条文 / 13 部法源 / 19 类风险映射**（`npm run verify:legal` 返回 `laws=13 articles=752 risks=19`，并与「B 基线 + C 存证库」的确定性合并结果逐字节一致）。
  构成：B 的 97 条基线记录**逐条未改**（`origin` 非 `c-kb`）+ C 的互补条文 655 条（`origin: 'c-kb'`，带快照路径与 sha256）；
  C 侧 740 条中有 85 条与 B 重复，去重保留 B，**不是 97 + 740 = 837**。
- 新增法源 3 部司法解释（合同编通则解释 69 条、劳动争议解释（一）54 条、买卖合同解释 33 条）；
  B 独有的工伤保险条例、劳动争议调解仲裁法、仲裁法（2025 修订）全部保留。
- 效力冲突：劳动争议解释（一）为「部分失效」——只有第 32 条第一款自 2025-09-01 废止（法释〔2025〕12号第二十一条明文），
  该条按 `stale` 呈现且**不给链接**，其余 53 条按 C 的 `statusNote` 记为现行有效；法级登记表保留「部分失效」+ 说明，不掩盖。
- 「官方来源」链接只来自库内 `sourceUrl`（flk / gov.cn / court.gov.cn），未核验成功的条文一律标「未能核验」，不拼 URL。
- 引用核验覆盖率（两套口径，只描述已声明的线索，不代表任意合同的核验能力）：
  - 源码声明的条文线索 38 条：接入前 verified **23（60.5%）** → 接入后 **32（84.2%）**，stale 0，仍未核验 6。
  - 引擎对内置样例 + 8 个回归场景真实写出的线索 40 条：接入前 **23** → 接入后 **33**，仍未核验 7。
  - 本次新增可核验条文 9 条：`lct:十二/十七/三十六/七十二`、`ll:三十六/三十九`、`mfd:五百三十三/五百六十五/六百一十八`。
- 接缝侧修掉的两个真实缺陷（不修则合并库的收益不可见）：中文序号「五百一十/一百零八」档漏字，
  以及法名内含书名号的司法解释全称永远解析不出。两者均有测试锁定（`tests/legal/merged-kb.test.ts`）。
- 仍未核验线索的成因（公开边界，不表述为「已全部覆盖」）：《安全生产法》《民事诉讼法》〈仲裁法〉解释 3 部法源未收录；
  《仲裁法》第5/16 条与《民法典》第6 条属法源在库但条号未导入（C 的民法典只导入第 463—647 条）；
  《不定时/综合工时审批办法》只引法名不引条号，接缝按「无法解析」标待核对；
  一条线索串内含两个条号（「第16条、第18条」）时只核验首个。`src/app/legalBasis.ts:123-144` 对未命中一律 `unresolved` 并写明原因。

## 8. 真实 API 联调结果

- **未执行真实模型联调**：本环境没有可用的模型服务密钥，按指示不使用虚假密钥冒充真实调用。
- 负责人 2026-11-28 决定：**本地暂不填写密钥，改由部署环境（网站侧）自助配置后再执行第 7 项**。因此本报告的 §10 第 7 行在部署前保持「未完成」，不以 §8 的桩链路顶替；仓库内不放任何 `.env`（样例见 `.env.example`，已被 `.gitignore` 忽略）。
- 负责人 2026-11-28 后续决定（比赛版范围）：**不接入真实 LLM API，不做 Deno 后端移植**；AI 模块代码、接缝与测试全部保留，只把界面入口置灰并标注「暂未开放」。落为代码即 §4 的 `AI_ENHANCEMENT_OPEN = false`——置灰由常量决定而非「有没有配端点」，所以即便部署环境残留 `VITE_AI_REVIEW_ENDPOINT`，比赛版也不会发出外发请求。
- 已完成的等价验证（受控环境，非真实模型证据）：真实 Node 代理进程 + 桩上游（`test-output/stub-upstream.mjs`，OpenAI 兼容 `/chat/completions`）+ 浏览器真实点击链路。结果：
  - 正常返回：浏览器显示「AI 增强 2 条（已完成 · AI 增强审查服务（第三方模型） · stub-local）」，能力声明「新增 2 条、并入本地结论 1 条、丢弃 0 条无法核验的结论」，保存的历史记录含 19 条结论（17 本地 + 2 AI）、`coverage.ai=2`、AI 溯源与时间轴事件。
  - 上游超时（`CG_LLM_TIMEOUT_MS=5000`）→ 代理 `HTTP 502 {"code":"timeout"}`；上游返回非 JSON → `502 invalid_json`；上游 401 → `502 auth`；缺令牌 / 错令牌 → `401`；未授权跨源预检 → `404`；超限上行 → `413 text_too_long`。
  - 代理未启动时浏览器显示「AI 审查服务不可用」+「AI 增强部分未完成，不能据此认为合同不存在其他风险」，本地三层结论逐条保留。
- 真实联调入口已备好：`npm run test:ai-live:run`（`scripts/ai-live-run.mjs`）。它读 `.env` 或当前 shell 的 `CG_LLM_*`，自起代理进程跑完整链路；**变量缺失、或用例被 vitest 跳过时都返回失败退出码**，因此不会把「一次都没调用」报成「通过」。
  - 为什么不能直接用 `npm run test:ai-live`：vitest 不把 `.env` 注入 `process.env`，而 `tests/app/ai-live.test.ts` 的执行开关读的是 `process.env`——只把密钥写进 `.env` 时该用例整体 skip 且退出码为 0。

## 9. 自动化测试结果

```
npm run test   →  Test Files 35 passed | 1 skipped（ai-live 需密钥）   Tests 512 passed | 1 skipped
npx tsc -b     →  无输出（通过）
npm run lint   →  Found 0 warnings and 0 errors（108 文件）
npm run build  →  ✓ built（见下方体积说明）
npm run verify:legal → laws=13 articles=752 risks=19 全部通过 + merge:check 逐字节一致
```

以上数字在 PR #35 合入后的 `82eb8d0` 上复跑确认（合入前为 476 passed / 98 文件 / 528.32 kB）。新增的 11 条用例来自 B 的独立验收与修复锁定。

内置回归门禁（`tests/regression/metrics.test.ts`，8 个场景 / 72 个标注风险点）：

- 检出 72 / 漏报 0 / 确认误报 0 → 召回率 1.00（目标 ≥0.90）、精确率 1.00（目标 ≥0.85）、原文定位准确率 1.00（硬条件 =1.00）。
- 该指标只描述**回归集自身**，不代表任意合同的泛化能力；独立样例的实测结果见 §10。
- **口径披露（B 的独立验收，PR #35）**：对 72 条 ExpectedRisk 逐条审计后确认其中 48 条（66.7%）存在宽松面——34 条未限定 ruleId、17 条证据片段 ≤4 字、4 条未要求定位，且全部接受 `needs_review` 兜底。同一引擎在「限定 hit 级 + ≥6 字片段 + 必须可定位」的加严口径下，8 份全新合同的召回为 **0.839（26/31）**、精确率 0.875、定位率 0.962、违法断言 0，两份干净合同（B2/B7）零命中。因此**不得把「回归 72/72」对外表述为同等检出能力**；细节见 `docs/b-v05-independent-acceptance.md`。
- 无任何针对固定样例硬编码的分支：样例文本只出现在测试夹具中，判定全部来自引擎实算（阈值可从规则中心改，改阈值即改结论，见 `tests/engine/employment.test.ts:219`）。

## 10. 独立合同验收（12 项）

| # | 场景 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 高风险工业设备采购（`test-output/e2e-01`） | 命中 3（高 2 / 中 1）+ 需复核 9 + 通过 8；抓到预付 90% 无担保（L10）、交付时间不确定（L14）、逾期未异议视为验收合格（L18） | 引擎实算输出 |
| 2 | 正常采购合同（`e2e-02`） | **命中 0**，仅 6 条需人工复核（金额分项缺失、无签署栏等）+ 通过 11 → 无过报 | 引擎实算输出 |
| 3 | 跨条款冲突采购（`e2e-03`） | 付款账期两口径被抓出（L22：正文「30 日内支付」vs 补充条款「最长可延至 180 日」，且「以收到下游回款为准」按不确定限定词转人工）；具名附件无清单被抓出（本轮新增）。报告当时记录的 2 处漏报（正文/附件质保期冲突、数量调整后总价不变）已由 B 的 PR #35 通用修复并正反例锁定，见 §12 | 引擎实算输出 |
| 4 | 明显违法劳动合同（`e2e-04`） | 命中 8（高 7 / 中 1）+ 需复核 7：试用期 9 个月超上限、试用期工资 60% 低于 80%、以补贴代替社保、入职押金、解除不付经济补偿、竞业 3 年超上限、岗位单方调整、特殊工时未审批 | 引擎实算输出 |
| 5 | 正常劳动合同（`e2e-05`） | **命中 0** + 通过 12，仅 6 条数据缺失类需复核 → 无过报 | 引擎实算输出 |
| 6 | AI 关闭 | 不调用任何 provider（`tests/app/integration.test.ts:251` 断言 `provider.calls === 0`）；页面显示「AI 增强未启用 · 正文未离开本机」；保存的记录不含 `ai` 字段，与 V0.4 形状一致。**比赛版补做生产构建实测**：`vite preview` 静态站上 AI 开关为 `disabled` 且标注「暂未开放」，连续跑多份合同后网络面板只有 `index.html` + 1 个 JS + 1 个 CSS，**零** `/api/ai-review` 请求；结论卡的法律依据显示「中华人民共和国民法典第五百零六条（现行有效，施行 2021-01-01）」并带「官方来源」外链（flk.npc.gov.cn） | 单测 + 浏览器（含 `dist` 静态站） |
| 7 | AI 真实调用 | **未执行**：负责人决定密钥留到网站部署侧自填，本地不配置。入口 `npm run test:ai-live:run` 已就绪并自检（缺变量 exit 2、被跳过判失败），填入真实值后即产出数字 | 待部署侧执行 |
| 8 | AI 超时与失败 | 超时 502/`timeout`、上游异常 502/`auth`、非法 JSON 502/`invalid_json`；浏览器侧本地结论逐条保留 + 能力受限声明 | curl + 浏览器 |
| 9 | 法条引用异常 | 模型引用 `lct:九百九十九`、`mfd:九千` → 代理移除并强制转人工；结论卡只出现经 B 库核验的「中华人民共和国劳动合同法第二十四条」 | 桩上游实测 |
| 10 | 原文定位异常 | 模型伪造 quote 与越界偏移 → 代理逐字校验丢弃并计数；引用在正文重复出现时接缝层拒绝，不做「保留文字去掉引用」的降级 | 桩上游 + `tests/app/integration.test.ts:341` |
| 11 | 历史记录与审计导出 | 保存 19 条（含 2 条 AI）、`coverage.ai=2`、时间轴含「AI 增强层：新增 2 条，并入 1 条，丢弃 0 条」；导出 → 「校验通过：1 条记录的 SHA-256 摘要与内容一致」；把 `ai.merge.aiAccepted` 改成 99 后 → 「校验失败：摘要与记录内容不一致」；条款正文已脱敏 | 浏览器 |
| 12 | 合同场景切换 | 采购 → 劳动：规则包由 `pack-mfg-demo v2` 变 `pack-employment-v1 v2`、样例列表 A–D 变 E–F、旧正文清空，重跑无串线；规则中心、自定义规则、双合同对照入口均正常 | 浏览器 |

## 11. 部署状态与需要负责人执行的操作

- **公开版本（纯本地审查）**：V0.4 已在线上（`docs/release-v04-final-acceptance.md` 记录字节级一致）。V0.5 按 2026-11-28 决定以**纯前端形态**交付：`npm run build` 产出的 `dist` 即为完整可用站点，无需任何后端进程；本地三层审查、法律依据与官方来源链接、审计历史均已在 `dist` 静态站上实测通过（§10 第 6 行）。发布属于对外可见动作，等负责人确认。
- **AI 增强版本**：**不在比赛版交付范围**——不接入真实 LLM、不做 Deno 移植。全部 AI 模块代码（`src/ai-review/`、`src/app/aiProvider.ts`、接缝与 `tests/ai-review/*`）保留，`server/ai-review-server.ts` 仍可在本机 `npm run ai:server` 真实运行；对外版本只把入口置灰并标注「暂未开放」，翻转 `src/app/aiProvider.ts` 的 `AI_ENHANCEMENT_OPEN` 即回到完整链路。
- 若日后要上服务端形态，支持度评估、两条路线的移植代价与需要负责人手动执行的操作见 [`docs/deploy-v05-ai-backend.md`](docs/deploy-v05-ai-backend.md)：Qoder Sites 提供服务端代码与平台 Secret（密钥值不进源码/命令行/聊天/前端产物），但运行时是 Deno edge 而非常驻 Node，当前 `server/ai-review-server.ts` 的 `node:http` / `node:fs` / `node:crypto` 三处不能原样部署。
- 需要负责人提供的变量（服务端环境变量，**绝不写入源码、GitHub、日志或 `VITE_` 前端变量**）：

  | 变量 | 必需 | 说明 |
  | --- | --- | --- |
  | `CG_LLM_BASE_URL` | 是 | 模型服务基址（OpenAI 兼容，代理自行拼 `/chat/completions`） |
  | `CG_LLM_API_KEY` | 是 | 模型密钥，只存在于服务端环境 |
  | `CG_LLM_MODEL` | 是 | 实际调用的模型名，代理回传后写进界面与审计 |
  | `CG_AI_ACCESS_TOKEN` | 对外提供服务时必需 | 代理自身的访问令牌（不是模型密钥）；绑定非本机地址而未配置时代理拒绝启动 |
  | `CG_AI_ALLOWED_ORIGINS` | 跨源部署时必填 | 逗号分隔的页面来源白名单，留空即只接受同源 |
  | `CG_LLM_TIMEOUT_MS` / `CG_LLM_MAX_RETRIES` / `CG_LLM_MAX_TOKENS` | 否（默认 20000 / 1 / 4096） | 单次超时、重试次数、输出上限 |
  | `CG_AI_BUDGET_MS` | 否（默认 45000） | 服务端最坏耗时预算，必须 ≥ 超时×(重试+1)+退避，否则启动即报错 |
  | `CG_AI_REVIEW_HOST` / `CG_AI_REVIEW_PORT` | 否（默认 127.0.0.1 / 8787） | 监听地址与端口 |
  | `CG_AI_RATE_LIMIT_MAX` / `CG_AI_RATE_LIMIT_WINDOW_MS` | 否（默认 10 / 60000） | 主动限流：同一来源窗口内最多 N 次，超限返回 429 + `Retry-After` |
  | `VITE_AI_REVIEW_ENDPOINT` | 仅前端跨源部署时 | 代理端点地址；**留空即表示未接入，界面只显示「未接入服务」，不假装可用** |

  操作步骤：① 提供一个 OpenAI 兼容的模型服务地址与密钥；② 服务端配置上表 3 个必需变量 + `CG_AI_ACCESS_TOKEN`，执行 `npm run ai:server`；③ 前端按部署形态决定 `VITE_AI_REVIEW_ENDPOINT`（同源部署可留空走 vite 代理/站点函数）；④ 在同一环境执行 `npm run test:ai-live:run` 取得真实联调证据；⑤ 确认后再推送分支、合并 PR #33 并发布。

  **比赛版不需要以上任何变量**：总闸关闭后前端不会读取 `VITE_AI_REVIEW_ENDPOINT` 发起请求，未配置密钥也不影响本地审查与部署。

## 12. 尚未完成、已知限制与回滚

未完成：

1. 真实模型联调（§8）与 AI 服务的公网部署（§11）——负责人 2026-11-28 已决定比赛版不做这两项：不接入真实 LLM、不移植 Deno，AI 入口置灰「暂未开放」。第 7 项证据因此保持空缺，不以桩链路冒充真实调用；将来要补齐时在服务端配置 `CG_LLM_*` 后执行 `npm run test:ai-live:run`，并把 `AI_ENHANCEMENT_OPEN` 翻成 `true`。
2. ~~PR #32 的 740 条知识库合并~~ **已完成数据层合并**（A 接管，见 §13）：运行时库 752 条 / 13 部。GitHub 上的 PR #32 仍 OPEN，按指示**未直接合并该 PR**——合并的是其内容，不是 PR 本身。
3. PR #33 的 GitHub 合并：分支内容已并入本地集成分支，GitHub 上的 PR 仍 OPEN，等验收确认后处理。
4. **开放 AI 前必须先补的待办（负责人 2026-11-28 决定暂不处理，仅登记）**：`src/App.tsx` 里 `runAiPass` 调用 `createProxyProvider({ endpoint, label })` 未传 `accessToken`，代理端若配置了 `CG_AI_ACCESS_TOKEN` 会一律 401。当前 `AI_ENHANCEMENT_OPEN = false`，该分支不可达，因此比赛版无实际影响；一旦翻闸放开入口，须先补令牌注入并让 `aiEndpointFromEnv` 强制「同源或 https」，否则等于把跨源明文请求留进链路。
5. 仓库根目录的站点描述文件 `.ContractGuard 合同风险初筛.qoder.site`：**不纳入版本管理**，已加入 `.gitignore`，本地文件保留不动。逐字段检查结论——内容只有站点名、design（`pages: ['/']`、`capabilities: []` 即纯静态、无后端）、`publication` 的 actionId/projectId/siteId/deploymentId/releaseId、两个 SHA-256，以及 base64 内联的一份已发布 `index.html`（引用 `/assets/index-CaZc5Xeu.js`，即 V0.4 那次发布的快照）。全文无 token、无密钥、无 JWT、无 cookie、无任何 URL 携带凭证，因此不是泄密风险；不提交的理由是它记录的是**本机与发布者账号的绑定和发布状态**，每次 prepare/publish 都会改写，且队友检出后会把自己本地目录指向同一站点。发布证据在 §11 与 V0.4 验收报告里已有文字记录，不依赖此文件。

已知限制（不掩饰）：

- 跨条款冲突：报告初版记录的 2 处漏报——① 正文质保期与具名附件质保期不一致（`e2e-03` 12 个月 vs 附件 6 个月）、② 数量调整后合同总价不变（8 台 → 10 台、200 万元不变）——已由 PR #35（B）以通用规则修复：`amounts.ts` 新增期限口径冲突检出与「调整句式 × 总价静态」勾稽，各配正反例锁定，未针对样例硬编码。**仍在漏报的是对等性/对称类比较**：按次费率与按利率封顶的互折（D-01）、双方解除对价不对称（D-02）、单向无限期保密（D-03）、无条款编号合同的整包降级（D-04）——见 `docs/b-v05-independent-acceptance.md` §2 缺陷清单，属下一版应公开的边界。
- 数字与期限依赖显式写法：以「天」书写试用期、只给上限不给约定值、跨句书写的金额，一律转人工复核而不是换算或猜测。
- AI 能力受知识库限制：模型引用的条文若不在库内，只能作为「未能核验的线索」显示，不会坐实为法律依据；`legal_suspect` 定性必须有已核验条文，否则降为商业风险。比赛版该链路整体置灰，不产生任何 AI 结论。
- 知识库覆盖面仍有边界（§7）：《安全生产法》《民事诉讼法》〈仲裁法〉解释未收录；民法典只有第 463—647 条 + B 的 28 条 + 第188条；仲裁法只有 B 的 4 条。合并后仍未核验的线索已逐条登记在 `docs/legal-coverage.md`，界面按「未能在法律知识库中核验」显示。
- 结果页**不显示法条原文**，只显示「法名 + 条号（效力状态，施行日期）+ 官方来源外链」；卡片引号内是**合同条款**原文（`finding.quote`）。法条原文目前只作为 AI 提示词上下文（`articlesForTargets`），而该链路已置灰——补一个法条原文折叠面板属新增功能，本次未做。
- 法律知识库随单 chunk 打包进前端产物，`articles.json` 从约 50 KB 增至 717,466 B；构建产物 JS 相应从 532.19 kB 增至 **1,107.86 kB（gzip 232.16 kB）**，首屏体积明显变大但仍是纯静态、零外发请求。MVP 阶段不做代码分割，若后续要优化，把 `data/legal/articles.json` 按场景拆分或惰性加载是首选方向。
- 法律依据卡片只在规则模式本身携带条文线索（`riskPatterns.ts` 的 `statuteRefs`）时出现；纯商业口径类规则（付款天数、预付比例等）不挂法条，界面不会为它们编造依据。
- 历史记录上限 50 条、不含完整合同原文；SHA-256 摘要只证明导出内容未被改动，不具备存证效力。
- 无组件渲染测试（Vitest 跑在 node 环境，未引入 jsdom），页面行为以浏览器手工验收为准。
- 构建产物为单 chunk（知识库并入前约 528 kB / gzip 157 kB，并入后见上一条），MVP 阶段不做代码分割。

回滚方式：

- 代码：`git checkout 892b599`（V0.4 冻结点）即回到已线上验证的版本；集成分支本身不影响 `main`。
- 数据：AI 聚合字段是记录的可选新增字段，旧记录可读、新记录在关闭 AI 时与旧形状一致；`contractguard.audit.v1` 存储键未变，回滚不需要清库。
- 部署：静态版重新发布 V0.4 的 `dist`；AI 版出问题直接停掉代理进程并清空 `VITE_AI_REVIEW_ENDPOINT`，前端自动退回「未接入服务」的本地三层形态。

## 13. 追加：法律知识库集成（A 接管 C 的任务，2026-11-29）

分支 `feat/legal-kb-merge-v05`（基线 `dd47084` = `feature/final-integration-v05`），以 `feature/final-integration-v05` 为目标提交独立 PR。**不合 main、不部署、不启用 AI、不新增依赖、不改审查规则与判定逻辑。**

| # | 任务 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 取用 PR #32 的 740 条库并修复快照哈希校验失败，禁止绕过 | 见 §1 第一行的根因与修复：9 份重抓命中、1 份穷举 365 种「缺 CR 行」候选命中清单 sha256，去 CR 后正文一字未改 | `node legal-kb/scripts/validate-legal-kb.mjs` 通过（18 快照 / 10 法律 / 740 条文 / 46 证据引句 / 40 风险类型 / 183 条文引用）；`tests/legal-kb/legal-kb.test.ts` 7 项（含 4 个篡改负例）通过；提交 `7cfbede` |
| 2 | 统一 740 条与 97 条，保留互补、去重、处理版本与效力冲突 | 752 条 / 13 部（97 + 655，重复 85 条文本逐条一致后保留 B）；施行日统一现行文本口径；解释（一）第32条第一款按废止事实标 `部分失效` | `scripts/merge-legal-kb.mjs`（确定性）+ `tests/legal/merged-kb.test.ts` 15 项 |
| 3 | 复用 `src/legal/query.ts` 与 `LegalKb`，不重写引擎 | 查询函数与签名零改动，只在两个 interface 上追加可选溯源字段；`risk-mapping.json` 19 类 / 82 引用未动，测试断言无 `c-kb` id 进入映射 | `src/legal/query.ts` diff；`tests/legal/legal-kb.test.ts` 仍通过 |
| 4 | 核对全部现有法律引用，统计接入前后覆盖率 | 静态 38 条：23（60.5%）→ 32（84.2%）；引擎实发 40 条：23 → 33；新增可核验 9 条；6/7 条残余缺口逐条给出成因 | `scripts/audit-legal-coverage.mjs` → `docs/legal-coverage.md`；`tests/legal/coverage.test.ts` 3 项（缺口清单写死，新增缺口即失败） |
| 5 | 检查结果页的法律原文、官方来源链接与效力状态 | 生产构建静态站实测合并记录（`劳动法第三十六条` 为 `origin: 'c-kb'`）渲染为「现行有效(2018修正)，施行 2018-12-29」+ flk 外链（`target="_blank"`、`rel="noreferrer noopener"`）；`stale`/`unresolved` 不给链接。**法条原文不在结果页显示**——V0.5 现状，补面板属新增功能，本次只登记不实现 | 浏览器 DOM 提取；`FindingCard.tsx:108-143` |
| 6 | test / build / lint / verify:legal / 知识库完整性校验 + 全量回归 | §9 数字全部重跑通过；`verify:legal` 已把「schema 核验 + 合并结果逐字节漂移检测」串成一条命令 | `npm run test`（512 passed / 1 skipped）、`npm run lint`（0/0）、`npm run build`、`npm run verify:legal` |
| 7 | 更新知识库统计、README 与最终集成报告 | 新增 `docs/legal-kb-merge.md`、`docs/legal-coverage.md`；README 增「法律知识库与依据核验」节与目录归属行；本报告 §1/§7/§9/§12 与本节更新；`docs/legal-kb-integration.md` 顶部加指向说明（B 的原始事实记录未改） | 本 PR 的文件清单 |

修改文件：`data/legal/{laws,articles}.json`（合并产物）、`src/app/legalBasis.ts`（转换与书名号解析两处缺陷）、
`src/legal/query.ts`（**跨目录**，仅追加可选类型字段）、`scripts/verify-legal-data.mjs`（新增合并不变量校验）、
`scripts/merge-legal-kb.mjs`、`scripts/audit-legal-coverage.mjs`（新增）、`tests/legal/legal-kb.test.ts`
（**跨目录**，2 处断言按合并后的真实数据口径调整）、`tests/legal/merged-kb.test.ts`、`tests/legal/coverage.test.ts`（新增）、
`package.json`（`merge:legal`、`verify:legal` 扩展）、`README.md`、`docs/legal-kb-merge.md`、`docs/legal-coverage.md`、
`docs/legal-kb-integration.md`、`docs/final-integration-report.md`。

知识库回滚：删除 `data/legal/{laws,articles}.json` 中的 `origin: 'c-kb'` 记录即回到 97 条基线
（B 的 97 条与合并前逐字节相同，`git checkout HEAD~1 -- data/legal` 亦可），接缝与 UI 无需改动即可继续工作。

## 14. V0.5 上线与比赛版冻结记录（A，2026-11-29）

负责人批准最终交付（验收基线 `f8d86d0`）后执行：PR #34 描述改为 `docs/pr-34-final-description.md` 的最终交付口径 → 合并 `main` → 在 `main` 上重新构建 → Qoder Sites 发布原站点 → 线上取证 → 打 tag 冻结。

### 14.1 合并与构建

| 项 | 值 |
|---|---|
| 验收基线 | `f8d86d0`（B 的最终交付验收提交） |
| `main` 合并提交 | `1161bad`（Merge PR #34，树内容与 `f8d86d0` 逐字节相同） |
| CI | PR #34 head `f8d86d0` 全绿（run `46266806180`）；`main` push 触发的工作流同样全绿。`ci.yml` 只在 push/PR 到 `main` 时运行，故集成分支期的 PR 无 checks 属预期 |
| 构建环境 | `main` @ `1161bad`，`npm ci` 干净安装后 `npm run build` |
| 产物 | `dist/assets/index-BmZkDCnd.js` 1,107,869 B · sha256 `54ab5f5a6c09a1cca9da40880bef2d03b7ca9adcf918484aa55b45cf2028a914`<br>`dist/assets/index-DXm5NXxd.css` 28,045 B · sha256 `08fc29284e50f7c0842c90879e511d70d4680aefc8ad26bd618e9619b1c9cfec`<br>`dist/index.html` 485 B；产物内无 source map、无密钥串 |

### 14.2 发布（沿用原站点，未新建）

- 站点：`https://contractguard-demo-qwdvjr3wsd9.qoder.zone`（`projectId 01a1fcb4-0775-71be-ae26-d830dc41f3be`、`siteId 01a1fcb4-0778-7766-b96a-2d1ad20c336c`，与 V0.4 同一站点，未换地址、未改访问策略）
- 发布 action：`5d595372-1037-4d86-9894-6d65c9c4164d` · 校验 operation `01a22789-cd9a-7683-95a2-4a51f3160fea` · 发布 operation `01a2278b-45ab-7f3b-ac39-283e88432e3a`（state succeeded、committed true）
- 状态：`published: true`、`lifecycle active`、`access_mode public`、`blockers []`；`webDirectory = dist`、`spa = false`
-  descriptor：`.ContractGuard 合同风险初筛.qoder.site` 由本次 action 重写（`descriptorStatus: written`）

### 14.3 线上核验（对 B §7 核对清单逐项）

| 核对项 | 结果 |
|---|---|
| 线上 JS/CSS 与本地 SHA-256 一致 | **一致**：`curl` 下载后 `54ab5f5a…a914` / `08fc2928…cfec`，字节数 1,107,869 / 28,045 与 `dist/` 完全相同；线上 `index.html` 为 57,527 B，多出的是托管平台注入的水印角标脚本（平台行为，非应用代码） |
| 752 条知识库在线上 | 线上产物内 `verifiedAt` 值 `2026-11-28` 出现 **752** 次、`c-kb` **655** 次；抽样 `mfd:六百零五`、`cgi:五十三`、`jd1:三十二`（含「部分失效（第一款自2025-09-01…）」状态串）条文正文逐段命中，证明合并库随包发布而非仅存在于仓库 |
| 采购通道核心流程 | 线上样例 A → 「检查结果（20 项）」（命中 2 / 需复核 9 / 通过 9），R-PAY-001 命中「75 日内付款」并给出 60 天上限建议 |
| 劳动合同通道核心流程 | 线上切「个人劳动合同」→ 审查立场显示「劳动者立场 · 可用」→ 样例 F → 「检查结果（18 项）」，试用期超限与劳动者违约金均命中 |
| 法律依据 + 官方来源 | 两张卡渲染「法律依据（仅证明条文存在与效力状态…）」+「中华人民共和国劳动合同法第十九条（现行有效，施行 2013-07-01）」与第三十条同型，外链 `https://flk.npc.gov.cn/detail?id=…&title=中华人民共和国劳动合同法`；`rel` 为 `noreferrer noopener` |
| AI 保持禁用 | 开关 `disabled`、文案「暂未开放」+「本版本为纯前端部署，不连接任何模型服务，合同正文不会离开本机」；`AI_ENHANCEMENT_OPEN` 作为标识符已被编译期常量折叠，产物中不再出现 |
| 数据不出本机 | 两轮完整审查后，页面网络记录只有 2 条同源静态资源请求；按 xhr/fetch/websocket/eventsource 过滤为 **0 条**，含 `/api/ai-review` 在内的任何外发均未发生 |

与 B §7 预期的一处差异（如实登记）：清单期望「样例 F 的社会保险卡带《社会保险法》第五十八条 verified 外链」，线上该卡为 R-EMP-005 的**「未在文中可靠定位对应原文」需人工复核**分支，不带法律依据行。成因是 `statuteRefs` 挂在**已定位到表述**的风险模式命中上（`src/engine/patterns/riskPatterns.ts:357,480`），而样例 F 的正文刻意不含社保表述——按「无法可靠判定时返回 needs_review、不编造法律依据」的既定约束，这条缺失提示不应伪造引用。社保线索在正文含相关表述的合同上仍可带出（已由 `tests/legal/*` 与 B 独立验收取证）。

线上未重复取证、沿用既有证据的项：390×844 无横向溢出（B 在 preview 版取证 `/tmp/cg-v05-mobile.png`）、DOCX 导入往返（测试套件锁定）。

### 14.4 冻结

- `main` = `1161bad`，打附注 tag 标记比赛版冻结点；冻结后 **不再新增功能、不再改动规则与判定逻辑**，赛前只做会导致门禁失败的修复。
- 冻结口径：三层引擎（确定性勾稽 + 18+18 规则包 + 跨条款语义层）、知识库 13 部 / 752 条、测试 512 passed / 1 skipped（36 文件）、lint 108 文件 0/0、AI 增强与供应商立场关闭。
- 演示必说的边界沿用 `docs/pr-34-final-description.md`：切分只认「第X条 / 1.1」；法律依据=线索非认定；回归 recall 1.000 为内部宽松自评口径，对外引用用加严口径 0.839 并注明。
