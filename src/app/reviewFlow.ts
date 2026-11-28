import type { AuditEvent, ContractType, Decision, PartySide, ReviewInput, ReviewResult, RulePack } from '../types/contract';
import { reviewContract } from '../engine/reviewer';
import { parseContract } from '../engine/parser';
import { assertReviewModeSupported, loadDefaultRulePack, loadEmploymentRulePack, validateRulePack } from '../data/rules/rules';
import { assignReviewId, newEvent } from '../audit/events';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';

export interface RunReviewOutcome {
  result: ReviewResult;
  events: AuditEvent[];
  /** 本次审查实际使用的规则包深拷贝快照；保存历史时必须用它，而非界面当前编辑中的规则包。 */
  rulePack: RulePack;
}

export interface RunReviewOptions {
  rawText: string;
  contractType?: ContractType; // 过渡兼容：未传按采购合同处理；新 UI 必须显式传入
  partySide: PartySide;
  rulePack?: RulePack;
}

/** 三人共用的唯一审查入口：页面只调用这里，不自行拼装流程。 */
export function runReview(options: RunReviewOptions): RunReviewOutcome {
  const { rawText, partySide } = options;
  const contractType: ContractType = options.contractType ?? 'manufacturing_procurement';
  const events: AuditEvent[] = [];
  // reviewId 在引擎返回后才可知，先以空 id 记录各阶段真实发生时刻，最后统一回填
  const emit = (
    stage: AuditEvent['stage'],
    status: AuditEvent['status'],
    summary: string,
    meta?: AuditEvent['meta'],
  ) => events.push(newEvent('', stage, status, summary, meta));

  const emptyText = !rawText.trim();
  emit(
    'intake',
    emptyText ? 'warning' : 'success',
    emptyText ? '合同文本为空，本次只能给出人工复核提示' : '接收合同文本并完成输入校验',
    {
      characters: rawText.length,
      contractType,
      partySide,
    },
  );

  let rulePack: RulePack;
  try {
    assertReviewModeSupported(contractType, partySide);
    // 缺省规则包按合同类型选择：劳动合同绝不回落到采购规则
    rulePack = validateRulePack(
      options.rulePack ?? (contractType === 'employment' ? loadEmploymentRulePack() : loadDefaultRulePack()),
    );
    if (rulePack.contractType !== contractType) {
      throw new Error(
        `合同类型不匹配：本次审查选择「${contractTypeLabel[contractType]}」，` +
          `但规则包 ${rulePack.id} v${rulePack.version} 适用于「${contractTypeLabel[rulePack.contractType]}」。` +
          '已阻止本次审查，请改用匹配的规则包。',
      );
    }
    if (rulePack.partySide !== partySide) {
      throw new Error(
        `立场不一致：本次审查选择「${partySideLabel[partySide]}」，` +
          `但规则包 ${rulePack.id} v${rulePack.version} 面向「${partySideLabel[rulePack.partySide]}」。` +
          '已阻止本次审查，请切换立场或改用匹配的规则包。',
      );
    }
    // 入口层防护：全部规则停用时拒绝审查，避免产出「全部通过」的空结果误导用户。
    // 不替代 C 在引擎纯函数内的单独防护；界面禁用按钮之外，直接调用本 API 同样被拦。
    if (rulePack.rules.every((r) => !r.enabled)) {
      throw new Error(
        `规则包 ${rulePack.id} v${rulePack.version} 没有启用任何规则：已阻止本次审查，` +
          '不会执行检查、保存空结果或显示「全部通过」。请至少启用一条规则后再试。',
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    emit('rules_loaded', 'error', message, { contractType, partySide });
    throw error;
  }
  emit('rules_loaded', 'success', `载入规则包 ${rulePack.id} v${rulePack.version}`, {
    rulePackId: rulePack.id,
    ruleVersion: rulePack.version,
    contractType: rulePack.contractType,
    enabledRules: rulePack.rules.filter((r) => r.enabled).length,
  });

  const input: ReviewInput = {
    rawText,
    contractType,
    partySide,
    rulePack,
  };

  const parseStart = performance.now();
  const clauseCount = parseContract(rawText).length;
  emit('parse', clauseCount > 0 ? 'success' : 'warning', `条款切分完成，共 ${clauseCount} 条`, {
    clauses: clauseCount,
    durationMs: Math.round(performance.now() - parseStart),
  });

  const reviewStart = performance.now();
  const result = reviewContract(input);
  const enabledCount = rulePack.rules.filter((r) => r.enabled).length;
  // 时间轴只渲染 summary 文本，所以「执行了几条规则、三层各产出多少」必须写进摘要，
  // 否则审计记录只能看出「执行完成」，无法回答升级前那种「明明有 18 条规则却只出 5 条结果」的疑问。
  emit(
    'review',
    'success',
    `执行 ${enabledCount} 条启用规则，产生 ${result.findings.length} 条结果` +
      `（确定性 ${result.coverage?.logic ?? 0} · 规则 ${result.coverage?.rule ?? 0} · 跨条款 ${result.coverage?.semantic ?? 0}）`,
    {
      durationMs: Math.round(performance.now() - reviewStart),
      enabledRules: enabledCount,
      layerLogic: result.coverage?.logic ?? 0,
      layerRule: result.coverage?.rule ?? 0,
      layerSemantic: result.coverage?.semantic ?? 0,
    },
  );
  const count = (d: Decision) => result.findings.filter((f) => f.decision === d).length;
  emit('report', 'success', '审查结果已组装为 ReviewResult', {
    hits: count('hit'),
    needsReview: count('needs_review'),
    passes: count('pass'),
    total: result.findings.length,
  });

  assignReviewId(events, result.reviewId);
  return { result, events, rulePack: structuredClone(rulePack) };
}
