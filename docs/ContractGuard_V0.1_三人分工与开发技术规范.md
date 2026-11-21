# ContractGuard V0.1｜三人分工与开发技术规范

> **文档编号**：CG-DEV-001　 **版本**：V1.0　 **日期**：2026-11-21  
> **适用阶段**：Qoder 高校创造力大赛比赛版本（11 月 21—29 日开发）  
> **依据**：《ContractGuard 智审平台 · 架构设计说明》v1.0；本文件是**比赛实施规范**，不是原架构全部功能的实现承诺。  
> **团队**：A（项目负责人）、B（前端与交互）、C（审查引擎）；正式姓名由团队自行填写。

## 0. 执行摘要：所有人先读这一页

**本次只交付一个真实可运行的 Web MVP**：输入模拟采购合同 → 解析条款 → 按企业内部规则检查 → 定位原文并展示结果 → 修改规则后复查 → 记录审查历史并导出。第一版不要求真正的法规 RAG、扫描 OCR、私有模型或企业多租户。

| 成员 | 唯一主责任务 | 必须交付 | 不负责什么 |
|---|---|---|---|
| **A（你）** 产品与集成、审计 | `src/audit/`；统一接口评审；样例/验收；合并与部署；参赛材料 | 可追溯记录、规则版本快照、JSON 导出、稳定公开演示 | 不自行实现另一套规则判断；不重写 B/C 模块 |
| **B** 前端与交互 | `src/pages/`、`src/components/`、页面样式 | 4 个页面、结果双栏、风险定位、规则编辑表单 | 不在页面中写死风险结果；不替代 C 的规则逻辑 |
| **C** 核心审查引擎 | `src/engine/`、`src/data/rules/`、引擎单测 | 条款切分、5 项规则检查、结构化风险输出 | 不决定整个网站 UI；不引入复杂后端或向量数据库 |

**三条铁律**：① 11 月 22 日前三人一起打通最小闭环；② 11 月 26 日完成 P0 功能集成；③ 11 月 27 日起原则上只修 Bug，不扩功能。代码生成 ≠ 通过验收。

## 1. 交付范围与产品边界

### 1.1 P0：必须实现

1. **审查工作台**：粘贴合同文本、加载样例合同、选择采购方/供应商立场、开始审查。
2. **审查结果页**：显示条款、风险卡片、风险等级、内部规则依据和人工复核提示；点击卡片定位原文。
3. **规则中心**：至少 5 项规则；支持启停、修改数值阈值、保存新版本、同合同重新审查。
4. **审计中心**：展示真实执行事件、审查记录、规则版本、两次结果差异；导出 JSON。
5. **工程交付**：自动化测试、错误提示、README、GitHub 仓库、Qoder Sites 公网访问。

### 1.2 P1：完成 P0 后才考虑

- DOCX 文件上传与文本解析（**上传后必须真的能解析**；否则保留文本粘贴）。
- 有后端代理与密钥保护的真实 LLM 语义辅助；UI 明确区分“规则判定”和“AI 建议”。
- Markdown 报告、批量样例、规则变更对比更丰富的视图。

### 1.3 本次明确不做

扫描 OCR、法规向量库/RAG、微服务、Kafka、ClickHouse、企业账号和租户、复杂审批流、Word 插件、私有化大模型、商业支付。不能因为这些功能在长期架构里出现，就擅自加到比赛任务。

**审查声明**：本产品仅进行合同风险初筛；“付款期限 ≤ 60 天”之类为**模拟企业内部规则**，不是普遍适用的法律规定。对无法可靠确认的内容返回“需人工复核”，禁止假装已完成法律审核。只使用虚构样例合同进行公开演示。

## 2. 系统技术架构与开发环境

### 2.1 比赛版数据流

```text
审查工作台（B）
  └─ ReviewInput（统一数据结构）
       ↓
解析器 parseContract（C）
       ↓
规则包（C，配置由 B 编辑） → 执行器 reviewContract（C）
       ↓
ReviewResult（统一数据结构）
       ├─ 审查结果 UI + 原文定位（B）
       └─ 审计记录 + 规则快照 + 导出（A）
```

