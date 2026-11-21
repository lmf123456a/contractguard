# ContractGuard V0.2｜A 角色技术任务书：第二种合同审查模式接入

> **任务负责人：A（项目负责人 / 架构集成 / 审计）**  
> **项目仓库：** `lmf123456a/contractguard`  
> **文档日期：** 2026-11-21  
> **目标分支：** `feature/contract-modes`（先确保现有审计分支合并或确定正确基线）  
> **比赛截止：** 2026-11-30（准确提交时间以官方信息为准）  
> **状态：** 待执行，不代表代码已完成

## 0. 一句话定义本次任务

在已有**制造业采购合同初筛**的代码基础上，为系统增加**劳动者视角的劳动合同初筛**这一第二种审查模式的**公共架构与接入能力**，确保两种模式不会混用规则、不会污染审计历史，并让 B、C 能在统一接口上并行开发。

**A 只搭“第二条通道的管道”，不包办劳动合同规则与正式页面。**

- **原模式：** `manufacturing_procurement`（企业采购合同，当前仅支持 `buyer` 采购方立场）。
- **新增模式：** `employment`（普通劳动合同，当前仅支持 `employee` 劳动者立场）。
- **暂不覆盖：** 学生实习协议、劳务合同、租赁/培训/消费合同，也不做采购合同 `supplier` 供应商视角的差异化审查。
- 这里“第二通道”是指**第二种合同审查场景**，**不是**“规则引擎 + 大模型”的 LLM 双通道。本任务不开发大模型 API。

---

## 1. 现有仓库基线与启动检查

当前已有的关键代码（以实际分支内容为准）：

| 文件 | 已有作用 | 本次处理方式 |
|---|---|---|
| `src/types/contract.ts` | 公共类型：`ReviewInput`、`RulePack`、`ReviewResult` 等 | A 提议并实施最小接口扩展，须 B/C 确认 |
| `src/app/reviewFlow.ts` | 统一审查入口 `runReview()` | A 增加模式路由与严格校验 |
| `src/data/rules/default-pack.json` | 采购合同默认规则包 | A 补充适用合同类型 |
| `src/data/rules/rules.ts` | 规则包加载和校验 | A 扩展规则包验证、选择逻辑；复杂规则执行仍归 C |
| `src/audit/history.ts`、`export.ts`、`integrity.ts` | 审计历史、JSON 导出、摘要验证（在 `feature/audit` 中） | A 保持兼容，补充场景字段和回归测试 |
| `src/App.tsx` | 临时联调页面 | 仅在必要时修正错误立场选择/测试入口，正式 UI 交给 B |
| `src/engine/` | 采购合同解析与规则执行 | **不重构**；新增劳动合同执行器由 C 负责 |
| `tests/` | Vitest 测试 | A 增加模式路由、规则校验及审计兼容测试 |

### 开始前先解决 Git 分支关系

**检查 `main` 与 `feature/audit` 的实际提交状态**。此前审计改动位于 `feature/audit`，可能尚未合并进 `main`。

**推荐做法（新手优先）：**

1. 先对 `feature/audit → main` 建 PR，确认原审计功能的测试、构建和代码检查都通过，再合并。
2. 更新本地 `main`，从最新 `main` 新建 `feature/contract-modes`。
3. 双模式架构在新分支独立提交，最后再建 `feature/contract-modes → main` 的 PR。

**如果暂时不能合并审计分支：** 不要从旧 `main` 开始改而遗漏审计代码。可在团队同意后从 `feature/audit` 创建新分支并采用堆叠 PR，但对新手而言优先选择上述“先合并审计、再开新分支”的路径。

**本任务不要求让 Qoder 直接自动合并 PR。**

---

## 2. 范围与职责边界

### A 必须完成（P0）

1. 合同类型和立场的数据接口扩展。
2. 规则包明确声明适用合同类型和审查立场。
3. `runReview()` 按模式选择规则包，拒绝未上线/不支持的模式。
4. 防止“切换立场时直接修改规则包标签”的绕过问题。
5. 审计结果中正确保存模式、规则包版本和当次规则包快照。
6. 保留原采购合同审查、原文定位、JSON 导出及哈希校验能力。
7. 新增自动化测试；按 GitHub PR 交付可审查的改动。

### A 不应开发（明确交给 B / C）

