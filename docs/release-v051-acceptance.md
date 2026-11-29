# V0.5.1 热修复验收与发布记录（2026-11-29）

- 验收人：A（负责人）
- 基线：`main` = `b2c60cf`（Merge PR #38，2026-11-29 合并），含 `1b8cdde`（第 19 条禁止档改为不满三个月）与 `3436476`（试用期三项收口）
- 范围：**仅试用期相关逻辑**。`wage_remuneration` / `non_compete` / `working_hours_leave`、`src/engine/` 其余文件、`src/types/contract.ts` 未改；未新增依赖、未启用 AI、未部署后端
- 结论：**通过**。线上 V0.5.1 与本地构建逐字节一致，双通道核心功能实测正常，回归与独立验收指标零漂移。本报告即为比赛版**正式冻结**记录（tag `v0.5.1-competition-freeze`），此后不再新增功能、不做非阻塞性缺陷修复

## 1. 改动清单

| 文件 | 改动 |
|---|---|
| `src/engine/evaluators/statuteCeiling.ts` | `probationCeiling` 改为 `prohibited` / `unknown` / `bounded` 三态；`typeChosen`、`termTypeOf`、`negatedProbations`、`negationBeforeProbation`、`probationAttributable`、日数感知的 `monthSpan`、`stripDates` |
| `src/engine/evaluators/employment.ts` | R-EMP-006 复用同一批导出，试用期取值口径与 R-EMP-008 一致；标题「试用期」不计入约定次数 |
| `tests/engine/employment.test.ts` | +3 个 describe / 16 项正反例（原 6 项档位边界测试保留） |
| `src/data/rules/employment-pack.json` | 仅 R-EMP-008 `description` 自述文本补禁止档口径（`statuteRefs`、阈值、severity、enabled 未动，属 `1b8cdde`） |

## 2. 质量门禁（`main` @ `b2c60cf` 实测）

| 命令 | 结果 |
|---|---|
| `npm run test` | **35 passed / 1 skipped（36 文件）· 534 passed / 1 skipped**（V0.5 冻结版 512 → `1b8cdde` 518 → 本次 +16） |
| `npm run build` | `tsc -b` + vite 通过；`index-DjOD4XFh.js` **1,113,837 B**、`index-DXm5NXxd.css` 28,045 B |
| `npm run lint` | 108 文件 · **0 警告 0 错误** |
| `npm run verify:legal` | `laws=13 articles=752 risks=19` + `merge:check ok`（97 + 655 = 752，重复 85 条文本全一致） |
| `node legal-kb/scripts/validate-legal-kb.mjs` | 18 快照 / 740 条文 / 183 条文引用 全过 |
| CI | run `46272979966`（`b2c60cf` push）**success**；分支两次 run `46270592104`、`46272715131` 亦全绿 |

## 3. 产物哈希与线上对账

站点：`https://contractguard-demo-qwdvjr3wsd9.qoder.zone`（沿用原 `projectId 01a1fcb4-…` / `siteId 01a1fcb4-…`，未新建、访问策略仍 `public`）。发布 actionId `d49e38b0-5753-4225-a7f8-d0f40859e17a`，校验操作 `01a227b6-8f70-7c34-bf95-ac64d3691438`，发布操作 `01a227b6-c47f-7c34-b86b-e1bdab454a8f`，`published: true` / `operation.state: succeeded` / `committed: true` / `readiness: publication_completed` / `blockers: []`。

