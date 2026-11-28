import { describe, expect, it } from 'vitest';
import {
  buildMessages,
  createLlmTransport,
  extractJsonText,
  legalContextForScenario,
  LlmError,
  runAiReview,
} from '../../src/ai-review/index';
import type { AiReviewRequest, LlmTransport } from '../../src/ai-review/index';
import {
  configFromEnv,
  createReviewServer,
  handleAiReviewRequest,
} from '../../server/ai-review-server';
import type { HandlerDeps } from '../../server/ai-review-server';

const context = legalContextForScenario('manufacturing_procurement');
const RAW = '采购合同\n甲方应于验收合格后 75 日内付款。\n乙方负责运输并承担运费。';
const REQUEST: AiReviewRequest = { rawText: RAW, scenario: 'manufacturing_procurement', partySide: 'buyer' };
const REAL_ARTICLE_ID = context.articles[0]!.id;

function fakeTransport(content: string): LlmTransport {
  return { complete: async () => ({ content, usage: { promptTokens: 10, completionTokens: 20 } }) };
}

function llmJson(findings: unknown[], summary: string | null = '总体风险可控'): string {
  return JSON.stringify({ findings, summary });
}

function goodFinding(overrides: Record<string, unknown> = {}) {
  return {
    riskType: 'payment',
    title: '付款期限过长',
    severity: 'high',
    quote: '75 日内付款',
    suggestion: '建议缩短付款期限',
    legalBasis: [REAL_ARTICLE_ID],
    needsReview: false,
    ...overrides,
  };
}

