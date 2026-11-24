# 接口变更提案：AuditRecord 与导出签名（B/C 追认中）

状态：**实现已随 PR #1 合入 main（2026-11-21，负责人 A 决定先行合并）**；`AuditRecord` 与异步导出签名仍落在审计模块内，迁移进 `src/types/contract.ts` 须 B/C 追认后走单独 PR。B/C 如有异议走后续 PR 调整。

## 提案 1：新增 `AuditRecord`

规范第 3 节的调用约定已经引用 `AuditRecord`（`listReviewRecords(): AuditRecord[]`），但契约文件里没有定义它。当前实现放在 `src/audit/types.ts`：

```ts
export interface AuditRecord {
  recordId: string;   // 与 result.reviewId 相同
  savedAt: string;    // ISO 8601，写入本地存储的时刻
  result: ReviewResult;  // clauses[].text 已脱敏为空串
  rulePack: RulePack;    // 保存时刻的深拷贝快照
  events: AuditEvent[];  // 含 saved 阶段事件
}
```

建议确认后原样迁入 `src/types/contract.ts`，`src/audit/types.ts` 改为重导出，B 的审计页面直接从共享类型导入。

**脱敏约定**：历史与导出都不保存完整合同原文。`result.clauses[].text` 置空，仅保留 `id / heading / start / end`；`findings[].quote` 保留短引文。因此历史记录无法重放全文高亮，需要原文时重新输入合同。此约定对应规范第 2.2、3 节「默认不在审计历史中保存完整合同原文」。

## 提案 2：`exportReviewRecord` 改为异步

规范约定 `exportReviewRecord(recordId: string): string`。SHA-256 使用 Web Crypto `crypto.subtle.digest`，只能异步，故实现为：

```ts
exportReviewRecord(recordId: string, storage?: StorageLike): Promise<string>
verifyExportJson(text: string): Promise<{ ok: true; record: AuditRecord } | { ok: false; reason: string }>
```

**实施结果（2026-11-24 校正，以 `src/audit/export.ts` 为准）**：上面第二行的单数 `record` 只是提案时的草图，实际落地为**复数数组**，以支持批量导出与逐条校验：

```ts
exportReviewRecords(recordIds: string[], storage?: StorageLike): Promise<string> // JSON 数组，元素仍是单条 v1 payload
verifyExportJson(text: string): Promise<{ ok: true; records: AuditRecord[] } | { ok: false; reason: string }>
```

调用方一律读 `outcome.records`，不得改回单数形状；`tests/audit/v04-compat.test.ts` 有形状回归测试锁住这一点。摘要只覆盖 `record` 本身，外层 `exportedAt` 不在保护范围内。

不手写 SHA-256、不引入第三方加密依赖。B 调用处需 `await`。

## 提案 3：事件阶段顺序

`runReview` 的事件顺序调整为 `intake → rules_loaded → parse → review → report`（先校验规则包与立场，再切分条款），`saved` 由 `saveReviewRecord` 在真正写入存储时追加。时间戳在各阶段实际发生时记录；`reviewId` 由引擎生成，工作流事后回填到全部事件，保证 id 一致且时间真实。

## 不需要改契约的部分

- `partySide` 与 `rulePack.partySide` 不一致：在 `runReview` 内抛错阻止审查，不新增字段。
- 存储接口 `StorageLike` 属审计模块内部实现细节（便于测试注入），不建议进共享契约。
