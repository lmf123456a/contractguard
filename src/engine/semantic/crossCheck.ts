import type { Clause, Rule, RuleTarget } from '../../types/contract';
import type { DraftFinding } from '../evaluators/payment';
import { buildSections, locateSections, type Section } from '../sections';

/**
 * 跨条款语义关联层（本地确定性分析，不调用任何模型）：
 * 单条规则只能看一段，很多风险来自**两段之间**的关系——救济缺失、口径冲突、引用悬空。
 * 这里做的都是可复核的关联判断，输出统一标 `source: 'semantic'`，
 * 并在结论里写明「需人工确认」，不把推断当事实。
 */

interface Sentence {
  text: string;
  start: number;
  section: Section;
}

function sentenceList(sections: Section[]): Sentence[] {
  const out: Sentence[] = [];
  for (const section of sections) {
    let cursor = 0;
    for (const raw of section.text.split(/(?<=[。；;\r\n])/)) {
      const text = raw.trim();
      // 偏移要落在修剪后的正文上，否则 quote 回查会差掉开头的空白
      if (text) out.push({ text, start: section.start + cursor + (raw.length - raw.trimStart().length), section });
      cursor += raw.length;
    }
  }
  return out;
}

function sliceOf(sentence: Sentence, index: number, length: number) {
  const start = sentence.start + index;
  return { quote: sentence.text.slice(index, index + length), start, end: start + length, clauseId: sentence.section.id };
}

function firstSentenceMatch(sentences: Sentence[], re: RegExp): { sentence: Sentence; match: RegExpExecArray } | null {
  for (const sentence of sentences) {
    const match = re.exec(sentence.text);
    if (match) return { sentence, match };
  }
  return null;
}

/** 争议解决方式：只认「选择了仲裁／选择了法院」的表述，费用分担条款不计入。 */
const ARB_RE = /仲裁委员会|(?:申请|提起|交由|提交)仲裁/;
const COURT_RE = /(?:向|由)[^。；;\r\n]{0,20}?(?:人民法院|法院)[^。；;\r\n]{0,12}?(?:起诉|诉讼|管辖|裁判)|提起诉讼|依法起诉|诉讼管辖|法院管辖/;
const FEE_ONLY_RE = /^(?![^。；;\r\n]*(?:约定|应|由双方|各自))[^。；;\r\n]*?(?:诉讼|仲裁)(?:费|费用)/;

const TARGET_LABEL: Record<RuleTarget, string> = {
  payment: '付款与违约救济',
  acceptance: '验收与违约救济',
  delivery: '交付与违约救济',
  breach: '违约救济',
  warranty: '质保与违约救济',
  price_total: '价格口径',
  schedule_dates: '履行时间',
  attachment_manifest: '附件引用',
  change_rights: '变更与解除',
  exemption: '责任免除',
  dispute_resolution: '争议解决方式',
  job_duties_location: '岗位与用工主体',
  contract_term: '合同期限',
  wage_remuneration: '劳动报酬',
  working_hours_leave: '工时与休假',
  social_insurance: '社会保险',
  probation: '试用期',
  penalty: '违约责任',
  non_compete: '竞业限制',
  termination_severance: '解除与补偿',
  labor_protection: '劳动保护',
  deposit_documents: '押金与证件',
};