| 事项 | 负责人 |
|---|---|
| 双模式首页、正式规则配置 UI、劳动者友好型结果卡片、导航与高亮 | B |
| 劳动合同规则包的实质规则、试用期/违约金/必备条款判断、法律来源核验 | C |
| 新增劳动合同 `Rule.kind` 的执行器、复杂条款抽取算法 | C |
| 完整法规 RAG、大模型私有部署、OCR、账号权限系统 | 比赛后续版本 |

**不能**为了赶时间把采购规则复制成“劳动合同规则”并声称已经支持劳动合同审查。

---

## 3. A 的任务拆解

### A-08｜公共类型：支持两种合同与两种有效立场

**建议修改：** `src/types/contract.ts`

建议最小变更（属于接口提案；以三人审核通过版本为准）：

```ts
export type ContractType = 'manufacturing_procurement' | 'employment';
export type PartySide = 'buyer' | 'supplier' | 'employee';

export interface ReviewInput {
  rawText: string;
  contractType: ContractType;
  partySide: PartySide;
  rulePack: RulePack;
}

export interface RulePack {
  id: string;
  version: number;
  contractType: ContractType; // 新增：适用场景
  partySide: PartySide;       // 已有：适用立场
  rules: Rule[];
}
```

**关键要求：**

- `buyer` / `supplier` 暂留在类型中便于兼容旧代码，但**比赛版不开放供应商规则**。
- `employee` 只与 `employment` 配对。
- 不在此任务凭空定义劳动合同的全部 `Rule.kind`、`Rule.target`；由 C 在确定规则算法后提出必要的类型扩展。
- 不允许使用 `as any`、修改类型断言或关闭 TypeScript 检查绕过编译错误。
- 新增 `contractType` 后，旧采购规则包及所有手写测试工厂都要显式补齐字段。

**交付：** 类型变更方案、团队确认记录、修改后可编译的公共契约。

### A-09｜规则包选择、场景校验与功能开关

**建议修改：** `src/app/reviewFlow.ts`、`src/data/rules/rules.ts`、`src/data/rules/default-pack.json`

在采购默认规则包中显式声明：

```json
{
  "id": "pack-mfg-demo",
  "version": 1,
  "contractType": "manufacturing_procurement",
  "partySide": "buyer"
}
```

上方只是**新增字段的结构示例**，不要替换原 JSON 中的 `rules` 数组。

建议将审查入口调整为：

```ts
export interface RunReviewOptions {
  rawText: string;
  contractType?: ContractType; // 仅为旧测试提供过渡兼容
  partySide: PartySide;
  rulePack?: RulePack;
}
```

过渡阶段未传 `contractType` 时按采购合同处理；新 UI 必须显式传入。

#### 必须严格处理的组合

| 传入场景 | 传入立场 | 预期行为 |
|---|---|---|
| 采购合同 | `buyer` | 正常执行原采购规则 |
| 采购合同 | `supplier` | **拒绝**：当前没有供应商专属规则包 |
| 劳动合同 | `employee`，但 C 的规则包未就绪 | **拒绝 / 显示暂未开放**，绝不能执行采购规则 |
| 劳动合同 | `buyer` / `supplier` | **拒绝**：立场不适用 |
| 自定义规则包类型或立场不匹配 | 任意 | **拒绝**，提供清楚的错误提示 |

当 C 的劳动合同规则包完成且测试通过，才由集成 PR 开启劳动模式；不得通过“空规则包返回全通过”伪装上线。

**校验要求：** 在执行引擎前，对 `RulePack` 实施运行时验证（不仅依赖 TS 类型），至少检查 `id`、`version`、`contractType`、`partySide`、`rules`、规则条目的必要字段；对于不支持的规则 `kind` 必须报错或交由 C 明确分派，绝不可默认落到必备条款检查。

**修复旧代码漏洞：** 当前临时页面曾在切换立场时执行 `setPack({...pack, partySide: side})`。这一做法只是**篡改规则包标签**，不是切换真实规则，应删除/阻断。暂时禁用供应商入口或清晰提示不支持。

**交付：** 审查入口与规则包模式路由、错误反馈、对应测试。

### A-10｜审计历史兼容性与规则快照

**建议修改：** `src/audit/` 相关文件；必要时最小修改 `src/App.tsx`。

确保**每条已保存审查记录**能明确说明：

- `reviewId`、审查时间；
- `contractType`、`partySide`；
- `rulePack.id`、`rulePack.version`；
- 当次规则包完整快照；
- 审查结论与对应审计事件；
- 使用的规则是“企业内部规则”还是“经过核验的法律规则”（后者的数据设计由 C 协助确定，未核验时不展示法律引用）。

