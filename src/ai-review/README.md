# 独立 AI 增强审查模块（ai-review）

合同全文语义审查：服务端接入真实 LLM（OpenAI 兼容 Chat Completions），输出结构化 JSON，并对模型输出做**原文逐字校验**与**法律依据白名单校验**。独立于核心审查引擎：不修改 `src/engine/`、`src/app/reviewFlow.ts`、`App.tsx` 与冻结类型；规则引擎的 `internal_policy` 判定链路不受影响。

- 法律数据优先经 B 的 `src/legal/query.ts` 接口获取（`articlesForScenario` / `formatArticleCitation` / `legalRiskMapping`）。
- 暂不含 RAG、向量库与复杂检索；法条以场景白名单整体注入提示词。
- 零新增依赖：核心为纯 TS，服务端为 `node:http`（Node ≥ 24 原生 TS 运行）。

## 1. 目录

```
src/ai-review/
├── types.ts      # 输入输出契约（只读复用冻结的 ContractType/PartySide/Severity）
├── legal.ts      # 法律上下文（结构兼容 query.ts 的 LegalArticle）
├── prompt.ts     # 提示词拼装（全文 + 法条白名单 + 输出规则）
├── parse.ts      # JSON 提取与结构校验（容忍围栏/杂散文字）
├── validate.ts   # 原文校验 + 法条白名单校验 + needs_review 降级
├── client.ts     # OpenAI 兼容 LLM 客户端（超时/重试/错误分类）
├── review.ts     # 编排入口 runAiReview（任何失败都返回结构化结果，不抛异常）
└── index.ts      # 公共入口（经 query.ts 构建法律上下文）
server/
└── ai-review-server.ts   # 零依赖服务端代理（密钥只在服务端环境变量）
tests/ai-review/          # 26 项测试（fake transport + 真实 http 回环，全部离线）
```

## 2. 服务端快速开始

```bash
# 密钥只配置在服务端环境，绝不进入前端源码或浏览器可读变量
export CG_LLM_BASE_URL="https://api.deepseek.com/v1"   # 任一 OpenAI 兼容服务
export CG_LLM_API_KEY="<服务端密钥>"
export CG_LLM_MODEL="deepseek-chat"
node server/ai-review-server.ts
# AI 审查代理已启动: http://127.0.0.1:8787（模型 deepseek-chat，法条 97 条）
```

| 环境变量 | 必需 | 默认 | 说明 |
|---|---|---|---|
| `CG_LLM_BASE_URL` | 是 | — | OpenAI 兼容 base URL（自动拼 `/chat/completions`） |
| `CG_LLM_API_KEY` | 是 | — | 服务端密钥；不出现在响应体与日志 |
| `CG_LLM_MODEL` | 是 | — | 模型名 |
| `CG_AI_REVIEW_PORT` | 否 | 8787 | 监听端口 |
| `CG_AI_REVIEW_HOST` | 否 | 127.0.0.1 | 监听地址（默认仅本机） |
| `CG_LLM_TIMEOUT_MS` | 否 | 60000 | 单次 LLM 请求超时 |
| `CG_LLM_MAX_RETRIES` | 否 | 2 | 429/5xx/网络错误重试次数（指数退避） |
| `CG_LLM_MAX_TOKENS` | 否 | 4096 | 输出 token 上限 |

### 端点

**`GET /api/health`** → `200`

```json
{ "ok": true, "model": "deepseek-chat", "provider": "api.deepseek.com", "kb": { "articles": 97, "riskTypes": 19 } }
```

**`POST /api/ai-review`**（请求体 ≤ 1MB）

```bash
curl -s http://127.0.0.1:8787/api/ai-review -H 'Content-Type: application/json' -d '{
  "rawText": "采购合同\n甲方应于验收合格后 75 日内付款。",
  "scenario": "manufacturing_procurement",
  "partySide": "buyer"
}'
```

## 3. 输入输出契约

### 3.1 请求 `AiReviewRequest`

| 字段 | 类型 | 必需 | 说明 |
|---|---|---|---|
| `rawText` | string | 是 | 合同全文（未改写原文；非空，≤ 60000 字符） |
| `scenario` | `'manufacturing_procurement' \| 'employment'` | 是 | 合同场景（复用冻结 `ContractType`） |
| `partySide` | `'buyer' \| 'supplier' \| 'employee'` | 否 | 审查立场（复用冻结 `PartySide`） |

### 3.2 响应 `AiReviewResult`（HTTP 200/400/502 均返回此结构）

