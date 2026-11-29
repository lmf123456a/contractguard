import { describe, expect, it } from 'vitest';
import { createProxyProvider, AI_PROVIDER_LABEL } from '../../src/app/aiProvider';
import { integrateReview } from '../../src/app/aiIntegration';
import { legalKb } from '../../src/app/legalKb';
import { runReview } from '../../src/app/reviewFlow';
import { resolveBasisRef } from '../../src/app/legalBasis';
import { configFromEnv, createReviewServer } from '../../server/ai-review-server';

/**
 * 真实模型联调（P0-4 的验收证据）。
 *
 * 与 `tests/ai-review/*` 里的注入式 fetch 不同，本用例走完整链路：
 * 真实代理进程 + 真实 HTTPS 调用 + C 的 JSON/原文校验 + A 的法条二次核验与合并。
 * 因此它默认跳过——只有本机显式导出 CG_LLM_BASE_URL / CG_LLM_API_KEY / CG_LLM_MODEL 时才发起网络调用，
 * 这样 `npm run test` 仍然无密钥、无网络、可重复。**模拟 transport 通过不能替代本文件通过。**
 *
 * 运行：`CG_LLM_BASE_URL=... CG_LLM_API_KEY=... CG_LLM_MODEL=... npx vitest run tests/app/ai-live.test.ts`
 */

const REQUIRED = ['CG_LLM_BASE_URL', 'CG_LLM_API_KEY', 'CG_LLM_MODEL'] as const;
const LIVE = REQUIRED.every((name) => Boolean(process.env[name]));

/** 故意混入本地规则已能抓到的违法点，验证 AI 是「补充」而不是「复述」。 */
const RAW = `劳动合同

甲方：某某智能科技有限公司
乙方：张三

第一条 试用期
试用期为九个月，试用期工资为转正工资的 60%。

第二条 保密与竞业限制
乙方离职后三年内不得进入同行业任何企业，甲方无需另行支付补偿。

第三条 付款与结算
甲方按季度与乙方结算提成，回款周期不固定，最迟可达十二个月。`;

/** 起真实代理（随机端口），用完即关，绝不把密钥写进任何断言或日志。 */
async function withLiveProxy<T>(fn: (endpoint: string) => Promise<T>): Promise<T> {
  const env = configFromEnv();
  const server = createReviewServer({
    config: env.config,
    ...(env.accessToken ? { accessToken: env.accessToken } : {}),
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as { port: number }).port;
  try {
    return await fn(`http://127.0.0.1:${port}/api/ai-review`);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
}

describe.skipIf(!LIVE)('真实 API 联调（需 CG_LLM_* 环境变量，缺省整体跳过）', () => {

  it(
    '真实模型结论经原文与法条校验后并入本地结果，本地结论不因此减少',
    { timeout: 120_000 },
    async () => {
      const outcome = runReview({ rawText: RAW, contractType: 'employment', partySide: 'employee' });
      const localRuleIds = outcome.result.findings.map((f) => f.ruleId).sort();

      await withLiveProxy(async (endpoint) => {
        const provider = createProxyProvider({ endpoint, label: AI_PROVIDER_LABEL });
        const merged = await integrateReview(outcome, RAW, {
          mode: 'on',
          kb: legalKb,
          consent: true,
          provider,
        });

        const notices = merged.capability.map((c) => c.text).join(' / ');
        expect(merged.aiStatus, `AI 层未完成：${notices}`).toBe('ok');

        // 1) 本地确定性结论一条不少：AI 层只能追加，不能覆盖或洗白
        const keptLocal = merged.findings.filter((f) => f.source !== 'ai').map((f) => f.ruleId).sort();
        expect(keptLocal).toEqual(localRuleIds);

        // 2) 真实模型确实产出了东西（不是空数组冒充「AI 说没问题」）
        expect(merged.merge.aiRawFindings, '模型未返回任何风险项，需检查提示词与模型可用性').toBeGreaterThan(0);
        expect(merged.merge.aiAccepted + merged.merge.aiFoldedIntoLocal).toBeGreaterThan(0);

        // 3) 每条 AI 结论都能从未改写的原文逐字切回，前端高亮不会指错
        for (const f of merged.findings) {
          if (f.source !== 'ai') continue;
          if (f.start === undefined || f.end === undefined || f.quote === undefined) continue;
          expect(RAW.slice(f.start, f.end), `AI 结论 ${f.ruleId} 的偏移与原文不符`).toBe(f.quote);
        }

        // 4) 进入 basisRefs 的条文必须在 B 的知识库核验通过并带官方链接；未通过的只披露不链接
        for (const f of merged.findings) {
          if (f.source !== 'ai') continue;
          for (const ref of f.basisRefs ?? []) {
            const resolved = resolveBasisRef(ref, legalKb);
            expect(resolved.level, `AI 引用的条文未通过知识库核验：${ref}`).toBe('verified');
            expect(resolved.url, `核验通过的条文缺少官方来源链接：${ref}`).toMatch(/^https:\/\//);
          }
          // 未能核验的线索只能作为「待核对声明」披露，不得同时出现在 basisRefs 里
          for (const claim of f.aiProvenance?.unverifiedClaims ?? []) {
            expect(f.basisRefs ?? [], `未核验的条文线索混进了正式依据：${claim}`).not.toContain(claim);
          }
        }

        // 5) 模型名由服务端回传，界面展示的溯源不能是前端编的
        expect(merged.aiLabel, '代理未回传模型名').toContain(AI_PROVIDER_LABEL);
        expect(merged.aiLabel).not.toBe(AI_PROVIDER_LABEL);

        // 记录真实联调数字，供最终集成报告直接引用（不含密钥、不含正文）
        console.log(
          '[ai-live] 模型=%s 本地=%d AI原始=%d 采纳=%d 并入本地=%d 需复核=%d 丢弃=%d 最终=%d 概括=%s',
          merged.aiLabel,
          merged.merge.localFindings,
          merged.merge.aiRawFindings,
          merged.merge.aiAccepted,
          merged.merge.aiFoldedIntoLocal,
          merged.merge.aiNeedsReview,
          merged.merge.aiRejected.length,
          merged.merge.finalFindings,
          merged.aiSummary?.slice(0, 80) ?? '(无)',
        );
        for (const rejection of merged.merge.aiRejected) console.log('[ai-live] 丢弃：%s', rejection.reason);
      });
    },
  );
});
