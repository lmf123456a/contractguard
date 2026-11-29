import type { Clause, Rule } from '../../types/contract';
import type { DraftFinding } from './payment';
import { buildSections, locateSections, type Section } from '../sections';
import { parseCnNumber } from '../numbers';

/**
 * 法定上限类核对：把合同里的具体数字与法律设定的上限／下限做算术比较。
 * 每条结论都附 `basisRefs`（待核对的条文线索），措辞统一为「涉嫌／需核对」，
 * 不做违法认定；无法确定输入（如合同期限未写明）时只说明缺哪一项数据，不猜结论。
 */
const EDGE_RE = /[。；;\r\n]/;
// 「月工资为 8,000 元，试用期工资为 6,000 元」写在同一句里：按整句判定，两个数字都会带上「试用期」字样，
// 于是月薪被当成试用期待遇，同时又抱怨「未写明转正工资」。逗号级窗口才对应各自的约定。
const CLAUSE_EDGE_RE = /[，,、；;。．\r\n]/;

/** 取匹配位置所在的最小平读分句（不跨逗号、不跨句）。 */
function clauseWindow(text: string, start: number, end: number): string {
  let from = start;
  while (from > 0 && !CLAUSE_EDGE_RE.test(text[from - 1])) from--;
  let to = end;
  while (to < text.length && !CLAUSE_EDGE_RE.test(text[to])) to++;
  return text.slice(from, to);
}

/** 引用整段匹配（而非捕获组拼接），保证 `quote === rawText.slice(start, end)` 的回查契约。 */
function firstMatch(section: Section, re: RegExp): { value: number; quote: string; start: number; end: number; sentence: string } | null {
  re.lastIndex = 0;
  const m = re.exec(section.text);
  if (!m) return null;
  const raw = m[1];
  const value = /^[0-9]+$/.test(raw) ? Number(raw) : parseCnNumber(raw);
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  const index = m.index ?? 0;
  let from = index;
  while (from > 0 && !EDGE_RE.test(section.text[from - 1])) from--;
  let to = index + m[0].length;
  while (to < section.text.length && !EDGE_RE.test(section.text[to])) to++;
  return {
    value,
    quote: m[0],
    start: section.start + index,
    end: section.start + index + m[0].length,
    sentence: section.text.slice(from, to),
  };
}

const TERM_YEARS_RE = /(?:劳动合同|聘用合同|合同|协议)期限[^。；;\r\n]{0,14}?([0-9]{1,2}|[一二两三四五六七八九十]+)\s*(?:个)?年/g;
const TERM_MONTHS_RE = /(?:劳动合同|聘用合同|合同|协议)期限[^。；;\r\n]{0,14}?([0-9]{1,3}|[一二两三四五六七八九十]+)\s*个\s*月/g;
// 「自 2026 年 3 月 1 日起至 2029 年 2 月 28 日止」是合同期限最常见的写法，跨度可直接算出月数
const TERM_RANGE_RE =
  /(?:期限|有效|履行)[^。；;\r\n]{0,10}?自\s*([0-9]{4})\s*年\s*([0-9]{1,2})\s*月[^。；;\r\n]{0,20}?(?:至|到)\s*([0-9]{4})\s*年\s*([0-9]{1,2})\s*月/g;
