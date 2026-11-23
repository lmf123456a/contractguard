import type { Clause, Rule } from '../../types/contract';
import type { DraftFinding } from './payment';

/** 主题线索：只说明「这个主题在文中被提到」，本身不构成通过依据。 */
const TARGET_HINTS: Record<Rule['target'], RegExp> = {
  payment: /付款|支付|结算|价款/,
  acceptance: /验收|检验合格|到货确认/,
  delivery: /交付|交货|供货期限|发货/,
  breach: /违约|赔偿责任|逾期责任/,
  warranty: /质保|质量保证|保修|三包/,
};

const TARGET_LABEL: Record<Rule['target'], string> = {
  payment: '付款结算',
  acceptance: '验收',
  delivery: '交付',
  breach: '违约责任',
  warranty: '质量保修',
};

interface Cue {
  label: string;
  re: RegExp;
}

/**
 * 实质线索：验收／交付／违约／质保四项检查允许判 `pass` 的全部依据。
 * 线索集刻意保持小而可枚举（全部写进下方支持范围清单），对不上的一律 `needs_review`，
 * 避免出现「正文只写了『双方另行协商验收』也算合格」这类虚假通过。
 */
const SUBSTANCE_CUES: Record<Rule['target'], ReadonlyArray<Cue>> = {
  payment: [
    { label: '期限天数', re: /[0-9０-９]+\s*个?\s*(?:工作日|自然日|[日天])/ },
    { label: '金额或比例', re: /[0-9０-９][,.0-9０-９]*\s*(?:%|％|元|万元|万)/ },
    { label: '发票或账户', re: /发票|账户|账号|转账|汇款/ },
  ],
  acceptance: [
    { label: '验收期限', re: /[0-9０-９]+\s*个?\s*(?:工作日|自然日|[日天])/ },
    { label: '标准或方式', re: /标准|抽样|检测|测试|试运行|第三方/ },
    { label: '验收单据', re: /验收单|签收|合格证明/ },
  ],
  delivery: [
    { label: '交付时间', re: /[0-9０-９]+\s*(?:年|月|个?\s*(?:工作日|自然日|[日天]))/ },
    { label: '交付地点', re: /仓库|车间|现场|地址|交付至|发送至|运至|送至/ },
    { label: '交付方式', re: /分批|分期|自提|运输|物流|安装|调试/ },
  ],
  breach: [
    { label: '责任承担', re: /承担|赔偿|支付|退还|解除/ },
    { label: '违约金或数额', re: /违约金|赔偿金|[0-9０-９]+\s*(?:%|％|‰|元)/ },
    { label: '按日计罚', re: /每逾期|每日|按日/ },
  ],
  warranty: [
    { label: '质保期限', re: /[0-9０-９]+\s*(?:个月|年|[日天])/ },
    { label: '保修责任', re: /保修|免费维修|更换|修复|维护/ },
    { label: '缺陷范围', re: /缺陷|故障|三包|质量问题/ },
  ],
};

/** 否定表述里的线索不是安排：「本合同不涉及质保期 12 个月」必须落回人工复核。 */
const NEGATION = /不涉及|不包括|不包含|不适用|无需|未约定|未作约定|没有约定|另行?(?:协商|约定|确定|安排|通知)/;

const SENTENCE_EDGE = /[。；;\r\n]/;

/** 取包含线索命中文本的整句，用于判断该线索是否落在否定表述里。 */
function cueSentence(text: string, index: number, length: number): string {
  let from = index;
  while (from > 0 && !SENTENCE_EDGE.test(text[from - 1])) from--;
  let to = index + length;
  while (to < text.length && !SENTENCE_EDGE.test(text[to])) to++;
  return text.slice(from, to);
}

function locatedSlice(clue: Clause) {
  // heading 恒为 clause.text 从 start 起的前缀切片，回查等式与 Finding.quote 契约一致
  return {
    clauseId: clue.id,
    quote: clue.heading,
    start: clue.start,
    end: clue.start + clue.heading.length,
  };
}

/** 完全没有主题线索：不能断定缺失，也不能断定合格。 */
function notLocatedDraft(rule: Rule): DraftFinding {
  return {
    ruleId: rule.id,
    decision: 'needs_review',
    severity: rule.severity,
    reason: `未在文中可靠定位到「${TARGET_LABEL[rule.target]}」相关表述，可能缺失，也可能因条款写法不同未被识别。`,
    suggestion: '请人工核查该主题是否已在合同其他部分约定，勿据此直接认定条款缺失。',
  };
}

/** 命中线索但整句是否定或另行约定的表述。 */
function negatedDraft(rule: Rule, clue: Clause, sentence: string, negated: string): DraftFinding {
  return {
    ruleId: rule.id,
    decision: 'needs_review',
    severity: rule.severity,
    ...locatedSlice(clue),
    reason: `「${TARGET_LABEL[rule.target]}」的线索出现在否定或另行约定表述中（${negated}：${sentence}），未按已约定处理。`,
    suggestion: '请人工确认该主题是否实际约定；否定句与「另行约定」不能作为形式核对通过的证据。',
  };
}

/** 只出现主题措辞、没有任何可核对线索。 */
function keywordOnlyDraft(rule: Rule, clue: Clause): DraftFinding {
  const label = TARGET_LABEL[rule.target];
  return {
    ruleId: rule.id,
    decision: 'needs_review',
    severity: rule.severity,
    ...locatedSlice(clue),
    reason: `文中只出现「${label}」字样，未见${SUBSTANCE_CUES[rule.target].map((c) => c.label).join('／')}等可核对线索，不能据此认定该主题已实际约定。`,
    suggestion: `请人工确认「${label}」的具体安排；出现相关措辞不等于该项已约定完整。`,
  };
}

export function evaluateRequiredClause(rule: Rule, clauses: Clause[]): DraftFinding[] {
  const clue = clauses.find((c) => TARGET_HINTS[rule.target].test(c.heading + c.text));
  if (!clue) return [notLocatedDraft(rule)];

  const hits = SUBSTANCE_CUES[rule.target]
    .map((cue) => ({ cue, match: cue.re.exec(clue.text) }))
    .filter((h): h is { cue: Cue; match: RegExpExecArray } => h.match !== null)
    .map((h) => {
      const sentence = cueSentence(clue.text, h.match.index, h.match[0].length);
      return { label: h.cue.label, sentence, negated: NEGATION.exec(sentence)?.[0] ?? '' };
    });

  if (hits.length === 0) return [keywordOnlyDraft(rule, clue)];

  const usable = hits.filter((h) => !h.negated);
  if (usable.length === 0) {
    const first = hits[0];
    return [negatedDraft(rule, clue, first.sentence, first.negated)];
  }

  return [
    {
      ruleId: rule.id,
      decision: 'pass',
      ...locatedSlice(clue),
      reason: `「${TARGET_LABEL[rule.target]}」在文中给出了${usable.map((h) => h.label).join('、')}等具体安排，形式核对通过。`,
      suggestion: '本项只核对是否存在相关安排，不评价其内容是否公平或合规，实质条款仍需人工复核。',
    },
  ];
}
