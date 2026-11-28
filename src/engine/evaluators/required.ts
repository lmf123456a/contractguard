import type { Clause, Rule, RuleTarget, Severity } from '../../types/contract';
import type { DraftFinding } from './payment';
import { buildSections, locateSections, type Section } from '../sections';
import { riskPatternsFor } from '../patterns/riskPatterns';

/**
 * 主题类检查：先按「段」定位主题（父标题 + 其子条款），再在段内做三层判断——
 * ① 是否存在相关表述；② 是否给出可核对的具体安排；③ 该安排本身是否含失衡／排除法定权利的模式。
 * 旧版只做到 ①②，且用 `clauses.find` 取第一个提到主题的条款，于是出现
 * 「付款条款里有『验收合格后』→ 验收检查通过」这类把存在性当结论的漏检。
 */
interface Hint {
  title: RegExp;
  body: RegExp;
}

const TARGET_HINTS: Record<RuleTarget, Hint> = {
  payment: { title: /付款|支付|结算|价款|预付/, body: /付款|支付|结算|价款/ },
  acceptance: { title: /验收|检验/, body: /验收|检验合格|到货确认/ },
  delivery: { title: /交付|交货|供货|发货/, body: /交付|交货|供货期限|发货/ },
  breach: { title: /违约|赔偿责任|法律责任/, body: /违约|赔偿责任|逾期责任/ },
  warranty: { title: /质保|质量保证|保修|三包/, body: /质保|质量保证|保修|三包/ },
  price_total: { title: /金额|价款|价格|总价|合计|价税/, body: /金额|价款|价格|总价|合计|价税/ },
  schedule_dates: { title: /期限|时间|进度|计划|工期/, body: /[0-9０-９]{4}\s*年|交付|验收|付款/ },
  attachment_manifest: { title: /附件|附录|附表/, body: /附件|附录|附表/ },
  change_rights: { title: /变更|调整|修改/, body: /变更|调整|修改/ },
  exemption: { title: /免责|责任限制|不可抗力/, body: /不承担|免责|不可抗力|概不负责/ },
  dispute_resolution: { title: /争议|仲裁|诉讼|管辖/, body: /争议|仲裁|诉讼|管辖/ },
  job_duties_location: { title: /岗位|工作内容|职务|工种|工作地点/, body: /岗位|工作内容|职务|工种|工作地点/ },
  contract_term: {
    title: /(?:合同|劳动|聘用)期限|期限/,
    body: /(?:合同|协议|聘用|劳动)期限|固定期限|无固定期限|以完成一定工作任务|有效期|起止/,
  },
  wage_remuneration: { title: /工资|劳动报酬|薪酬|薪资|月薪/, body: /工资|劳动报酬|薪酬|薪资|月薪|薪金/ },
  working_hours_leave: { title: /工作时间|工时|休息|休假|加班/, body: /工作时间|工时|休息休假|休假|加班/ },
  social_insurance: { title: /社会保险|社保|五险|公积金|工伤/, body: /社会保险|社保|五险|公积金|医保|工伤/ },
  probation: { title: /试用期/, body: /试用期/ },
  penalty: { title: /违约|赔偿|责任|解除/, body: /违约|赔偿责任|违约金/ },
  non_compete: { title: /竞业|保密|同业/, body: /竞业限制|同业竞争|保密义务/ },
  termination_severance: { title: /解除|终止|离职|辞退|经济补偿/, body: /解除|终止|经济补偿|离职/ },
  labor_protection: { title: /劳动保护|安全生产|职业危害|工伤|防护/, body: /劳动保护|安全生产|职业危害|职业病|防护/ },
  deposit_documents: { title: /押金|保证金|证件|培训费|服装费/, body: /押金|保证金|扣押|居民身份证|证件/ },
};