export function evaluateSemanticCrossCheck(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const sections = buildSections(clauses, rawText);
  const sentences = sentenceList(sections);
  const drafts: DraftFinding[] = [];
  type Located = Partial<Pick<DraftFinding, 'quote' | 'start' | 'end' | 'clauseId'>>;
  const push = (
    located: Located | null,
    extra: Omit<DraftFinding, 'ruleId' | 'source' | 'quote' | 'start' | 'end' | 'clauseId'>,
  ) => drafts.push({ ruleId: rule.id, source: 'semantic', ...(located ?? {}), ...extra });

  if (rule.target === 'dispute_resolution') {
    // 只认真正的管辖约定：诉讼费、仲裁费分担条款里出现「诉讼／仲裁」不算选择了争议方式。
    const arbSentences = sentences.filter((s) => ARB_RE.test(s.text) && !FEE_ONLY_RE.test(s.text));
    const courtSentences = sentences.filter((s) => COURT_RE.test(s.text) && !FEE_ONLY_RE.test(s.text));
    const shared = arbSentences.find((a) => courtSentences.includes(a));
    if (shared) {
      const m = ARB_RE.exec(shared.text)!;
      push(sliceOf(shared, m.index, m[0].length), {
        decision: 'hit',
        severity: 'high',
        riskCategory: 'legal_suspect',
        reason: `同一条款内「或裁或审」：「${shared.text.slice(0, 60)}${shared.text.length > 60 ? '…' : ''}」既可仲裁又可诉讼。此类约定属争议方式约定不明，仲裁协议可能被认定无效，届时只能诉讼。`,
        suggestion: '建议二选一：选择仲裁写明仲裁委员会全称（名称不准确同样可能导致约定无效），选择诉讼写明有管辖权的法院。',
        basisRefs: ['《仲裁法》第16条、第18条', '《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条'],
      });
    } else if (arbSentences.length > 0 && courtSentences.length > 0) {
      const arb = arbSentences[0];
      const court = courtSentences[0];
      push(sliceOf(court, COURT_RE.exec(court.text)!.index, COURT_RE.exec(court.text)![0].length), {
        decision: 'hit',
        severity: 'high',
        riskCategory: 'legal_suspect',
        reason: `跨条款冲突：${arb.section.id} 约定仲裁（「${arb.text.slice(0, 40)}…」），${court.section.id} 又出现诉讼／法院管辖表述，两处救济途径并存会让管辖约定不明。`,
        suggestion: '建议全文只保留一种争议解决方式；选择仲裁时写明仲裁委员会全称，选择诉讼时写明有管辖权的法院。',
        basisRefs: ['《仲裁法》第5条、第16条、第18条'],
      });
    } else if (arbSentences.length === 0 && courtSentences.length === 0) {
      push(null, {
        decision: 'needs_review',
        severity: 'medium',
        riskCategory: 'missing_info',
        reason: '全文未识别到争议解决方式（仲裁或诉讼）的约定，发生纠纷时需按法定管辖处理，但缺少预先约定会增加程序成本。',
        suggestion: '建议补充争议解决条款，明确方式、机构或法院，以及与协商、调解的先后顺序。',
      });
    } else {
      const found = arbSentences[0] ? { sentence: arbSentences[0], match: ARB_RE.exec(arbSentences[0].text)! } : { sentence: courtSentences[0], match: COURT_RE.exec(courtSentences[0].text)! };
      push(sliceOf(found.sentence, found.match.index, found.match[0].length), {
        decision: 'pass',
        riskCategory: 'suggestion',
        reason: '争议解决方式在全文中只出现一种路径（仲裁或诉讼），未见「或裁或审」并存或跨条款冲突。',
        suggestion: '仍需核对仲裁机构全称或受诉法院是否真实、准确、可执行（机构名称写错同样可能导致约定无效）。',
      });
    }
  }

  if (rule.target === 'payment' || rule.target === 'breach') {
    const hasDuty = firstSentenceMatch(sentences, /应当|须|必须|负责|承诺|保证/);
    const hasRemedy = firstSentenceMatch(sentences, /违约金|赔偿责任|逾期责任|解除合同|赔偿损失/);
    if (hasDuty && !hasRemedy) {
      push(sliceOf(hasDuty.sentence, hasDuty.match.index, hasDuty.match[0].length), {
        decision: 'hit',
        severity: rule.severity,
        riskCategory: 'missing_info',
        reason: `合同为双方设定了义务（示例：「${hasDuty.sentence.text.slice(0, 40)}…」），但全文未见违约金、赔偿或解除等救济手段，义务被违反时缺少可主张的依据。`,
        suggestion: '建议补充逐项义务的违约后果（比率、上限、催告后解除权），否则只能按实际损失举证索赔。',
      });
    } else if (hasDuty && hasRemedy) {
      push(sliceOf(hasRemedy.sentence, hasRemedy.match.index, hasRemedy.match[0].length), {
        decision: 'pass',
        riskCategory: 'suggestion',
        reason: '文中同时存在义务性表述与违约救济表述，二者可形成对应关系；各项义务是否都有对应救济需逐条核对。',
        suggestion: '建议用表格把「义务—违约后果」一一对应，避免出现无救济的义务。',
      });
    }
  }

  if (rule.target === 'price_total') {
    const incl = firstSentenceMatch(sentences, /含税|价税合计/);
    const excl = firstSentenceMatch(sentences, /不含税|未税|净价/);
    if (incl && excl && incl.sentence.section.id !== excl.sentence.section.id) {
      push(sliceOf(excl.sentence, excl.match.index, excl.match[0].length), {
        decision: 'needs_review',
        severity: 'medium',
        riskCategory: 'consistency_error',
        reason: `跨条款口径不一致：${incl.sentence.section.id} 使用含税口径（「${incl.sentence.text.slice(0, 36)}…」），${excl.sentence.section.id} 使用不含税口径，同一合同的总价、发票与付款金额可能按不同基数计算。`,
        suggestion: '建议在价格表抬头写明各项金额的口径（含税／不含税、税率），并统一总价、发票金额与付款金额的基数。',
      });
    }
  }

  if (rule.target === 'attachment_manifest') {
    // 「附件《质保卡》约定：…」是最常见的附件引用写法：正文把质保、验收等实质内容交给一份具名附件，
    // 却没有任何地方列出附件清单。只认「详见附件」会让这类引用彻底看不见，附件与正文冲突时无从核对。
    const REF_RE = /详见附件|见附件|详见[^。；;\r\n]{0,8}(?:技术协议|规格书|清单|附表)|以附件[^。；;\r\n]{0,10}为准|附件《[^》]{1,24}》|(?:按|依据)附件[^。；;\r\n]{0,12}(?:执行|约定)/;
    const refs = sentences.filter((s) => REF_RE.test(s.text));
    const listSection = locateSections(sections, /附件清单|附件目录|附件列表|附：/, /附件/).map((s) => s.section);
    if (refs.length > 0 && listSection.length === 0) {
      const first = refs[0];
      const index = first.text.search(/详见附件|见附件|详见|以附件|附件/);
      push(sliceOf(first, Math.max(index, 0), 6), {
        decision: 'needs_review',
        severity: 'medium',
        riskCategory: 'missing_info',
        reason: `正文有 ${refs.length} 处把内容指向附件（如「${first.text.slice(0, 40)}…」），但未识别到附件清单段落。附件未随合同签署时，其内容能否约束双方存在争议。`,
        suggestion: '请补齐附件清单（名称、版本或日期）并要求双方签章确认；核心指标（验收标准、价格表）建议直接写入正文。',
      });
    }
  }

  if (rule.target === 'termination_severance') {
    const noPay = firstSentenceMatch(sentences, /(?:不予|不支付|无需支付|不用支付|免除)[^。；;\r\n]{0,12}(?:经济)?补偿/);
    const severance = firstSentenceMatch(sentences, /经济补偿|赔偿金|补偿标准|N\+1/);
    if (noPay && severance && noPay.sentence.section.id !== severance.sentence.section.id) {
      push(sliceOf(noPay.sentence, noPay.match.index, noPay.match[0].length), {
        decision: 'hit',
        severity: rule.severity,
        riskCategory: 'consistency_error',
        reason: `跨条款冲突：${noPay.sentence.section.id} 写明不支付经济补偿（「${noPay.sentence.text.slice(0, 40)}…」），${severance.sentence.section.id} 又出现补偿／赔偿金表述，两处对同一解除后果给出不同安排。`,
        suggestion: '建议统一解除后果的写法：按法定情形列明是否支付经济补偿及其标准。',
        basisRefs: ['《劳动合同法》第46条、第47条'],
      });
    } else if (noPay && !severance) {
      push(sliceOf(noPay.sentence, noPay.match.index, noPay.match[0].length), {
        decision: 'hit',
        severity: 'high',
        riskCategory: 'legal_suspect',
        reason: `合同约定解除后不支付经济补偿（「${noPay.sentence.text.slice(0, 40)}…」），与用人单位在法定情形下应支付经济补偿的义务不符。涉嫌排除劳动者主要权利，需核对现行有效文本。`,
        suggestion: '建议删除概括性的「不支付补偿」表述，改为援引法定解除与补偿情形；已约定的补偿标准不得低于法定计算方式。',
        basisRefs: ['《劳动合同法》第46条、第47条、第48条'],
      });
    } else if (severance) {
      push(sliceOf(severance.sentence, severance.match.index, severance.match[0].length), {
        decision: 'pass',
        riskCategory: 'suggestion',
        reason: '文中出现经济补偿或赔偿金表述，且未发现「一律不支付补偿」这类概括排除；补偿标准是否不低于法定计算方式仍需人工核对。',
        suggestion: '建议把补偿标准写成可计算的形式（按工作年限与月工资基数），并明确适用情形。',
        basisRefs: ['《劳动合同法》第47条'],
      });
    }
  }

  if (rule.target === 'contract_term') {
    const openItems = sentences
      .map((s) => ({ s, m: /另行(?:协商|约定|确定|安排|补充)|最终解释权|按[^。；;\r\n]{0,10}(?:有关规定|相关制度|公司制度)执行/.exec(s.text) }))
      .filter((x) => x.m !== null)
      .slice(0, 3);
    if (openItems.length > 0) {
      const first = openItems[0];
      push(sliceOf(first.s, first.m!.index, first.m![0].length), {
        decision: openItems.length >= 3 ? 'hit' : 'needs_review',
        severity: openItems.length >= 3 ? 'medium' : 'low',
        riskCategory: 'missing_info',
        reason: `文中出现 ${openItems.length} 处未落地的开放表述（如「${first.m![0]}」，见 ${first.s.section.id}）。这类约定把关键内容留待事后协商，实际发生时容易各执一词。`,
        suggestion: '建议把开放表述改写为可执行内容：写明标准、期限、决策方与协商不成时的处理方式。',
      });
    }

    const partyNames = new Set<string>();
    for (const m of rawText.matchAll(/甲方|乙方|需方|供方|买方|卖方|用人单位|劳动者|公司/g)) partyNames.add(m[0]);
    const usesAb = [...partyNames].some((n) => /甲方|乙方/.test(n));
    const usesRole = [...partyNames].some((n) => /需方|供方|买方|卖方/.test(n));
    if (usesAb && usesRole) {
      const hit = firstSentenceMatch(sentences, /需方|供方|买方|卖方/);
      if (hit) {
        push(sliceOf(hit.sentence, hit.match.index, hit.match[0].length), {
          decision: 'needs_review',
          severity: 'low',
          riskCategory: 'consistency_error',
          reason: `主体称呼在文中混用（同时出现「${[...partyNames].slice(0, 4).join('、')}」等写法），跨条款引用同一方时可能被解释为不同主体。`,
          suggestion: '建议统一为「甲方／乙方」并在首次出现处标注对应角色（如 甲方（需方）），避免指代歧义。',
        });
      }
    }

    const signing = locateSections(sections, /签署|签章|签字|盖章|落款/, /签字|盖章|签订日期/);
    if (signing.length === 0) {
      push(null, {
        decision: 'needs_review',
        severity: 'medium',
        riskCategory: 'missing_info',
        reason: '未识别到签署或盖章栏，合同的成立与生效时点、签署日期无从核对（也可能排版未落入条款识别范围）。',
        suggestion: '请人工确认落款处是否有双方签字盖章、签署日期与份数约定；生效条件建议与签署日期挂钩写明。',
      });
    }
  }

  if (drafts.length === 0) {
    push(null, {
      decision: 'needs_review',
      severity: 'low',
      riskCategory: 'suggestion',
      reason: `本次跨条款关联检查覆盖「${TARGET_LABEL[rule.target]}」主题，未发现可确定的跨条款冲突，但这不等于不存在风险：语义层面的判断能力有限，关键条款仍需人工通读。`,
      suggestion: '建议重点复核与本主题相邻条款之间是否互相引用、口径是否一致。',
    });
  }
  return drafts;
}