const TERM_OPEN_ENDED_RE = /无固定期限|不限期|长期有效/;
// 第19条末句把「以完成一定工作任务为期限」与「期限不满三个月」并列列为不得约定试用期的情形，
// 这类合同常常同时写出任务截止日期，会被下面的起止日期算成几个月，所以期限类型必须优先于数字判定。
const TERM_TASK_BASED_RE = /以完成一定工作任务为期限|以完成[^。；;\r\n]{0,12}任务为期限|工作任务为期限/;
// 「本合同为固定期限三年」把「固定期限」写在数字之前，上面的写法匹配不到
const FIXED_TERM_YEARS_RE = /(?<!无)固定期限[^。；;\r\n]{0,8}?([0-9]{1,2}|[一二两三四五六七八九十]{1,3})\s*(?:个)?年/g;
const FIXED_TERM_MONTHS_RE = /(?<!无)固定期限[^。；;\r\n]{0,8}?([0-9]{1,3}|[一二两三四五六七八九十]{1,3})\s*(?:个)?月/g;
const PROBATION_RE = /试用期[^。；;\r\n]{0,18}?([0-9]{1,2}|[一二两三四五六七八九十]+)\s*(?:个)?月/g;
// 「试用期六个月」之外的第二种写法：延长、顺延、重新计算，都把一次试用期约定拆成了多次
const PROBATION_AGAIN_RE = /试用期[^。；;\r\n]{0,12}(?:延长|顺延|重新计算)/;
const WAGE_RE = /(?:试用期内|试用期)?(?:工资|劳动报酬|月薪)[^0-9]{0,12}([0-9][0-9,，.]*)\s*元/g;
// 试用期待遇的第二种写法是直接给比例：「试用期工资为转正工资的 60%」。
// 这句话本身就能与 80% 的下限做算术比较，旧实现只认「X 元」，于是比例写法一律落到「无法比对」。
// 逗号不进允许区间，避免「试用期工资 4,000 元，绩效不超过 20%」被串成比例。
const TRIAL_WAGE_RATIO_RE = /试用期[^。；;，,\r\n]{0,8}?(?:工资|报酬|待遇)[^。；;，,\r\n]{0,14}?([0-9]{1,3}(?:\.[0-9])?)\s*[%％]/g;
// 竞业限制期限常写在标题为「竞业限制」的段落里，正文从下一行开始，所以允许跨行但不能跨句。
const NC_MONTHS_RE = /竞业限制[^。；;]{0,60}?([0-9]{1,3}|[一二两三四五六七八九十]+)\s*(?:个)?月/g;
const NC_YEARS_RE = /竞业限制[^。；;]{0,60}?([0-9]{1,2}|[一二两三四五六七八九十]+)\s*年/g;
const OVERTIME_MONTH_RE = /每月[^。；;\r\n]{0,10}加班[^。；;\r\n]{0,10}?([0-9]{1,3})\s*小时/g;
const OVERTIME_DAY_RE = /每\s*日[^。；;\r\n]{0,10}加班[^。；;\r\n]{0,10}?([0-9]{1,2}(?:\.[0-9])?)\s*小时/g;
// 加班报酬的法定倍数下限：平日 150%、休息日 200%、法定节假日 300%，写低于该倍数即涉嫌压低报酬。
const OVERTIME_RATE_RE = /(休息日|法定休假日|法定节假日|节假日|工作日)[^。；;\r\n]{0,20}?([0-9]{2,3})\s*[%％]/g;

/** 《劳动法》第44条按情形分档的加班报酬倍率下限（%）；未列明的情形按平日 150% 处理。 */
const RATE_FLOOR: Record<string, number> = { 休息日: 200, 法定休假日: 300, 法定节假日: 300, 节假日: 300, 工作日: 150 };

/**
 * 《劳动合同法》第19条的试用期档位。三种状态必须分开：
 * `unknown` 是数据缺失（只能转人工复核），`prohibited` 是法律明确禁止约定试用期（属于命中，
 * 不能因为「没有上限可比」而降级成 needs_review，更不能算通过），`bounded` 才做数值比对。
 * 禁止档的法定界限是**不满三个月**（第19条末句），不是不满二个月。
 */
type ProbationTier =
  | { mode: 'unknown'; note: string }
  | { mode: 'prohibited'; note: string }
  | { mode: 'bounded'; ceiling: number; note: string };

function probationCeiling(term: { months: number | null; taskBased: boolean }): ProbationTier {
  if (term.taskBased) return { mode: 'prohibited', note: '合同为以完成一定工作任务为期限' };
  if (term.months === null) return { mode: 'unknown', note: '合同期限未识别，无法确定试用期上限档位' };
  if (term.months < 3) return { mode: 'prohibited', note: `合同期限 ${term.months} 个月不满三个月` };
  if (term.months < 12) return { mode: 'bounded', ceiling: 1, note: '合同期限三个月以上不满一年，试用期上限一个月' };
  if (term.months < 36) return { mode: 'bounded', ceiling: 2, note: '合同期限一年以上不满三年，试用期上限二个月' };
  return { mode: 'bounded', ceiling: 6, note: '三年以上固定期限或无固定期限，试用期上限六个月' };
}

function draftOf(rule: Rule, section: Section, hit: { quote: string; start: number; end: number }, extra: Omit<DraftFinding, 'ruleId' | 'clauseId' | 'quote' | 'start' | 'end'>): DraftFinding {
  return { ruleId: rule.id, clauseId: section.id, quote: hit.quote, start: hit.start, end: hit.end, source: 'rule', ...extra };
}

