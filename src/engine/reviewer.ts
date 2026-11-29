import type { Finding, ReviewInput, ReviewResult, Rule, Severity } from '../types/contract';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';
import { isNumberedClause, parseContract } from './parser';
import { buildSections } from './sections';
import { evaluatePaymentDays, type DraftFinding } from './evaluators/payment';
import { evaluateRequiredClause } from './evaluators/required';
import { evaluateEmployeePenalty, evaluateProbationMonths } from './evaluators/employment';
import { evaluateClauseBalance } from './evaluators/clauseBalance';
import { evaluateStatuteCeiling } from './evaluators/statuteCeiling';
import { evaluateSemanticCrossCheck } from './semantic/crossCheck';
import { evaluateAmountConsistency, evaluateAttachmentManifest } from './logic/amounts';
import { evaluateDateLogic } from './logic/dates';

type Layer = 'logic' | 'rule' | 'semantic';

const DECISION_WEIGHT: Record<Finding['decision'], number> = { hit: 0, needs_review: 1, pass: 2 };
const SEVERITY_WEIGHT: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

/**
 * 分类兜底：早期执行器（付款、试用期、违约金）没有 `riskCategory` 字段，
 * 界面需要它才能区分「涉嫌违规线索／商业风险／信息缺失」。
 * 规则声明了可核验条文时按涉嫌线索呈现，否则按商业风险；
 * 需复核一律是「证据不足」，不能被读成已证实违规。
 */
function categoryOf(draft: DraftFinding, rule: Rule | undefined): Finding['riskCategory'] {
  if (draft.riskCategory) return draft.riskCategory;
  if (draft.decision === 'pass') return 'suggestion';
  if (draft.decision === 'needs_review') return 'missing_info';
  return rule?.basisType === 'statute_reference' ? 'legal_suspect' : 'commercial_risk';
}

/**
 * 三层结果合并：
 * ① 只去掉「同一规则、同一位置、同一结论开头」的真重复，不同来源的独立风险一律保留；
 * ② 存在性 `pass` 绝不吞掉同一条款里的实质风险（二者位置常重叠，但结论不同）；
 * ③ 排序按 命中 → 需复核 → 通过，再按风险等级、原文位置，保证高风险始终在最前。
 */
