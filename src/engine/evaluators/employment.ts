import type { Clause, Rule } from '../../types/contract';
import type { DraftFinding } from './payment';
import { negatedProbations, probationAttributable } from './statuteCeiling';

/**
 * 劳动者视角的两个专属执行器。与采购线一样：线索不足一律 `needs_review`，
 * 只描述文中写了什么，不下法律结论，也不在天／月、自然日／工作日之间做任何换算。
 */
const SENTENCE_EDGE = /[。；;\r\n]/;

const PROBATION_HINT = /试用期/;
const PENALTY_HINT = /违约|赔偿|责任|解除|服务期|竞业/;

/**
 * 时长取值必须显式剔除日期成分：「自 2026 年 3 月 1 日起至 2027 年 2 月 28 日止」里的
 * 「3 月」「28 日」是起止日期，不是试用期时长。剔除靠下方 DATE_SPAN，不依赖变长 lookbehind。
 */
const MONTH_TERM = /([0-9０-９]+|十[一二]?|[一二两三四五六七八九])\s*(?:个)?\s*月/g;
const DAY_TERM = /([0-9０-９]+)\s*(?:个)?\s*(?:工作日|自然日|[日天])/g;
const DATE_SPAN =
  /[0-9０-９]{4}\s*年(?:\s*[0-9０-９]{1,2}\s*月)?(?:\s*[0-9０-９]{1,2}\s*(?:日|号))?|[0-9０-９]{1,2}\s*月\s*[0-9０-９]{1,2}\s*(?:日|号)/g;
const CHINESE_MONTHS: Record<string, number> = {
  一: 1,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
  十一: 11,
  十二: 12,
};

/** 只给出上限或留待商定的写法，实际约定长度不可知。 */
const VAGUE_TERM = /待定|视情况|视考核|另行(?:协商|约定|确定|安排)|最长|不超过|至少|以上|左右|大约|约\s*(?=[0-9０-９])/;

/** 企业内部基线允许存在违约金约定的两类情形，是否适用只能人工判断。 */
const SERVICE_CONTEXT = /培训服务期|服务期|竞业限制|竞业|专项培训费用/;
const EMPLOYEE_PAYER = /乙方|劳动者|员工|个人/;
/** 「向乙方支付违约金」的付款方向是用人单位→劳动者，不能算作对劳动者设定的违约金。 */
const PAYS_TO_EMPLOYEE = /向\s*(?:乙方|劳动者|员工|个人)/;
const PENALTY_WORD = /违约金|赔偿金|赔偿|违约责任|支付.{0,8}款/;
const AMOUNT = /[0-9０-９][,.0-9０-９]*\s*(?:万元|元|%|％|‰)/;

interface Sentence {
  text: string;
  start: number;
  end: number;
}

interface Span {
  quote: string;
  start: number;
  end: number;
}

/** 条款正文按句切开，偏移量仍是 rawText 的绝对坐标，供 quote 回查。 */
function sentencesOf(rawText: string, clause: Clause): Sentence[] {
  const out: Sentence[] = [];
  let from = clause.start;
  for (let i = clause.start; i <= clause.end; i++) {
    if (i < clause.end && !SENTENCE_EDGE.test(rawText[i])) continue;
    const text = rawText.slice(from, i);
    if (text.trim()) out.push({ text, start: from, end: i });
    from = i + 1;
  }
  return out;
}

function toNumber(token: string): number {
  const ascii = token.replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10));
  if (/^[0-9]+$/.test(ascii)) return Number(ascii);
  return CHINESE_MONTHS[ascii] ?? Number.NaN;
}

/** 一句里所有可解析的时长，落在日期区间内的成分不算时长。 */
function termsIn(rawText: string, sentence: Sentence, re: RegExp): (Span & { value: number })[] {
  re.lastIndex = 0;
  DATE_SPAN.lastIndex = 0;
  const dates: [number, number][] = [...sentence.text.matchAll(DATE_SPAN)].map((m) => [m.index!, m.index! + m[0].length]);
  const hits: (Span & { value: number })[] = [];
  for (const m of sentence.text.matchAll(re)) {
    if (m.index === undefined) continue;
    const value = toNumber(m[1]);
    if (!Number.isFinite(value)) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (dates.some(([ds, de]) => start < de && ds < end)) continue;
    const abs = sentence.start + start;
    hits.push({ quote: rawText.slice(abs, abs + m[0].length), start: abs, end: abs + m[0].length, value });
  }
  return hits;
}

/** 「只有标题字样」这类没有正文证据的情形，引用条款标题区间，仍是原文精确切片。 */
function headingSlice(clause: Clause): Span {
  return { quote: clause.heading, start: clause.start, end: clause.start + clause.heading.length };
}

function sentenceSpan(s: Sentence): Span {
  return { quote: s.text, start: s.start, end: s.end };
}