const TARGET_LABEL: Record<RuleTarget, string> = {
  payment: '付款结算',
  acceptance: '验收',
  delivery: '交付',
  breach: '违约责任',
  warranty: '质量保修',
  price_total: '金额与价款',
  schedule_dates: '履行时间',
  attachment_manifest: '附件清单',
  change_rights: '合同变更权',
  exemption: '责任免除',
  dispute_resolution: '争议解决',
  job_duties_location: '岗位与工作内容',
  contract_term: '合同期限',
  wage_remuneration: '劳动报酬',
  working_hours_leave: '工时与休息休假',
  social_insurance: '社会保险',
  probation: '试用期',
  penalty: '违约责任',
  non_compete: '竞业限制',
  termination_severance: '解除与经济补偿',
  labor_protection: '劳动保护与工伤',
  deposit_documents: '押金与证件',
};

interface Cue {
  label: string;
  re: RegExp;
}

/**
 * 实质线索：判定「该主题确实给出了可核对安排」的唯一依据。
 * 线索集刻意保持小而可枚举，对不上的一律 `needs_review`，
 * 避免出现「正文只写了『双方另行协商验收』也算合格」这类虚假通过。
 * 劳动场景的线索避开各自的主题关键词本身，否则只有一行标题的条款会因标题重复命中而虚假通过。
 */