describe('AI 审查核心：正常路径与原文/法条校验', () => {
  it('合法输出通过校验，quote 与 start/end 可从未改写原文切回', async () => {
    const result = await runAiReview(REQUEST, { transport: fakeTransport(llmJson([goodFinding()])), context, model: 'test-model' });
    expect(result.status).toBe('ok');
    expect(result.error).toBeNull();
    expect(result.findings).toHaveLength(1);
    const f = result.findings[0]!;
    expect(RAW.slice(f.start, f.end)).toBe(f.quote);
    expect(f.quote).toBe('75 日内付款');
    expect(f.legalBasis[0]!.articleId).toBe(REAL_ARTICLE_ID);
    expect(f.legalBasis[0]!.lawName).toBe(context.byId.get(REAL_ARTICLE_ID)!.lawName);
    expect(result.model).toBe('test-model');
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 20 });
  });

  it('伪造原文引用被丢弃并降级 needs_review', async () => {
    const result = await runAiReview(REQUEST, {
      transport: fakeTransport(llmJson([goodFinding({ quote: '甲方应于 30 日内付款' })])),
      context,
    });
    expect(result.status).toBe('needs_review');
    expect(result.findings).toHaveLength(0);
    expect(result.warnings.some((w) => w.includes('原文逐字校验'))).toBe(true);
  });

  it('伪造法条引用被移除、发现降级 needs_review', async () => {
    const result = await runAiReview(REQUEST, {
      transport: fakeTransport(llmJson([goodFinding({ legalBasis: ['mfd:不存在的条文'] })])),
      context,
    });
    expect(result.status).toBe('needs_review');
    const f = result.findings[0]!;
    expect(f.legalBasis).toHaveLength(0);
    expect(f.needsReview).toBe(true);
    expect(result.warnings.some((w) => w.includes('知识库校验'))).toBe(true);
  });

  it('白名单外的法条（其他场景条文）同样被拒绝', async () => {
    const employment = legalContextForScenario('employment');
    const foreignId = employment.articles.find((a) => !context.allowedIds.has(a.id))!.id;
    const result = await runAiReview(REQUEST, {
      transport: fakeTransport(llmJson([goodFinding({ legalBasis: [foreignId] })])),
      context,
    });
    expect(result.findings[0]!.legalBasis).toHaveLength(0);
    expect(result.findings[0]!.needsReview).toBe(true);
  });

  it('riskType 不在枚举内置 null；severity 非法按 medium', async () => {
    const result = await runAiReview(REQUEST, {
      transport: fakeTransport(llmJson([goodFinding({ riskType: 'made_up_risk', severity: 'critical' })])),
      context,
    });
    const f = result.findings[0]!;
    expect(f.riskType).toBeNull();
    expect(f.severity).toBe('medium');
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('重复发现被合并', async () => {
    const result = await runAiReview(REQUEST, {
      transport: fakeTransport(llmJson([goodFinding(), goodFinding()])),
      context,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.warnings.some((w) => w.includes('重复'))).toBe(true);
  });

  it('模型标记 needsReview 时保留并透传', async () => {
    const result = await runAiReview(REQUEST, {
      transport: fakeTransport(llmJson([goodFinding({ needsReview: true, legalBasis: [] })])),
      context,
    });
    expect(result.status).toBe('needs_review');
    expect(result.findings[0]!.needsReview).toBe(true);
  });
});

describe('AI 审查核心：异常处理', () => {
  it('非 JSON 输出返回 invalid_json', async () => {
    const result = await runAiReview(REQUEST, { transport: fakeTransport('抱歉，我无法审查。'), context });
    expect(result.status).toBe('error');
    expect(result.error!.code).toBe('invalid_json');
  });

  it('缺少 findings 数组返回 invalid_schema', async () => {
    const result = await runAiReview(REQUEST, { transport: fakeTransport('{"summary":"ok"}'), context });
    expect(result.status).toBe('error');
    expect(result.error!.code).toBe('invalid_schema');
  });

  it('Markdown 围栏包裹的 JSON 可解析', async () => {
    const result = await runAiReview(REQUEST, {
      transport: fakeTransport('```json\n' + llmJson([goodFinding()]) + '\n```'),
      context,
    });
    expect(result.status).toBe('ok');
  });

  it('extractJsonText 容忍前后杂散文字', () => {
    const text = extractJsonText('好的，结果如下：{"findings":[],"summary":null} 以上。');
    expect(JSON.parse(text)).toEqual({ findings: [], summary: null });
  });

  it('LLM 超时/网络/鉴权错误分类透传', async () => {
    for (const code of ['timeout', 'network', 'auth', 'rate_limit'] as const) {
      const transport: LlmTransport = {
        complete: async () => {
          throw new LlmError(code, `模拟 ${code}`);
        },
      };
      const result = await runAiReview(REQUEST, { transport, context });
      expect(result.status).toBe('error');
      expect(result.error!.code).toBe(code);
    }
  });

  it('空文本与非法场景返回 invalid_request', async () => {
    const empty = await runAiReview({ rawText: '  ', scenario: 'manufacturing_procurement' }, { transport: fakeTransport(''), context });
    expect(empty.error!.code).toBe('invalid_request');
    const badScenario = await runAiReview({ rawText: RAW, scenario: 'sales' as never }, { transport: fakeTransport(''), context });
    expect(badScenario.error!.code).toBe('invalid_request');
  });

  it('超长文本返回 text_too_long', async () => {
    const result = await runAiReview({ rawText: 'x'.repeat(60001), scenario: 'manufacturing_procurement' }, { transport: fakeTransport(''), context });
    expect(result.error!.code).toBe('text_too_long');
  });
});

describe('提示词拼装', () => {
  it('包含合同全文、法条白名单 articleId 与 riskType 枚举', () => {
    const messages = buildMessages(REQUEST, context);
    expect(messages).toHaveLength(2);
    const user = messages[1]!.content;
    expect(user).toContain(RAW);
    expect(user).toContain(REAL_ARTICLE_ID);
    const system = messages[0]!.content;
    expect(system).toContain('payment');
    expect(system).toContain('逐字');
    expect(system).toContain('不得编造');
    expect(system).toContain('needsReview');
  });
});

describe('LLM 客户端（OpenAI 兼容，注入 fetch）', () => {
  const config = { baseUrl: 'https://llm.example.com/v1/', apiKey: 'test-key-123', model: 'test-model' };

  function okResponse(content: string) {
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 2 } }), { status: 200 });
  }

  it('正确调用 chat/completions 并携带鉴权头', async () => {
    let capturedUrl = '';
    let capturedAuth = '';
    const transport = createLlmTransport(config, {
      fetchImpl: async (url, init) => {
        capturedUrl = String(url);
        capturedAuth = String((init as RequestInit).headers && ((init as RequestInit).headers as Record<string, string>)['Authorization']);
        return okResponse('{"findings":[],"summary":null}');
      },
    });
    const completion = await transport.complete([{ role: 'user', content: 'hi' }]);
    expect(capturedUrl).toBe('https://llm.example.com/v1/chat/completions');
    expect(capturedAuth).toBe('Bearer test-key-123');
    expect(completion.content).toContain('findings');
    expect(completion.usage).toEqual({ promptTokens: 1, completionTokens: 2 });
  });

  it('401 立即报 auth 不重试', async () => {
    let calls = 0;
    const transport = createLlmTransport(config, {
      fetchImpl: async () => {
        calls++;
        return new Response('unauthorized', { status: 401 });
      },
    });
    await expect(transport.complete([])).rejects.toMatchObject({ code: 'auth' });
    expect(calls).toBe(1);
  });

  it('429 重试后成功', async () => {
    let calls = 0;
    const transport = createLlmTransport(
      { ...config, maxRetries: 2 },
      {
        fetchImpl: async () => {
          calls++;
          return calls === 1 ? new Response('slow down', { status: 429 }) : okResponse('{"findings":[],"summary":null}');
        },
        sleep: async () => {},
      },
    );
    const completion = await transport.complete([]);
    expect(calls).toBe(2);
    expect(completion.content).toContain('findings');
  });

  it('重试耗尽后报 rate_limit', async () => {
    const transport = createLlmTransport(
      { ...config, maxRetries: 1 },
      { fetchImpl: async () => new Response('slow down', { status: 429 }), sleep: async () => {} },
    );
    await expect(transport.complete([])).rejects.toMatchObject({ code: 'rate_limit' });
  });

  it('AbortError 归类 timeout；fetch 异常归类 network', async () => {
    const aborting = createLlmTransport(config, {
      fetchImpl: async () => {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      },
      sleep: async () => {},
    });
    await expect(aborting.complete([])).rejects.toMatchObject({ code: 'timeout' });
    const failing = createLlmTransport(config, {
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
      sleep: async () => {},
    });
    await expect(failing.complete([])).rejects.toMatchObject({ code: 'network' });
  });

  it('空内容报 empty_response', async () => {
    const transport = createLlmTransport(config, { fetchImpl: async () => okResponse('   ') });
    await expect(transport.complete([])).rejects.toMatchObject({ code: 'empty_response' });
  });
});