function draft(
  rule: Rule,
  clause: Clause,
  decision: DraftFinding['decision'],
  span: Span,
  reason: string,
  suggestion: string,
): DraftFinding {
  return {
    ruleId: rule.id,
    decision,
    // pass 不带风险等级：与 required 线既有约定一致，避免导出里「通过却标高风险」
    ...(decision === 'pass' ? {} : { severity: rule.severity }),
    clauseId: clause.id,
    quote: span.quote,
    start: span.start,
    end: span.end,
    reason,
    suggestion,
  };
}

function unlocated(rule: Rule, label: string, extra: string): DraftFinding {
  return {
    ruleId: rule.id,
    decision: 'needs_review',
    severity: rule.severity,
    reason: `未在文中可靠定位到「${label}」相关表述，可能未约定，也可能因写法不同未被识别。`,
    suggestion: `请人工核查${extra}，勿据本结果直接认定合同未作约定。`,
  };
}

/**
 * 试用期长度核对按「每一个提到试用期的条款」分别执行。
 * 旧实现用 `clauses.find` 只取第一条，于是「第二条 试用期六个月」通过后，
 * 第三条里「技术员岗位试用期 90 天」这类无法与月数阈值比对的写法就再没有结论。
 */
export function evaluateProbationMonths(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const clues = clauses.filter((c) => PROBATION_HINT.test(c.heading + c.text));
  if (clues.length === 0) {
    return [unlocated(rule, '试用期', '是否约定试用期及其长度')];
  }
  return clues.flatMap((clue) => probationDraftsOfClause(rule, clue, rawText));
}

function probationDraftsOfClause(rule: Rule, clue: Clause, rawText: string): DraftFinding[] {
  const limit = rule.thresholdMonths;
  if (limit === undefined) {
    return [
      draft(
        rule,
        clue,
        'needs_review',
        headingSlice(clue),
        `规则「${rule.name}」缺少月数阈值配置，无法判定。`,
        '请在规则中心为该规则填写内部上限月数。',
      ),
    ];
  }

  const sentences = sentencesOf(rawText, clue).filter((s) => PROBATION_HINT.test(s.text));
  if (sentences.length === 0) {
    return [
      draft(
        rule,
        clue,
        'needs_review',
        headingSlice(clue),
        '「试用期」只出现在条款标题里，正文没有具体时长，不能据此认定已约定。',
        '请人工确认试用期的具体长度与起算日。',
      ),
    ];
  }

  // 「不设试用期」「试用期培训期 3 个月」这类写法里的数字不属于试用期，排除后再比对（与 R-EMP-008 同一口径）
  const attributable = (s: Sentence, hits: (Span & { value: number })[]) => hits.filter((h) => probationAttributable(s.text, h.start - s.start));
  const months = sentences.flatMap((s) => attributable(s, termsIn(rawText, s, MONTH_TERM)));
  const days = sentences.flatMap((s) => attributable(s, termsIn(rawText, s, DAY_TERM)));
  const hedge = sentences.map((s) => VAGUE_TERM.exec(s.text)?.[0].trim() ?? '').find(Boolean) ?? '';
  const mentioned = sentences[0].text.trim().slice(0, 40);
  // 只有「试用期」字样全部被否定时才敢断定未约定；另一处仍有肯定写法则按缺数据转人工（与 R-EMP-008 同一口径）。
  // 标题里的「试用期」是主题命名而非一次约定，不计入提及次数。
  const negated = sentences.flatMap((s) => negatedProbations(s.text).map((n) => ({ ...n, start: s.start + n.start, end: s.start + n.end })));
  const headingEnd = clue.start + clue.heading.length;
  const mentionCount = sentences
    .filter((s) => s.start >= headingEnd)
    .reduce((n, s) => n + [...s.text.matchAll(/试用期/g)].length, 0);

  if (months.length === 0 && days.length === 0 && negated.length > 0 && negated.length === mentionCount) {
    return [
      draft(
        rule,
        clue,
        'pass',
        negated[0],
        `条款写为「${negated[0].quote}」，即未约定试用期，本项长度比对不适用。`,
        '本项未核对其他条款是否另有试用期约定；一旦实际设置试用期，需按合同期限档位重新核对。',
      ),
    ];
  }
  if (months.length === 0 && days.length > 0) {
    return [
      draft(
        rule,
        clue,
        'needs_review',
        days[0],
        `试用期写成「${days[0].quote}」，而内部规则阈值按月数配置，引擎不做天与月的换算。`,
        '请人工按实际日历折算后核对是否超过内部上限，或改写为明确的月数。',
      ),
    ];
  }
  if (months.length === 0) {
    return [
      draft(
        rule,
        clue,
        'needs_review',
        headingSlice(clue),
        `「试用期」相关表述（${mentioned}）里没有可解析的月数，不能认定长度已约定。`,
        '请人工确认试用期长度，或补充明确的月数约定。',
      ),
    ];
  }
  if (hedge) {
    return [
      draft(
        rule,
        clue,
        'needs_review',
        months[0],
        `试用期时长带不确定限定词「${hedge}」，不能按 ${months[0].value} 个月与内部上限 ${limit} 个月直接比较。`,
        '请把试用期改写为明确月数后重跑，或人工确认实际适用的长度。',
      ),
    ];
  }
  if (months.length >= 2) {
    const start = months[0].start;
    const end = months[months.length - 1].end;
    const listed = months.map((m) => `「${m.quote}」`).join('、');
    return [
      draft(
        rule,
        clue,
        'needs_review',
        { quote: rawText.slice(start, end), start, end },
        `试用期相关表述列出 ${months.length} 个月数（${listed}），规则只支持单一清晰长度与上限 ${limit} 个月的比较。`,
        '请人工确认以哪一处约定为准，或将试用期改写为单一明确月数。',
      ),
    ];
  }

  const term = months[0];
  if (term.value > limit) {
    return [
      draft(
        rule,
        clue,
        'hit',
        term,
        `试用期 ${term.value} 个月超过内部规则上限 ${limit} 个月；这只是与规则配置阈值的单项比较，不代表法律合规判断。`,
        `建议与用人方协商将试用期调整至不超过 ${limit} 个月，并确认约定的起算日；合同期限、试用期工资与录用条件本项未核对，仍需人工复核。`,
      ),
    ];
  }
  return [
    draft(
      rule,
      clue,
      'pass',
      term,
      `试用期 ${term.value} 个月未超过内部规则上限 ${limit} 个月；这只是与规则配置阈值的单项比较，不代表法律合规判断。`,
      '本项未核对合同期限、试用期工资与录用条件，这些仍需人工复核。',
    ),
  ];
}