export function evaluateStatuteCeiling(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const sections = buildSections(clauses, rawText);
  const hint =
    rule.target === 'probation'
      ? { title: /试用期/, body: /试用期/ }
      : rule.target === 'non_compete'
        ? { title: /竞业|保密/, body: /竞业限制|同业竞争/ }
        : rule.target === 'working_hours_leave'
          ? { title: /工时|工作时间|加班|休息/, body: /加班|工时|工作时间/ }
          : rule.target === 'wage_remuneration'
            ? { title: /工资|劳动报酬|薪酬/, body: /工资|劳动报酬|薪酬/ }
            : { title: /解除|终止|离职|补偿/, body: /解除|终止|经济补偿/ };
  const located = locateSections(sections, hint.title, hint.body).map((s) => s.section);
  if (located.length === 0) {
    return [
      {
        ruleId: rule.id,
        decision: 'needs_review',
        severity: 'low',
        source: 'rule',
        riskCategory: 'missing_info',
        reason: `未定位到「${rule.name}」对应的条款，无法执行数值比对。`,
        suggestion: '请人工确认该主题是否已在合同其他位置约定，勿据此认定不存在或合规。',
      },
    ];
  }

  const drafts: DraftFinding[] = [];

  if (rule.target === 'probation') {
    const termSection = locateSections(sections, /期限/, /劳动合同|合同期限|聘用/).map((s) => s.section);
    // 期限档位按「本段自己的写法优先，其次全文期限条款」解析：
    // 一份合同里同时出现多种期限／试用期约定时，共用一个档位会把第二档算错。
    const resolveTerm = (section: Section): { months: number | null; taskBased: boolean } => {
      for (const candidate of [section, ...termSection]) {
        if (TERM_TASK_BASED_RE.test(candidate.text)) return { months: null, taskBased: true };
        const years = firstMatch(candidate, TERM_YEARS_RE) ?? firstMatch(candidate, FIXED_TERM_YEARS_RE);
        if (years) return { months: years.value * 12, taskBased: false };
        const months = firstMatch(candidate, TERM_MONTHS_RE) ?? firstMatch(candidate, FIXED_TERM_MONTHS_RE);
        if (months) return { months: months.value, taskBased: false };
        TERM_RANGE_RE.lastIndex = 0;
        const range = TERM_RANGE_RE.exec(candidate.text);
        if (range) {
          const y1 = Number(range[1]);
          const m1 = Number(range[2]);
          const y2 = Number(range[3]);
          const m2 = Number(range[4]);
          if ([y1, m1, y2, m2].every(Number.isFinite) && m1 >= 1 && m1 <= 12 && m2 >= 1 && m2 <= 12) {
            const span = (y2 - y1) * 12 + (m2 - m1);
            if (span > 0) return { months: span, taskBased: false };
          }
          continue;
        }
        if (TERM_OPEN_ENDED_RE.test(candidate.text)) return { months: 36, taskBased: false }; // 无固定期限按最高档（六个月上限）处理，见第19条
      }
      return { months: null, taskBased: false };
    };
    const termHere = resolveTerm(located[0]);
    for (const section of located) {
      const hit = firstMatch(section, PROBATION_RE);
      if (!hit) continue;
      const tier = probationCeiling(section === located[0] ? termHere : resolveTerm(section));
      if (tier.mode === 'prohibited') {
        drafts.push(
          draftOf(rule, section, hit, {
            decision: 'hit',
            severity: 'high',
            riskCategory: 'legal_suspect',
            reason: `${tier.note}，依法不得约定试用期，但条款约定「${hit.quote}」。涉嫌约定了法律禁止的试用期。`,
            suggestion: '建议删除试用期表述，改为约定到岗培训与转正考核条件；确需约定试用期的，先把合同期限改为三个月以上的固定期限。',
            basisRefs: ['《劳动合同法》第19条'],
          }),
        );
        continue;
      }
      if (tier.mode === 'unknown') {
        drafts.push(
          draftOf(rule, section, hit, {
            decision: 'needs_review',
            severity: rule.severity,
            riskCategory: 'legal_suspect',
            reason: `试用期约定为 ${hit.value} 个月，但${tier.note}，无法完成上限比对。`,
            suggestion: '请先补齐合同期限的明确写法（起止日期或期限类型），再核对试用期是否超限。',
            basisRefs: ['《劳动合同法》第19条'],
          }),
        );
        continue;
      }
      const { ceiling: ceilingHere, note: noteHere } = tier;
      if (hit.value > ceilingHere) {
        drafts.push(
          draftOf(rule, section, hit, {
            decision: 'hit',
            severity: 'high',
            riskCategory: 'legal_suspect',
            reason: `试用期 ${hit.value} 个月超过按合同期限分档的上限 ${ceilingHere} 个月（${noteHere}）。涉嫌超出法定上限。`,
            suggestion: '建议将试用期缩短至不超过该档位上限；若已按试用期发放较低工资，超出部分需核对是否应补足差额。',
            basisRefs: ['《劳动合同法》第19条'],
          }),
        );
      } else {
        drafts.push(
          draftOf(rule, section, hit, {
            decision: 'pass',
            riskCategory: 'suggestion',
            reason: `试用期 ${hit.value} 个月未超过该合同期限档位的上限 ${ceilingHere} 个月（${noteHere}）。`,
            suggestion: '本项只核对长度上限，试用期工资、录用条件与解除程序需另行核对。',
            basisRefs: ['《劳动合同法》第19条'],
          }),
        );
      }
    }

    // 第19条第2款：同一用人单位与同一劳动者只能约定一次试用期。
    // 「延长／顺延／重新计算试用期」把一次约定拆成多次，长度上限核对看不出来，单列一条。
    for (const section of located) {
      const m = PROBATION_AGAIN_RE.exec(section.text);
      if (!m) continue;
      const index = m.index ?? 0;
      const again = { quote: m[0], start: section.start + index, end: section.start + index + m[0].length };
      drafts.push(
        draftOf(rule, section, again, {
          decision: 'hit',
          severity: 'high',
          riskCategory: 'legal_suspect',
          reason: `条款出现「${again.quote}」的写法。同一用人单位与同一劳动者只能约定一次试用期，延长、顺延或重新计算试用期涉嫌突破该限制。`,
          suggestion: '建议删除试用期延长／重算表述，改为约定转正考核标准；已按试用期较低待遇发放的差额需核对是否补足。',
          basisRefs: ['《劳动合同法》第19条'],
        }),
      );
    }

  }

  if (rule.target === 'wage_remuneration') {
    // 试用期工资不得低于约定工资的 80%；用工所在地最低工资标准未知，一律在结论里提示另行核对
    const ratioPct = (rule.thresholdRatio ?? 0.8) * 100;
    const ratioHits = located.flatMap((section) => {
      TRIAL_WAGE_RATIO_RE.lastIndex = 0;
      const m = TRIAL_WAGE_RATIO_RE.exec(section.text);
      if (!m || m.index === undefined) return [];
      const value = Number(m[1]);
      if (!Number.isFinite(value) || value <= 0 || value > 200) return [];
      return [{ section, quote: m[0], start: section.start + m.index, end: section.start + m.index + m[0].length, value }];
    });
    // 比例写法已经把两个数的比值写在句子里，无需再去找「多少元」，因此本条到此出结论。
    if (ratioHits.length > 0) {
      drafts.push(
        ...ratioHits.map((hit) =>
          draftOf(rule, hit.section, hit, {
            decision: hit.value < ratioPct ? 'hit' : 'pass',
            ...(hit.value < ratioPct ? { severity: 'high' as const } : {}),
            riskCategory: hit.value < ratioPct ? 'legal_suspect' : 'suggestion',
            reason:
              hit.value < ratioPct
                ? `试用期工资按「${hit.quote}」约定，比例 ${hit.value}% 低于约定工资的 ${ratioPct.toFixed(0)}% 下限。涉嫌压低试用期待遇。`
                : `试用期工资按「${hit.quote}」约定，比例 ${hit.value}% 不低于 ${ratioPct.toFixed(0)}% 的下限。本项只核对比例。`,
            suggestion:
              hit.value < ratioPct
                ? '建议把试用期工资比例调整至不低于约定工资的 80%，同时核对是否不低于用工所在地最低工资标准，以及比例基数是否含绩效与补贴。'
                : '仍请人工核对是否不低于用工所在地最低工资标准，以及「约定工资」基数是否含绩效与补贴。',
            basisRefs: ['《劳动合同法》第20条'],
          }),
        ),
      );
      return drafts;
    }
    const wages: { section: Section; hit: NonNullable<ReturnType<typeof firstMatch>> }[] = [];
    for (const section of located) {
      WAGE_RE.lastIndex = 0;
      for (const m of [...section.text.matchAll(WAGE_RE)]) {
        const value = Number((m[1] ?? '').replace(/[,，]/g, ''));
        if (!Number.isFinite(value) || value <= 0) continue;
        const index = m.index ?? 0;
        wages.push({
          section,
          hit: { value, quote: m[0], start: section.start + index, end: section.start + index + m[0].length, sentence: clauseWindow(section.text, index, index + m[0].length) },
        });
      }
    }
    const ratio = rule.thresholdRatio ?? 0.8;
    const cn = (n: number) => n.toLocaleString('zh-CN');
    const trial = wages.find((w) => /试用期/.test(w.hit.sentence));
    const regular = wages.filter((w) => !/试用期/.test(w.hit.sentence)).sort((a, b) => b.hit.value - a.hit.value)[0];
    if (trial && regular) {
      const floor = Math.ceil(regular.hit.value * ratio);
      if (trial.hit.value < floor - 0.5) {
        drafts.push(
          draftOf(rule, trial.section, trial.hit, {
            decision: 'hit',
            severity: 'high',
            riskCategory: 'legal_suspect',
            reason: `试用期工资 ${cn(trial.hit.value)} 元低于约定工资 ${cn(regular.hit.value)} 元的 ${(ratio * 100).toFixed(0)}%（应为不低于 ${cn(floor)} 元）。涉嫌低于法定下限。`,
            suggestion: '建议把试用期工资调整至不低于约定工资的 80%，同时核对是否不低于用工所在地最低工资标准。',
            basisRefs: ['《劳动合同法》第20条'],
          }),
        );
      } else {
        drafts.push(
          draftOf(rule, trial.section, trial.hit, {
            decision: 'pass',
            riskCategory: 'suggestion',
            reason: `试用期工资 ${cn(trial.hit.value)} 元不低于约定工资 ${cn(regular.hit.value)} 元的 ${(ratio * 100).toFixed(0)}%（下限 ${cn(floor)} 元）。本项只核对比例下限。`,
            suggestion: '仍需用人工核对是否不低于用工所在地最低工资标准，以及「约定工资」基数是否含绩效与补贴。',
            basisRefs: ['《劳动合同法》第20条'],
          }),
        );
      }
    } else if (trial) {
      drafts.push(
        draftOf(rule, trial.section, trial.hit, {
          decision: 'needs_review',
          severity: 'medium',
          riskCategory: 'missing_info',
          reason: '识别到试用期工资数额，但文中未同时写明转正后的约定工资，无法按不低于 80% 的口径比对。',
          suggestion: '请补齐工资结构（基本工资／绩效／试用期工资与转正工资），并核对用工所在地最低工资标准。',
          basisRefs: ['《劳动合同法》第20条'],
        }),
      );
    }
  }

  if (rule.target === 'non_compete') {
    let hit = null as ReturnType<typeof firstMatch>;
    for (const section of located) {
      hit = firstMatch(section, NC_MONTHS_RE);
      if (hit) {
        drafts.push(
          draftOf(rule, section, hit, {
            decision: hit.value > 24 ? 'hit' : 'pass',
            severity: hit.value > 24 ? 'high' : 'low',
            riskCategory: hit.value > 24 ? 'legal_suspect' : 'suggestion',
            reason:
              hit.value > 24
                ? `竞业限制期限 ${hit.value} 个月超过二年的法定上限，超出部分可能存在效力风险。`
                : `竞业限制期限 ${hit.value} 个月未超过二年上限。`,
            suggestion: hit.value > 24 ? '建议将期限调整至不超过二十四个月，并核对限制范围、地域与主体是否适格。' : '仍需核对是否在竞业限制期内按月支付经济补偿。',
            basisRefs: ['《劳动合同法》第24条'],
          }),
        );
        break;
      }
      const years = firstMatch(section, NC_YEARS_RE);
      if (years) {
        hit = years;
        drafts.push(
          draftOf(rule, section, years, {
            decision: years.value > 2 ? 'hit' : 'pass',
            severity: years.value > 2 ? 'high' : 'low',
            riskCategory: years.value > 2 ? 'legal_suspect' : 'suggestion',
            reason: years.value > 2 ? `竞业限制期限 ${years.value} 年超过二年的法定上限。` : `竞业限制期限 ${years.value} 年未超过二年上限。`,
            suggestion: '建议核对限制范围与经济补偿是否同时约定。',
            basisRefs: ['《劳动合同法》第24条'],
          }),
        );
        break;
      }
    }
    const hasCompensation = located.some((s) => /经济补偿|补偿金|按月支付|支付[^。；;\r\n]{0,8}补偿/.test(s.text));
    if (!hasCompensation) {
      drafts.push(
        draftOf(rule, located[0], { quote: located[0].heading, start: located[0].start, end: located[0].start + located[0].heading.length }, {
          decision: 'hit',
          severity: rule.severity,
          riskCategory: 'legal_suspect',
          reason: '约定了竞业限制义务，但相关条款未出现经济补偿安排，劳动者可能主张补偿或缺乏履行对价。',
          suggestion: '建议明确竞业限制期间的经济补偿标准与支付方式，并核对适用人员范围。',
          basisRefs: ['《劳动合同法》第23条'],
        }),
      );
    }
    if (!hit && !hasCompensation) {
      drafts.push(
        draftOf(rule, located[0], { quote: located[0].heading, start: located[0].start, end: located[0].start + located[0].heading.length }, {
          decision: 'needs_review',
          severity: 'low',
          riskCategory: 'missing_info',
          reason: '定位到竞业限制相关表述，但未提取到可比较的期限数字，无法完成上限核对。',
          suggestion: '请把竞业限制期限、范围与补偿写成明确数字，避免解释争议。',
          basisRefs: ['《劳动合同法》第24条'],
        }),
      );
    }
  }

  if (rule.target === 'working_hours_leave') {
    for (const section of located) {
      const month = firstMatch(section, OVERTIME_MONTH_RE);
      if (month && month.value > 36) {
        drafts.push(
          draftOf(rule, section, month, {
            decision: 'hit',
            severity: 'high',
            riskCategory: 'legal_suspect',
            reason: `条款允许每月加班 ${month.value} 小时，超过一般情形下每月三十六小时的上限。涉嫌突破延长工作时间的限制。`,
            suggestion: '建议改为协商一致安排加班并遵守时长上限；确需延长工时的岗位应核对是否取得相应审批。',
            basisRefs: ['《劳动法》第41条'],
          }),
        );
      }
      const day = firstMatch(section, OVERTIME_DAY_RE);
      if (day && day.value > 3) {
        drafts.push(
          draftOf(rule, section, day, {
            decision: 'hit',
            severity: 'high',
            riskCategory: 'legal_suspect',
            reason: `条款允许每日加班 ${day.value} 小时，超过一般情形下每日不超过三小时的上限。`,
            suggestion: '建议下调每日加班时长并核对是否属于特殊原因且保障了身体健康。',
            basisRefs: ['《劳动法》第41条'],
          }),
        );
      }
      // 加班报酬倍率：低于对应情形的法定下限即给出比对结果，是否适用仍要人工核对工时制度与岗位。
      for (const m of [...section.text.matchAll(OVERTIME_RATE_RE)]) {
        const kind = m[1];
        const value = Number(m[2]);
        const floor = RATE_FLOOR[kind ?? ''] ?? 150;
        if (!Number.isFinite(value) || value <= 0 || value >= floor) continue;
        const index = m.index ?? 0;
        const hit = { quote: m[0], start: section.start + index, end: section.start + index + m[0].length };
        drafts.push(
          draftOf(rule, section, hit, {
            decision: 'hit',
            severity: 'high',
            riskCategory: 'legal_suspect',
            reason: `条款约定${kind}加班按 ${value}% 支付报酬，低于该情形 ${floor}% 的法定倍率下限。涉嫌压低加班报酬。`,
            suggestion: '建议按不低于法定倍率写明加班报酬或调休安排，并核对该岗位适用的工时制度是否已取得审批。',
            basisRefs: ['《劳动法》第44条'],
          }),
        );
      }
    }
    if (drafts.length === 0) {
      drafts.push(
        draftOf(rule, located[0], { quote: located[0].heading, start: located[0].start, end: located[0].start + located[0].heading.length }, {
          decision: 'needs_review',
          severity: 'low',
          riskCategory: 'missing_info',
          reason: '工时条款未给出可比较的加班时长数字，无法完成上限核对（加班报酬的排除性表述另有条款级结论）。',
          suggestion: '建议写明标准工时制度与加班审批、报酬或调休方式，并人工核对现行工时规定的适用范围。',
          basisRefs: ['《劳动法》第36条、第41条、第44条'],
        }),
      );
    }
  }

  if (drafts.length === 0) {
    drafts.push({
      ruleId: rule.id,
      decision: 'needs_review',
      severity: 'low',
      source: 'rule',
      riskCategory: 'missing_info',
      reason: `「${rule.name}」需要合同中的具体数字（期限／比例／金额）才能完成法定上限比对，本次未提取到可用数值。`,
      suggestion: '请补齐相应数字后重跑；本条不代表该项符合要求。',
    });
  }
  return drafts;
}
