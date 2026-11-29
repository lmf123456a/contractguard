import { describe, expect, it } from 'vitest';
import type { AiFinding, AiReviewResult } from '../../src/ai-review/types';
import {
  AI_ENHANCEMENT_OPEN,
  AI_PROVIDER_LABEL,
  AI_PROXY_TIMEOUT_MS,
  AI_REVIEW_ENDPOINT_DEFAULT,
  AI_REVIEW_MAX_INPUT_CHARS,
  aiEndpointFromEnv,
  aiSwitchState,
  createProxyProvider,
  toBasisRef,
  toDraft,
  toIntegrationResult,
} from '../../src/app/aiProvider';
import { integrateReview } from '../../src/app/aiIntegration';
import { legalKb } from '../../src/app/legalKb';
import { resolveBasisRef } from '../../src/app/legalBasis';
import { runReview } from '../../src/app/reviewFlow';
import type { AiReviewRequest } from '../../src/types/integration';

/**
 * C 的 AI 模块 → A 的 `AiReviewProvider` 适配器测试。
 *
 * 这里全部用**注入的 fetch 桩**，不发真实网络请求，也不算作真实 LLM 联调（真实联调见
 * `tests/app/ai-live.test.ts`，需要服务端环境变量才会执行）。这些用例证明的是转换与降级语义：
 * 失败必须变成结构化状态、正文必须只发给本项目代理、模型自述法条必须回到 B 的库里二次核验。
 */

const RAW = `第一条 付款
预付款为合同总价的 90%，甲方应在签约后三日内支付。

第二条 试用期
试用期为九个月，试用期工资为转正工资的 60%。`;

function request(over: Partial<AiReviewRequest> = {}): AiReviewRequest {
  return {
    requestId: 'req-1',
    contractType: 'employment',
    partySide: 'employee',
    rawText: RAW,
    clauses: [],
    localFindings: [],
    legalArticles: [],
    egress: 'server',
    ...over,
  };
}

function aiFinding(over: Partial<AiFinding> = {}): AiFinding {
  return {
    riskType: 'payment',
    title: '预付款比例过高',
    severity: 'high',
    quote: '预付款为合同总价的 90%，甲方应在签约后三日内支付。',
    start: RAW.indexOf('预付款为合同总价'),
    end: RAW.indexOf('预付款为合同总价') + '预付款为合同总价的 90%，甲方应在签约后三日内支付。'.length,
    suggestion: '将预付款降至 30% 以内并约定交付节点付款。',
    legalBasis: [],
    needsReview: false,
    ...over,
  };
}

function result(over: Partial<AiReviewResult> = {}): AiReviewResult {
  return {
    status: 'ok',
    findings: [],
    summary: null,
    warnings: [],
    error: null,
    model: null,
    usage: null,
    durationMs: 0,
    ...over,
  };
}

