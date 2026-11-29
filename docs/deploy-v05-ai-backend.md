# V0.5 部署形态评估：Qoder Sites 能否承载 AI 代理

评估时间 2026-11-28。依据为已安装的 Sites 技能文档（`sites-building/references/functions.md`、`environment.md`、`function-backend.md`）与本仓库 `server/ai-review-server.ts` 的实际代码，不是推测。

> **本文档记录的是部署选项，不是比赛版的交付内容。** 负责人 2026-11-28 决定：比赛版 V0.5 作为**纯前端网站**独立部署，既不接入真实 LLM API，也不做路线 A 的 Deno 移植。AI 模块代码、`server/ai-review-server.ts` 与相关测试全部保留，界面入口由 `src/app/aiProvider.ts` 的 `AI_ENHANCEMENT_OPEN = false` 置灰并标注「暂未开放」。将来要启用服务端时，按本文路线 A 或路线 B 执行即可，无需重新调研。

## 1. 结论

| 问题 | 判定 | 证据 |
| --- | --- | --- |
| Sites 能否配置服务端环境变量／密钥 | **能**，且密钥值不经过源码、命令行、聊天与前端产物 | `functions.md` §Secret configuration：名字在 `prepare_site.secretNames` 声明（≤100 个，`[A-Z_][A-Z0-9_]{0,127}`），值由用户在 Portal Settings 输入，函数内 `Deno.env.get('CG_LLM_API_KEY')` 读取；本机 `get_context.runtime.host.secretValueInput = true` |
| Sites 能否原样跑我们当前的代理 | **不能** | 运行时是 `edge`，入口 `functions/index.ts` + `Deno.serve(handler)`，要求「Implement an HTTP handler … rather than an Express startup command or persistent background process」；打包器「does not resolve TypeScript path aliases, transform Node-specific modules, install dependencies」；`environment.md` 明示「Do not assume a Node server … or deployment-time package installation is available」 |

不兼容的具体位置（三处 Node 依赖，均在服务端壳层，不在 C 的算法里）：

- `server/ai-review-server.ts:7` `node:http` 常驻 `createServer` + `IncomingMessage/ServerResponse` 读写；
- `server/ai-review-server.ts:136-137` 用 `node:fs` 读 `data/legal/articles.json`、`risk-mapping.json` 作为法条白名单；
- `server/ai-review-server.ts:11` `node:crypto` 的 `timingSafeEqual` 做令牌比对。

好消息：`src/ai-review/`（C 的 transport / 校验 / 上下文构建）经 grep 确认**没有任何 `node:` 内置依赖**，算法层本身是 runtime-agnostic 的。

## 2. 路线 A：前后端一体化（需要移植，不是配置就能上）

要做的事，按依赖顺序：

1. 新增 `functions/index.ts`：`Deno.serve(handler)`，把 node:http 的请求体上限、413、429、CORS、健康检查逐条改写成 `Request → Response` 形式。
2. **C 的模块必须随包**：打包器只接受函数目录内的相对导入并显式写扩展名，不能 `import '../src/ai-review/review.ts'`。也就是说 `src/ai-review/*.ts` 要在 `functions/` 下产生第二副本，或由构建脚本同步。**这条是本路线最大的代价**：同一套原文/法条校验逻辑出现两份，漂移只能靠脚本约束。
3. 知识库改为随包数据：`data/legal/` 共 104 KB（`articles.json` / `laws.json` / `risk-mapping.json`），从 `readFileSync` 改为包内导入或构建期复制，并让 `npm run verify:legal` 继续做唯一校验源。
4. 令牌比对改 `crypto.subtle.timingSafeEqual`（或等价常量时间比较）。
5. **鉴权反而更干净**：Sites Gateway 会先按站点访问策略校验签名身份再转发，并剥离浏览器伪造的 `x-qoder-*` 与平台 Cookie，只注入 `x-qoder-user-context`。即「谁能用 AI」交给平台，不需要把访问令牌塞进前端包。
6. 限流要重新考虑：现在是进程内 `Map`（`server/ai-review-server.ts:38-39`），edge 多实例不共享计数，`CG_AI_RATE_LIMIT_MAX` 的实际效果会放宽，需要显式接受或改由平台侧额度控制。
7. 端点接线：前端默认同源 `/api/ai-review`（`src/app/aiProvider.ts:39`）。Sites 的调用路径是 `/functions/v1/app` 并支持子路径，需要 `VITE_AI_REVIEW_ENDPOINT=/functions/v1/app/ai-review`，且函数内路由不能假设收到的完整路径含逻辑名 `app`。
8. 验证手段缺口：本机 `deno: command not found`。技能文档明确「Frontend TypeScript checks and Node fixtures do not prove Deno compatibility」，所以要么先装 Deno 跑 `deno check` + 本地 `Deno.serve` 联调，要么把该检查放进 CI。
9. 未知项：edge 单次请求的超时上限文档未给数值，而我们最坏预算是 40.4s（`CG_LLM_TIMEOUT_MS=20000 × 2 次 + 退避`，见 `worstCaseLlmMs`）。**必须部署后实测，不能先假设能跑满。**

