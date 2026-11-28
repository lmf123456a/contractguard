import type { AiErrorCode, LlmMessage } from './types.ts';

/** OpenAI 兼容 Chat Completions 客户端。密钥只存在于服务端配置，绝不进入前端或日志。 */

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  maxRetries?: number;
  maxTokens?: number;
  temperature?: number;
}

export interface LlmCompletion {
  content: string;
  usage: { promptTokens: number; completionTokens: number } | null;
}

export interface LlmTransport {
  complete(messages: LlmMessage[]): Promise<LlmCompletion>;
}

export class LlmError extends Error {
  code: AiErrorCode;
  constructor(code: AiErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface TransportDeps {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function providerHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return 'unknown-host';
  }
}

export function createLlmTransport(config: LlmConfig, deps: TransportDeps = {}): LlmTransport {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const timeoutMs = config.timeoutMs ?? 60000;
  const maxRetries = config.maxRetries ?? 2;
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const host = providerHost(config.baseUrl);

  return {
    async complete(messages) {
      let lastError: LlmError | null = null;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (attempt > 0) await sleep(400 * 2 ** (attempt - 1));
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let response: Response;
        try {
          response = await fetchImpl(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
              model: config.model,
              messages,
              temperature: config.temperature ?? 0.2,
              max_tokens: config.maxTokens ?? 4096,
            }),
            signal: controller.signal,
          });
        } catch (e) {
          const aborted = e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError');
          lastError = aborted
            ? new LlmError('timeout', `LLM 请求超时（${timeoutMs}ms，${host}）`)
            : new LlmError('network', `LLM 网络错误（${host}）: ${e instanceof Error ? e.message : String(e)}`);
          continue;
        } finally {
          clearTimeout(timer);
        }

        if (response.ok) {
          let data: unknown;
          try {
            data = await response.json();
          } catch {
            throw new LlmError('invalid_json', `LLM 响应不是合法 JSON（${host}）`);
          }
          const obj = data as { choices?: { message?: { content?: unknown } }[]; usage?: Record<string, unknown> };
          const content = obj.choices?.[0]?.message?.content;
          if (typeof content !== 'string' || !content.trim())
            throw new LlmError('empty_response', `LLM 返回空内容（${host}）`);
          const usage =
            obj.usage && typeof obj.usage['prompt_tokens'] === 'number' && typeof obj.usage['completion_tokens'] === 'number'
              ? { promptTokens: obj.usage['prompt_tokens'], completionTokens: obj.usage['completion_tokens'] }
              : null;
          return { content, usage };
        }

        const status = response.status;
        if (status === 401 || status === 403)
          throw new LlmError('auth', `LLM 鉴权失败（HTTP ${status}，${host}）：请检查服务端 API Key 配置`);
        if (status === 429 || status >= 500) {
          lastError = new LlmError(
            status === 429 ? 'rate_limit' : 'http_error',
            `LLM 服务返回 HTTP ${status}（${host}）`,
          );
          continue;
        }
        throw new LlmError('http_error', `LLM 服务返回 HTTP ${status}（${host}）`);
      }
      throw lastError ?? new LlmError('network', `LLM 请求失败（${host}）`);
    },
  };
}