**必须防范的旧问题：** 如果页面审查完合同后，用户又改了规则但没有重新执行审查，那么点击“保存本次记录”不能把**新规则包**当成**旧审查结果**的规则快照。应在审查时锁定本次使用的 `rulePack` 快照，并在保存时使用该快照（可先在 A 的临时页面保存 `lastReviewedPack`；接口变更需与 B 协商）。

**历史兼容：** 不能因新增字段而在页面加载时清空旧 `localStorage` 审查记录；对旧记录可标明“旧版本数据”，必要时进行经过测试的兼容读取。不得默认把缺少 `contractType` 的未知历史强行改成劳动合同记录。

**隐私边界：** 保持浏览器本地存储，不上传用户合同；历史保留短引用但不应声称“完全不含敏感数据”。

**摘要边界：** SHA-256 用于导出文件内容校验，不等于可信时间戳、独立防篡改存证或司法证明。

**交付：** 审计快照、历史列表与 JSON 导出在两个场景下可正确区分的接口能力，以及兼容性测试。

### A-11｜事件ID与失败反馈修复（与本次一起完成）

**建议修改：** `src/audit/events.ts` 和调用点。

- 将跨页面可能重复的模块级自增 `E0001` 改为唯一 ID，例如 `crypto.randomUUID()`；也可以使用 `reviewId + 序号`，但须处理审查前的阶段事件。
- 对不匹配规则包、未开放模式、空文本等情况，提供可理解且**不会被误记为已成功审查**的错误反馈。
- 真实阶段事件继续在阶段执行时生成；禁止写死模拟执行时间或声称发生了未执行的步骤。

**交付：** 唯一性测试、错误路径测试。

### A-12｜测试、集成、PR 交付

**必测用例：**

| 编号 | 输入/操作 | 预期结果 |
|---|---|---|
| A-T01 | 旧采购模拟合同，`buyer`，60天阈值 | 原有风险结论与定位仍正确 |
| A-T02 | 同一采购合同，阈值从60改90 | 超期风险随规则变化，历史旧快照不变 |
| A-T03 | `employment + employee`，劳动规则尚未实现 | 明确提示不可用，不套用采购规则 |
| A-T04 | `employment + buyer` 或采购合同 + `employee` | 拒绝场景与立场不匹配 |
| A-T05 | 采购合同 + `supplier`，没有专属规则 | 拒绝，不能修改规则包标签绕过 |
| A-T06 | 输入采购合同 + 劳动规则包（或反向） | 拒绝，提示 `contractType` 不匹配 |
| A-T07 | 审查后修改当前规则但不重审，再保存旧结果 | 历史仍保存旧的规则快照和版本 |
| A-T08 | 保存历史后刷新，读取记录并导出JSON | 记录仍可读取，SHA-256验证通过 |
| A-T09 | 故意修改导出JSON的风险结论 | SHA-256验证失败 |
| A-T10 | 多次生成事件，重新加载模块/页面 | ID 不发生可预见冲突 |
| A-T11 | 旧版历史数据 | 不丢失、不错误冒充另一种合同类型 |

需执行并在 PR 中附上实际结果：

```bash
npm install
npm run test
npm run build
npm run lint
```

**注意：** `npm run test` 通过不代表实际浏览器功能已验证；至少手动验证“采购审查→改规则→保存→刷新→导出→校验”的现有闭环。

---

## 4. 分支与 PR 操作规范

1. 检查 Git 工作区干净、`main` 已包含最近的审计改动。
2. 从更新后的 `main` 创建 `feature/contract-modes`。
3. 一次开发一个小任务，建议分别提交 A-08、A-09、A-10/A-11、A-12。
4. 将分支推送到 GitHub，创建 **独立 PR**：`feature/contract-modes → main`。
5. PR 标题建议：`feat: prepare employment review mode routing and shared contract types`。
6. PR 描述需列明：变更文件、接口兼容策略、测试命令与结果、尚未实现的功能、B/C需要确认的接口。
7. **在 B/C 确认公共类型后再合并**；不要让 Qoder 自动批准、自动合并未经检查的公共接口变更。

独立 PR 的目的：让双模式架构修改成为一个可单独审查、测试和撤回的工作单元，与 A 审计模块、B 页面、C 审查规则相互隔离。

---

## 5. B/C 接口交接清单（A 必须发送）

**给 B：**

