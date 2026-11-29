import type { Clause, Finding, Rule } from '../../types/contract';
import { extractPaymentTerms, type PaymentTerm } from '../extractor';

export type DraftFinding = Omit<Finding, 'id'>;

const PAYMENT_HINT = /付款|支付|结算|价款/;

/** 句子边界：限定词只在同一句内查找，另一句里的「违约」不能污染本句期限判定。
 *  单个 LF 不算句界：DOCX 的 w:br 软换行与段内换行都是单个 LF，「约」被切到上一行时
 *  仍须看得见，否则落虚假通过；空行（连续换行）与 CR 才是段落硬边界。 */
const HARD_EDGE = /[。；;\r]/;
const PARA_BREAK = /\n[ \t]*\n/y;

function edgeAt(text: string, i: number): boolean {
  if (HARD_EDGE.test(text[i])) return true;
  if (text[i] !== '\n') return false;
  PARA_BREAK.lastIndex = i;
  return PARA_BREAK.test(text);
}

/**
 * 含糊期限的判据必须比「出现约字」更严格：`违约`／`合约` 里的约是噪声，
 * 只有「约 + 数字」「数字 + 左右」这类真正修饰天数的写法才算不确定期限。
 */
const VAGUE_DEADLINE =
  /大约|约\s*(?=[0-9０-９])|[0-9０-９]+\s*日\s*(?:左右|上下)|待定|视情况|视结果|视验收|另行(?:协商|约定|确定|安排)|合理期限|以[^。；;\r\n]{0,12}为准/;

/** 条款正文之外还引用附件时，实际账期可能写在附件的付款计划表里，正文不足以单独判定。 */
const ATTACHMENT_REF = /附件|附录|附表|付款计划表/;

/** 需要人工复核的四类口径问题，都不做换算或推断。 */
type Blocker = 'working_day' | 'attachment' | 'vague' | 'date_point';

interface PaymentNode {
  clause: Clause;
  term: PaymentTerm;
  blocker: Blocker | null;
}

/** 取出包含该期限引用的整句，用于判断同一句里是否存在限定词。 */
function sentenceOf(rawText: string, term: PaymentTerm): string {
  let from = term.start;
  while (from > 0 && !edgeAt(rawText, from - 1)) from--;
  let to = term.end;
  while (to < rawText.length && !edgeAt(rawText, to)) to++;
  return rawText.slice(from, to);
}

function blockerOf(term: PaymentTerm, clause: Clause, rawText: string): Blocker | null {
  if (term.datePoint) return 'date_point';
  if (term.unit === 'working_day') return 'working_day';
  if (ATTACHMENT_REF.test(clause.text)) return 'attachment';
  return VAGUE_DEADLINE.test(sentenceOf(rawText, term)) ? 'vague' : null;
}

function blockedDraft(rule: Rule, limit: number, node: PaymentNode, rawText: string): DraftFinding {
  const hedge = node.blocker === 'vague' ? (VAGUE_DEADLINE.exec(sentenceOf(rawText, node.term))?.[0].trim() ?? '') : '';
  const base = {
    ruleId: rule.id,
    decision: 'needs_review' as const,
    severity: rule.severity,
    clauseId: node.clause.id,
    quote: node.term.quote,
    start: node.term.start,
    end: node.term.end,
  };
  if (node.blocker === 'date_point') {
    return {
      ...base,
      reason: `「${node.term.quote}」是日历日期或固定发款日，不是账期长度，不能按 ${node.term.days} 天与内部上限 ${limit} 天比较。`,
      suggestion: '请人工确认真实账期的起算日与天数，或把付款期限改写为明确的「N 日内」写法后重跑。',
    };
  }
  if (node.blocker === 'working_day') {
    return {
      ...base,
      reason: `文中为「${node.term.days} 个工作日」，当前规则只支持自然日口径，不能直接换算比较。`,
      suggestion: '请人工确认工作日与自然日的折算方式后再判定。',
    };
  }
  if (node.blocker === 'attachment') {
    return {
      ...base,
      reason: `该付款条款引用了附件，实际账期可能在附件的付款计划表中，正文的「${node.term.quote}」不足以单独比较内部上限 ${limit} 天。`,
      suggestion: '请连同附件一并人工复核付款节点，确认正文与附件口径一致。',
    };
  }
  return {
    ...base,
    reason: `期限表述带不确定限定词「${hedge}」，不能按确定的 ${node.term.days} 个自然日与内部上限 ${limit} 天比较。`,
    suggestion: '请人工确认账期口径，或把期限改写为明确的自然日天数后重跑。',
  };
}

/**
 * 同一付款条款里的分期节点（如「30 日内付 30%，余款 60 日内付清」）需要人工确认适用哪一期，
 * 引擎不替用户挑选。引用范围取第一个到最后一个节点，仍是原文的连续切片，回查一致。
 */
function multiNodeDraft(rule: Rule, limit: number, nodes: PaymentNode[], rawText: string): DraftFinding {
  const start = nodes[0].term.start;
  const end = nodes[nodes.length - 1].term.end;
  const listed = nodes.map((n) => `「${n.term.quote}」按 ${n.term.days} 天计`).join('、');
  return {
    ruleId: rule.id,
    decision: 'needs_review',
    severity: rule.severity,
    clauseId: nodes[0].clause.id,
    quote: rawText.slice(start, end),
    start,
    end,
    reason: `同一付款条款列出 ${nodes.length} 个自然日节点（${listed}），规则只支持单一清晰期限与上限 ${limit} 天的比较，需要确认适用节点。`,
    suggestion: '请人工确认以哪一付款节点计算账期，或把分期拆成可单独判定的表述后重跑。',
  };
}