原始架构的 S1/S2/S3/S5/S6 在本版做简化实现；S4 法规 RAG、S7 完整人工审批、S8 自动质量闭环暂不实现。**审计时间轴只能展示真实发生的节点**，不能展示不存在的检索或人工审批事件。

### 2.2 统一技术栈

- 前端与规则执行：**React + TypeScript + Vite + Tailwind CSS**；一个代码仓库、一个可构建的 Web 应用。
- 状态管理：优先 React 内置状态；确需跨页面共享时，统一在 `src/app/` 提供状态管理，避免每人各建一套。
- 数据：`src/data/` 存虚构合同与规则；审计历史先用浏览器 `localStorage`（不保存真实敏感合同全文）。
- 测试：Vitest（单元测试）；端到端可用 Playwright 或手动测试清单。
- 版本与部署：GitHub；主分支 `main`；公开部署以 Qoder Sites 当时实际支持的能力为准。

**提醒**：只做浏览器静态站点时，不允许把 LLM API Key 放进前端源码或部署环境中供浏览器读取。未能安全接入后端时，AI 语义审查功能延后。

### 2.3 建议目录及归属

```text
contractguard/
├─ src/
│  ├─ app/                 # A 牵头：整合路由、状态、调用链
│  ├─ pages/               # B：Dashboard / Review / Rules / Audit
│  ├─ components/          # B：上传区、风险卡片、高亮视图、时间轴展示
│  ├─ engine/              # C：parser / extractor / reviewer / evaluators
│  ├─ audit/               # A：events / history / export / integrity
│  ├─ data/
│  │  ├─ samples/          # A：虚构合同样例
│  │  └─ rules/            # C：规则包样例；B 从界面编辑副本
│  ├─ types/               # A+B+C 首日共同确认，不得单人擅改
│  └─ main.tsx
├─ tests/                  # 各人提交本模块测试
├─ docs/                   # A：需求、接口、演示、测试记录
└─ README.md               # A：运行、构建、测试、部署说明
```

## 3. 三人共用的接口契约（首日冻结）

**这部分是最重要的协作约定。** A、B、C 在 11 月 21 日共同确认 `src/types/contract.ts`，之后接口改动必须先发消息并通过 Pull Request 审查。

```ts
export type PartySide = 'buyer' | 'supplier';
export type Decision = 'hit' | 'pass' | 'needs_review';
export type Severity = 'high' | 'medium' | 'low';

export interface ReviewInput {
  rawText: string;
  contractType: 'manufacturing_procurement';
  partySide: PartySide;
  rulePack: RulePack;
}

export interface Clause {
  id: string;             // 如 A03
  heading: string;
  text: string;
  start: number;          // 在 rawText 中的 UTF-16 起点（包含）
  end: number;            // 在 rawText 中的 UTF-16 终点（不包含）
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  kind: 'payment_days_max' | 'required_clause';
  target: 'payment' | 'acceptance' | 'delivery' | 'breach' | 'warranty';
  thresholdDays?: number; // 仅付款期限规则使用
  severity: Severity;
  basisType: 'internal_policy';
  description: string;
}

export interface RulePack {
  id: string;
  version: number;       // 每次保存修改后递增
  partySide: PartySide;
  rules: Rule[];
}

export interface Finding {
  id: string;
  ruleId: string;
  decision: Decision;
  severity?: Severity;   // 命中风险时填写
  clauseId?: string;     // 缺失条款可不填写
  quote?: string;        // 必须与原文一致
  start?: number;        // 原文偏移，仅有可靠位置时填写
  end?: number;
  reason: string;
  suggestion: string;
}

export interface ReviewResult {
  reviewId: string;
  createdAt: string;      // ISO 8601
  contractType: ReviewInput['contractType'];
  partySide: PartySide;
  rulePackId: string;
  ruleVersion: number;
  clauses: Clause[];
  findings: Finding[];
}
```

**统一调用约定**：