export function evaluateEmployeePenalty(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const clue = clauses.find((c) => PENALTY_HINT.test(c.heading + c.text));
  if (!clue) {
    return [unlocated(rule, '违约责任', '合同是否在其他部分约定了违约责任与赔偿情形')];
  }

  const sentences = sentencesOf(rawText, clue);
  const employeeSide = sentences.filter(
    (s) => PENALTY_WORD.test(s.text) && EMPLOYEE_PAYER.test(s.text) && !PAYS_TO_EMPLOYEE.test(s.text),
  );

  if (employeeSide.length === 0) {
    const favorable = sentences.find((s) => PENALTY_WORD.test(s.text) && PAYS_TO_EMPLOYEE.test(s.text));
    if (favorable) {
      return [
        draft(
          rule,
          clue,
          'pass',
          sentenceSpan(favorable),
          '该句的付款方向是由用人单位向劳动者支付违约金，不属于对劳动者设定违约金的情形。',
          '本项只核对付款方向，赔偿数额是否充足仍需人工复核。',
        ),
      ];
    }
    const unattributed = sentences.find((s) => PENALTY_WORD.test(s.text) && /[0-9０-９]/.test(s.text));
    if (unattributed) {
      return [
        draft(
          rule,
          clue,
          'needs_review',
          sentenceSpan(unattributed),
          '违约金或赔偿表述中出现数额，但同一句未写明由哪一方承担，无法确认是否针对劳动者。',
          '请人工确认承担主体，勿据本结果认定该约定有效或无效。',
        ),
      ];
    }
    return [
      draft(
        rule,
        clue,
        'pass',
        headingSlice(clue),
        '违约责任条款中未发现对劳动者一方约定违约金的表述。',
        '本项只核对是否存在此类约定，赔偿范围与数额是否公平仍需人工复核。',
      ),
    ];
  }

  return employeeSide.map((sentence) => {
    const amount = AMOUNT.exec(sentence.text)?.[0].trim() ?? '';
    const context = SERVICE_CONTEXT.exec(sentence.text)?.[0] ?? SERVICE_CONTEXT.exec(clue.text)?.[0] ?? '';
    if (!amount) {
      return draft(
        rule,
        clue,
        'needs_review',
        sentenceSpan(sentence),
        '对劳动者一方的违约金约定没有出现具体数额，无法与内部规则核对。',
        '请人工确认违约金数额或计算方式，避免口头约定。',
      );
    }
    if (context) {
      return draft(
        rule,
        clue,
        'needs_review',
        sentenceSpan(sentence),
        `该句或其所在条款出现「${context}」表述，并对劳动者约定违约金（${amount}），是否属于企业内部规则允许的两类情形需人工判断。`,
        '请人工核对该约定对应的期限、实际支出凭证与数额上限，本项不构成法律结论。',
      );
    }
    return draft(
      rule,
      clue,
      'hit',
      sentenceSpan(sentence),
      `该句及其所在条款内未见培训服务期或竞业限制表述，却对劳动者约定违约金 ${amount}，触及企业内部用工基线。`,
      '请与用人方确认合同其他条款是否约定服务期或竞业限制；若不属这两类情形，建议删除或改写为对双方对等的责任表述。',
    );
  });
}
