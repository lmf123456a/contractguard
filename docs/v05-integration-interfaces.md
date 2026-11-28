# V0.5 集成接口约定：本地三层审查 × 法律知识库（B）× AI 增强（C）

编写人：A　　日期：2026-11-28　　分支：`feature/core-review-upgrade-v05`
面向：B（`n3xlz`，法律知识库）、C（`alexji114`，AI 增强审查模块）、负责人
性质：**接口冻结建议**。B、C 按本文件的签名实现即可，不必等对方；A 负责在集成 PR 里接线并跑回归。

---

## 0. 归属与「不要重复开发」清单

| 能力 | 归属 | 已交付 / 待交付 | A 侧提供 |
|---|---|---|---|
| 三层本地审查（确定性 / 规则 / 跨条款） | A（引擎部分代 C 写） | **已完成**，350 项测试绿 | — |
| 法律知识库数据 + 查询 | **B** | 已在 `origin/feat/b-legal-kb`（10 部法源、97 条已核验原文、19 类风险映射） | 只读适配器 `src/app/legalBasis.ts`：条文线索 → B 的库 |
| AI 增强审查（模型调用、提示词） | **C** | 未推分支，本文件即接口约定 | 调用编排 `src/app/aiIntegration.ts`：超时、校验、合并、降级 |
| 结果合并与去重 | **A** | 已实现并通过 31 项契约测试 | `mergeAiFindings()` |
| 开关与同意门 | **A 定逻辑 / B 定 UI** | A 侧完成，UI 待接 | `AiIntegrationProfile` |
| 审计与历史兼容 | A | 已实现（旁路事件，不改存储形状） | `IntegratedReview.events` |

**不要重复开发**：
- C 不要自己写知识库、不要自带法条文本、不要重复实现规则判定 —— 条文与本地结论都在 `AiReviewRequest` 里给你。
- B 不要在库里写「是否违法」的判定 —— `formatArticleCitation` 已经只做事实拼装，保持这个边界。
- 双方都不要改 `src/types/contract.ts`；需要冻结文件配合的地方集中在第 6 节，由 A 单独提类型提案 PR。
- 双方都不要自己合并结果或自己写去重逻辑 —— 走 A 的 `integrateReview()`，否则「本地 pass 被 AI 覆盖」这类问题会分叉出两套实现。

