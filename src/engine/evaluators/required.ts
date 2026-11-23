import type { Clause, Rule } from '../../types/contract';
import type { DraftFinding } from './payment';

/** 主题线索：只说明「这个主题在文中被提到」，本身不构成通过依据。 */
const TARGET_HINTS: Record<Rule['target'], RegExp> = {
  payment: /付款|支付|结算|价款/,
  acceptance: /验收|检验合格|到货确认/,
  delivery: /交付|交货|供货期限|发货/,
  breach: /违约|赔偿责任|逾期责任/,
  warranty: /质保|质量保证|保修|三包/,
  job_duties_location: /岗位|工作内容|职务|工种|工作地点/,
  contract_term:
    /(?:合同|协议|聘用|劳动)期限|固定期限|无固定期限|以完成一定工作任务|有效期|起止|自\s*[0-9０-９]{4}\s*年/,
  wage_remuneration: /工资|劳动报酬|薪酬|薪资|月薪|薪金/,
  working_hours_leave: /工作时间|工时|休息休假|休假|加班/,
  social_insurance: /社会保险|社保|五险|公积金|医保|工伤/,
  probation: /试用期/,
  penalty: /违约|赔偿|责任|解除/,
};

const TARGET_LABEL: Record<Rule['target'], string> = {
  payment: '付款结算',
  acceptance: '验收',
  delivery: '交付',
  breach: '违约责任',
  warranty: '质量保修',
  job_duties_location: '岗位与工作内容',
  contract_term: '合同期限',
  wage_remuneration: '劳动报酬',
  working_hours_leave: '工时与休息休假',
  social_insurance: '社会保险',
  probation: '试用期',
  penalty: '违约责任',
};

interface Cue {
  label: string;
  re: RegExp;
}

/**
 * 实质线索：验收／交付／违约／质保等检查项允许判 `pass` 的全部依据，采购与劳动两个场景共用同一分级。
 * 线索集刻意保持小而可枚举（全部写进下方清单），对不上的一律 `needs_review`，
 * 避免出现「正文只写了『双方另行协商验收』也算合格」这类虚假通过。
 * 劳动场景的线索特意避开各自的主题关键词本身（如「工作内容」「加班」「试用期」），
 * 否则只有一行标题的条款会因为标题重复命中而虚假通过。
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
  job_duties_location: [
    { label: '具体职责', re: /担任|从事|负责|派驻/ },
    { label: '工作地点', re: /地址|办公室|项目现场|门店|车间|所在城市|所在地/ },
    { label: '部门归属', re: /部门|团队|项目组|条线|编制/ },
  ],
  contract_term: [
    { label: '起止年月', re: /[0-9０-９]{4}\s*年[0-9０-９]{1,2}\s*月/ },
    { label: '期限类型', re: /固定期限|无固定期限|以完成一定工作任务/ },
    { label: '约定年限', re: /期限\s*(?:为|是)?\s*(?:[0-9０-９]+|[一二两三四五六七八九十]+)\s*年/ },
  ],
  wage_remuneration: [
    { label: '工资数额', re: /[0-9０-９][,.0-9０-９]*\s*(?:元|万元)/ },
    { label: '支付日期', re: /每\s*月\s*[0-9０-９]+\s*(?:日|号)|支付日期|发放日期|发薪/ },
    { label: '工资构成', re: /基本工资|岗位工资|绩效|奖金|津贴|补贴|提成/ },
  ],
  working_hours_leave: [
    { label: '工时制度', re: /标准工时|不定时工时|综合计算工时|每天\s*[0-9０-９]+\s*小时|每周\s*[0-9０-９]+\s*(?:天|小时)/ },
    { label: '休假安排', re: /年假|事假|病假|产假|婚假|丧假|法定节假日|每周休|双休/ },
    { label: '加班补偿', re: /加班费|调休|轮班|夜班|审批/ },
  ],
  social_insurance: [
    { label: '参保险种', re: /养老|医疗|失业|工伤|生育|住房公积金/ },
    { label: '办理时点', re: /自用工之日起|入职|开户|申报|[0-9０-９]+\s*日内/ },
    { label: '费用承担', re: /代扣代缴|单位承担|个人承担|依法缴纳|按比例/ },
  ],
  probation: [
    { label: '约定月数', re: /[0-9０-９]+\s*(?:个\s*)?月|[一二两三四五六七八九十半]\s*(?:个\s*)?月/ },
    { label: '试用起止', re: /自\s*[0-9０-９]{4}\s*年|至\s*[0-9０-９]{4}\s*年/ },
    { label: '录用条件', re: /录用条件|考核|转正|岗位匹配/ },
  ],
  penalty: [
    { label: '责任承担', re: /承担|支付|退还|赔偿|解除/ },
    { label: '违约金或数额', re: /违约金|赔偿金|[0-9０-９]+\s*(?:%|％|‰|元)/ },
    { label: '按日计罚', re: /每逾期|每日|按日/ },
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
