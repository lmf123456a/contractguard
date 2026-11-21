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

// 「……75 日内付款」与「付款期限 75 天」两类常见写法
const PATTERNS = [
  /[^。\n；;]{0,24}?\d{1,4}\s*个?\s*(?:工作日|自然日|日|天)[^。\n；;]{0,12}?(?:付款|支付)/g,
  /(?:付款|支付)[^。\n；;]{0,16}?\d{1,4}\s*个?\s*(?:工作日|自然日|日|天)/g,
];

export function extractPaymentTerms(rawText: string, clause: Clause): PaymentTerm[] {
  const found: PaymentTerm[] = [];
  for (const pattern of PATTERNS) {
    pattern.lastIndex = 0;
    for (const m of rawText.matchAll(pattern)) {
      if (m.index === undefined) continue;
      const start = m.index;
      const end = start + m[0].length;
      if (start < clause.start || end > clause.end) continue;
      const days = Number(m[0].match(/(\d{1,4})\s*个?\s*(工作日|自然日|日|天)/)?.[1]);
      if (!Number.isFinite(days)) continue;
      const unitWord = m[0].match(/(\d{1,4})\s*个?\s*(工作日|自然日|日|天)/)?.[2] ?? '';
      found.push({
        days,
        unit: UNIT_MAP[unitWord] ?? 'unknown',
        // 不做 trim，保证 quote === rawText.slice(start, end)
        quote: m[0],
        start,
        end,
      });
    }
  }
  // 两种写法可能命中同一句，去重后只保留可靠位置
  const unique = new Map<string, PaymentTerm>();
  for (const t of found) unique.set(`${t.start}-${t.end}-${t.days}`, t);
  const sorted = [...unique.values()].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: PaymentTerm[] = [];
  let coveredUntil = -1;
  for (const t of sorted) {
    if (t.start < coveredUntil) continue; // 已被更宽的命中覆盖，避免同一句重复报风险
    kept.push(t);
    coveredUntil = t.end;
  }
  return kept;
}