A 侧接缝文件（本分支已存在，可直接读）：
- [src/types/integration.ts](file:///C:/Users/33870/Desktop/新建文件夹/contractguard/src/types/integration.ts) — 五个接口的类型定义，带注释说明每条约束的理由
- [src/app/legalBasis.ts](file:///C:/Users/33870/Desktop/新建文件夹/contractguard/src/app/legalBasis.ts) — 条文线索适配器 + `RISK_TYPE_BY_TARGET` 映射
- [src/app/aiIntegration.ts](file:///C:/Users/33870/Desktop/新建文件夹/contractguard/src/app/aiIntegration.ts) — 开关、超时、校验、合并、能力声明
- [tests/app/integration.test.ts](file:///C:/Users/33870/Desktop/新建文件夹/contractguard/tests/app/integration.test.ts) — 31 项契约测试（桩件形状与 B 的真实模块逐字段一致）

---

## 1. 接口一：法律知识库查询接口（B 已交付，A 适配）

B 的模块保持现状即可，A 不 import 它，而是声明结构化类型 `LegalKb` 让 B 的实现「形状上满足」：

```ts
// B 提供（origin/feat/b-legal-kb:src/legal/query.ts）
searchLegal({ scenario?, riskType?, lawName?, article? }): LegalArticle[]
articlesForRisk(riskType): LegalArticle[]
getArticleById('lct:十九'): LegalArticle | undefined
```

集成 PR 里 A 只做一次注入（B 无需改动）：

```ts
import { searchLegal, articlesForRisk } from '../legal/query';
const kb: LegalKb = { searchLegal, articlesForRisk };
await integrateReview(outcome, rawText, { mode: 'on', provider, kb });
```

### 1.1 两边口径不一致的地方（A 已处理，但建议 B 收口）

| 口径 | 引擎（A/C） | 知识库（B） | A 的适配 |
|---|---|---|---|
| 法律名 | 简称《劳动合同法》 | 全称「中华人民共和国劳动合同法」 | 去 `中华人民共和国` 前缀后**等值**匹配 |
| 条号 | 阿拉伯「第19条」 | 中文「第十九条」 | `toCnArticleNumber()` 转换（1–999，含「一百零八」这类补零） |
| 匹配方式 | — | `searchLegal` 的 `lawName`/`article` 是**包含**匹配 | A 侧改为精确等值：`包含匹配`下「第十九条」会同时命中「第二十九条」，属于真实缺陷 |

**给 B 的两个建议**（不阻塞，B 自己的 PR 里做）：
1. `LegalArticle` 增一个 `shortName` 字段（如「劳动合同法」）与阿拉伯条号 `articleNo`，消费方就不必各自实现中文数字归一化。
2. `searchLegal` 的包含匹配建议改为等值或加 `exact` 开关，理由见上表。

### 1.2 核验三态（A 侧口径，界面必须按此渲染）

| `ResolvedBasis.level` | 含义 | 界面动作 |
|---|---|---|
| `verified` | 库中有该法该条且效力状态含「现行有效」 | 可给官方链接 + 「条文已核验（日期）」；**仍不得写「违法」** |
| `stale` | 条文在库中但效力状态已非现行有效 | 警示「该条文效力状态为 X，请以最新文本复核」，不给链接 |
| `unresolved` | 库里没这条 / 法律未收录 / 记录重复 / 未注入库 | 「未能在法律知识库中核验，请人工核对」，**绝不编造 URL** |

### 1.3 真实缺口清单（拿 B 的 97 条数据逐字比对的结果，不是估计）

引擎当前输出 39 条去重后的条文线索，**23 条能在 B 库中唯一命中（59%）**，16 条命中不到：

| 未命中 | 归类 | 建议 |
|---|---|---|
| 《劳动合同法》第12、17、36、72条 | 法律已收录、条文未收录 | B 补（劳动合同必备条款、约定服务期、约定离职、集体合同衔接） |
| 《劳动法》第36、39条 | 同上 | B 补（每周至少休息一日、不定时工作制审批） |
| 《民法典》第6、533、565、618条 | 同上 | B 补（公平原则、情势变更、通知解除、瑕疵减免） |
| 《仲裁法》第5、16、18条 | 同上（库中仅有 3、27、28、93） | B 补；或 A 把 R-DSP-011 的线索改写成库中已有的口径 |
| 《安全生产法》第52条、《民事诉讼法》第35条、《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条 | **法律未收录** | B 决定收录与否；未收录前这些结论按 `unresolved` 显示，只作人工核对线索 |

在 B 补齐之前，这 16 条不会显示链接、不会冒充「已核验」——这是设计行为，不是缺陷。

---

## 2. 接口二：AI 审查输入输出结构（C 按此实现）

C 实现一个 provider 即可，目录建议 `src/engine/ai/`（归 C）：

```ts
import type { AiReviewProvider, AiReviewRequest, AiReviewResponse, AiReviewFailure } from '../../types/integration';

export const myProvider: AiReviewProvider = {
  egress: 'local',              // 必须如实声明：合同正文是否离开浏览器
  label: '××模型 · 版本',        // 界面展示，不允许留空
  maxInputChars: 60_000,        // 可选；缺省 A 用 200_000
  async review(req: AiReviewRequest): Promise<AiReviewResponse | AiReviewFailure> {
    // req.rawText / req.clauses / req.localFindings / req.legalArticles / req.signal(AbortSignal)
    return { status: 'ok', findings: [/* AiFindingDraft */], truncated: false, model: '…', durationMs: 1234 };
  },
};
```

`AiFindingDraft`（C 返回的单条结论）**刻意收紧**：

| 字段 | 约束 | 违反时 A 的动作 |
|---|---|---|
| `reason` / `suggestion` | 必填非空 | 丢弃并记录「缺少结论正文」 |
| `decision` | 允许出现 `'pass'`，但 A 一定拒绝 | 丢弃并记录「AI 不得给出通过判定以覆盖本地结论」 |
| `quote` + `start/end` | 必须满足 `rawText.slice(start,end) === quote`；偏移缺失时只接受全文唯一出现位置 | 切不回或有歧义 → 丢弃并记录「无法唯一定位」 |
| `claimedBasisRefs` | 模型自称的法条 | 经 B 的库核验为 `verified` 才写入 `basisRefs`，否则进 `aiProvenance.unverifiedClaims` |
| `riskCategory='legal_suspect'` | 必须有核验过的条文支撑 | 自动降级为 `commercial_risk` |
| `confidence` | 仅用于同层排序 | 界面不得渲染成「出错概率」 |
| `source` | A 统一打 `'ai'`，C 不需要填 | — |

失败路径：`return { status: 'failed' | 'timeout' | 'invalid' | 'truncated', message: '中文说明' }`，或抛异常 —— A 都会转成显式能力受限声明，本地结果不受影响。`message` 不要包含密钥、原始响应体或用户合同片段。

C 不要做的事：不要在提示词里让模型输出「合同无风险」这类总结性判定；不要把风险结论写死在分支里；不要在浏览器端读取任何 API Key（见第 7 节）。

---

## 3. 接口三：AI 增强审查开关

```ts
interface AiIntegrationProfile { mode: 'off' | 'on'; provider?: AiReviewProvider; consent?: boolean; timeoutMs?: number; kb?: LegalKb }
```

- **默认 `off`**。关闭时 `provider` 一次都不会被调用，展示列表与本地结果逐条一致（测试已锁：`tests/app/integration.test.ts`「关闭时不调用 provider」）。
- 开关状态**只存会话内存**，与规则包编辑版本同一口径（刷新回默认），避免把「上次开了 AI」误当成这次也同意上传文本。
- **同意门**：`provider.egress === 'server'` 且未 `consent` 时，A 直接拒绝调用并记 `consent_required`，本地结果照常返回。
- B 的 UI 落点建议（两处即可，不新开页面）：
  1. 工作台审查按钮旁一个开关，`egress==='server'` 时旁边必须出现「合同正文将发送到外部模型」的明示文案与勾选同意；
  2. 结果页顶部状态条显示 `aiStatus` 与 `capability` 文本（AI 未跑成时是 amber 警告，不是隐藏）。
- A 侧已经把 `aiStatus` / `aiAccepted` / `aiRejected` / `finalFindings` 写进审计事件的 `meta`，界面不需要自己统计。

---

## 4. 接口四：本地与 AI 风险结果的合并与去重

`mergeAiFindings(local, drafts, rawText, provider, profile)` 的规则，全部有测试守着：

1. **只合并真重复**：与本地结论原文区间重叠 **且**（风险性质相同 **或** 结论主干前 16 字归一化相同）。
2. **存在性 pass 不掩盖实质风险**：重叠对象是 `decision === 'pass'` 的本地结论时**不折叠**，AI 风险照样保留，pass 也保留。
3. **同一条款的独立风险不丢弃**：区间重叠但风险性质不同 → 各自保留。
4. **折叠不吞信息**：AI 的 `suggestion` 以「（AI 补充：…）」并入本地结论，本地 `ruleId` / `source` / 偏移不变。
5. **排序**：命中 → 需复核 → 通过；同级按风险等级；再同级**本地在 AI 之前**；再按原文位置、`ruleId`。
6. **丢弃必须可见**：`merge.aiRejected[]` 逐条带中文原因，写进审计事件与能力声明条数，不做静默过滤。
7. **不设条数上限**：本地 33 条就显示 33 条，AI 新增几条就加几条；如需分批展示由界面自己折叠，不得截断数据。

---

## 5. 接口五：法律依据、原文证据、审计记录的兼容

| 对象 | 现状 | 集成后 |
|---|---|---|
| `Finding.basisRefs` | 本地层由 `riskPatterns.ts`/执行器静态声明，`tests/engine/statuteRefs.ts` 逐字核验 | 本地层不变；AI 层只有经 B 库 `verified` 的线索才写入，且换成全称写法 |
| 原文证据不变量 | `Finding.quote === rawText.slice(start,end)`，回归硬条件定位准确率 = 1.00 | AI 结论走同一断言（测试已锁）；不满足即丢弃，不引入「无法高亮的结论」 |
| `ReviewResult` | 本地三层结果 | **引用与内容都不变**：`integrated.result === outcome.result`。AI 结论只在 `integrated.findings` 旁路，历史保存/SHA-256 导出链路零改动 |
| `AuditRecord` | 存 result + 事件 + 规则包快照 | 保存时把 `integrated.events` 追加进 `events` 即可（同一 `reviewId`），旧记录不含这些事件也仍能渲染 |
| 旧结果（V0.4 产物） | 无 `coverage`、无 `source` | 继续按「较早版本引擎产出」显示；无 `source` 的结论按规则引擎标注（与 `FindingCard` 现口径一致） |
| 审计时间轴 | 5 个阶段 | AI 层事件暂复用 `stage: 'review'`（不改冻结类型），加 `meta.aiStatus` 区分；若三人同意第 6 节的增量，再改成独立 `ai_review` 阶段 |

---

## 6. 需要三人同意的冻结文件增量（A 会在集成 PR 前单独提）

全部为纯增量、旧数据仍可读；**不接受任何一条都可以继续跑**（当前实现走旁路，不依赖这些字段）：

1. `FindingSource` 联合增加 `'ai'`（现在 AI 结论只能靠 `ruleId` 前缀 `AI:` 区分）。
2. `ReviewResult.coverage` 增加可选 `ai?: number`（现在 `ai` 计数只在旁路的 `IntegratedReview.coverage` 里）。
3. `AuditEvent.stage` 联合增加 `'ai_review'`（AI 层想要独立时间轴行的话需要）。
4. `Finding` 增加可选 `aiProvenance?`（若希望 AI 溯源随 `result.findings` 一起入库，而不是只在旁路列表里）。

提案文档在集成时以 `docs/types-proposal-ai-legal-integration.md` 提出，附逐字段兼容证据（同 `docs/types-proposal-core-review-v05.md` 的写法）。

---

## 7. 必须先定的前提：AI 从哪里调用（**当前最大阻塞**）

站点是 Qoder Sites 上的**纯静态前端**，约束写死在 AGENTS.md 与 V0.1 规范第 69 行：不允许把 API Key 放进前端源码或浏览器可读的环境变量；未能安全接入后端时 AI 延后。三条可选路线：

| 路线 | 做法 | 代价 | A 的判断 |
|---|---|---|---|
| A. Qoder Sites Function + Secret | 推理放在站点函数里，密钥存平台 Secret，浏览器只调同源接口 | **合同正文会离开浏览器** → 现在 README/界面上「文本只在本地处理、不上传」的隐私声明必须改写，并加同意 UI | 唯一能真正用上大模型又不把密钥放进浏览器的路线，但等于改变产品定位，需负责人拍板 |
| B. 完全本地推理（浏览器内小模型） | 模型文件走静态资源，正文不出机器 | 体积（几十 MB 起）与首屏性能，效果有限；站点产物会从 415 kB 涨到不可接受 | 不推荐用于本版 |
| C. 本版不做外部模型，把「AI 增强」定义为 C 的独立深度分析模块 | 例如文书结构/意图推断的本地算法模块，仍走 `AiReviewProvider` 接口（`egress:'local'`） | 能力上限仍是规则+启发式 | **推荐**：接口不变，将来换成路线 A 只是替换 provider |

C 的模块按第 2 节接口实现，**三条路线都能插进来**，所以这条决策不阻塞 C 的开发；只阻塞「是否同意上传正文」这句话怎么写进界面。请负责人在合并前定路线，A 据此决定 README 与结果页文案。

---

## 8. 联调步骤（谁先谁后、每步跑什么）

1. **B**：在 `origin/feat/b-legal-kb` 上补第 1.3 节缺口条文或回复「不收录」，提 PR → A 审 `src/legal/` 与 `data/legal/`，跑三件套合并。
2. **C**：基于最新 `main`（含 A 的 P0 分支合并结果）新建 `src/engine/ai/`，只需导出 `AiReviewProvider`，自带 provider 单测（用假 fetch/假响应，不联网），提 PR。
3. **A**：集成 PR 做四件事——注入 `kb`、注入 provider、`App.tsx` 加开关状态、`ResultPage` 改读 `integrated.findings`；补一条「开关关闭时与本地结果逐条一致」的端到端回归。
4. 合并顺序：`A 的 P0` → `B 的知识库` → `C 的 AI` → `A 的集成`。每步之后跑 `npm run test && npm run build && npm run lint`，全绿才继续；**不动 `src/types/contract.ts`**，除非第 6 节提案被三人接受。
5. 演示与部署：三件套通过且负责人同意后再走发布，线上产物需重新做字节级一致性取证。

## 9. 给 B / C 的最小验收清单（自查后再提 PR）

- [ ] 没有新增依赖，没有引入 `eval` / 后端框架 / 状态管理库 / UI 组件库
- [ ] 没有改动 `src/types/contract.ts`、`OPEN_MODES`、别人的目录
- [ ] 没有把 API Key 放进源码、`.env`、`import.meta.env`（浏览器可读的都算泄露）
- [ ] 结论都带可回查的原文位置，或明确不带位置；没有「看起来对但指不出第几条」的结论
- [ ] 法条一律「待核对线索 + 人工确认」口径，界面不出现「已认定违法」
- [ ] 失败/未启用路径有显式提示，不会让页面看起来像「合同没有问题」
- [ ] `npm run test && npm run build && npm run lint` 全绿，PR 描述写明改动文件与测试数