| 字段 | 类型 | 说明 |
|---|---|---|
| `status` | `'ok' \| 'needs_review' \| 'error'` | ok=全部发现通过校验；needs_review=存在降级/丢弃；error=请求或上游失败 |
| `findings` | `AiFinding[]` | 通过校验的风险发现（按 severity、原文位置排序，≤ 50 条） |
| `summary` | string \| null | 模型总体概括（≤ 2000 字符） |
| `warnings` | string[] | 校验过程警示（丢弃/降级/非法字段逐条记录） |
| `error` | `{ code, message } \| null` | 结构化错误（见 §5） |
| `model` | string \| null | 实际模型名 |
| `usage` | `{ promptTokens, completionTokens } \| null` | token 用量（上游提供时） |
| `durationMs` | number | 耗时 |

### 3.3 `AiFinding`

| 字段 | 类型 | 说明 |
|---|---|---|
| `riskType` | string \| null | 19 类风险枚举之一（payment/delivery/…/work_injury）；枚举外置 null |
| `title` | string | 风险标题 |
| `severity` | `'high' \| 'medium' \| 'low'` | 非法值按 medium 处理并警示 |
| `quote` | string | **已通过逐字校验的原文片段** |
| `start` / `end` | number | **`quote === rawText.slice(start, end)` 恒成立** |
| `suggestion` | string | 修改/复核建议 |
| `legalBasis` | `AiLegalBasis[]` | 已通过知识库校验的法条引用（articleId/lawName/article/status/effectiveDate/sourceUrl） |
| `needsReview` | boolean | true=需人工复核（模型不确定或法条校验降级） |
| `reviewNote` | string? | 降级原因 |

## 4. 校验规则（模型输出 → 可信结果）

1. **原文校验**：`quote` 必须是 `rawText` 的逐字连续子串（`indexOf` 定位）；未命中 → 整条发现丢弃 + warning。绝不输出无法切回原文的引用或位置。
2. **法条校验**：`legalBasis` 只接受提示词白名单内的 `articleId`（按场景经 `query.ts` 过滤）；未知/跨场景引用 → 移除 + warning + 该发现降级 `needsReview`。
3. **枚举校验**：`riskType` 限 19 类枚举，否则 null；`severity` 限三级，否则 medium。
4. **去重**：同 title+quote 合并。
5. **降级**：任一发现 `needsReview` 或全部发现被丢弃 → 整体 `status: 'needs_review'`。
6. 本产品仅做风险初筛，不构成法律意见；提示词明确禁止编造法律依据、禁止把内部阈值当作法律规定。

## 5. 错误码

| code | HTTP | 含义 |
|---|---|---|
| `invalid_request` | 400 | 请求体/字段非法、空文本、未知路径、方法错误 |
| `text_too_long` | 400 | 全文超过 60000 字符 |
| `not_configured` | 500 | 服务端配置缺失 |
| `timeout` | 502 | LLM 请求超时 |
| `network` | 502 | 网络错误（重试耗尽） |
| `auth` | 502 | 上游 401/403（不重试；检查服务端密钥） |
| `rate_limit` | 502 | 上游 429（重试耗尽） |
| `http_error` | 502 | 上游其他 HTTP 错误 |
| `empty_response` | 502 | 上游返回空内容 |
| `invalid_json` | 502 | 模型输出无法解析为 JSON |
| `invalid_schema` | 502 | JSON 缺少 findings 数组等结构错误 |

## 6. 程序化调用（测试/未来集成）

```ts
import { legalContextForScenario, runAiReview, createLlmTransport } from './src/ai-review/index';

const transport = createLlmTransport({ baseUrl, apiKey, model }); // 仅服务端持有密钥
const result = await runAiReview(
  { rawText, scenario: 'manufacturing_procurement', partySide: 'buyer' },
  { transport, context: legalContextForScenario('manufacturing_procurement'), model },
);
```

`runAiReview` 依赖注入 `transport` 与 `context`，测试用 fake transport 完全离线。服务端 `handleAiReviewRequest(body, deps)` 为纯函数，`createReviewServer({ config, fetchImpl })` 可注入 fetch。

## 7. 集成边界与未对接点

- **前端未接线**：本 PR 不修改 `App.tsx` / `reviewFlow.ts` / 页面组件。后续 UI 接入应由 B/A 在各自目录经 HTTP 调用本代理，并在 UI 上明确区分「规则判定」与「AI 建议」。
- **密钥安全**：浏览器侧永远不持有密钥；前端只调用同源/本机代理。部署到公网时需由 A 统筹反向代理与访问控制（本代理默认仅绑定 127.0.0.1，未加鉴权/CORS）。
- **真实 LLM 联调**：模块与离线测试已就绪；真实调用冒烟需配置服务商密钥后进行（见任务板）。
- 服务端用 fs 装载 `data/legal/*.json`（与 `query.ts` 同构）：`query.ts` 的 JSON import 无 import attribute，Node 原生运行无法直接 import，故服务端复用 `legal.ts` 中的同构过滤/引用函数。