describe('服务端代理', () => {
  const deps: HandlerDeps = {
    transport: fakeTransport(llmJson([goodFinding()])),
    contextFor: (scenario) => legalContextForScenario(scenario as 'manufacturing_procurement'),
    model: 'test-model',
  };

  it('合法请求返回 200 与结构化结果', async () => {
    const { httpStatus, result } = await handleAiReviewRequest({ rawText: RAW, scenario: 'manufacturing_procurement' }, deps);
    expect(httpStatus).toBe(200);
    expect(result.status).toBe('ok');
  });

  it('非法请求体返回 400', async () => {
    expect((await handleAiReviewRequest(null, deps)).httpStatus).toBe(400);
    expect((await handleAiReviewRequest({ scenario: 'employment' }, deps)).httpStatus).toBe(400);
    expect((await handleAiReviewRequest({ rawText: RAW, scenario: 'sales' }, deps)).httpStatus).toBe(400);
  });

  it('LLM 失败映射 502，响应体不含密钥', async () => {
    const failing: HandlerDeps = {
      ...deps,
      transport: {
        complete: async () => {
          throw new LlmError('auth', '鉴权失败');
        },
      },
    };
    const { httpStatus, result } = await handleAiReviewRequest({ rawText: RAW, scenario: 'manufacturing_procurement' }, failing);
    expect(httpStatus).toBe(502);
    expect(result.error!.code).toBe('auth');
    expect(JSON.stringify(result)).not.toContain('test-key');
  });

  it('configFromEnv 校验必需变量', () => {
    expect(() => configFromEnv({})).toThrow(/CG_LLM_BASE_URL/);
    const env = configFromEnv({ CG_LLM_BASE_URL: 'https://x.example', CG_LLM_API_KEY: 'k', CG_LLM_MODEL: 'm', CG_AI_REVIEW_PORT: '9000' });
    expect(env.port).toBe(9000);
    expect(env.config.model).toBe('m');
  });

  it('真实 http 回环：health / ai-review / 404 / 405', async () => {
    const server = createReviewServer({
      config: { baseUrl: 'https://llm.example.com', apiKey: 'test-key-123', model: 'test-model' },
      fetchImpl: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: llmJson([goodFinding()]) } }] }), { status: 200 }),
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}`;
    try {
      const health = await fetch(`${base}/api/health`);
      expect(health.status).toBe(200);
      const healthBody = (await health.json()) as { ok: boolean; kb: { articles: number } };
      expect(healthBody.ok).toBe(true);
      expect(healthBody.kb.articles).toBeGreaterThan(0);

      const review = await fetch(`${base}/api/ai-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: RAW, scenario: 'manufacturing_procurement', partySide: 'buyer' }),
      });
      expect(review.status).toBe(200);
      const result = (await review.json()) as { status: string; findings: { quote: string }[] };
      expect(result.status).toBe('ok');
      expect(result.findings[0]!.quote).toBe('75 日内付款');
      expect(JSON.stringify(result)).not.toContain('test-key-123');

      expect((await fetch(`${base}/api/nope`)).status).toBe(404);
      expect((await fetch(`${base}/api/ai-review`)).status).toBe(405);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});