```ts
parseContract(rawText: string): Clause[]
reviewContract(input: ReviewInput): ReviewResult
saveReviewRecord(result: ReviewResult, rulesSnapshot: RulePack, events: AuditEvent[]): void
listReviewRecords(): AuditRecord[]
exportReviewRecord(recordId: string): string  // 返回 JSON 文本
```

- C 的函数**只返回数据，不操作页面 DOM**。B 只能调用引擎接口获取结果，不能复制逻辑。
- A 在工作流层调用 C 并生成真实事件；B 在页面层调用 A 提供的工作流函数。三人不要分别发明自己的审查流程。
- `Finding.start/end` 与 `Clause.start/end` 必须对应**未经改写的原始 `rawText`**；全文位置采用 JS 字符串索引（UTF-16）。同一合同中重复句子不能随便匹配第一次出现的位置。
- `required_clause` 未检测到对应表述时，优先输出 `needs_review`，而不是“确定违法/缺失”；不确定是否解析成功，也应输出 `needs_review`。
- `findings` 允许一条合同对应多个结果；不要假设“一条只有一项风险”。

**审计事件契约**（A 定义并让 B/C 依赖）：

```ts
export interface AuditEvent {
  id: string;
  reviewId: string;
  timestamp: string;
  stage: 'intake' | 'parse' | 'rules_loaded' | 'review' | 'report' | 'saved';
  status: 'success' | 'warning' | 'error';
  summary: string;
  meta?: Record<string, string | number | boolean>;
}
```

事件由实际函数执行时产生。审计历史保存`result + rulePack 快照 + events`。浏览器本地存储仅适合演示，默认不在审计历史中保存完整合同原文。导出 JSON 的 SHA-256 摘要用于完整性校验，不能称为法律意义上的可信存证。

## 4. A 的技术任务单｜产品、审计与集成

**负责人**：A（你）　 **代码主目录**：`src/audit/`、`src/app/`、`docs/`  
**依赖**：首日接口契约；C 提供 `ReviewResult`，B 调用集成工作流。

| 任务号 | 开发内容 | 交付文件/功能 | 验收方法 |
|---|---|---|---|
| A-01 | 创建仓库、Vite 工程、依赖和脚本 | `README.md`、`package.json`、`docs/` | 全体执行安装、启动、测试、构建成功 |
| A-02 | 维护共享接口和工作流 | `src/types/`、`src/app/reviewFlow.ts` | 输入文本后能调用 C、返回结果给 B |
| A-03 | 记录真实审查事件 | `src/audit/events.ts` | 每一次运行事件有 `reviewId`、时间和阶段 |
| A-04 | 保存规则快照与历史 | `src/audit/history.ts` | 改规则前后能分别查到旧/新版本 |
| A-05 | JSON 导出与哈希校验 | `src/audit/export.ts` | 下载记录、重算 SHA-256 可校验；篡改后失败 |
| A-06 | 集成测试与部署 | `tests/flow.test.ts`、部署链接 | 最小闭环通过且公网正常访问 |
| A-07 | 比赛交付 | `docs/demo.md`、截图和视频 | 三分钟演示无人工替换数据 |

**A 的交接接口**：B 获得 `runReview(input)` 和 `getAuditRecords()`；C 不必实现浏览器存储。A 负责统筹联调，不负责替 B/C 从零重写所有模块。

**A 的完成定义**：至少两次真实审查记录；规则包版本可见；时间轴真实；JSON 导出有效；更换电脑/无痕模式不会误称历史同步到云端。

## 5. B 的技术任务单｜前端与交互

**负责人**：B　 **代码主目录**：`src/pages/`、`src/components/`、`src/styles/`  
**依赖**：A 的工作流方法；C 的 `Finding` 和 `Clause` 数据结构。

