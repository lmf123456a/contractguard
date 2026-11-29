import type { Decision, Finding, ReviewResult, RuleTarget, Severity } from '../types/contract';
import type {
  AiFindingDraft,
  AiIntegrationProfile,
  AiLayerStatus,
  AiReviewProvider,
  AiReviewResponse,
  CapabilityNotice,
  IntegratedFinding,
  IntegratedReview,
  MergeReport,
  AiRejection,
} from '../types/integration';
import { AI_DEFAULT_TIMEOUT_MS, AI_MAX_INPUT_CHARS } from '../types/integration';
import { newEvent } from '../audit/events';
import type { RunReviewOutcome } from './reviewFlow';
import { articlesForTargets, partitionClaimedBasis } from './legalBasis';

/**
 * AI 增强审查的集成层（A）：开关、超时、结构校验、证据核对、与本地三层结果合并。
 *
 * 三条不可让线的规则：
 * 1. AI 关闭或失败时，本地结论逐条原样保留，并显式声明能力受限——绝不把未审查的合同说成安全。
 * 2. AI 只能补充风险，不能把本地命中改判为通过；AI 自称的法条必须经 B 的知识库核验后才进入 `basisRefs`。
 * 3. 原文位置切不回来的 AI 结论一律丢弃并计数披露，不做「保留文字、去掉引用」的静默降级。
 *
 * 本模块不实现任何模型调用（归 C），也不自带法条文本（归 B）。
 */

const DECISION_WEIGHT: Record<Decision, number> = { hit: 0, needs_review: 1, pass: 2 };
const SEVERITY_WEIGHT: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
const SEVERITIES: readonly string[] = ['high', 'medium', 'low'];
const CATEGORIES: readonly string[] = ['legal_suspect', 'commercial_risk', 'missing_info', 'consistency_error', 'suggestion'];

const STATUS_TEXT: Record<AiLayerStatus, string> = {
  off: '未启用 AI 增强审查',
  no_provider: '已开启 AI 增强，但当前版本没有可用的模型模块',
  consent_required: 'AI 增强需要上传合同正文，尚未取得同意',
  ok: 'AI 增强已完成',
  failed: 'AI 增强调用失败',
  timeout: 'AI 增强调用超时',
  invalid: 'AI 返回结构不符合约定',
  truncated: 'AI 返回被截断，结论可能不完整',
};

/** 界面用的短标签：结果页与历史页共用，避免同一 AI 状态在两个页面写法不同。 */
export const AI_LAYER_LABEL: Record<AiLayerStatus, string> = {
  off: '未启用',
  no_provider: '未接入服务',
  consent_required: '待授权',
  ok: '已完成',
  failed: '调用失败',
  timeout: '超时',
  invalid: '返回不可用',
  truncated: '已截断',
};

/** 本地结论补齐来源层：旧结果缺 `source` 时按规则引擎处理，与 `FindingCard` 的口径一致。 */
function toIntegrated(finding: Finding): IntegratedFinding {
  return { ...finding, source: finding.source ?? 'rule' };
}

/** 未启用/未跑成 AI 时页面也要拿到同一类型的列表，省掉 B 侧的分支判断。 */
export function asIntegrated(findings: readonly Finding[]): IntegratedFinding[] {
  return findings.map(toIntegrated);
}

/**
 * 结论排序：命中 → 需复核 → 通过，同级按风险等级高→低，再按来源层与原文位置。
 * 页面复用同一个比较器，避免「结果页一个顺序、导出另一个顺序」的口径漂移。
 */
export function compareFindings(a: IntegratedFinding, b: IntegratedFinding): number {
  const byDecision = DECISION_WEIGHT[a.decision] - DECISION_WEIGHT[b.decision];
  if (byDecision !== 0) return byDecision;
  const bySeverity = (a.severity ? SEVERITY_WEIGHT[a.severity] : 3) - (b.severity ? SEVERITY_WEIGHT[b.severity] : 3);
  if (bySeverity !== 0) return bySeverity;
  if (a.source !== b.source) return a.source === 'ai' ? 1 : -1; // 同级同层时本地结论优先
  const byStart = (a.start ?? Number.MAX_SAFE_INTEGER) - (b.start ?? Number.MAX_SAFE_INTEGER);
  if (byStart !== 0) return byStart;
  return a.ruleId.localeCompare(b.ruleId);
}

