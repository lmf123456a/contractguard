/**
 * P0 第 7 项「AI 真实调用」验收入口。
 *
 * 不能直接用 `npm run test:ai-live`：vitest 不会把 `.env` 注入 `process.env`，而
 * `tests/app/ai-live.test.ts` 的执行开关读的正是 `process.env`。密钥只写进 `.env` 时，
 * 整个 describe 会被静默 skip，退出码 0——「一次都没跑」就会被读成「跑并通过」。
 * 因此这里把「变量缺失」和「结果为 skip」都判成硬失败。
 *
 * 密钥只在本次子进程的环境里：不打印、不落盘、不出现在任何断言文本中。
 *
 * 用法：
 *   node scripts/ai-live-run.mjs            # 读 .env + 现有环境变量，真实调用并核对结果
 *   node scripts/ai-live-run.mjs --check     # 只校验配置，不发起任何付费调用
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const REQUIRED = ['CG_LLM_BASE_URL', 'CG_LLM_API_KEY', 'CG_LLM_MODEL'];
const TEST_FILE = 'tests/app/ai-live.test.ts';
const checkOnly = process.argv.includes('--check');

/** `.env` 只是默认值：已在 shell 里显式导出的变量优先，便于一次性覆盖而不改文件。 */
function dotEnv() {
  const file = resolve(ROOT, '.env');
  if (!existsSync(file)) return {};
  const parsed = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || m[1] === undefined || m[2] === undefined) continue;
    parsed[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
  }
  return parsed;
}

const env = { ...dotEnv(), ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined)) };
const missing = REQUIRED.filter((name) => !String(env[name] ?? '').trim());
if (missing.length > 0) {
  console.error(`[ai-live-run] 拒绝执行：缺少 ${missing.join(' / ')}。`);
  console.error('  变量缺失时 vitest 会跳过整个用例并返回 0，因此这里不做「跳过即通过」的处理。');
  console.error(`  请在 ${resolve(ROOT, '.env')}（已 gitignore）填写，或在当前 shell 中显式 export 后重试。`);
  process.exit(2);
}

// 复用服务端的同一份校验，避免「脚本以为没问题、代理启动才拒」的两处口径漂移。
const { configFromEnv, worstCaseLlmMs } = await import('../server/ai-review-server.ts');
let envConfig;
try {
  envConfig = configFromEnv(env);
} catch (error) {
  console.error(`[ai-live-run] 配置未通过代理自身的启动校验：${error instanceof Error ? error.message : String(error)}`);
  process.exit(3);
}
const { config } = envConfig;
if (checkOnly) {
  console.log(
    `[ai-live-run] 配置可用：上游 ${new URL(config.baseUrl).host} · 模型 ${config.model} · ` +
      `密钥已读取（${config.apiKey.length} 位，值不显示） · 最坏耗时 ${worstCaseLlmMs(config)}ms/预算 ${envConfig.budgetMs}ms`,
  );
  process.exit(0);
}

console.log(
  `[ai-live-run] 发起真实调用：上游 ${new URL(config.baseUrl).host} · 模型 ${config.model} · ` +
    `密钥 ${config.apiKey.length} 位（值不显示、不写日志） · 最坏 ${worstCaseLlmMs(config)}ms/预算 ${envConfig.budgetMs}ms`,
);
const run = spawnSync(process.execPath, [resolve(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', TEST_FILE], {
  cwd: ROOT,
  env,
  encoding: 'utf8',
  timeout: 180_000,
});
const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
console.log(output.trimEnd());
if (run.error) {
  console.error(`[ai-live-run] 子进程异常：${run.error.message}`);
  process.exit(4);
}

// 只看退出码不够：skip 也是 0。必须确认「确实执行过断言」。
const skipped = /\bskipped\b/i.test(output) || run.status !== 0;
if (skipped) {
  console.error(
    run.status === 0
      ? '[ai-live-run] 用例被跳过，未发起任何调用 —— 不计入第 7 项验收。'
      : `[ai-live-run] 用例执行但失败（退出码 ${run.status}）—— 第 7 项未通过，请按上面的断言信息定位。`,
  );
  process.exit(4);
}
console.log('[ai-live-run] 第 7 项验收：真实调用已执行且断言通过（以上 [ai-live] 行为可写入集成报告的数字）。');
