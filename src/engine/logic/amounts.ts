import type { Rule } from '../../types/contract';
import type { DraftFinding } from '../evaluators/payment';
import type { Section } from '../sections';
import { extractCnMoney, extractLineItems, extractMoney, extractRatioNodes, extractTotals, moneyEqual, sentenceAt, sentenceSpan, type Money } from '../numbers';

/**
 * 确定性逻辑校验层：完全由程序计算，不依赖关键词存在与否，也不调用任何模型。
 * 口径不明时输出「疑似」结论并交人工核对，绝不把无法计算的项目当成通过。
 */

interface Ctx {
  rule: Rule;
  rawText: string;
}

function located(ctx: Ctx, quote: { start: number; end: number; quote: string }, section: Section) {
  return {
    ruleId: ctx.rule.id,
    clauseId: section.id,
    quote: quote.quote,
    start: quote.start,
    end: quote.end,
  };
}

/** 同一处已给出更具体结论时不再补一条泛化提示，避免同一风险重复计数。 */
function fmt(n: number): string {
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

const TAX_RATE_RE = /(?:增值税|税率|税点)[^\d%％]{0,6}([0-9]{1,3}(?:\.[0-9]+)?)\s*[%％]/;
const TAX_AMOUNT_RE = /(?:增值税税额|税额|税金|增值税款)[^\d]{0,8}([0-9][0-9,，]*(?:\.[0-9]+)?)\s*(万元|元)/;
const PRICE_EXCL_RE = /(?:不含税(?:价款|金额|合计)?|价款合计|未税价[款额]?)[^\d]{0,10}([0-9][0-9,，]*(?:\.[0-9]+)?)\s*(万元|元)/;

export function evaluateAmountConsistency(ctx: Ctx, sections: Section[]): DraftFinding[] {
  const { rule, rawText } = ctx;
  const drafts: DraftFinding[] = [];
  const seen = new Set<string>();
  const push = (draft: DraftFinding) => {
    const key = `${draft.start}-${draft.ruleId}-${draft.reason.slice(0, 12)}`;
    if (seen.has(key)) return;
    seen.add(key);
    drafts.push(draft);
  };

  const moneySections = sections.filter((s) => /金额|价款|总价|合计|单价|付款|价税|人民币/.test(s.text));
  const scope = moneySections.length > 0 ? moneySections : sections;

  for (const section of scope) {
    // ① 数量 × 单价 = 行金额
    for (const line of extractLineItems(rawText, section.start, section.end)) {
      const expected = line.qty * line.price.value;
      if (line.amount && !moneyEqual(line.amount.value, expected)) {
        push({
          ...located(ctx, { start: line.amount.start, end: line.amount.end, quote: line.amount.quote }, section),
          ruleId: rule.id,
          decision: 'hit',
          severity: 'high',
          source: 'logic',
          riskCategory: 'consistency_error',
          reason: `算术不一致：${line.qty} ${line.unit} × 单价 ${fmt(line.price.value)} 元 = ${fmt(expected)} 元，但文中该行金额写为 ${fmt(line.amount.value)} 元，差 ${fmt(Math.abs(expected - line.amount.value))} 元。`,
          suggestion: '请核对数量、单价与行金额三者，修正错误的一方后再签署；若单价为含税价而金额为不含税价，需在条款里写明口径。',
        });
      }
      if (!line.amount && line.price.value * line.qty >= 1e4) {
        push({
          ...located(ctx, { start: line.start, end: line.end, quote: line.quote }, section),
          ruleId: rule.id,
          decision: 'needs_review',
          severity: 'medium',
          source: 'logic',
          riskCategory: 'missing_info',
          reason: `该行给出数量 ${line.qty} ${line.unit} 与单价 ${fmt(line.price.value)} 元，但未列示该行金额（应为 ${fmt(line.qty * line.price.value)} 元），无法核对分项与合计。`,
          suggestion: '建议补列每行金额或在价格表中体现，便于核对分项合计与合同总价是否一致。',
        });
      }
    }
  }

  // ② 分项金额合计 = 汇总金额
  const lines = scope.flatMap((s) => extractLineItems(rawText, s.start, s.end).filter((l) => l.amount));
  const totals = scope.flatMap((s) => extractTotals(rawText, s.start, s.end));
  if (lines.length >= 2 && totals.length > 0) {
    const sum = lines.reduce((acc, l) => acc + (l.amount as Money).value, 0);
    for (const total of totals) {
      if (!moneyEqual(total.value, sum)) {
        push({
          ...located(ctx, total, sectionOf(sections, total.start)),
          ruleId: rule.id,
          decision: 'hit',
          severity: 'high',
          source: 'logic',
          riskCategory: 'consistency_error',
          reason: `分项金额合计 ${fmt(sum)} 元与该汇总金额 ${fmt(total.value)} 元不一致，差 ${fmt(Math.abs(sum - total.value))} 元（共 ${lines.length} 个分项）。`,
          suggestion: '请核对是否漏列分项、是否含/不含税口径混用，或是否存在取整差异；无法确定时先修正价格表再签署。',
        });
      }
    }
  }

  // ③ 价款 + 税额 = 价税合计（区分含税与不含税口径）
  for (const section of scope) {
    const excl = PRICE_EXCL_RE.exec(section.text);
    const tax = TAX_AMOUNT_RE.exec(section.text);
    const rate = TAX_RATE_RE.exec(section.text);
    const totalsHere = extractTotals(rawText, section.start, section.end);
    if (!excl || !excl[1]) continue;
    const exclValue = Number(excl[1].replace(/[,，]/g, '')) * (excl[2] === '万元' ? 1e4 : 1);
    const impliedTax = rate && rate[1] ? exclValue * (Number(rate[1]) / 100) : undefined;
    if (tax && tax[1]) {
      const taxValue = Number(tax[1].replace(/[,，]/g, '')) * (tax[2] === '万元' ? 1e4 : 1);
      if (impliedTax !== undefined && !moneyEqual(taxValue, impliedTax)) {
        push({
          ...located(ctx, { start: section.start + (tax.index ?? 0), end: section.start + (tax.index ?? 0) + tax[0].length, quote: tax[0] }, section),
          ruleId: rule.id,
          decision: 'hit',
          severity: 'high',
          source: 'logic',
          riskCategory: 'consistency_error',
          reason: `税额与税率不自洽：不含税价款 ${fmt(exclValue)} 元按 ${rate?.[1]}% 计算应为 ${fmt(impliedTax)} 元，文中写为 ${fmt(taxValue)} 元。`,
          suggestion: '请确认适用税率与价税口径（是否含免税、即征即退等特殊情形），并让发票、价款、税额三者一致。',
        });
      }
      for (const total of totalsHere) {
        // 「不含税价款合计 947,000」本身就是 exclValue，拿它当价税合计会算出一条自相矛盾的假阳性
        if (moneyEqual(total.value, exclValue)) continue;
        const expected = exclValue + taxValue;
        if (!moneyEqual(total.value, expected)) {
          push({
            ...located(ctx, total, section),
            ruleId: rule.id,
            decision: 'hit',
            severity: 'high',
            source: 'logic',
            riskCategory: 'consistency_error',
            reason: `价税不一致：不含税价款 ${fmt(exclValue)} 元 + 税额 ${fmt(taxValue)} 元 = ${fmt(expected)} 元，但文中「${total.quote}」写为 ${fmt(total.value)} 元，差 ${fmt(Math.abs(expected - total.value))} 元。`,
            suggestion: '请修正总价或补明总价口径（是否包含运输费、安装费等另计项目）。',
          });
        }
      }
    } else if (totalsHere.length > 0 && impliedTax === undefined) {
      push({
        ...located(ctx, { start: section.start + (excl.index ?? 0), end: section.start + (excl.index ?? 0) + excl[0].length, quote: excl[0] }, section),
        ruleId: rule.id,
        decision: 'needs_review',
        severity: 'medium',
        source: 'logic',
        riskCategory: 'missing_info',
        reason: `条款写明不含税价款 ${fmt(exclValue)} 元，但同段未列税额或税率，无法核对与合同总价的口径关系。`,
        suggestion: '请在价格条款中同时写明税率与价税合计，避免开票与付款口径争议。',
      });
    }
  }

  // ④ 比例 × 基数 = 金额；以及比例合计是否闭合
  const ratioHosts = sections.filter((s) => /[%％]/.test(s.text) && /付|支付|预付|比例|定金|质保金|尾款|余款/.test(s.text));
  // 文中所有可识别的汇总金额都是候选基数（含税、不含税、分头列示都常见）；
  // 只有当数额与任何一种口径都对不上时才判错，避免把正确的写法误报成风险。
  const baseValues = [...new Set(totals.map((t) => Math.round(t.value)))];
  const primaryBase =
    [...totals].reverse().find((t) => t.taxBasis !== 'excl_tax') ?? (totals.length > 0 ? totals[totals.length - 1] : undefined);
  let ratioSum = 0;
  for (const section of ratioHosts) {
    for (const node of extractRatioNodes(rawText, section.start, section.end)) {
      // 违约金、滞纳金、利率里的百分比不是付款比例，混进来会让比例合计虚高；
      // 试用期工资比例、竞业限制补偿比例同理（劳动条款里的 80%/30% 与付款计划无关）
      if (/违约金|滞纳|赔偿|罚款|利率|试用期|竞业|社保|公积金/.test(sentenceAt(rawText, node.start, node.end))) continue;
      ratioSum += node.ratio;
      if (!node.amount) continue;
      const amount = node.amount;
      if (baseValues.length === 0) {
        push({
          ...located(ctx, amount, section),
          ruleId: rule.id,
          decision: 'needs_review',
          severity: 'medium',
          source: 'logic',
          riskCategory: 'missing_info',
          reason: `出现按比例计算的金额 ${fmt(amount.value)} 元，但文中未识别到可作为基数的汇总金额，无法核对比例。`,
          suggestion: '请在付款条款中写明比例基数（如「合同总价（含税）」），否则比例与金额可能各自解释。',
        });
        continue;
      }
      const matches = baseValues.some((v) => moneyEqual(amount.value, v * node.ratio));
      if (matches || !primaryBase) continue;
      const expected = primaryBase.value * node.ratio;
      push({
        ...located(ctx, amount, section),
        ruleId: rule.id,
        decision: 'hit',
        severity: 'high',
        source: 'logic',
        riskCategory: 'consistency_error',
        reason:
          `付款比例与金额不符：按合同汇总金额 ${fmt(primaryBase.value)} 元计算，${(node.ratio * 100).toFixed(2)}% 应为 ${fmt(expected)} 元，` +
          `但文中写为 ${fmt(amount.value)} 元，差 ${fmt(Math.abs(expected - amount.value))} 元；` +
          `文中可作基数的汇总金额（${baseValues.map((v) => fmt(v)).join('、')} 元）均与该数额不匹配。`,
        suggestion: '请统一比例与金额口径（是否含质保金、按含税还是不含税总价计算），二者只能保留一个为准并写明。',
      });
    }
  }
  if (ratioSum > 0 && (ratioSum > 1.0001 || (ratioSum < 0.9999 && /余款|尾款|付清/.test(rawText)))) {
    const first = ratioHosts[0];
    if (first) {
      const quote = first.text.slice(0, 40);
      push({
        ...located(ctx, { start: first.start, end: first.start + quote.length, quote }, first),
        ruleId: rule.id,
        decision: ratioSum > 1.0001 ? 'hit' : 'needs_review',
        severity: 'medium',
        source: 'logic',
        riskCategory: ratioSum > 1.0001 ? 'consistency_error' : 'missing_info',
        reason:
          ratioSum > 1.0001
            ? `各期付款比例合计 ${(ratioSum * 100).toFixed(2)}%，超过 100%，与合同总价不可能同时成立。`
            : `各期付款比例合计 ${(ratioSum * 100).toFixed(2)}%，与「余款／尾款付清」的表述未闭合，剩余部分的比例与支付条件不明确。`,
        suggestion: '请把付款计划列成表格，逐项标明比例、金额与支付条件，并保证比例合计为 100%。',
      });
    }
  }

  // ⑤ 中文大写与阿拉伯数字金额一致性
  const cnMoney = extractCnMoney(rawText, 0, rawText.length);
  for (const cn of cnMoney) {
    const [sStart, sEnd] = sentenceSpan(rawText, cn.start, cn.end);
    // 同句内的阿拉伯金额才可用于大小写核对（大写串本身不含数字）
    const arabic = extractMoney(rawText, sStart, sEnd).filter((m) => m.start >= cn.end || m.end <= cn.start);
    if (arabic.length === 0) {
      push({
        ...located(ctx, cn, sectionOf(sections, cn.start)),
        ruleId: rule.id,
        decision: 'needs_review',
        severity: 'low',
        source: 'logic',
        riskCategory: 'missing_info',
        reason: `出现中文大写金额「${cn.quote}」（${fmt(cn.value)} 元），同一句内未找到可与之一一核对的阿拉伯数字金额。`,
        suggestion: '建议同时以大写与小写写明金额，二者不一致时通常以大写为准，可减少篡改与解释争议。',
      });
      continue;
    }
    const matchesCn = arabic.some((m) => moneyEqual(m.value, cn.value));
    // 同句里并列出现多个小写数字（价款、税额、总价）时，只要有一个与大写相符，
    // 就说明大小写是成对书写的，其余数字属于别的口径，不能拿来当差异证据。
    if (matchesCn) continue;
    const gapOf = (m: Money) => (m.start >= cn.end ? m.start - cn.end : Math.max(0, cn.start - m.end));
    const nearest = [...arabic].sort((a, b) => gapOf(a) - gapOf(b))[0];
    if (nearest) {
      push({
        ...located(ctx, cn, sectionOf(sections, cn.start)),
        ruleId: rule.id,
        decision: 'hit',
        severity: 'high',
        source: 'logic',
        riskCategory: 'consistency_error',
        reason: `大小写金额不一致：中文大写「${cn.quote}」为 ${fmt(cn.value)} 元，同句就近的阿拉伯数字（${nearest.quote}）为 ${fmt(nearest.value)} 元，差 ${fmt(Math.abs(cn.value - nearest.value))} 元，且同句没有与之相符的小写写法。`,
        suggestion: '请修正为同一金额；合同应明确以大写金额为准，并同时核对分项合计与总价。',
      });
    }
  }

  // ⑥ 数量调整与总价勾稽：数量「由 X 调整为 Y」而总价不变，且无单价/价格调整说明时，
  // 要么单价被隐性改动，要么总价写错——两者都需暴露；说明性写法（单价同步调整等）不报。
  const ADJ_RE = /(?:采购)?(?:数量|台数|套数|件数)[^。；\n]{0,20}?(?:由|从)\s*([0-9][0-9,.]*)\s*[^\d。；\n]{0,6}?(?:调整为|增加至|变更为|改为|增至|减少至|减至|上调至|下调至)\s*([0-9][0-9,.]*)/g;
  const TOTAL_STATIC_RE = /(?:合同总价|总价|总金额|合计金额)[^。；\n]{0,16}?(?:保持不变|不变|维持不变|仍为|维持)/;
  const PRICE_EXPLAIN_RE = /单价(?:同步)?(?:调整|下调|上调|变更)|价格调整|重新核算单价|按比例(?:调整|结算)|折让|优惠|另行结算/;
  for (const m of rawText.matchAll(ADJ_RE)) {
    const from = Number(m[1].replace(/,/g, ''));
    const to = Number(m[2].replace(/,/g, ''));
    if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
    const [sStart, sEnd] = sentenceSpan(rawText, m.index, m.index + m[0].length);
    const sameSentence = rawText.slice(sStart, sEnd);
    const neighborStart = Math.max(0, sStart - 120);
    const neighborEnd = Math.min(rawText.length, sEnd + 120);
    const window = rawText.slice(neighborStart, neighborEnd);
    const inSame = TOTAL_STATIC_RE.test(sameSentence);
    const inWindow = TOTAL_STATIC_RE.test(window);
    if (!inSame && !inWindow) continue;
    const explainScope = inSame ? sameSentence : window;
    if (PRICE_EXPLAIN_RE.test(explainScope)) continue;
    const tm = TOTAL_STATIC_RE.exec(inSame ? sameSentence : window)!;
    const tStart = (inSame ? sStart : neighborStart) + tm.index;
    const dir = to > from ? '增加' : '减少';
    push({
      ...located(ctx, { start: tStart, end: tStart + tm[0].length, quote: tm[0] }, sectionOf(sections, tStart)),
      ruleId: rule.id,
      decision: inSame ? 'hit' : 'needs_review',
      severity: inSame ? 'high' : 'medium',
      source: 'logic',
      riskCategory: 'consistency_error',
      reason: inSame
        ? `数量${dir}但总价未复核：「${m[0]}」把数量由 ${fmt(from)} 调整为 ${fmt(to)}（变化 ${(((to - from) / from) * 100).toFixed(1)}%），同句却写「${tm[0]}」，且无单价或价格调整说明。若单价不变，总价应随数量同比例变化。`
        : `数量调整与总价表述需人工核对：「${m[0]}」调整了数量（${fmt(from)} → ${fmt(to)}），邻近表述中总价「${tm[0]}」；未写明单价是否随之调整，两者不可能同时按原价成立。`,
      suggestion: '请核对数量、单价、总价三者：数量变更后要么按新数量重算总价，要么写明单价调整方式与依据；口头约定「另行协商」不应替代书面价格条款。',
    });
  }

  return drafts;
}

function sectionOf(sections: Section[], offset: number): Section {
  return sections.find((s) => offset >= s.start && offset < s.end) ?? sections[0];
}

/** 附件引用与清单一致性：引用了但清单没有，或清单列了但正文未引用；另核对正文与具名附件之间的质保期限口径。 */
export function evaluateAttachmentManifest(ctx: Ctx, sections: Section[]): DraftFinding[] {
  const { rule, rawText } = ctx;
  const out: DraftFinding[] = [];
  const push = (d: DraftFinding) => out.push(d);
  const referenced = new Set<string>();
  for (const m of rawText.matchAll(/附件\s*([一二三四五六七八九十0-9０-９]{1,3})/g)) {
    if (m[1]) referenced.add(m[1]);
  }
  // 「附件《质保卡》约定：…」把质保、验收等实质内容交给了一份具名附件。只数「附件一／附件 1」
  // 会把它报成「未识别到任何附件引用」，正文与附件之间的口径冲突就无从核对。
  for (const m of rawText.matchAll(/附件《([^》\n]{1,24})》/g)) {
    if (m[1]) referenced.add(`《${m[1]}》`);
  }
  const listSection = sections.find((s) => /附件清单|附件目录|附：|附件列表/.test(s.text));
  const listed = new Set<string>();
  if (listSection) {
    for (const m of listSection.text.matchAll(/附件\s*([一二三四五六七八九十0-9０-９]{1,3})/g)) {
      if (m[1]) listed.add(m[1]);
    }
    for (const m of listSection.text.matchAll(/附件《([^》\n]{1,24})》/g)) {
      if (m[1]) listed.add(`《${m[1]}》`);
    }
  }

  if (referenced.size === 0) {
    push({
      ruleId: rule.id,
      decision: 'needs_review',
      severity: 'low',
      source: 'logic',
      riskCategory: 'missing_info',
      reason: '未识别到任何附件引用，无法核对附件清单与正文引用是否一致（也可能附件写法未被识别）。',
      suggestion: '若合同依赖附件（技术规格、验收细则、付款计划表），请确认附件已随合同签署并注明清单。',
    });
  } else {
    const missing = [...referenced].filter((n) => listSection && !listed.has(n));
    if (!listSection) {
      push({
        ruleId: rule.id,
        decision: 'needs_review',
        severity: 'medium',
        source: 'logic',
        riskCategory: 'missing_info',
        reason: `正文引用了 ${referenced.size} 个附件（${[...referenced].join('、')}），但文中没有可识别的附件清单段落，无法确认附件是否齐全、是否与正文同版本。`,
        suggestion: '请补充附件清单（名称 + 版本/日期），并在正文注明「附件以清单所列版本为准」；未随合同签署的附件不应产生约束力。',
      });
    } else if (missing.length > 0) {
      push({
        ...located(ctx, { start: listSection.start, end: listSection.start + listSection.heading.length, quote: listSection.heading }, listSection),
        ruleId: rule.id,
        decision: 'hit',
        severity: 'medium',
        source: 'logic',
        riskCategory: 'consistency_error',
        reason: `附件清单与正文引用不一致：正文引用「${[...referenced].join('、')}」，清单中未列 ${missing.map((n) => `附件${n}`).join('、')}。`,
        suggestion: '请补齐清单或删去正文中多余的附件引用，避免出现无对应文件的引用条款。',
      });
    } else {
      push({
        ...located(ctx, { start: listSection.start, end: listSection.start + listSection.heading.length, quote: listSection.heading }, listSection),
        ruleId: rule.id,
        decision: 'pass',
        source: 'logic',
        riskCategory: 'suggestion',
        reason: `正文引用的 ${referenced.size} 个附件均出现在附件清单中，引用与清单一致。`,
        suggestion: '无需处理。仍建议核对附件版本与签署日期是否与正文一致。',
      });
    }
  }

  // 正文与具名附件的质保期限口径：「质保期 12 个月」与「附件《质保卡》约定质保期 6 个月」
  // 分处两段文本，清单核对发现不了；两侧都写明期限且没有任何一致数值时即为实质冲突。
  const PERIOD_RE = /(?:质保期|保修期|质量保证期|免费保修期)[^0-9０-９\n]{0,12}([0-9]+(?:\.[0-9]+)?)\s*(个月|月|年|天|日)/g;
  const ATT_MENTION_RE = /附件《[^》\n]{1,24}》|详见附件|见附件|以附件[^。；\n]{0,12}为准|(?:按|依据)附件[^。；\n]{0,12}(?:执行|约定)/;
  interface Pm { text: string; start: number; months: number | null; attName: string | null }
  const bodyPm: Pm[] = [];
  const attPm: Pm[] = [];
  for (const m of rawText.matchAll(PERIOD_RE)) {
    const [sStart, sEnd] = sentenceSpan(rawText, m.index, m.index + m[0].length);
    const sentence = rawText.slice(sStart, sEnd);
    const n = Number(m[1]);
    const months = m[2] === '年' ? n * 12 : m[2] === '个月' || m[2] === '月' ? n : null;
    const attName = ATT_MENTION_RE.test(sentence) ? (/附件《([^》\n]{1,24})》/.exec(sentence)?.[1] ?? '附件') : null;
    (attName !== null ? attPm : bodyPm).push({ text: m[0], start: m.index, months, attName });
  }
  if (bodyPm.length > 0 && attPm.length > 0) {
    const overlap = attPm.some((a) => a.months !== null && bodyPm.some((b) => b.months === a.months));
    if (!overlap) {
      const att = attPm[0];
      const body = bodyPm[0];
      const comparable = att.months !== null && body.months !== null;
      push({
        ...located(ctx, { start: att.start, end: att.start + att.text.length, quote: att.text }, sectionOf(sections, att.start)),
        ruleId: rule.id,
        decision: comparable ? 'hit' : 'needs_review',
        severity: comparable ? 'high' : 'medium',
        source: 'logic',
        riskCategory: 'consistency_error',
        reason: comparable
          ? `质保期限口径冲突：正文写「${body.text}」（约 ${body.months} 个月），附件《${att.attName}》表述写「${att.text}」（约 ${att.months} 个月），两侧数值没有任何一致项。质保期以正文还是附件为准，将直接影响维修与退换权利。`
          : `质保期限表述跨正文与附件且单位口径不一（正文「${body.text}」，附件《${att.attName}》「${att.text}」），无法机械比较，需人工确认是否同一期限。`,
        suggestion: '请在正文或附件中写明冲突时的适用顺位（如「附件与正文不一致时以正文为准」），并统一质保期限的起算点与长度。',
      });
    }
  }

  return out;
}