function verdictDraft(rule: Rule, limit: number, node: PaymentNode): DraftFinding {  const base = {
    ruleId: rule.id,
    clauseId: node.clause.id,
    quote: node.term.quote,
    start: node.term.start,
    end: node.term.end,
  };
  if (node.term.days > limit) {
    return {
      ...base,
      decision: 'hit',
      severity: rule.severity,
      reason: `付款期限 ${node.term.days} 天超过内部规则上限 ${limit} 天。`,
      suggestion: `建议将付款期限调整至不超过 ${limit} 天，或按内部流程提交例外审批。`,
    };
  }
  return {
    ...base,
    decision: 'pass',
    reason: `付款期限 ${node.term.days} 天未超过内部规则上限 ${limit} 天。`,
    suggestion: '无需处理。',
  };
}

/**
 * 跨条款账期口径冲突。同一份合同里出现两个不同的自然日账期（如第二条「30 日内支付」、
 * 第六条「最长可延至 180 日」）时，逐条判定会让短的那条拿到「未超过 60 天，无需处理」的通过，
 * 而真正的风险恰恰是后一条把账期推翻。这里返回冲突结论与被它顶替的通过项所在条款。
 */
function crossClauseConflict(
  rule: Rule,
  limit: number,
  groups: Map<string, PaymentNode[]>,
): { draft: DraftFinding; passClauseIds: Set<string> } | null {
  const candidates: PaymentNode[] = [];
  for (const group of groups.values()) {
    for (const node of group) {
      if (node.term.datePoint || node.term.unit !== 'calendar_day') continue;
      candidates.push(node);
    }
  }
  const values = [...new Set(candidates.map((n) => n.term.days))];
  const clauses = [...new Set(candidates.map((n) => n.clause.id))];
  if (values.length < 2 || clauses.length < 2) return null;

  // 引用锚在最长账期那一条：偏移仍是该条原文的连续切片，不做跨条款拼接
  const worst = candidates.reduce((a, b) => (b.term.days > a.term.days ? b : a));
  const listed = candidates
    .slice()
    .sort((a, b) => a.term.start - b.term.start)
    .map((n) => `${n.clause.id}「${n.term.quote}」按 ${n.term.days} 天计`)
    .join('；');
  // 参与冲突的合规条款不再单独出示「无需处理」：它们的通过结论已被冲突项取代
  const passClauseIds = new Set(candidates.filter((n) => n.term.days <= limit).map((n) => n.clause.id));
  return {
    passClauseIds,
    draft: {
      ruleId: rule.id,
      decision: 'needs_review',
      severity: rule.severity,
      clauseId: worst.clause.id,
      quote: worst.term.quote,
      start: worst.term.start,
      end: worst.term.end,
      riskCategory: 'consistency_error',
      reason: `付款账期在 ${clauses.length} 个条款里有 ${values.length} 个口径（${listed}），内部上限 ${limit} 天无法按单一条款判定：较短那条通过，可能被较长那条直接架空。`,
      suggestion: '请人工确认最终适用的账期，并把「以何者为准」写进同一条款；若确需分期，分别写明各期节点与起算事件。',
    },
  };
}

export function evaluatePaymentDays(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const limit = rule.thresholdDays;
  if (limit === undefined) {
    return [
      {
        ruleId: rule.id,
        decision: 'needs_review',
        reason: `规则「${rule.name}」缺少阈值配置，无法判定。`,
        suggestion: '请在规则中心为该规则填写内部上限天数。',
      },
    ];
  }

  const nodes: PaymentNode[] = [];
  for (const clause of clauses.filter((c) => PAYMENT_HINT.test(c.heading + c.text))) {
    for (const term of extractPaymentTerms(rawText, clause)) {
      // 「不超过 30 日」也可能在说交付或验收期限：上限写法要求同一句确实落在付款语境内
      if (term.cap && !PAYMENT_HINT.test(sentenceOf(rawText, term))) continue;
      nodes.push({ clause, term, blocker: blockerOf(term, clause, rawText) });
    }
  }

  if (nodes.length === 0) {
    return [
      {
        ruleId: rule.id,
        decision: 'needs_review',
        severity: rule.severity,
        reason: '未能在合同中可靠定位到明确的付款期限表述（阿拉伯数字 + 日／天／工作日）。',
        suggestion: '请人工核查付款条款，或补充更明确的期限写法。',
      },
    ];
  }

  // 按条款分组，保持条款与条款内节点的原始顺序
  const groups = new Map<string, PaymentNode[]>();
  for (const node of nodes) {
    const group = groups.get(node.clause.id);
    if (group) group.push(node);
    else groups.set(node.clause.id, [node]);
  }

  const drafts: DraftFinding[] = [];
  const conflict = crossClauseConflict(rule, limit, groups);
  if (conflict) drafts.push(conflict.draft);
  for (const group of groups.values()) {
    const clean = group.filter((n) => n.blocker === null);
    if (clean.length >= 2) {
      drafts.push(multiNodeDraft(rule, limit, clean, rawText));
      for (const node of group) if (node.blocker) drafts.push(blockedDraft(rule, limit, node, rawText));
      continue;
    }
    for (const node of group) {
      if (!node.blocker) {
        // 该条款自身的账期合规，但另一条把它放宽了：这条通过不再单独出示，避免读者只看到「无需处理」
        if (conflict?.passClauseIds.has(node.clause.id) && node.term.days <= limit) continue;
        drafts.push(verdictDraft(rule, limit, node));
        continue;
      }
      drafts.push(blockedDraft(rule, limit, node, rawText));
    }
  }
  return drafts;
}
