# 接口变更提案：双模式合同类型与立场（A-08）

> 状态：**待 B/C 确认**。依据 `docs/ContractGuard_A_V0.2_双模式架构开发任务书.md` 第 3 节 A-08。
> 本提案已在 `feature/contract-modes` 分支实施为可编译代码，但**未经三人确认不得合入 `main`**。
> 日期：2026-11-21　提出人：A

## 1. 变更内容（`src/types/contract.ts`）

```ts
// 新增
export type ContractType = 'manufacturing_procurement' | 'employment';

// 扩展：新增 'employee'；'supplier' 暂留兼容旧代码，比赛版不开放
export type PartySide = 'buyer' | 'supplier' | 'employee';

export interface ReviewInput {
  rawText: string;
  contractType: ContractType; // 原为字面量 'manufacturing_procurement'
  partySide: PartySide;
  rulePack: RulePack;
}

export interface RulePack {
  id: string;
  version: number;
  contractType: ContractType; // 新增必填字段：适用合同场景
  partySide: PartySide;
  rules: Rule[];
}
```

`ReviewResult.contractType` 原本引用 `ReviewInput['contractType']`，自动跟随扩展，无需另行改动。

## 2. 明确不变更的部分

- `Rule.kind`、`Rule.target`、`Finding`、`Clause`、`AuditEvent` 一律不动。
- 劳动合同需要的新 `Rule.kind`（试用期、违约金等）由 **C 在确定算法后另行提案**，本次不凭空定义。
- `Decision`、`Severity`、`basisType: 'internal_policy'` 不变；未核验法律来源前不新增法律依据类型。

## 3. 配对与开放约束（运行时强制，见 A-09）

| contractType | 合法 partySide | 比赛版是否开放 |
|---|---|---|
| `manufacturing_procurement` | `buyer` | ✅ 开放（原有闭环） |
| `manufacturing_procurement` | `supplier` | ❌ 拒绝：无供应商专属规则包 |
| `employment` | `employee` | ❌ 暂未开放：等 C 的规则包完成并测试通过后由集成 PR 开启 |
| `employment` | `buyer` / `supplier` | ❌ 拒绝：立场不适用 |
| 其他组合 | — | ❌ 拒绝 |

- `employee` 只与 `employment` 配对。
- 规则包的 `contractType` / `partySide` 是**声明**，不是可被 UI 随意改写的标签；`runReview` 会做运行时校验，改标签不能绕过模式限制。

## 4. 兼容性影响

- **旧规则包 JSON / 手写测试工厂**：必须显式补齐 `contractType`。`default-pack.json` 已补 `"contractType": "manufacturing_procurement"`；仓库内测试工厂均基于 `loadDefaultRulePack()` 派生，自动携带。
- **B 的页面**：调用 `runReview` 时新 UI 必须显式传 `contractType`；过渡期未传时按采购合同处理（仅为旧测试兼容）。切换模式后不得沿用上一模式的审查结果与规则配置；界面不得自行修改 `rulePack.partySide`。另：`runReview` 返回值新增 `rulePack` 字段（本次审查锁定的规则包深拷贝快照，A-10），**保存历史必须用 `outcome.rulePack`**，不要用界面当前编辑中的规则包；此为附加字段，不破坏现有解构。
- **C 的引擎**：`reviewContract(input)` 签名不变；采购规则回归测试保持通过。劳动合同执行器由 C 新增，A 不代写。
- **旧 localStorage 审计记录**：缺少 `contractType` 的旧记录按「旧版本数据」兼容读取，不静默丢弃、不改写为劳动合同（A-10 第二轮落实并测试）。

## 5. 需要 B/C 回复确认的问题

1. B：是否接受 `RunReviewOptions` 增加可选 `contractType`（过渡兼容）？正式页面何时显式传值？
2. C：劳动合同规则包预计交付时间？需要哪些新 `Rule.kind` / `Rule.target`（请另提提案）？
3. 双方：`supplier` 保留在类型中但比赛版拒绝执行，是否同意？

确认记录请回复在本 PR 评论区或团队群，由 A 汇总后更新本文档状态。