const SUBSTANCE_CUES: Record<RuleTarget, ReadonlyArray<Cue>> = {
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
  price_total: [
    { label: '金额写法', re: /[0-9０-９][,.0-9０-９]*\s*(?:元|万元)/ },
    { label: '汇总口径', re: /合计|总计|总价|价税合计/ },
    { label: '大小写并列', re: /[零〇一二两叁肆伍陆柒捌玖拾佰仟萬亿]{3,}\s*(?:元|圆)/ },
  ],
  schedule_dates: [
    { label: '年月日', re: /[0-9０-９]{4}\s*年\s*[0-9０-９]{1,2}\s*月/ },
    { label: '相对期限', re: /[0-9０-９]+\s*个?\s*(?:工作日|自然日|[日天])/ },
    { label: '节点顺序', re: /之前|之后|以内|之日起|至\s*[0-9０-９]/ },
  ],
  attachment_manifest: [
    { label: '附件编号', re: /附件\s*[一二三四五六七八九十0-9０-９]{1,3}/ },
    { label: '附件名称', re: /附件[^。；;\r\n]{0,4}[:：\s]\S{2,}/ },
    { label: '版本或日期', re: /[0-9０-９]{4}\s*年|版本|V[0-9]/i },
  ],
  change_rights: [
    { label: '协商一致', re: /协商|双方一致|书面同意/ },
    { label: '变更程序', re: /补充协议|书面通知|签证|确认单/ },
    { label: '费用分担', re: /费用|工期|价款(?:调整|增减)|由[^。；;\r\n]{0,8}承担/ },
  ],
  exemption: [
    { label: '范围限定', re: /仅限|仅适用于|限于不可抗力/ },
    { label: '通知义务', re: /通知|证明|减损|材料/ },
    { label: '后果处理', re: /顺延|解除|分担|部分免责/ },
  ],
  dispute_resolution: [
    { label: '争议方式表述', re: /仲裁|诉讼|人民法院/ },
    { label: '机构明确', re: /仲裁委员会|人民法院|管辖/ },
    { label: '顺序与期限', re: /协商|调解|[0-9０-９]+\s*(?:日|天|个月)内/ },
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
  non_compete: [
    { label: '适用范围', re: /同类|竞争|同行|业务/ },
    { label: '地域范围', re: /地域|区域|省市|全国/ },
    { label: '期限', re: /[0-9０-９一二两三四五六七八九十]+\s*(?:个月|年)/ },
  ],
  termination_severance: [
    { label: '解除情形', re: /可以解除|有权解除|予以解除|不得解除/ },
    { label: '提前通知', re: /提前\s*[0-9０-９]+\s*日|书面通知/ },
    { label: '补偿或赔偿', re: /经济补偿|赔偿金|N\+1|补偿标准/ },
  ],
  labor_protection: [
    { label: '保护条件', re: /防护用品|劳动条件|安全培训|体检/ },
    { label: '危害告知', re: /职业危害|告知|警示|有毒|粉尘|噪声/ },
    { label: '工伤处理', re: /工伤认定|救治|申报|工伤保险/ },
  ],
  deposit_documents: [
    { label: '财物项目', re: /押金|保证金|培训费|服装费|工服|风险金/ },
    { label: '证件处理', re: /身份证|毕业证|资格证|学历|证书/ },
    { label: '退还约定', re: /退还|返还|离职时|无息/ },
  ],
};

/** 否定表述里的线索不是安排：「本合同不涉及质保期 12 个月」必须落回人工复核。 */
const NEGATION =
  /不涉及|不包括|不包含|不适用|无需|未约定|未作约定|没有约定|另行?(?:协商|约定|确定|安排|通知)|不(?:得|应|将|向)?[^。；;\r\n]{0,6}(?:收取|扣押|留存|暂扣)/;

/**
 * 位置化否定判断：只有出现在线索**之前**的否定词才说明该安排没有成立。
 * 句尾的「费用由双方另行协商」不影响前面已经写明的「单方面变更」这类安排，
 * 否则最该报的失衡条款反而会被自己的兜底措辞消音。
 * 否定词落在线索文本内部时同样不算否定——「验收时间另行协商」本身就是失权安排，
 * 不能因为模式自身含有「另行」而把它消音。
 */
function negatesBefore(sentence: string, localStart: number): string {
  for (const m of sentence.matchAll(new RegExp(NEGATION.source, 'g'))) {
    if ((m.index ?? 0) + m[0].length <= localStart + 2) return m[0];
  }
  return '';
}

const SENTENCE_EDGE = /[。；;\r\n]/;

/** 取包含线索命中文本的整句，并给出句首在段内的偏移，供位置化否定判断使用。 */
function cueSpan(text: string, index: number, length: number): { sentence: string; from: number } {
  let from = index;
  while (from > 0 && !SENTENCE_EDGE.test(text[from - 1])) from--;
  let to = index + length;
  while (to < text.length && !SENTENCE_EDGE.test(text[to])) to++;
  return { sentence: text.slice(from, to), from };
}

interface Located {
  section: Section;
  start: number;
  end: number;
  quote: string;
}

function at(section: Section, start: number, end: number, quote: string): Located {
  return { section, start, end, quote };
}

/** 段首锚点：段落没有可定位的命中时，引用该段开头（仍是原文切片）。 */
function headingAnchor(section: Section): Located {
  return at(section, section.start, section.start + section.heading.length, section.heading);
}

function draftOf(rule: Rule, located: Located, extra: Omit<DraftFinding, 'ruleId' | 'clauseId' | 'quote' | 'start' | 'end'>): DraftFinding {
  return {
    ruleId: rule.id,
    clauseId: located.section.id,
    quote: located.quote,
    start: located.start,
    end: located.end,
    source: 'rule',
    ...extra,
  };
}

/** 完全没有主题线索：不能断定缺失，也不能断定合格。 */
function notLocatedDraft(rule: Rule): DraftFinding {
  return {
    ruleId: rule.id,
    decision: 'needs_review',
    severity: rule.severity,
    riskCategory: 'missing_info',
    source: 'rule',
    reason: `未在文中可靠定位到「${TARGET_LABEL[rule.target]}」相关表述，可能缺失，也可能因条款写法不同未被识别。`,
    suggestion: '请人工核查该主题是否已在合同其他部分约定，勿据此直接认定条款缺失。',
  };
}

/** 命中线索但整句是否定或另行约定的表述。 */
function negatedDraft(rule: Rule, located: Located, sentence: string, negated: string): DraftFinding {
  return draftOf(rule, located, {
    decision: 'needs_review',
    severity: rule.severity,
    riskCategory: 'missing_info',
    reason: `「${TARGET_LABEL[rule.target]}」的线索出现在否定或另行约定表述中（${negated}：${sentence}），未按已约定处理。`,
    suggestion: '请人工确认该主题是否实际约定；否定句与「另行约定」不能作为形式核对通过的证据。',
  });
}

/** 只出现主题措辞、没有任何可核对线索。 */
function keywordOnlyDraft(rule: Rule, located: Located): DraftFinding {
  const label = TARGET_LABEL[rule.target];
  return draftOf(rule, located, {
    decision: 'needs_review',
    severity: rule.severity,
    riskCategory: 'missing_info',
    reason: `文中只出现「${label}」字样，未见${SUBSTANCE_CUES[rule.target].map((c) => c.label).join('／')}等可核对线索，不能据此认定该主题已实际约定。`,
    suggestion: `请人工确认「${label}」的具体安排；出现相关措辞不等于该项已约定完整。`,
  });
}

function patternDrafts(rule: Rule, located: Located, seen: Set<string>): DraftFinding[] {
  const out: DraftFinding[] = [];
  for (const pattern of riskPatternsFor(rule.target)) {
    if (pattern.unless && pattern.unless.test(located.section.text)) continue;
    const re = new RegExp(pattern.re.source, pattern.re.flags.includes('g') ? pattern.re.flags : pattern.re.flags + 'g');
    for (const m of [...located.section.text.matchAll(re)]) {
      const index = m.index ?? 0;
      // 标题里的主题词不是安排：「第七条 押金与证件」下写着「不收取押金」时，
      // 从标题取到的命中会绕过整句否定判断，形成误报。
      if (index < located.section.heading.length) continue;
      const { sentence, from } = cueSpan(located.section.text, index, m[0].length);
      if (negatesBefore(sentence, index - from)) continue;
      const start = located.section.start + index;
      const key = `${pattern.label}-${start}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(
        draftOf(rule, at(located.section, start, start + m[0].length, m[0]), {
          decision: pattern.decision,
          severity: pattern.severity as Severity,
          riskCategory: pattern.category,
          reason: `${pattern.label}：${sentence.trim()} —— ${pattern.reason}`,
          suggestion: pattern.suggestion,
          basisRefs: pattern.statuteRefs,
        }),
      );
      break; // 同一模式在同段只报一次，避免重复计数
    }
  }
  return out;
}

export function evaluateRequiredClause(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const hint = TARGET_HINTS[rule.target];
  const sections = buildSections(clauses, rawText);
  const locatedList = locateSections(sections, hint.title, hint.body);
  if (locatedList.length === 0) return [notLocatedDraft(rule)];

  const seen = new Set<string>();
  const drafts: DraftFinding[] = [];
  const cueHits: { located: Located; label: string }[] = [];
  let negatedCount = 0;
  let patternHits = 0;

  for (const { section } of locatedList) {
    const located = headingAnchor(section);
    const hits = patternDrafts(rule, located, seen);
    patternHits += hits.length;
    drafts.push(...hits);

    let negatedReported = false;
    for (const cue of SUBSTANCE_CUES[rule.target]) {
      const match = cue.re.exec(section.text);
      if (!match) continue;
      const { sentence, from } = cueSpan(section.text, match.index, match[0].length);
      const local = match.index - from;
      const negated = negatesBefore(sentence, local);
      const index = section.start + match.index;
      const hit = at(section, index, index + match[0].length, match[0]);
      if (negated) {
        negatedCount += 1;
        if (negatedReported) continue;
        negatedReported = true;
        drafts.push(negatedDraft(rule, hit, sentence, negated));
        continue;
      }
      cueHits.push({ located: hit, label: cue.label });
    }
  }

  // 否定线索、实质模式命中都已有专门结论，不再叠加「只出现字样」的泛化提示，避免同一问题重复计数。
  if (cueHits.length === 0 && negatedCount === 0 && patternHits === 0) {
    drafts.push(keywordOnlyDraft(rule, headingAnchor(locatedList[0].section)));
    return drafts;
  }
  if (cueHits.length === 0) return drafts;

  const first = cueHits[0];
  drafts.push(
    draftOf(rule, first.located, {
      decision: 'pass',
      riskCategory: 'suggestion',
      reason: `「${TARGET_LABEL[rule.target]}」在文中给出了${cueHits.map((h) => h.label).join('、')}等具体安排，形式核对通过。`,
      suggestion:
        drafts.length > 0
          ? '本项仅说明该主题已有约定；同段列出的实质风险仍需逐条处理，二者不相互抵销。'
          : '本项只核对是否存在可核对的安排，不评价其内容是否公平或合规，实质条款仍需人工复核。',
    }),
  );
  return drafts;
}
