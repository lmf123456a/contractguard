import type { LlmFindingPayload, LlmPayload } from './types.ts';
import { MAX_FINDINGS } from './types.ts';

export class AiParseError extends Error {
  code: 'invalid_json' | 'invalid_schema';
  constructor(code: 'invalid_json' | 'invalid_schema', message: string) {
    super(message);
    this.code = code;
  }
}

/** 从模型输出中提取 JSON 文本：容忍 ```json 围栏与前后杂散文字，取第一个平衡的 {...} 块。 */
export function extractJsonText(content: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(content);
  const candidate = fenced ? fenced[1]! : content;
  const start = candidate.indexOf('{');
  if (start < 0) throw new AiParseError('invalid_json', '模型输出中未找到 JSON 对象');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return candidate.slice(start, i + 1);
    }
  }
  throw new AiParseError('invalid_json', '模型输出的 JSON 对象不完整（括号不闭合）');
}

function asString(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** 解析并做结构校验：只保证形状，语义校验（原文/法条）在 validate.ts。 */
export function parseLlmPayload(content: string): LlmPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(extractJsonText(content));
  } catch (e) {
    if (e instanceof AiParseError) throw e;
    throw new AiParseError('invalid_json', `JSON 解析失败: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
    throw new AiParseError('invalid_schema', '模型输出不是 JSON 对象');
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj['findings']))
    throw new AiParseError('invalid_schema', '模型输出缺少 findings 数组');
  const findings: LlmFindingPayload[] = [];
  for (const item of obj['findings'].slice(0, MAX_FINDINGS)) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
    findings.push(item as LlmFindingPayload);
  }
  const summaryRaw = obj['summary'];
  const summary = typeof summaryRaw === 'string' && summaryRaw.trim() ? summaryRaw.trim().slice(0, 2000) : null;
  return { findings, summary };
}

export { asString };