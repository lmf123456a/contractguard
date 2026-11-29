import type { Clause } from '../types/contract';

export type DayUnit = 'calendar_day' | 'working_day' | 'unknown';

export interface PaymentTerm {
  days: number;
  unit: DayUnit;
  quote: string;
  start: number; // rawText 绝对偏移
  end: number;
  /** 命中的是日历日期或固定发款日，不是账期长度，不参与上限比较。 */
  datePoint?: boolean;
  /** 命中的是「最长／不超过 N 日」这类上限写法，而非「N 日内付款」的直接表述。 */
  cap?: boolean;
}

const UNIT_MAP: Record<string, DayUnit> = {
  自然日: 'calendar_day',
  日: 'calendar_day',
  天: 'calendar_day',
  工作日: 'working_day',
};

const NUMBER_UNIT_ALL = /(\d{1,4})\s*个?\s*(工作日|自然日|日|天)/g;

/**
 * 日期成分与固定发款日：「2027 年 1 月 31 日」「3 月 15 日」「每月 15 日」里的数字是日期点，
 * 不是账期天数。与 `evaluators/employment.ts` 的 DATE_SPAN 同口径，用显式区间剔除，不靠 lookbehind 猜测。
 */
const DATE_POINT =
  /[0-9０-９]{4}\s*年(?:\s*[0-9０-９]{1,2}\s*月)?(?:\s*[0-9０-９]{1,2}\s*(?:日|号))?|[0-9０-９]{1,2}\s*月\s*[0-9０-９]{1,2}\s*(?:日|号)|(?:每|逐|当)\s*月\s*[0-9０-９]{1,2}\s*(?:日|号)/g;

// 「……75 日内付款」与「付款期限 75 天」两类常见写法，外加「最长可延至 180 日」这类上限写法：
// 上限同样是账期口径，漏掉会让「本条 30 日内付款」拿到无人质疑的通过。
const PATTERNS = [
  { kind: 'unit_first', re: /[^。\n；;]{0,24}?\d{1,4}\s*个?\s*(?:工作日|自然日|日|天)[^。\n；;]{0,12}?(?:付款|支付)/g },
  { kind: 'keyword_first', re: /(?:付款|支付)[^。\n；;]{0,16}?\d{1,4}\s*个?\s*(?:工作日|自然日|日|天)/g },
  { kind: 'cap', re: /(?:最长|至多|不超过|不得超过|延至|顺延至|延迟至)[^。\n；;]{0,12}?\d{1,4}\s*个?\s*(?:工作日|自然日|日|天)/g },
] as const;

function dateSpansOf(rawText: string, clause: Clause): [number, number][] {
  DATE_POINT.lastIndex = 0;
  return [...rawText.slice(clause.start, clause.end).matchAll(DATE_POINT)].map((m) => [
    clause.start + (m.index ?? 0),
    clause.start + (m.index ?? 0) + m[0].length,
  ]);
}

export function extractPaymentTerms(rawText: string, clause: Clause): PaymentTerm[] {
  const found: PaymentTerm[] = [];
  const dates = dateSpansOf(rawText, clause);
  for (const { kind, re } of PATTERNS) {
    re.lastIndex = 0;
    for (const m of rawText.matchAll(re)) {
      if (m.index === undefined) continue;

      // 同一窗口里可能既有日期成分又有真实账期（「3 月 1 日起 30 日内支付」），
      // 逐个候选取第一个不落在日期区间里的，否则整段会被日期里的「1 日」带偏。
      let picked: { index: number; text: string; days: number; unit: DayUnit } | null = null;
      let dateOnly: { start: number; end: number; days: number; unit: DayUnit } | null = null;
      NUMBER_UNIT_ALL.lastIndex = 0;
      for (const cand of m[0].matchAll(NUMBER_UNIT_ALL)) {
        const from = m.index + (cand.index ?? 0);
        const to = from + cand[0].length;
        const span = dates.find(([ds, de]) => from < de && ds < to);
        const days = Number(cand[1]);
        const unit = UNIT_MAP[cand[2]] ?? 'unknown';
        if (span) {
          dateOnly ??= { start: span[0], end: span[1], days, unit };
          continue;
        }
        picked = { index: cand.index ?? 0, text: cand[0], days, unit };
        break;
      }

      if (picked) {
        // 只截取「数字+期限+付款」这段，前面的发票、比例等无关文字不进引用
        const start = kind === 'unit_first' ? m.index + picked.index : m.index;
        const end = kind === 'unit_first' ? m.index + m[0].length : m.index + picked.index + picked.text.length;
        if (start < clause.start || end > clause.end || !Number.isFinite(picked.days)) continue;
        found.push({
          days: picked.days,
          unit: picked.unit,
          quote: rawText.slice(start, end),
          start,
          end,
          ...(kind === 'cap' ? { cap: true } : {}),
        });
        continue;
      }

      // 窗口里只有日期点：保留位置与原文供人工复核，但不当作账期长度
      if (dateOnly && dateOnly.start >= clause.start && dateOnly.end <= clause.end) {
        found.push({
          days: dateOnly.days,
          unit: dateOnly.unit,
          quote: rawText.slice(dateOnly.start, dateOnly.end),
          start: dateOnly.start,
          end: dateOnly.end,
          datePoint: true,
        });
      }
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
