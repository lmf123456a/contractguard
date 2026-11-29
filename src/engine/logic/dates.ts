import type { Rule } from '../../types/contract';
import type { DraftFinding } from '../evaluators/payment';
import type { Section } from '../sections';

/**
 * 时间与日期逻辑校验（确定性层）：把日历日期归到它所在的语义角色（签订／交付／验收／付款／质保／生效），
 * 再核对角色之间的先后关系与「相对天数」和「绝对日期」两套口径是否自洽。
 * 只比较能够确定归属的日期；归属不明的一律交人工复核，不做推测。
 */

const DATE_RE = /([0-9]{4})\s*[-/年]\s*([0-9]{1,2})\s*(?:[-/月]\s*(?:([0-9]{1,2})\s*(?:日|号)?))?/g;

type Role = 'signing' | 'effective' | 'delivery' | 'acceptance' | 'payment' | 'warranty';

// 付款排在最前：「设备到货并验收合格后 90 日内，甲方支付……」讲的是付款日，不能被到货／验收抢走角色。
const ROLE_ORDER: [Role, RegExp][] = [
  ['payment', /付款|支付|预付款|尾款|余款|结算/],
  ['acceptance', /验收|检验/],
  ['delivery', /交付|交货|到货|供货|完工|发货|运至|运抵|安装|调试/],
  ['warranty', /质保|保修|质量保证期/],
  ['effective', /生效/],
  ['signing', /签订|签署|订立/],
];

const ROLE_LABEL: Record<Role, string> = {
  signing: '签订',
  effective: '生效',
  delivery: '交付／到货',
  acceptance: '验收',
  payment: '付款',
  warranty: '质保',
};

interface DatedPoint {
  role: Role;
  /** 以 UTC 日序表示的日期，用于比较先后；缺日按当月 1 日计入。 */
  day: number;
  precision: 'day' | 'month';
  quote: string;
  start: number;
  end: number;
  sentence: string;
  sectionId: string;
}