function localOnly(outcome: RunReviewOutcome): IntegratedFinding[] {
  return outcome.result.findings.map(toIntegrated);
}

function overlaps(a: IntegratedFinding, b: IntegratedFinding): boolean {
  if (a.start === undefined || a.end === undefined || b.start === undefined || b.end === undefined) return false;
  return a.start < b.end && b.start < a.end;
}

function normalizeCore(text: string): string {
  return text.replace(/[\s，。；：、,.!:;（）()【】「」『』"'~\-—_]/g, '').slice(0, 16);
}

interface DraftCheck {
  finding?: IntegratedFinding;
  rejection?: AiRejection;
}

/** 校验单条 AI 结论：正文、判定强度、原文位置、依据可核验性、风险性质。 */
function validateDraft(
  draft: AiFindingDraft,
  index: number,
  rawText: string,
  provider: AiReviewProvider,
  profile: AiIntegrationProfile,
): DraftCheck {
  const clientKey = draft?.clientKey ?? `#${index + 1}`;
  if (typeof draft?.reason !== 'string' || !draft.reason.trim()) return { rejection: { clientKey, reason: '缺少结论正文 reason' } };
  if (typeof draft.suggestion !== 'string' || !draft.suggestion.trim()) {
    return { rejection: { clientKey, reason: '缺少复核建议 suggestion' } };
  }
  // AI 不参与「通过」判定：它没有执行规则，也无权覆盖本地命中
  if (draft.decision === 'pass') return { rejection: { clientKey, reason: 'AI 不得给出「通过」判定以覆盖本地结论' } };
  const decision: Decision = draft.decision === 'hit' ? 'hit' : 'needs_review';

  const quote = typeof draft.quote === 'string' && draft.quote ? draft.quote : undefined;
  let start: number | undefined;
  let end: number | undefined;
  if (quote !== undefined) {
    // 引用在正文中出现多次时，任何偏移都可能是错的：宁可不显示这条 AI 结论，
    // 也不能把高亮指到另一处相同表述上（用户会误判「原文真的这样写」的位置）。
    const first = rawText.indexOf(quote);
    if (first < 0) return { rejection: { clientKey, reason: '引用原文无法从合同正文定位，已丢弃以免虚构证据' } };
    if (rawText.indexOf(quote, first + 1) !== -1) {
      return { rejection: { clientKey, reason: '引用原文在合同中多次出现，无法唯一定位，已丢弃以免高亮指错位置' } };
    }
    const given = typeof draft.start === 'number' && typeof draft.end === 'number' && rawText.slice(draft.start, draft.end) === quote;
    start = given ? draft.start : first;
    end = given ? draft.end : first + quote.length;
  }

  const claims = partitionClaimedBasis(draft.claimedBasisRefs, profile.kb);
  let riskCategory = CATEGORIES.includes(draft.riskCategory ?? '') ? draft.riskCategory! : 'commercial_risk';
  // 「涉嫌违规」必须有知识库核验过的条文支撑，否则降为商业风险，避免模型空口定性
  if (riskCategory === 'legal_suspect' && claims.verified.length === 0) riskCategory = 'commercial_risk';
  const severity = SEVERITIES.includes(draft.severity ?? '') ? (draft.severity as Severity) : decision === 'hit' ? 'medium' : undefined;

  const finding: IntegratedFinding = {
    id: `AI-${index + 1}`,
    ruleId: draft.clientKey ? `AI:${draft.clientKey}` : `AI-${index + 1}`,
    decision,
    reason: draft.reason.trim(),
    suggestion: draft.suggestion.trim(),
    source: 'ai',
    riskCategory,
    aiProvenance: {
      provider: provider.label,
      ...(draft.clientKey ? { clientKey: draft.clientKey } : {}),
      ...(typeof draft.confidence === 'number' ? { confidence: draft.confidence } : {}),
      ...(claims.unverified.length > 0 ? { unverifiedClaims: claims.unverified } : {}),
    },
  };
  if (typeof draft.title === 'string' && draft.title.trim()) finding.title = draft.title.trim();
  if (typeof draft.clauseId === 'string' && draft.clauseId) finding.clauseId = draft.clauseId;
  if (quote !== undefined) {
    finding.quote = quote;
    finding.start = start;
    finding.end = end;
  }
  if (severity) finding.severity = severity;
  if (claims.verified.length > 0) finding.basisRefs = claims.verified;
  return { finding };
}

/**
 * 合并本地与 AI 结论。判定为重复的条件很窄：同一处原文重叠 + 同风险性质（或结论主干相同），
 * 且本地结论不是「存在性通过」——pass 不得掩盖 AI 提出的实质风险，同一条款的其他风险也一律保留。
 */
export function mergeAiFindings(
  local: readonly Finding[],
  drafts: readonly AiFindingDraft[],
  rawText: string,
  provider: AiReviewProvider,
  profile: AiIntegrationProfile = { mode: 'on' },
): { findings: IntegratedFinding[]; report: MergeReport } {
  const findings = local.map(toIntegrated);
  const rejections: AiRejection[] = [];
  let aiAccepted = 0;
  let aiFoldedIntoLocal = 0;
  let aiNeedsReview = 0;

  drafts.forEach((draft, index) => {
    const check = validateDraft(draft, index, rawText, provider, profile);
    if (!check.finding) {
      if (check.rejection) rejections.push(check.rejection);
      return;
    }
    const incoming = check.finding;
    const sameRisk = findings.find(
      (base) =>
        base.source !== 'ai' &&
        base.decision !== 'pass' &&
        overlaps(base, incoming) &&
        (base.riskCategory === incoming.riskCategory || normalizeCore(base.reason) === normalizeCore(incoming.reason)),
    );
    if (sameRisk) {
      aiFoldedIntoLocal += 1;
      // 折叠不是丢弃信息：AI 的补充建议并入本地结论，本地结论的 ruleId 与来源层保持不变
      if (incoming.suggestion && !sameRisk.suggestion.includes(incoming.suggestion)) {
        sameRisk.suggestion = `${sameRisk.suggestion}（AI 补充：${incoming.suggestion}）`;
      }
      // 同一个风险允许并列两个来源：AI 核验过的条文若本地没引用就补进依据，但不改本地结论的来源层
      if (incoming.basisRefs?.length) {
        sameRisk.basisRefs = [...new Set([...(sameRisk.basisRefs ?? []), ...incoming.basisRefs])];
      }
      // 未能核验的条文线索同样要留下痕迹：折叠只表示「同一个风险不重复列卡」，
      // 不代表模型没有谎称过依据。静默丢掉会让读者以为这条结论只有本地规则来源，也掩盖了模型在编造法条。
      const claims = incoming.aiProvenance?.unverifiedClaims;
      if (claims?.length) {
        sameRisk.aiProvenance = {
          provider: incoming.aiProvenance!.provider,
          unverifiedClaims: [...new Set([...(sameRisk.aiProvenance?.unverifiedClaims ?? []), ...claims])],
        };
      }
      return;
    }
    aiAccepted += 1;
    if (incoming.decision === 'needs_review') aiNeedsReview += 1;
    findings.push(incoming);
  });

  findings.sort(compareFindings);

  return {
    findings,
    report: {
      localFindings: local.length,
      aiRawFindings: drafts.length,
      aiAccepted,
      aiFoldedIntoLocal,
      aiNeedsReview,
      aiRejected: rejections,
      finalFindings: findings.length,
    },
  };
}

/** AI 一条都没保留下来时，「需复核的 AI 结论」必然是 0，故由未接入/失败分支直接构造。 */
function emptyMerge(local: number): MergeReport {
  return {
    localFindings: local,
    aiRawFindings: 0,
    aiAccepted: 0,
    aiFoldedIntoLocal: 0,
    aiNeedsReview: 0,
    aiRejected: [],
    finalFindings: local,
  };
}

/** 条文上下文按「本次真正启用的规则所覆盖的检查项」取，避免把整个知识库塞给模型。 */
function enabledTargets(outcome: RunReviewOutcome): RuleTarget[] {
  return [...new Set(outcome.rulePack.rules.filter((rule) => rule.enabled).map((rule) => rule.target))];
}

/** 带超时的调用：provider 挂起不得拖住本地结果的展示。 */
async function callProvider(
  result: ReviewResult,
  rawText: string,
  provider: AiReviewProvider,
  profile: AiIntegrationProfile,
  targets: RuleTarget[],
): Promise<{ status: AiLayerStatus; response?: AiReviewResponse }> {
  // provider 自己声明的等待上限优先于页面内默认值：代理要等服务端超时+重试跑完，mock 不需要
  const timeoutMs = profile.timeoutMs ?? provider.waitMs ?? AI_DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let fired = false;
  // 页面级取消（改文本、切场景、点「本次不用 AI」）与本层超时共用同一个 signal，
  // 否则用户已经看不到结果了，合同正文还在网络上飞。
  if (profile.signal?.aborted) controller.abort();
  else profile.signal?.addEventListener('abort', () => controller.abort(), { once: true });
  const timer = setTimeout(() => {
    fired = true;
    controller.abort();
  }, timeoutMs);
  const articles = articlesForTargets(targets, profile.kb);
  const request = {
    requestId: result.reviewId,
    contractType: result.contractType,
    partySide: result.partySide,
    rawText,
    clauses: result.clauses.map((c) => ({ id: c.id, heading: c.heading, start: c.start, end: c.end })),
    localFindings: result.findings.map((f) => ({
      ruleId: f.ruleId,
      decision: f.decision,
      start: f.start,
      end: f.end,
      ...(f.riskCategory ? { riskCategory: f.riskCategory } : {}),
    })),
    legalArticles: articles.map((a) => ({ id: a.id, citation: `《${a.lawName}》${a.article}`, text: a.text, status: a.status })),
    egress: provider.egress,
    signal: controller.signal,
  };
  try {
    const response = await Promise.race([
      provider.review(request),
      new Promise<'aborted'>((resolve) => {
        if (controller.signal.aborted) resolve('aborted');
        else controller.signal.addEventListener('abort', () => resolve('aborted'), { once: true });
      }),
    ]);
    if (response === 'aborted') return { status: 'timeout' };
    if ('status' in response && response.status !== 'ok') return { status: response.status };
    if (!Array.isArray(response.findings)) return { status: 'invalid' };
    return { status: 'ok', response };
  } catch {
    return { status: fired ? 'timeout' : 'failed' };
  } finally {
    clearTimeout(timer);
  }
}

/** 把各种未完成状态统一翻译成能力受限声明——硬条件：AI 未跑成时不得给出「无风险」印象。 */
export function capabilityNotices(status: AiLayerStatus, merge: MergeReport, truncated?: boolean): CapabilityNotice[] {
  if (status === 'off') {
    return [{ level: 'info', text: '本次为本地三层审查，未启用 AI 增强：确定性逻辑校验、规则引擎、跨条款关联。' }];
  }
  if (status === 'ok') {
    const notices: CapabilityNotice[] = [
      {
        level: truncated ? 'warn' : 'info',
        text:
          `AI 增强已完成：新增 ${merge.aiAccepted} 条、并入本地结论 ${merge.aiFoldedIntoLocal} 条、` +
          `丢弃 ${merge.aiRejected.length} 条无法核验的结论。` +
          (truncated ? '返回内容被截断，AI 部分可能不完整。' : ''),
      },
    ];
    if (merge.aiRejected.length > 0) {
      notices.push({ level: 'warn', text: '被丢弃的 AI 结论连同原因写入本次审查报告，未静默忽略。' });
    }
    return notices;
  }
  if (status === 'truncated' && merge.aiAccepted > 0) {
    return [
      {
        level: 'warn',
        text:
          `AI 返回被截断，结论可能不完整：本次已并入 ${merge.aiAccepted} 条，其余检查未完成，` +
          '不能据此认为合同不存在其他风险。',
      },
    ];
  }
  return [
    {
      level: 'warn',
      text:
        `${STATUS_TEXT[status]}。本报告只覆盖本地三层已执行的检查，` +
        'AI 增强部分未完成，不能据此认为合同不存在其他风险。',
    },
  ];
}

/**
 * 对外唯一入口（B 的页面调用它，不直接调 provider）：
 * 本地三层已由 `runReview` 跑完，这里按开关叠加 AI 增强并给出合并列表。
 */
export async function integrateReview(
  outcome: RunReviewOutcome,
  rawText: string,
  profile: AiIntegrationProfile,
): Promise<IntegratedReview> {
  const localCount = outcome.result.findings.length;
  const build = (
    status: AiLayerStatus,
    findings: IntegratedFinding[],
    merge: MergeReport,
    options: { aiLabel?: string; truncated?: boolean; aiSummary?: string },
  ): IntegratedReview => {
    const event = newEvent(
      outcome.result.reviewId,
      'review',
      status === 'ok' ? 'success' : 'warning',
      status === 'ok'
        ? `AI 增强层：新增 ${merge.aiAccepted} 条，并入 ${merge.aiFoldedIntoLocal} 条，丢弃 ${merge.aiRejected.length} 条（合并后共 ${merge.finalFindings} 条）`
        : `AI 增强层：${STATUS_TEXT[status]}，本地 ${localCount} 条结论保持不变`,
      {
        aiStatus: status,
        aiAccepted: merge.aiAccepted,
        aiFoldedIntoLocal: merge.aiFoldedIntoLocal,
        aiNeedsReview: merge.aiNeedsReview,
        aiRejected: merge.aiRejected.length,
        finalFindings: merge.finalFindings,
        aiEgress: profile.provider?.egress ?? 'local',
        ...(options.aiLabel ? { aiLabel: options.aiLabel } : {}),
      },
    );
    return {
      result: outcome.result,
      findings,
      coverage: {
        logic: outcome.result.coverage?.logic ?? 0,
        rule: outcome.result.coverage?.rule ?? 0,
        semantic: outcome.result.coverage?.semantic ?? 0,
        ai: merge.aiAccepted,
      },
      aiStatus: status,
      ...(options.aiLabel ? { aiLabel: options.aiLabel } : {}),
      ...(options.aiSummary ? { aiSummary: options.aiSummary } : {}),
      merge,
      capability: capabilityNotices(status, merge, options.truncated),
      events: [event],
    };
  };

  if (profile.mode === 'off') return build('off', localOnly(outcome), emptyMerge(localCount), {});
  const provider = profile.provider;
  if (!provider) return build('no_provider', localOnly(outcome), emptyMerge(localCount), {});
  if (provider.egress === 'server' && !profile.consent) {
    return build('consent_required', localOnly(outcome), emptyMerge(localCount), { aiLabel: provider.label });
  }
  const maxChars = provider.maxInputChars ?? AI_MAX_INPUT_CHARS;
  if (rawText.length > maxChars) {
    // 不静默截断正文再调用：那会让「AI 说没问题」建立在半份合同上
    return build('truncated', localOnly(outcome), emptyMerge(localCount), { aiLabel: provider.label, truncated: true });
  }

  const call = await callProvider(outcome.result, rawText, provider, profile, enabledTargets(outcome));
  if (call.status !== 'ok' || !call.response) {
    return build(call.status, localOnly(outcome), emptyMerge(localCount), { aiLabel: provider.label });
  }
  const merged = mergeAiFindings(outcome.result.findings, call.response.findings, rawText, provider, profile);
  // 模型名由响应回传，界面据此记录「实际调用的模型」，而不是只写 provider 的静态标签
  const aiLabel = call.response.model ? `${provider.label} · ${call.response.model}` : provider.label;
  return build(call.response.truncated ? 'truncated' : 'ok', merged.findings, merged.report, {
    aiLabel,
    truncated: call.response.truncated,
    aiSummary: call.response.summary,
  });
}