| 任务号 | 开发内容 | 交付文件/功能 | 验收方法 |
|---|---|---|---|
| B-01 | 工作台 | `DashboardPage.tsx` | 输入文本/加载样例/选立场/开始审查都可用 |
| B-02 | 审查结果双栏 | `ReviewPage.tsx`、`FindingCard.tsx` | 风险数和风险内容来自真实 `ReviewResult` |
| B-03 | 原文定位 | `ContractViewer.tsx` | 点击风险，滚动并高亮正确 `start/end` |
| B-04 | 规则中心 | `RulesPage.tsx`、`RuleEditor.tsx` | 阈值修改、启停、保存版本、重跑有效 |
| B-05 | 审计展示 | `AuditPage.tsx`、`AuditTimeline.tsx` | 能从 A 的记录列表打开详情、导出 |
| B-06 | 响应式和异常态 | 公共组件、样式 | 空文本、加载中、错误、无风险结果均有正常页面 |

**B 的硬要求**：演示初期可使用 fixture 假数据搭 UI，但 11 月 25 日联调后必须删除假审查入口；不能将预设风险结果写进点击处理函数。原文高亮只依据结果提供的可靠偏移；缺失条款显示“未在文中可靠定位”，不高亮不存在内容。

**B 的完成定义**：四个页面切换流畅；审查主路径不需要开发者工具；更换不同样例合同显示不同结果；UI 不决定风险结论。

## 6. C 的技术任务单｜合同解析与规则引擎

**负责人**：C（优先由最熟悉 AI 编程工具且能调试的人担任）  
**代码主目录**：`src/engine/`、`src/data/rules/`、`tests/engine/`

| 任务号 | 开发内容 | 交付文件/功能 | 验收方法 |
|---|---|---|---|
| C-01 | 文本条款切分 | `parser.ts` | 支持“第一条”“第1条”“1.1”样例；偏移回切一致 |
| C-02 | 规则数据定义 | `rules.ts`、`default-pack.json` | 规则启停、阈值、立场、版本字段可读写 |
| C-03 | 付款期限检查 | `evaluators/payment.ts` | 75 天对 60 天命中，对 90 天不命中 |
| C-04 | 4 项必备条款提示 | `evaluators/required.ts` | 验收、交付、违约、质保的缺项提示可区分 |
| C-05 | 审查结果组装 | `reviewer.ts` | 始终输出契约中的 `ReviewResult` |
| C-06 | 单元测试与边界条件 | `tests/engine/*.test.ts` | 不同合同、重复引文、空文本、模糊期限有测试 |

**规则策略**：第一版实现一条可量化规则（付款期限）+ 四条必备条款检查。后四条仅提供“可能缺失，需人工核查”的提示，不判断违法。采购方/供应商立场必须保存在审查输入和结果中；若当前规则未针对立场做差异化，界面须明确标识使用的规则包，不能假装已适配所有立场。

**不能做的事**：直接运行 JSON 内任意表达式或 `eval`；把关键词命中解释为完整合同理解；把“工作日”和“自然日”混作相同期限；引用未经核查的法律条文。识别失败时返回 `needs_review`。

**C 的完成定义**：所有输出可解释、原文索引准确、配置改变能改变结果、测试通过；没有针对某一份演示合同写死结果。

## 7. 协作流程：怎么合并才不会乱

### 7.1 首日“三人一起做”的任务

1. A 建 GitHub 仓库并创建 React/Vite/TS 工程；三人能本地运行。
2. 三人确认第 3 节接口，提交 `src/types/contract.ts`；A 锁定基础依赖和目录。
3. C 先写 `reviewContract` 的**最简付款期限规则**；B 做一个输入框和结果区；A 将两者接通并记录一次事件。
4. 使用“75 天付款、60 天内部上限”的虚构合同跑通端到端；把该版本提交到 `main`。
5. 上述闭环完成后，才同时开启各自的功能分支。

### 7.2 Git 分支与合并

- `main`：随时可运行；只有通过构建/核心测试的代码才可合入。
- `feature/audit`、`feature/frontend`、`feature/engine`：每人主要在自己的分支开发。
- 每次 Pull Request 说明：**改了哪些文件、功能演示、测试结果、是否修改公共类型**。
- 修改 `src/types/`、全局依赖或路由方案，须先征得三人同意。合并顺序通常为：C 的稳定接口 → A 的集成/审计 → B 的页面对接；遇到依赖可分小 PR 提交。
- Qoder 每次只领一个小任务，明确“允许修改目录”；禁止一键重建整个项目。