| 产物 | 字节 | SHA-256 | 线上 |
|---|---|---|---|
| `assets/index-DjOD4XFh.js` | 1,113,837 | `d79e3273de7ec602348bbfbf42dd51cd3f7fb144400044961e0a525e877d11ea` | **200**，字节与哈希**与本地 `dist` 逐字节一致** |
| `assets/index-DXm5NXxd.css` | 28,045 | `08fc29284e50f7c0842c90879e511d70d4680aefc8ad26bd618e9619b1c9cfec` | **200**，一致；与 V0.5 同哈希（样式未变） |
| `index.html` | 本地 485 | 本地 `a302eeac4e842b6b3d1dad192e10a9ed8019d648239194f8eb30c82e2d2df0de` | 线上 57,527 B / **200**；差异为托管侧注入的水印脚本，**属预期**，一致性判定以 JS/CSS 为准 |
| 上一版 `assets/index-BmZkDCnd.js` | — | — | **404**（V0.5 产物已被替换） |

**知识库随包取证**（对线上 JS 直接计数，非推测）：`verifiedAt":"2026-11-28` 命中 **752** 次、`"origin":"c-kb"` **655** 次 → 752 条合并库确认在包内；`R-EMP-008` 出现 1 次（热修复规则已随包）；`VITE_AI_REVIEW_ENDPOINT` 仅 1 处读取且构建时未注入值 → AI 通道在产物层即不可用。产物内无 `CG_LLM_API_KEY`、无 token 类字面量。

## 4. 双通道核心功能验证（线上，浏览器实测）

### 4.1 三项收口

| 收口项 | 输入 | 线上判定 |
|---|---|---|
| 一：期限类型排除未勾选与否定表述 | `☑ 以完成一定工作任务为期限` + 试用期 2 个月 | **命中**，理由含「依法不得约定试用期」 |
| | 「本合同不属于以完成一定工作任务为期限」 | **不触发**禁止档（退回按起止日期定档） |
| | 整列 `□ 固定期限　□ 无固定期限　□ 以完成一定工作任务为期限` | 视为未选择，按起止日期定档 |
| | 固定期限与任务期限同时勾选 | `needs_review`，理由含「期限类型存在歧义」 |
| 二：试用期长度排除否定与其他期限 | 「本合同为固定期限三年，不设试用期」 | **通过**，`quote` 原样为「不设试用期」（可回查） |
| | 「培训期 3 个月，考核期 6 个月」 | 数字**不被**当作试用期长度（见 4.2 线上实例） |
| 三：起止日期按具体日数定档 | 「期限 2026-03-01 至 2029-02-28」= 36 个月整 | 上限 **6 个月**，判通过（不再因少算一天误判） |
| | 「满 3 个月」vs「差 1 天满 3 个月」 | 分别 `bounded`（上限 1 个月）与 `prohibited` |
| | 只写年月不写日号且跨档 | `needs_review`，理由给出「落在 N～M 个月之间，跨越第 19 条的分档界限」 |

### 4.2 同一文本走两条通道结论一致（335 字虚构劳动合同）

文本：固定期限「自 2026 年 3 月 1 日起至 2029 年 2 月 28 日止，试用期 6 个月」+「培训期 3 个月，考核期 6 个月」+「每月 10 日」发薪 + 社保 + 仲裁条款。

| 通道 | 结果 |
|---|---|
| 粘贴输入（335 字） | 「检查结果（**18 项**）」= 命中 **0** / 需复核 **12** / 通过 **6** |
| DOCX 导入（`test-output/v051-probation.docx`，2,850 B，同内容） | 结论**逐项一致**：18 项 / 0 / 12 / 6 |

R-EMP-008 卡片显示「试用期不超过 6 个月」→ 通过；页面对该 6 个月**不高亮**培训期/考核期数字（唯一 `<mark>` 是「10 日」，见第 7 节）。

### 4.3 其余核心链路

- 内置样例 E（试用期正好 6 个月）边界仍判**通过**，无命中；样例 F 的「试用期 9 个月超限 + 对劳动者违约金」仍命中。
- 审计历史新增本次记录，条款正文不入库；规则中心 R-EMP-008 描述已显示补上的禁止档口径。
- 结果页文案抽样无「已构成违法／认定违法／属于违法行为／违法成立／必然无效」等定性表述，判定用词保持「涉嫌／需核对／请人工」。