function aggregate(
  drafts: Array<DraftFinding & { layer: Layer }>,
  rulesById: Map<string, Rule>,
): { findings: Omit<Finding, 'id'>[]; coverage: { logic: number; rule: number; semantic: number } } {
  const seen = new Set<string>();
  const kept: Array<DraftFinding & { layer: Layer }> = [];
  for (const draft of drafts) {
    const key = `${draft.ruleId}|${draft.decision}|${draft.start ?? 'x'}|${draft.reason.slice(0, 14)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(draft);
  }
  const coverage = { logic: 0, rule: 0, semantic: 0 };
  for (const draft of kept) coverage[draft.layer] += 1;
  // 「其他需复核」排在本规则确实查过却没有结论的位置之前：兜底提示不是对某个落点的判断，
  // 若按 start 排序会被挤到结果列表最前，界面就出现「第一条是未执行检查」的误导。
  const isFallback = (d: DraftFinding) => d.start === undefined && d.decision === 'needs_review';
  kept.sort(
    (a, b) =>
      DECISION_WEIGHT[a.decision] - DECISION_WEIGHT[b.decision] ||
      Number(isFallback(a)) - Number(isFallback(b)) ||
      SEVERITY_WEIGHT[(a.severity ?? 'low') as Severity] - SEVERITY_WEIGHT[(b.severity ?? 'low') as Severity] ||
      (a.start ?? Number.MAX_SAFE_INTEGER) - (b.start ?? Number.MAX_SAFE_INTEGER) ||
      a.ruleId.localeCompare(b.ruleId),
  );
  return {
    // 统一口径：通过结论不标风险等级（各执行器漏设时也由此处兜底）
    findings: kept.map(({ layer, ...rest }) => ({
      ...rest,
      severity: rest.decision === 'pass' ? undefined : rest.severity,
      riskCategory: categoryOf(rest, rulesById.get(rest.ruleId)),
      source: rest.source ?? layer,
    })),
    coverage,
  };
}

/** 纯函数：只返回数据，不接触任何页面 DOM。 */
export function reviewContract(input: ReviewInput): ReviewResult {
  const { rawText, rulePack } = input;
  const clauses = parseContract(rawText);
  // 规则只依据编号条款判定。`A00` 结构区（合同名称、甲乙双方抬头）仍返回给 A/B 做原文定位，
  // 但它常出现「本合同缺少验收条款」这类否定措辞，当成关键词证据会产出虚假 pass。
  const numbered = clauses.filter(isNumberedClause);
  const drafts: Array<DraftFinding & { layer: Layer }> = [];
  const add = (layer: Layer, list: DraftFinding[]) => {
    for (const draft of list) drafts.push({ ...draft, layer });
  };

  // 入口层（runReview）已对场景不一致抛错；纯函数直调同样不能拿别场景的规则包出结论，
  // 这里降级为占位复核而不是抛错，保持「只返回数据」的契约。
  if (rulePack.contractType !== input.contractType || rulePack.partySide !== input.partySide) {
    drafts.push({
      layer: 'rule',
      ruleId: '-',
      decision: 'needs_review',
      reason:
        `规则包 ${rulePack.id} v${rulePack.version} 面向「${contractTypeLabel[rulePack.contractType]}·${partySideLabel[rulePack.partySide]}」，` +
        `与本次审查场景「${contractTypeLabel[input.contractType]}·${partySideLabel[input.partySide]}」不一致，引擎未执行任何规则。`,
      suggestion: '请改用与本次场景匹配的规则包后重跑；本条不代表合同已通过审查。',
    });
  } else if (!rawText.trim()) {
    drafts.push({
      layer: 'rule',
      ruleId: '-',
      decision: 'needs_review',
      reason: '合同文本为空，无法开展任何检查。',
      suggestion: '请粘贴合同正文或加载虚构样例合同。',
    });
  } else if (numbered.length === 0) {
    drafts.push({
      layer: 'rule',
      ruleId: '-',
      decision: 'needs_review',
      reason: '未能识别出条款结构（需要「第X条」或「1.1」式行首编号）。',
      suggestion: '请人工核查合同排版，或按可识别格式补充编号。',
    });
  } else {
    const sections = buildSections(numbered, rawText);
    // 日期逻辑核对的是确定数字与先后关系，不存在关键词证据被否定句污染的问题；
    // 签订日期几乎都写在抬头（A00），排除它会丢 anchors，交付早于签订这类倒挂就检不出来。
    const dateSections = buildSections(clauses, rawText);
    const enabled = rulePack.rules.filter((r) => r.enabled);
    // 整包无启用规则时不能返回空 findings：界面会把「没有结论」读成「全部通过」。
    // 单条规则停用仍不产出该条结论，占位只针对整包，不破坏既有约定。
    if (enabled.length === 0) {
      drafts.push({
        layer: 'rule',
        ruleId: '-',
        decision: 'needs_review',
        reason: `规则包 ${rulePack.id} v${rulePack.version} 没有启用任何规则，引擎未执行任何检查。`,
        suggestion: '请在规则中心至少启用一条规则后重跑；本条不代表合同已通过审查。',
      });
    }
    for (const rule of enabled) {
      // 按 kind 显式分派，新增规则类型时必须在此登记，不能悄悄落到别的执行器上
      switch (rule.kind) {
        case 'payment_days_max':
          add('rule', evaluatePaymentDays(rule, numbered, rawText));
          break;
        case 'required_clause':
          add('rule', evaluateRequiredClause(rule, numbered, rawText));
          break;
        case 'probation_months_max':
          add('rule', evaluateProbationMonths(rule, numbered, rawText));
          break;
        case 'employee_penalty_flag':
          add('rule', evaluateEmployeePenalty(rule, numbered, rawText));
          break;
        case 'clause_balance':
          add('rule', evaluateClauseBalance(rule, numbered, rawText));
          break;
        case 'statute_ceiling':
          add('rule', evaluateStatuteCeiling(rule, numbered, rawText));
          break;
        case 'amount_consistency':
          add(
            'logic',
            rule.target === 'attachment_manifest'
              ? evaluateAttachmentManifest({ rule, rawText }, sections)
              : evaluateAmountConsistency({ rule, rawText }, sections),
          );
          break;
        case 'date_logic':
          add('logic', evaluateDateLogic(rule, dateSections, rawText));
          break;
        case 'semantic_cross_check':
          add('semantic', evaluateSemanticCrossCheck(rule, numbered, rawText));
          break;
        default:
          drafts.push({
            layer: 'rule',
            ruleId: rule.id,
            decision: 'needs_review',
            reason: `规则「${rule.name}」的类型「${String(rule.kind)}」没有对应的执行器，引擎未做任何推断。`,
            suggestion: '请在规则中心改选已支持的规则类型，该项暂由人工复核。',
          });
      }
    }
  }

  const { findings, coverage } = aggregate(drafts, new Map(rulePack.rules.map((r) => [r.id, r])));
  const indexed: Finding[] = findings.map((d, i) => ({
    id: `F${String(i + 1).padStart(3, '0')}`,
    ...d,
  }));

  return {
    reviewId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    contractType: input.contractType,
    partySide: input.partySide,
    rulePackId: rulePack.id,
    ruleVersion: rulePack.version,
    clauses,
    findings: indexed,
    coverage,
  };
}
