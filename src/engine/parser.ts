import type { Clause } from '../types/contract';

/**
 * 结构外文本区（第一个编号条款之前的合同名称、甲乙双方抬头）固定使用这个 id。
 * 它不是条款，规则执行器必须跳过：前言里出现「缺少验收条款」之类的措辞时，
 * 不能被当成「文中有验收表述」的证据。
 */
export const STRUCTURAL_CLAUSE_ID = 'A00';

/** 由编号标题识别出来的真实条款；`A00` 结构区不属于此集合。 */
export function isNumberedClause(clause: Clause): boolean {
  return clause.id !== STRUCTURAL_CLAUSE_ID;
}

// 编号前的空白类统一表示「除换行外的空白」，已覆盖制表符、全角空格与 BOM。
// 点分编号每段最多 3 位，避免把「2027.01.31」当条款号；编号后紧贴量词
// （3.5万元、1.5倍、2.0%）说明那是度量值而不是编号。只有百分号与货币／比例单位允许
// 中间隔空白，否则「2.1 交付日期」这类标题会被误杀。
const HEADING_RE =
  /^[^\S\r\n]*(?:(第[^\S\r\n]*[0-9０-９零〇一二三四五六七八九十百千两]+[^\S\r\n]*条)|([0-9]{1,3}(?:\.[0-9]{1,3})+(?:[、.．]|[:：])?)(?![0-9０-９.．])(?![^\S\r\n]*[%％元万亿倍折])(?![天日月年个次米吨套件台人千百]))/gm;

/** 标题最多取这么多 UTF-16 码元，避免把整段正文当作标题引用出去。 */
const HEADING_MAX = 40;

/** 边界空白：\\s 已覆盖空格、制表、换行、全角空格、BOM、U+2028／U+2029。 */
const BOUNDARY_WS = /\s/;
const SENTENCE_BREAK = /[。；！？!?]/;

/** 行尾位置（不含换行符本身），兼容 LF、CRLF、CR、U+2028、U+2029。 */
function lineEnd(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x0d) return i; // CR
    if (code === 0x0a) return i > from && text.charCodeAt(i - 1) === 0x0d ? i - 1 : i; // LF，回退配对的 CR
    if (code === 0x2028 || code === 0x2029) return i;
  }
  return text.length;
}

/** 只回退区间尾部的空白，结果仍是原串的连续切片。 */
function trimTail(text: string, from: number, limit: number): number {
  let end = limit;
  while (end > from && BOUNDARY_WS.test(text[end - 1])) end--;
  return end;
}

function firstContentIndex(text: string, from: number, to: number): number {
  for (let i = from; i < to; i++) if (!BOUNDARY_WS.test(text[i])) return i;
  return -1;
}

/**
 * heading 恒为从 clause.start 开始的连续切片，所以
 * `rawText.slice(start, start + heading.length) === heading`；
 * evaluators/required.ts 直接把 heading 当 quote 输出，依赖这条性质。
 */
function sliceHeading(text: string, start: number, tokenEnd: number): string {
  const hardEnd = Math.min(lineEnd(text, start), start + HEADING_MAX);
  let end = tokenEnd;
  while (end < hardEnd && !SENTENCE_BREAK.test(text[end])) end++;
  return text.slice(start, trimTail(text, start, end));
}

function makeClause(text: string, id: string, start: number, limit: number, tokenEnd: number): Clause {
  const end = trimTail(text, start, limit);
  return { id, heading: sliceHeading(text, start, tokenEnd), text: text.slice(start, end), start, end };
}

/**
 * 按行首编号切分条款。每条都满足 `text === rawText.slice(start, end)`，`end` 不含，
 * 偏移是未经改写的 rawText 的 UTF-16 索引。
 *
 * 识别不到任何编号时返回空数组：本版 `Clause` 没有置信度字段，「结构不确定」由
 * `reviewContract` 统一转成 `needs_review`，解析器不伪造条款。
 */
export function parseContract(rawText: string): Clause[] {
  // 直接在原始字符串上扫描：不 trim、不做换行归一，match.index 即绝对偏移
  const tokens: { start: number; tokenEnd: number }[] = [];
  for (const match of rawText.matchAll(HEADING_RE)) {
    const token = match[1] ?? match[2];
    tokens.push({
      start: match.index + match[0].length - token.length,
      tokenEnd: match.index + match[0].length,
    });
  }
  if (tokens.length === 0) return [];

  const clauses: Clause[] = [];
  const headStart = firstContentIndex(rawText, 0, tokens[0].start);
  if (headStart >= 0) {
    clauses.push(makeClause(rawText, STRUCTURAL_CLAUSE_ID, headStart, tokens[0].start, lineEnd(rawText, headStart)));
  }

  let numbered = 0;
  for (let i = 0; i < tokens.length; i++) {
    const { start, tokenEnd } = tokens[i];
    const limit = i + 1 < tokens.length ? tokens[i + 1].start : rawText.length;
    numbered++;
    clauses.push(makeClause(rawText, `A${String(numbered).padStart(2, '0')}`, start, limit, tokenEnd));
  }
  return clauses;
}