### 4.4 隐私与 AI 状态

本轮审查后 `performance` 资源条目 **2 条**（同源 JS + CSS），**站外请求 0**；AI 开关 `disabled` + 「暂未开放」，页面显示「AI 增强未启用 · 正文未离开本机」。`src/app/aiProvider.ts` 的 `AI_ENHANCEMENT_OPEN = false` 未改。

## 5. 回归与独立验收指标（逐项未漂移）

| 指标集 | 数值 |
|---|---|
| 72 条回归用例 | 召回率 **1** · 精确率 **0.976** · 定位准确率 **1**；检出 72 / 漏报 0 / 误报 0 / 未对照命中 1 |
| B 的 8 份独立验收（加严口径） | risks 31 · detected 26 · missed 5 · recall 0.839 · precision 0.875 · locationRate 0.962 · **forbiddenHits 0**；基线合同 B2／B7 仍**零命中** |

两组的每一项数值与 V0.5 发布时留档的基线完全相同 —— 本次改动没有动摇既有判定，也没有通过增加无依据风险提高检出数量。

## 6. 示踪弹（测试确实锁住了修复）

- 原始缺陷：把 `probationCeiling` 界限临时改回 `< 2` 重跑 → 恰好且只有 `期限 2 个月: expected 'pass' to be 'hit'` 一项失败。
- 收口三项：把 `monthSpan()` 临时退回「只算年月差、不看日号」的旧算法重跑 → 7 项失败且**全部**是依赖日期的用例（收口三 6 项 + 收口一「整列未勾选按起止日期定档」），其余 64 项不受影响。
- 两处探针均已还原，还原后 `npm run test` 回到 **534 passed / 1 skipped**。

## 7. 已知局限（按冻结令本轮**不修**，演示需如实说明）

1. **ISO 短横线起止日期不在语法范围内**：「自 2026-03-01 起至 2027-02-28 止」不被 `TERM_RANGE_RE` 识别 → 走「合同期限未识别 → `needs_review`」。属**保守失败**而非误判；扩围会动到日期解析面。
2. **R-EMP-006 对发薪日期的保守误取**：同一句里既出现「试用期」又出现「每月 10 日」时，`DATE_SPAN` 无法把「10 日」识别为日期成分（其前面没有「N 年/N 月」），于是产出「试用期写成「10 日」，而内部规则阈值按月数配置，引擎不做天与月的换算」的 `needs_review` 卡。结论方向安全（转人工、不判通过、不判违法），但是**多余的噪声卡片**；线上 4.2 的实例中即出现该卡。
3. **否定／肯定并存只在同一段落内判定**：跨条款「一处写不设试用期、另一处写试用期 N 个月」时按「不能断定未约定」转 `needs_review`，不做跨段语义归并。
4. 移动端仍以 390×844 同源 iframe 取证，未用真机；托管注入的水印角标使线上 `index.html` 与本地哈希不同（第 3 节已说明，非缺陷）。

## 8. 冻结声明

- `main` = `b2c60cf`，线上产物 `index-DjOD4XFh.js`，冻结标签 **`v0.5.1-competition-freeze`** 指向本次文档提交后的 `main` HEAD。
- **文档提交不改动产物（实测）**：本次仅改 `README.md` 与 `docs/`，改后重跑 `npm run test`（534 passed / 1 skipped）、`npm run build`、`npm run lint`（108 文件 0/0），`dist/assets/index-DjOD4XFh.js` 与 `index-DXm5NXxd.css` 的 SHA-256 与第 3 节**逐字节相同** → 线上仍是与 `main` 等价的最新发布，**无需重发**。
- 依据负责人 2026-11-29 指示：**此后正式冻结比赛版本，不再新增功能，不再开展非阻塞性缺陷修复**。第 7 节各项留待赛后处理。
- 若赛后需再上线：`npm ci && npm run build` 后重新走一次发布 + 线上哈希对账，不得沿用本记录的哈希。