### 7.3 每日协作节奏

每日 10 分钟同步：已完成的可运行功能、阻塞项、下一步；A 在 `docs/task-board.md` 维护状态：`Todo → Doing → Review → Done`。任务“Done”必须有**实际运行截图或通过的测试**。

## 8. 时间表与合并节点

| 日期 | A（产品/审计/集成） | B（前端） | C（引擎） | 当天共同验收 |
|---|---|---|---|---|
| **11/21** | 工程、仓库、接口、样例 | 最简输入与结果框 | 1 条付款规则 | 输入→判断→显示→记录跑通 |
| **11/22** | 事件模型、工作流 | 4 页面骨架 | 条款切分与偏移 | 切换页面且可调用真实引擎 |
| **11/23** | 历史存储 | 双栏结果、高亮 | 付款规则边界测试 | 75/60、75/90 检查正确 |
| **11/24** | 规则快照与导出 | 规则中心 | 4 条必备条款检查 | 5 项规则可用 |
| **11/25** | 集成两条核心流程 | 全部接口接通 | 修复解析与规则问题 | 全流程联调成功 |
| **11/26** | 版本对比、验收清单 | 审计 UI 和异常态 | 核心测试覆盖 | **P0 功能冻结** |
| **11/27** | 回归测试与部署准备 | 交互/兼容性修复 | 误判与定位修复 | 不再增大功能范围 |
| **11/28** | 发布 Qoder Sites | UI 最终检查 | 引擎最终回归 | 外网链接实测可用 |
| **11/29** | 视频、说明、提交 | 协助录屏 | 协助技术介绍 | 参赛交付核对完成 |

> 截止日期、提交要求以主办方最新规则为准；本计划预留最后一天作为缓冲，不以最后一分钟提交为目标。

## 9. 公共测试数据与最终验收

### 9.1 三份共同维护的虚构合同

- `sample-payment-75.txt`：明确“验收合格后 75 日内付款”，内部阈值 60 天，应触发该规则。
- `sample-payment-45.txt`：明确“验收合格后 45 日内付款”，内部阈值 60 天，不触发付款超期规则。
- `sample-incomplete.txt`：刻意不写验收/质保等内容，应产生“可能缺失、需人工复核”的提示。

另设置一条边界用例“75 个工作日”：若规则只支持自然日，必须返回无法确认，而非直接当作 75 个自然日计算。

### 9.2 端到端验收清单

| 编号 | 用例 | 通过条件 | 第一责任人 |
|---|---|---|---|
| T01 | 打开部署网站 | 公网可访问，无白屏或关键报错 | A |
| T02 | 输入/切换合同 | 不同文本会得到不同审查结果 | B+C |
| T03 | 合同条款解析 | 条款内容与 `start/end` 对应原文 | C |
| T04 | 付款期限阈值 | 75/60 命中；75/90 不命中 | C |
| T05 | 必备条款检查 | 没证据时提示人工复核，不虚构法条 | C |
| T06 | 原文高亮 | 点击风险定位正确引用；缺失项不乱定位 | B |
| T07 | 规则保存 | 保存后规则包版本递增且复审生效 | B+C |
| T08 | 审计历史 | 两次审查记录及各自规则快照不同 | A |
| T09 | 审计时间轴 | 仅包含实际发生的阶段事件 | A+B |
| T10 | JSON 导出 | 导出信息完整、有效；摘要校验可执行 | A |
| T11 | 异常输入 | 空文本、重复句子、模糊期限不导致崩溃 | B+C |
| T12 | 自动化检查 | `npm run test`、`npm run build` 均通过 | 三人 |

### 9.3 演示脚本（严格使用真实产品）

