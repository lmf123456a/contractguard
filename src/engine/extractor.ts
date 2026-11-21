import type { Clause } from '../types/contract';

export type DayUnit = 'calendar_day' | 'working_day' | 'unknown';

export interface PaymentTerm {
  days: number;
  unit: DayUnit;
  quote: string;
  start: number; // rawText 绝对偏移
  end: number;
}

const UNIT_MAP: Record<string, DayUnit> = {
  自然日: 'calendar_day',
  日: 'calendar_day',
  天: 'calendar_day',
  工作日: 'working_day',
};

const NUMBER_UNIT = /(\d{1,4})\s*个?\s*(工作日|自然日|日|天)/;

// 「……75 日内付款」与「付款期限 75 天」两类常见写法
const PATTERNS = [
  { kind: 'unit_first', re: /[^。\n；;]{0,24}?\d{1,4}\s*个?\s*(?:工作日|自然日|日|天)[^。\n；;]{0,12}?(?:付款|支付)/g },
  { kind: 'keyword_first', re: /(?:付款|支付)[^。\n；;]{0,16}?\d{1,4}\s*个?\s*(?:工作日|自然日|日|天)/g },
] as const;

export function extractPaymentTerms(rawText: string, clause: Clause): PaymentTerm[] {
  const found: PaymentTerm[] = [];
  for (const { kind, re } of PATTERNS) {
    re.lastIndex = 0;
    for (const m of rawText.matchAll(re)) {
      if (m.index === undefined) continue;
      const innerIndex = m[0].search(NUMBER_UNIT);
      if (innerIndex < 0) continue;
      const inner = NUMBER_UNIT.exec(m[0])?.[0] ?? '';

      // 只截取「数字+期限+付款」这段，前面的发票、比例等无关文字不进引用
      const start = kind === 'unit_first' ? m.index + innerIndex : m.index;
      const end = kind === 'unit_first' ? m.index + m[0].length : m.index + innerIndex + inner.length;
      if (start < clause.start || end > clause.end) continue;

      const groups = NUMBER_UNIT.exec(m[0].slice(innerIndex));
      const days = Number(groups?.[1]);
      if (!Number.isFinite(days)) continue;

      found.push({
        days,
        unit: UNIT_MAP[groups?.[2] ?? ''] ?? 'unknown',
        quote: rawText.slice(start, end),
        start,
        end,
      });
    }
  }

  // 两种写法可能命中同一句：先保留引用最窄的，再丢弃与之重叠的宽引用
  const unique = new Map<string, PaymentTerm>();
  for (const t of found) unique.set(`${t.start}-${t.end}-${t.days}`, t);
  const sorted = [...unique.values()].sort((a, b) => a.end - a.start - (b.end - b.start) || a.start - b.start);
  const kept: PaymentTerm[] = [];
  for (const t of sorted) {
    if (kept.some((k) => t.start < k.end && k.start < t.end)) continue;
    kept.push(t);
  }
  return kept.sort((a, b) => a.start - b.start);
}
