import type { Clause } from '../types/contract';

// 行首的条款标题：中文「第X条」或阿拉伯编号「1 / 1.1 / 2.3.4」
const HEADING_RE =
  /^[ \t　]*(?:第[0-9０-９一二三四五六七八九十百千]+条|[0-9]+(?:\.[0-9]+)*[、.．]?)[ \t　]*[^\n]{0,60}$/gm;

export function parseContract(rawText: string): Clause[] {
  if (!rawText.trim()) return [];

  const starts: number[] = [];
  for (const m of rawText.matchAll(HEADING_RE)) {
    if (m.index !== undefined) starts.push(m.index);
  }
  if (starts.length === 0) return [];

  const clauses: Clause[] = [];
  for (let i = 0; i < starts.length; i++) {
    const rawStart = starts[i];
    const rawEnd = i + 1 < starts.length ? starts[i + 1] : rawText.length;
    const slice = rawText.slice(rawStart, rawEnd);
    const lead = slice.length - slice.trimStart().length;
    const text = slice.trim();
    if (!text) continue;

    const start = rawStart + lead;
    clauses.push({
      id: `C${String(clauses.length + 1).padStart(2, '0')}`,
      heading: text.split('\n')[0].trim(),
      text,
      start,
      end: start + text.length,
    });
  }
  return clauses;
}