1. 打开网站，加载 `sample-payment-75.txt`，选择规则包 `制造业采购·演示标准 V1`。
2. 点击审查；在左侧原文定位“75 日内付款”，右侧展示60天内部阈值的命中依据。
3. 进入规则中心，将阈值改为90天，保存为新版本，重跑同份合同；付款超期告警消失。
4. 打开审计中心，比较两次审查的规则版本与审查结果，并导出第二次记录。

**合格标准**：三分钟内从头到尾操作完成，无法通过人工切换截图或预设输出伪装结果。

## 10. 发给 Qoder 的任务提示词模板

**先统一要求**：每次开始前，让 Qoder 阅读 `docs/` 本规范与 `src/types/contract.ts`。优先最小修改；不要新增技术栈；运行测试和构建；列出改动文件以及手动验收方法。

### A 的第一条任务

> 请阅读 `docs/ContractGuard_V0.1_三人分工与开发技术规范.md`。我负责 A：集成与审计。请检查现有 Vite/React/TS 项目，在不修改 `src/engine/` 和 UI 页面逻辑的前提下，实现 `src/audit/` 的审查事件记录、规则快照存储、历史列表和 JSON 导出功能，维护统一的 `src/app/reviewFlow.ts`。先给出小任务清单，再逐项实现。所有操作使用共享类型，提供最小单元测试，运行 `npm run test`、`npm run build` 并报告结果。

### B 的第一条任务

> 请阅读项目任务规范及 `src/types/contract.ts`。我负责 B：前端。仅在 `src/pages/`、`src/components/` 和页面样式范围内开发；先做审查工作台与左右双栏结果页。页面通过统一工作流接口获取真实 `ReviewResult`，不要把风险结果写死在组件中。风险卡片点击后要根据 `start/end` 定位原文；缺失条款不高亮。完成后说明改动文件、测试步骤与待对接项，不要更改审查引擎。

### C 的第一条任务

> 请阅读项目任务规范及 `src/types/contract.ts`。我负责 C：审查引擎。只修改 `src/engine/`、`src/data/rules/` 和对应单元测试。先实现 `parseContract(rawText)` 与 `reviewContract(input)`，优先完成“付款期限75天、内部上限60天”的真实判定和原文偏移。然后增加4项必备条款检查。对模糊条件返回 `needs_review`，禁止虚构法律依据，禁止使用 `eval`。请每次完成一个小功能就执行 Vitest 并报告结果。

## 11. 风险清单与降级策略

| 风险 | 早期信号 | 处理策略 | 决策人 |
|---|---|---|---|
| 三人代码合不起来 | 公共类型被各自改动、反复冲突 | 冻结接口，小 PR 逐个合并，恢复最近可运行版本 | A + 全体 |
| 合同解析误判 | 无法定位、误识别“工作日” | 缩小支持格式，明确显示“需人工复核” | C |
| 前端好看但是假数据 | 换合同结果不变 | 删除假数据入口，优先真实数据流 | B+C |
| AI 接口延期 | 服务端缺失、密钥暴露风险 | 取消 AI 按钮，保留规则引擎 | A |
| 部署失败 | 本地正常但公网白屏 | 提前在 11/28 前试部署，检查路由和静态资源路径 | A+B |
| 时间不足 | 11/25 未全流程连通 | 砍 DOCX、动画、复杂可视化；保留粘贴、规则、审计 | A |

## 12. 最终交付清单与团队签收

- [ ] GitHub 仓库可访问，`main` 可构建；README 包含本地运行、测试与部署步骤。
- [ ] 四个页面可用；五项规则可执行；三份样例可复测。
- [ ] 风险卡片定位原文；规则修改导致正确结果变化。
- [ ] 历史审查含规则快照与真实事件，支持 JSON 导出。
- [ ] Qoder Sites 公网部署并经非开发者打开验证。
- [ ] 录制真实操作演示，完成产品介绍、功能截图、技术说明、测试记录。
- [ ] 所有人都能口头解释自己模块的输入、输出、核心逻辑和已知限制。

**A 签收：**________　**B 签收：**________　**C 签收：**________  
**当前版本变更需团队三人知情。未经讨论，不得将长期架构中的 P2 功能追加到比赛版本。**