估工：一个完整工作日量级（移植 + 打包脚本 + 本地 Deno 验证 + 部署实测），且引入 C 模块副本。

## 3. 路线 B：最简独立后端（服务端代码零改动）

- 前端仍是 Qoder Sites 静态版（本地三层审查，无密钥、正文不外发，这就是可公开交付的形态）。
- 代理作为常驻进程跑在任意 Node ≥ 22.9 的主机（云主机 / 小容器 / 演示用本机 + 隧道）：

  ```bash
  CG_AI_REVIEW_HOST=0.0.0.0 \
  CG_AI_ACCESS_TOKEN=<随机长串> \
  CG_AI_ALLOWED_ORIGINS=https://<站点域名> \
  CG_LLM_BASE_URL=… CG_LLM_API_KEY=… CG_LLM_MODEL=… \
  npm run ai:server
  ```

- **必须自带 HTTPS**：`node:http` 不加密，合同正文不能走明文；用平台自带 TLS 或 Caddy/nginx 反代。
- 已有能力可直接用：非回环绑定却无令牌时拒绝启动（`server/ai-review-server.ts:357`）、CORS 放行 `X-Access-Token`（`:71`）、1 MiB 包体上限、429 + `Retry-After`、`/api/health` 只回模型名与条数。

本路线仍需两处前端改动（都在 A 名下 `src/app/`，不碰引擎）：

1. `src/App.tsx:199` 目前 `createProxyProvider({ endpoint, label })` **没有传 `accessToken`**。服务端一旦要求令牌（公网部署是强制的），浏览器每个请求都会 401。
2. `aiEndpointFromEnv`（`src/app/aiProvider.ts:249-255`）没有兑现 `.env.example` 的承诺「仅允许同源相对路径或已授权的 https 地址」：写 `http://` 也会被接受，等于把合同正文明文外送。需要加上协议校验。

**鉴权边界要说实话**：独立后端拿不到站点身份，`Origin` 可被非浏览器客户端伪造；访问令牌若打进前端包就不是秘密（任何人能从 bundle 里取走，等于把付费额度对全网开放）。MVP 的现实组合是：令牌当低摩擦门槛 + 主动限流 + 提供方额度上限 + 演示结束即吊销。要做到真正限住外部调用，需要 A 的网关身份或自有账号体系。

## 4. 需要负责人手动执行的操作

| # | 操作 | 路线 A | 路线 B |
| --- | --- | --- | --- |
| 1 | 授权为站点开通 Functions 后端（会分配云端资源） | 需要 | 不需要 |
| 2 | 在 Portal Settings 输入 Secret 值：`CG_LLM_API_KEY`（+ 非敏感的 `CG_LLM_BASE_URL` / `CG_LLM_MODEL`） | 需要 | 改为主机环境变量 |
| 3 | 提供一台常驻 Node 主机 + HTTPS 域名，或明确允许用本机 + 隧道做演示 | 不需要 | 需要 |
| 4 | 决定超时与额度：`CG_LLM_TIMEOUT_MS` / `CG_AI_BUDGET_MS` / `CG_AI_RATE_LIMIT_MAX`，以及模型侧的月度额度上限 | 需要 | 需要 |
| 5 | 同意把 C 的 `src/ai-review/` 以副本形式打进函数包（或同意加一个构建期同步脚本） | 需要 | 不需要 |
| 6 | 本机安装 Deno 以便 `deno check` 真实验证，或同意只靠部署后实测 | 需要 | 不需要 |
| 7 | 授权发布（`prepare_site` + `publish_site`；我不会自行发布） | 需要 | 需要 |

## 5. 建议

距官方截止 11-30、且 B 正基于本分支做独立验收的当下，建议先走 **路线 B 的降级形态**：公开站点保持纯本地审查，AI 增强版在受控环境（本机或内网主机）真实运行并录制证据——这正是任务书第八条允许的「保留公开本地审查版本及可在受控环境中真实运行的 AI 增强演示版本，并明确说明差异」。路线 A 作为一个独立、可延后的移植任务处理，避免在比赛前把未经验证的 edge 移植和 C 模块副本一起塞进交付。