function toDay(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function roleOf(sentence: string, heading: string): Role | null {
  // 先看句子本身的措辞，句子里没有角色词时退回段落标题（「第三条 交付」下的日期是交付日期）
  for (const [role, re] of ROLE_ORDER) if (re.test(sentence)) return role;
  const title = heading.slice(0, 24);
  for (const [role, re] of ROLE_ORDER) if (re.test(title)) return role;
  return null;
}

function sentenceBounds(text: string, from: number, to: number): [number, number] {
  const edge = /[。；;\r\n]/;
  let s = from;
  while (s > 0 && !edge.test(text[s - 1])) s--;
  let e = to;
  while (e < text.length && !edge.test(text[e])) e++;
  return [s, e];
}

export function evaluateDateLogic(rule: Rule, sections: Section[], rawText: string): DraftFinding[] {
  const points: DatedPoint[] = [];
  for (const section of sections) {
    DATE_RE.lastIndex = 0;
    for (const m of [...rawText.slice(section.start, section.end).matchAll(DATE_RE)]) {
      if (m.index === undefined) continue;
      const start = section.start + m.index;
      const [ss, se] = sentenceBounds(rawText, start, start + m[0].length);
      const role = roleOf(rawText.slice(ss, se), section.heading);
      if (!role) continue;
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = m[3] ? Number(m[3]) : 1;
      if (mo < 1 || mo > 12 || d > 31) continue;
      points.push({
        role,
        day: toDay(y, mo, d),
        precision: m[3] ? 'day' : 'month',
        quote: m[0],
        start,
        end: start + m[0].length,
        sentence: rawText.slice(ss, se).trim(),
        sectionId: section.id,
      });
    }
  }

  if (points.length === 0) {
    return [
      {
        ruleId: rule.id,
        decision: 'needs_review',
        severity: 'medium',
        source: 'logic',
        riskCategory: 'missing_info',
        reason: '未识别到可归属的日历日期（「2026 年 6 月 30 日」式写法），无法核对交付、验收、付款之间的先后逻辑。',
        suggestion: '请人工核对时间条款；建议把关键节点写成明确日期或「自某事件起 N 日内」，两者不要混用。',
      },
    ];
  }

  const drafts: DraftFinding[] = [];
  const byRole = new Map<Role, DatedPoint[]>();
  for (const p of points) {
    const list = byRole.get(p.role);
    if (list) list.push(p);
    else byRole.set(p.role, [p]);
  }

  // ① 同一角色出现互相矛盾的日期
  for (const [role, list] of byRole) {
    if (list.length < 2) continue;
    const spread = Math.max(...list.map((p) => p.day)) - Math.min(...list.map((p) => p.day));
    if (spread <= 0) continue;
    const [a, b] = [list.reduce((x, y) => (x.day <= y.day ? x : y)), list.reduce((x, y) => (x.day >= y.day ? x : y))];
    drafts.push({
      ruleId: rule.id,
      decision: 'hit',
      severity: 'high',
      source: 'logic',
      riskCategory: 'consistency_error',
      clauseId: b.sectionId,
      // 引用落在较晚那个日期上，保证 quote === rawText.slice(start, end)；另一个日期写进理由
      quote: b.quote,
      start: b.start,
      end: b.end,
      reason: `「${ROLE_LABEL[role]}」在文中出现两个不同日期（${a.quote} 与 ${b.quote}，相差 ${Math.round(spread)} 天），履行时间不一致。`,
      suggestion: '请统一该节点的唯一日期，或在条款中写明以哪一条为准，避免分别主张。',
    });
  }

  // ② 角色先后顺序冲突：付款不应早于其前提（交付／验收），验收不应早于交付
  const earliest = (role: Role) => (byRole.get(role) ?? []).reduce<DatedPoint | null>((min, p) => (!min || p.day < min.day ? p : min), null);
  const checks: [Role, Role, string][] = [
    ['acceptance', 'delivery', '验收日期早于交付日期：设备尚未交付即已完成验收，时间逻辑不成立。'],
    ['payment', 'acceptance', '付款日期早于验收日期，但文中付款以验收合格为前提，时间逻辑冲突。'],
    ['warranty', 'acceptance', '质保期起算日期早于验收日期，与「自验收合格起算」的常见约定冲突。'],
    ['effective', 'signing', '生效日期早于签订日期。'],
    ['delivery', 'signing', '交付日期早于签订日期：合同签订前即承诺完成交付，时间逻辑不成立。'],
  ];
  for (const [later, earlier, message] of checks) {
    const l = earliest(later);
    const e = earliest(earlier);
    if (!l || !e) continue;
    const tolerance = l.precision === 'month' || e.precision === 'month' ? 31 : 0;
    if (l.day + tolerance < e.day) {
      drafts.push({
        ruleId: rule.id,
        decision: 'hit',
        severity: 'high',
        source: 'logic',
        riskCategory: 'consistency_error',
        clauseId: l.sectionId,
        quote: l.quote,
        start: l.start,
        end: l.end,
        reason: `${message}（${ROLE_LABEL[later]}：${l.quote}；${ROLE_LABEL[earlier]}：${e.quote}）`,
        suggestion: '请核对各节点的先后关系并调整为可执行的顺序，或改写为「自某事件发生之日起 N 日内」的相对期限。',
      });
    }
  }

  // ③ 相对天数与绝对日期两套口径是否自洽（同一份合同以签订日为锚点）
  const anchor = earliest('signing') ?? earliest('effective');
  if (anchor) {
    // 只核对句中自带锚点的相对期限（「签订后 90 日内付款」），
    // 「验收合格后 90 日内」这类以事件为锚的写法不参与签订日推算，避免误报。
    const RELATIVE_RE =
      /(?:签订|签署|生效|成立)[^。；;\r\n]{0,6}?([0-9]{1,4})\s*个?\s*(工作日|自然日|日|天)\s*(?:内|以内|前|之内)?[^。；;\r\n]{0,14}?(交付|交货|发货|付款|支付|验收)/g;
    for (const section of sections) {
      RELATIVE_RE.lastIndex = 0;
      for (const m of [...section.text.matchAll(RELATIVE_RE)]) {
        const days = Number(m[1]);
        const kind = m[3] === '付款' || m[3] === '支付' ? 'payment' : m[3] === '验收' ? 'acceptance' : 'delivery';
        const point = earliest(kind as Role);
        if (!point || m[2] === '工作日') continue; // 工作日不换算自然日，交给既有的人工复核口径
        const expected = anchor.day + days;
        const drift = point.day - expected;
        if (Math.abs(drift) > 3) {
          drafts.push({
            ruleId: rule.id,
            decision: 'needs_review',
            severity: 'medium',
            source: 'logic',
            riskCategory: 'consistency_error',
            clauseId: section.id,
            quote: m[0],
            start: section.start + (m.index ?? 0),
            end: section.start + (m.index ?? 0) + m[0].length,
            reason: `同一节点有两套口径：相对期限为「${m[0].trim()}」（自签订日起第 ${days} 天），但文中该节点的绝对日期为 ${point.quote}，相差 ${Math.round(Math.abs(drift))} 天。`,
            suggestion: '请删去其中一套口径或写明以哪一套为准；两套并存时通常以绝对日期被优先主张。',
          });
        }
      }
    }
  }

  return drafts;
}