- 哪个函数启动审查（`runReview()`）以及 `contractType` 和 `partySide` 如何传值。
- 劳动合同模式尚未可用时的错误/禁用提示；不得伪装已有劳动法律审查。
- 规则包由审查流程选择，界面**不能**自行修改 `rulePack.partySide` 伪造适配。
- 审计历史查询与异步 JSON 导出的调用方式（`await exportReviewRecord(...)`）。
- 模式切换后不得沿用上一个模式的审查结果和规则配置。

**给 C：**

- 规则包必须提供 `contractType + partySide`，劳动合同用 `employment + employee`。
- 需要新增 `Rule.kind` 的具体字段和执行器分派时，先提交接口变更提案并同步 A/B。
- 采购规则的回归测试必须保持通过。
- 新劳动合同规则没有证据或条件不足时返回 `needs_review`，不得编造法律依据。
- C 完成可用规则和测试后，由 A 集成开启劳动模式。

**交接成功的标准：** B、C 都能在各自开发分支中编译运行，并明确了解新旧合同类型的数据接口和未开放功能边界。

---

## 6. 验收与完成定义（Definition of Done）

A 的本次任务只有同时满足以下条件才能标记 **Done**：

- [ ] `feature/audit` 的既有审计改动已正确合并或作为明确的基线包含于本分支。
- [ ] 公共合同类型和规则包适用范围支持双模式，B/C 审核通过。
- [ ] 未实现的劳动模式会被明确拒绝，**不会误调用采购规则**。
- [ ] 不支持的供应商模式无法通过修改包标签绕过校验。
- [ ] 采购合同原审查与测试保持正常。
- [ ] 审计规则快照与当次结果一致，审查记录/导出保留合同类型与立场。
- [ ] 事件 ID 不再使用易重复的跨会话模块级序号。
- [ ] 旧本地审计数据可以安全读取，不发生静默丢失或错误归类。
- [ ] `npm run test`、`npm run build`、`npm run lint` 实际通过，结果写入 PR。
- [ ] 独立 PR 已创建、B/C 已确认、变更记录已更新。

**A 交付完成 ≠ 劳动合同模式完成。** C 需要真正实现劳动审查规则并验证，B 需要完成可用界面，之后才能对用户开放第二种合同审查模式。

---

## 7. 可直接复制给 Qoder 的首轮任务

```text
你现在是 ContractGuard 项目的协作开发助手。我负责 A 角色，只开发“第二种合同审查模式：劳动者视角劳动合同”的公共架构，不开发 B 的正式 UI，也不开发 C 的劳动合同法律规则。

请先阅读：
1. AGENTS.md
2. docs/task-board.md
3. docs/ContractGuard_V0.1_三人分工与开发技术规范.md
4. docs/ContractGuard_A_V0.2_双模式架构开发任务书.md
5. src/types/contract.ts
6. src/app/reviewFlow.ts
7. src/data/rules/rules.ts 和 src/data/rules/default-pack.json
8. src/audit/ 中已有审计实现

先检查 Git 分支：确认 feature/audit 是否已合并到 main。如果尚未合并，先报告分支依赖和推荐的安全操作，不要擅自覆盖 main 或自动合并。

第一轮仅完成 A-08 和 A-09：
- 引入 ContractType：manufacturing_procurement / employment
- 引入劳动者立场 employee
- 规则包必须显式声明 contractType，并在运行时验证
- runReview 根据 contractType + partySide 进行路由和适配检查
- 采购 buyer 模式保持原样可用
- 劳动 employee 模式在 C 的规则未完成前明确不可用，不能偷用采购规则
- 采购 supplier 模式明确不支持
- 禁止 UI 通过修改 rulePack.partySide 假装切换了审查立场

不要新增劳动合同执行器，不要添加大模型服务，不要引入后端/数据库，不要修改 B/C 负责的模块。公共接口变动如影响 B/C，先列出变更摘要，保留团队审查步骤。

为本轮变更新增必要的 Vitest 测试；运行 npm run test、npm run build、npm run lint；最后输出：变更文件、测试实际结果、未完成事项、下一轮 A-10/A-11 所需步骤、建议的 commit 与 PR 描述。
```

## 8. A 后续执行顺序

**第一轮：** 接口方案、分支基线、合同类型/立场匹配与路由（A-08/A-09）。  
**第二轮：** 审计快照兼容、历史与导出适配、事件唯一性（A-10/A-11）。  
**第三轮：** 回归测试、B/C 接口确认、PR、合并与集成（A-12）。

**原则：最小改动、可测试、可回滚。比赛阶段优先保证原有采购合同闭环不被新增模式破坏。**