function jsonResponse(body: unknown, init: { status?: number } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('单条结论转换', () => {
  it('模型自述的法条写成「《官方全称》第X条」线索，交给 B 的库二次核验', () => {
    const finding = aiFinding({
      legalBasis: [
        {
          articleId: 'lct:二十',
          lawName: '中华人民共和国劳动合同法',
          article: '第二十条',
          status: '现行有效',
          effectiveDate: '2013-07-01',
          sourceUrl: 'https://flk.npc.gov.cn/detail2.html?lct20',
        },
      ],
    });
    expect(toBasisRef(finding)).toEqual(['《中华人民共和国劳动合同法》第二十条']);
    const draft = toDraft(finding, 0);
    expect(draft.claimedBasisRefs).toEqual(['《中华人民共和国劳动合同法》第二十条']);
    expect(draft.riskCategory).toBe('legal_suspect');
  });

  it('needsReview 一律降级为需人工复核，模型说确定也不代为坐实', () => {
    expect(toDraft(aiFinding({ needsReview: true }), 0).decision).toBe('needs_review');
    expect(toDraft(aiFinding({ needsReview: false }), 0).decision).toBe('hit');
  });

  it('没有法条引用时按商业风险归类，不冒充「涉嫌违规」', () => {
    expect(toDraft(aiFinding({ legalBasis: [] }), 0).riskCategory).toBe('commercial_risk');
  });

  it('模型没写分析依据时如实说明，而不是替它编一段理由', () => {
    const withoutNote = toDraft(aiFinding(), 0);
    expect(withoutNote.reason).toContain('模型未给出进一步分析依据');
    const withNote = toDraft(aiFinding({ reviewNote: '该比例显著高于行业惯例' }), 0);
    expect(withNote.reason).toBe('预付款比例过高：该比例显著高于行业惯例');
  });

  it('缺修改建议时给出人工复核占位文案，避免整条结论因少一句话被丢弃', () => {
    expect(toDraft(aiFinding({ suggestion: '   ' }), 0).suggestion).toContain('请人工复核');
  });
});

describe('代理返回体 → 接缝状态', () => {
  it('每个错误码都落到明确状态，超时与结构非法不混为一谈', () => {
    expect(toIntegrationResult(result({ status: 'error', error: { code: 'timeout', message: '超时' } })).failure?.status).toBe('timeout');
    expect(toIntegrationResult(result({ status: 'error', error: { code: 'invalid_json', message: 'x' } })).failure?.status).toBe('invalid');
    expect(toIntegrationResult(result({ status: 'error', error: { code: 'text_too_long', message: 'x' } })).failure?.status).toBe('truncated');
    expect(toIntegrationResult(result({ status: 'error', error: { code: 'auth', message: 'x' } })).failure?.status).toBe('failed');
    // 缺 error 字段也不能冒充「跑成功了」
    expect(toIntegrationResult(result({ status: 'error' })).failure?.status).toBe('failed');
  });

  it('结论全部未通过校验时按「未产出可用结论」报告，不显示成「AI 已完成，0 条风险」', () => {
    const out = toIntegrationResult(result({ status: 'needs_review', findings: [] }));
    expect(out.response).toBeUndefined();
    expect(out.failure?.status).toBe('invalid');
    expect(out.failure?.message).toContain('全部未通过');
  });

  it('部分结论需复核时保留结论并交回接缝判定', () => {
    const out = toIntegrationResult(result({ status: 'needs_review', findings: [aiFinding({ needsReview: true })] }));
    expect(out.response?.findings).toHaveLength(1);
    expect(out.response?.findings[0].decision).toBe('needs_review');
  });

  it('服务端提示正文超上限时标记 truncated，即使仍有返回也按「可能不完整」处理', () => {
    const out = toIntegrationResult(result({ findings: [aiFinding()], warnings: ['正文超过上限，已按前 60000 字处理'] }));
    expect(out.response?.truncated).toBe(true);
  });

  it('模型名与耗时透传，界面据此记录实际调用的模型', () => {
    const out = toIntegrationResult(result({ findings: [aiFinding()], model: 'some-model-2026', durationMs: 1234, summary: '整体风险可控' }));
    expect(out.response?.model).toBe('some-model-2026');
    expect(out.response?.durationMs).toBe(1234);
    expect(out.response?.summary).toBe('整体风险可控');
  });
});

describe('浏览器侧代理调用', () => {
  it('正文只发给本项目代理，请求头里没有任何模型密钥', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const provider = createProxyProvider({
      endpoint: '/api/ai-review',
      accessToken: 'site-access-token',
      fetchImpl: async (url, init) => {
        seen = { url: String(url), init: init as RequestInit };
        return jsonResponse(result({ findings: [aiFinding()] }));
      },
    });
    const out = await provider.review(request());
    expect(seen).not.toBeNull();
    expect(seen!.url).toBe('/api/ai-review');
    expect(seen!.init.method).toBe('POST');
    const headers = seen!.init.headers as Record<string, string>;
    expect(Object.keys(headers).join(',')).not.toMatch(/authorization/i);
    expect(headers['X-Access-Token']).toBe('site-access-token');
    expect(JSON.parse(String(seen!.init.body))).toEqual({ rawText: RAW, scenario: 'employment', partySide: 'employee' });
    expect(out.status).toBe('ok');
  });

  it('声明为服务端外发，接缝才会在缺授权时拒绝调用', () => {
    const provider = createProxyProvider({ fetchImpl: async () => jsonResponse(result()) });
    expect(provider.egress).toBe('server');
    expect(provider.label).toBe(AI_PROVIDER_LABEL);
    expect(provider.maxInputChars).toBe(AI_REVIEW_MAX_INPUT_CHARS);
  });

  it('接缝层面的正文上限与 C 的硬上限一致，避免两边各说一套', async () => {
    const long = '甲'.repeat(AI_REVIEW_MAX_INPUT_CHARS + 1);
    let called = 0;
    const provider = createProxyProvider({
      fetchImpl: async () => {
        called += 1;
        return jsonResponse(result({ findings: [aiFinding()] }));
      },
    });
    const outcome = runReview({ rawText: long, contractType: 'employment', partySide: 'employee' });
    const merged = await integrateReview(outcome, long, { mode: 'on', provider, consent: true, kb: legalKb });
    expect(called).toBe(0);
    expect(merged.aiStatus).toBe('truncated');
    expect(merged.findings.length).toBe(outcome.result.findings.length);
    expect(merged.capability.some((n) => n.level === 'warn')).toBe(true);
  });

  it('请求被取消时按超时/取消报告，不抛异常打断结果页', async () => {
    const aborted = new AbortController();
    aborted.abort();
    const provider = createProxyProvider({
      fetchImpl: async (_url, init) => {
        if ((init as RequestInit).signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return jsonResponse(result({ findings: [aiFinding()] }));
      },
    });
    const out = await provider.review(request({ signal: aborted.signal }));
    expect('status' in out && out.status !== 'ok' ? (out as { message: string }).message : '').toContain('取消');
  });

  it('超时后接缝仍返回本地结果并显式声明能力受限', async () => {
    const provider = createProxyProvider({
      fetchImpl: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = (init as RequestInit).signal!;
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    const outcome = runReview({ rawText: RAW, contractType: 'employment', partySide: 'employee' });
    const merged = await integrateReview(outcome, RAW, { mode: 'on', provider, consent: true, timeoutMs: 5, kb: legalKb });
    expect(merged.aiStatus).toBe('timeout');
    expect(merged.findings.filter((f) => f.source !== 'ai').length).toBe(outcome.result.findings.length);
    expect(merged.capability[0].text).toContain('AI 增强部分未完成');
  });

  it('页面级取消信号会立刻中断在途请求，而不是让它挂到超时', async () => {
    const page = new AbortController();
    let sawAbort = false;
    const provider = createProxyProvider({
      fetchImpl: (_url, init) =>
        new Promise<Response>((resolve, reject) => {
          const signal = (init as RequestInit).signal!;
          signal.addEventListener('abort', () => {
            sawAbort = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
          setTimeout(() => resolve(jsonResponse(result({ findings: [aiFinding()] }))), 3000);
        }),
    });
    const outcome = runReview({ rawText: RAW, contractType: 'employment', partySide: 'employee' });
    const pending = integrateReview(outcome, RAW, {
      mode: 'on',
      provider,
      consent: true,
      kb: legalKb,
      timeoutMs: 5000,
      signal: page.signal,
    });
    page.abort();
    const merged = await pending;
    expect(sawAbort).toBe(true);
    expect(merged.aiStatus).not.toBe('ok');
    expect(merged.findings.filter((f) => f.source !== 'ai').length).toBe(outcome.result.findings.length);
  });

  it('HTTP 401/403/429 与非法响应体分别给出可读中文，不透传上游响应内容', async () => {
    const cases: Array<{ status: number; body: unknown; want: string }> = [
      { status: 401, body: { detail: 'token missing' }, want: '访问令牌缺失或无效' },
      { status: 429, body: { detail: 'quota' }, want: '额度限制' },
      { status: 400, body: { stack: 'nope' }, want: '不符合约定的响应' },
      { status: 500, body: { stack: 'SECRET_INTERNAL' }, want: 'AI 审查服务不可用' },
    ];
    for (const c of cases) {
      const provider = createProxyProvider({ fetchImpl: async () => jsonResponse(c.body, { status: c.status }) });
      const out = await provider.review(request());
      expect('status' in out && out.status !== 'ok' ? (out as { message: string }).message : '').toContain(c.want);
    }
  });

  it('响应体缺字段或类型不符时整条丢弃，不修补成看起来完整的结论', async () => {
    const provider = createProxyProvider({
      fetchImpl: async () =>
        jsonResponse({
          status: 'ok',
          findings: [
            { title: '缺引用', severity: 'high' },
            { title: '等级非法', quote: '试用期为九个月，试用期工资为转正工资的 60%。', severity: 'urgent' },
            aiFinding(),
          ],
        }),
    });
    const out = await provider.review(request());
    expect(out.status === 'ok' ? out.findings.length : -1).toBe(1);
  });

  it('响应不是对象或没有 findings 时按结构非法处理', async () => {
    const provider = createProxyProvider({ fetchImpl: async () => new Response('<html>bad request body</html>', { status: 400 }) });
    const out = await provider.review(request());
    expect('status' in out && out.status !== 'ok' ? (out as { status: string }).status : 'ok').toBe('invalid');
  });

  it('网关类 5xx 报「调用失败」而不是「模型返回结构非法」：两者的处置方式不同', async () => {
    const provider = createProxyProvider({ fetchImpl: async () => new Response('<html>gateway error</html>', { status: 502 }) });
    const out = await provider.review(request());
    expect('status' in out && out.status !== 'ok' ? (out as { status: string }).status : 'ok').toBe('failed');
  });
});

describe('与 B 的真实知识库联动', () => {
  it('模型引用的真实条文经核验后给出官方链接，界面才允许渲染来源', async () => {
    const quote = '试用期为九个月，试用期工资为转正工资的 60%。';
    const provider = createProxyProvider({
      fetchImpl: async () =>
        jsonResponse(
          result({
            findings: [
              aiFinding({
                quote,
                start: RAW.indexOf(quote),
                end: RAW.indexOf(quote) + quote.length,
                legalBasis: [
                  {
                    articleId: 'lct:二十',
                    lawName: '中华人民共和国劳动合同法',
                    article: '第二十条',
                    status: '现行有效',
                    effectiveDate: '2013-07-01',
                    sourceUrl: 'https://flk.npc.gov.cn/detail2.html?lct20',
                  },
                ],
              }),
            ],
          }),
        ),
    });
    const outcome = runReview({ rawText: RAW, contractType: 'employment', partySide: 'employee' });
    const merged = await integrateReview(outcome, RAW, { mode: 'on', provider, consent: true, kb: legalKb });
    const ai = merged.findings.filter((f) => f.source === 'ai');
    // 本地已命中「试用期过长」与「试用期工资」，AI 的同一处风险会被折叠而不是重复堆叠
    expect(merged.aiStatus).toBe('ok');
    expect(merged.merge.aiFoldedIntoLocal + ai.length).toBe(1);
    const carrier = ai[0] ?? merged.findings.find((f) => (f.basisRefs ?? []).some((r) => r.includes('劳动合同法')));
    expect(carrier?.basisRefs).toContain('中华人民共和国劳动合同法第二十条');
    // 卡片渲染时会对 basisRefs 逐条再解析一次：写回的规范全称必须能重新核验，否则官方链接永远出不来
    const roundTrip = resolveBasisRef('中华人民共和国劳动合同法第二十条', legalKb);
    expect(roundTrip.level).toBe('verified');
    expect(roundTrip.url).toMatch(/^https:\/\//);
    const resolved = resolveBasisRef('《中华人民共和国劳动合同法》第二十条', legalKb);
    expect(resolved.level).toBe('verified');
    expect(resolved.article?.status).toContain('现行有效');
  });

  it('模型引用库里没有的条文时只标待核对，不给链接也不坐实违法', () => {
    const resolved = resolveBasisRef('《中华人民共和国星际贸易法》第七十七条', legalKb);
    expect(resolved.level).toBe('unresolved');
    expect(resolved.url).toBeUndefined();
  });
});

describe('发布总闸：比赛版纯前端，入口保留但置灰', () => {
  it('总闸关闭时一律置灰，与是否配置端点无关（不靠 UI 判断来保证不外发）', () => {
    expect(AI_ENHANCEMENT_OPEN).toBe(false);
    expect(aiSwitchState(false, 'https://ai.example/api/ai-review')).toEqual({ available: false, notice: 'unopened' });
    expect(aiSwitchState(false, null)).toEqual({ available: false, notice: 'unopened' });
  });

  it('总闸打开后回到「配了才可用」的原语义，两种置灰原因分得开', () => {
    expect(aiSwitchState(true, 'https://ai.example/api/ai-review')).toEqual({ available: true, notice: null });
    expect(aiSwitchState(true, null)).toEqual({ available: false, notice: 'not_configured' });
  });
});

describe('端点配置：未接入时不得假装可用', () => {
  it('显式配置的端点优先，空串与全空白都视为未接入', () => {
    expect(aiEndpointFromEnv({ VITE_AI_REVIEW_ENDPOINT: 'https://ai.example/api/ai-review' })).toBe(
      'https://ai.example/api/ai-review',
    );
    expect(aiEndpointFromEnv({ VITE_AI_REVIEW_ENDPOINT: '   ', MODE: 'development' })).toBe(AI_REVIEW_ENDPOINT_DEFAULT);
    expect(aiEndpointFromEnv({ VITE_AI_REVIEW_ENDPOINT: '', MODE: 'production' })).toBeNull();
    expect(aiEndpointFromEnv({ MODE: 'production' })).toBeNull();
    // 开发模式默认走 vite 代理，本地起 Node 服务即可联调，无需额外配置
    expect(aiEndpointFromEnv({ MODE: 'development' })).toBe(AI_REVIEW_ENDPOINT_DEFAULT);
  });

  it('代理 provider 自带等待上限与外发声明，接缝据此强制同意', () => {
    const provider = createProxyProvider({ fetchImpl: (async () => jsonResponse(result({}))) as unknown as typeof fetch });
    expect(provider.egress).toBe('server');
    expect(provider.label).toBe(AI_PROVIDER_LABEL);
    expect(provider.maxInputChars).toBe(AI_REVIEW_MAX_INPUT_CHARS);
    expect(provider.waitMs).toBe(AI_PROXY_TIMEOUT_MS);
  });
});

describe('代理服务自身不可达时的降级口径', () => {
  it('开发代理未启动时的 500 纯文本按「服务不可用」报告，而不是冒充「模型返回结构非法」', async () => {
    const provider = createProxyProvider({
      fetchImpl: (async () => new Response('[vite] http proxy error: ECONNREFUSED', { status: 500 })) as unknown as typeof fetch,
    });
    const out = await provider.review(request());
    expect(out.status).toBe('failed');
    expect((out as { message: string }).message).toContain('AI 审查服务不可用');
    // 结构化错误绝不能落进 findings，否则界面会显示「AI 增强已完成，新增 0 条」
    expect((out as { findings?: unknown[] }).findings).toBeUndefined();
  });

  it('代理回 502 但带结构化错误体时，按服务端错误码映射为超时', async () => {
    const provider = createProxyProvider({
      fetchImpl: (async () =>
        jsonResponse({ status: 'error', findings: [], summary: null, warnings: [], error: { code: 'timeout', message: 'LLM 调用超时' }, model: null, usage: null, durationMs: 5000 }, { status: 502 })) as unknown as typeof fetch,
    });
    const out = await provider.review(request());
    expect(out.status).toBe('timeout');
  });
});
