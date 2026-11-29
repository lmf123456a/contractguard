import { useMemo, useState } from 'react';
import type { RunReviewOutcome } from '../app/reviewFlow';
import type { Decision, ReviewResult } from '../types/contract';
import type { IntegratedReview } from '../types/integration';
import type { AiAggregate, RecordedResult } from '../audit/types';
import { AI_LAYER_LABEL, asIntegrated } from '../app/aiIntegration';
import { legalKb } from '../app/legalKb';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';
import { saveReviewRecord } from '../audit/history';
import { SourceHighlighter } from '../components/SourceHighlighter';
import { FindingCard } from '../components/FindingCard';
import { getLocatableIds } from '../components/highlight';

interface Props {
  outcome: RunReviewOutcome;
  /** 审查时的原始文本；后续工作台编辑不影响本次结果与偏移。 */
  reviewedText: string;
  /** 审查后规则被保存过新版本：提示重新审查，不自动改动本结果。 */
  rulesChanged?: boolean;
  onRerun?: () => void;
  onBack: () => void;
  /** 保存审计记录成功后通知外壳刷新左侧栏「最近记录」。 */
  onRecordSaved?: () => void;
  /** AI 增强层产物；未启用或未跑完时为空，页面退回纯本地结论。 */
  integrated?: IntegratedReview | null;
  /** 用户已开启 AI 开关（不代表已授权上传）。 */
  aiRequested?: boolean;
  aiConsented?: boolean;
  /** AI 层正在执行：结果区要显示真实加载态，而不是空白。 */
  aiRunning?: boolean;
  onGrantConsent?: () => void;
  onRetryAi?: () => void;
  onDropAi?: () => void;
}

/** B-02 审查结果页：桌面双栏 / 手机单栏，左原文右结果，全部由 ReviewResult 驱动。 */
export function ResultPage({
  outcome,
  reviewedText,
  rulesChanged = false,
  onRerun,
  onBack,
  onRecordSaved,
  integrated = null,
  aiRequested = false,
  aiConsented = false,
  aiRunning = false,
  onGrantConsent,
  onRetryAi,
  onDropAi,
}: Props) {
  const { result, rulePack } = outcome;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'all' | Decision>('all');

  // 合并列表由 A 的接缝给出（含来源标识与 AI 溯源）；未启用 AI 时逐条等价于本地结果
  const findings = useMemo(
    () => integrated?.findings ?? asIntegrated(result.findings),
    [integrated, result.findings],
  );
  const locatableIds = useMemo(() => getLocatableIds(reviewedText, findings), [reviewedText, findings]);
  const ruleNames = useMemo(() => new Map(rulePack.rules.map((r) => [r.id, r.name])), [rulePack]);

  const hitCount = findings.filter((f) => f.decision === 'hit').length;
  const reviewCount = findings.filter((f) => f.decision === 'needs_review').length;
  const passCount = findings.filter((f) => f.decision === 'pass').length;
  const merge = integrated?.merge;

  const visibleFindings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return findings.filter((f) => {
      if (decisionFilter !== 'all' && f.decision !== decisionFilter) return false;
      if (!q) return true;
      const name = f.title ?? ruleNames.get(f.ruleId) ?? f.ruleId;
      return `${name} ${f.ruleId} ${f.quote ?? ''} ${f.reason} ${f.suggestion}`.toLowerCase().includes(q);
    });
  }, [findings, query, decisionFilter, ruleNames]);

  const isFiltering = query.trim().length > 0 || decisionFilter !== 'all';

  // 保存必须落「用户当时看到的口径」：合并列表与各层计数一起进记录，
  // 否则历史重开后比屏幕上少几条 AI 结论，AI 状态与丢弃统计也一并消失。
  const integratedAi = useMemo<AiAggregate | undefined>(() => {
    if (!integrated) return undefined;
    return {
      aiStatus: integrated.aiStatus,
      merge: integrated.merge,
      capability: integrated.capability,
      ...(integrated.aiLabel ? { aiLabel: integrated.aiLabel } : {}),
      ...(integrated.aiSummary ? { aiSummary: integrated.aiSummary } : {}),
    };
  }, [integrated]);
  const savedResult = useMemo<ReviewResult | RecordedResult>(
    () => (integrated ? { ...result, findings: integrated.findings, coverage: integrated.coverage } : result),
    [result, integrated],
  );

  function saveRecord() {
    try {
      // 规则快照必须是本次审查锁定的版本，而不是界面编辑中的副本；AI 层事件一并写入审计时间轴
      saveReviewRecord(savedResult, rulePack, [...outcome.events, ...(integrated?.events ?? [])], undefined, integratedAi);
      setSaveNotice({ ok: true, text: '已保存到本机浏览器审计历史（不含完整合同原文）。' });
      onRecordSaved?.();
    } catch (error) {
      setSaveNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  }

  const aiRejected = merge?.aiRejected ?? [];
  const aiRetryable = integrated !== null && !aiRunning && !['ok', 'consent_required'].includes(integrated.aiStatus);

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded border border-slate-300 px-3 py-1 text-sm hover:border-blue-500"
          onClick={onBack}
        >
          ← 返回工作台
        </button>
        <h1 className="text-xl font-semibold">审查结果</h1>
        <span className="text-sm text-slate-500">
          {contractTypeLabel[result.contractType]} · {partySideLabel[result.partySide]} · 规则包 {result.rulePackId} v
          {result.ruleVersion} · {new Date(result.createdAt).toLocaleString()}
        </span>
        <div className="ml-auto flex gap-2 text-sm">
          <span className="rounded bg-red-50 px-2 py-1 text-red-700">命中 {hitCount}</span>
          <span className="rounded bg-amber-50 px-2 py-1 text-amber-700">需复核 {reviewCount}</span>
          <span className="rounded bg-emerald-50 px-2 py-1 text-emerald-700">通过 {passCount}</span>
        </div>
      </header>

      {rulesChanged && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          <span>规则已变更：本结果仍基于审查时锁定的 v{result.ruleVersion} 规则快照。如需按新规则生效，请重新审查。</span>
          {onRerun && (
            <button
              type="button"
              className="ml-auto rounded border border-amber-500 px-3 py-1 text-xs font-medium hover:bg-amber-100"
              onClick={onRerun}
            >
              用新规则重新审查
            </button>
          )}
        </div>
      )}

      {result.coverage && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className="text-slate-500">本次执行：</span>
          <span className="rounded border border-slate-200 px-2 py-0.5">确定性计算 {result.coverage.logic} 项</span>
          <span className="rounded border border-slate-200 px-2 py-0.5">规则引擎 {result.coverage.rule} 项</span>
          <span className="rounded border border-slate-200 px-2 py-0.5">跨条款关联 {result.coverage.semantic} 项</span>
          {integrated && (
            <span
              className={`rounded border px-2 py-0.5 ${
                integrated.aiStatus === 'ok' || integrated.aiStatus === 'truncated'
                  ? 'border-violet-300 bg-violet-50 text-violet-700'
                  : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              AI 增强 {integrated.coverage.ai} 条（{AI_LAYER_LABEL[integrated.aiStatus]}
              {integrated.aiLabel ? ` · ${integrated.aiLabel}` : ''}）
            </span>
          )}
          {aiRequested && !integrated && (
            <span className="rounded border border-slate-200 px-2 py-0.5 text-slate-500">
              AI 增强{aiRunning ? '进行中…' : aiConsented ? '待执行' : '未授权'}
            </span>
          )}
          {!aiRequested && !integrated && (
            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-500">
              AI 增强未启用 · 正文未离开本机
            </span>
          )}
        </div>
      )}
      {result.coverage && result.coverage.semantic === 0 && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          能力受限提示：本次没有执行任何跨条款关联检查（该层规则被停用，或规则包未包含此类规则）。
          以下结论只覆盖已执行的检查层，<span className="font-medium">不能据此认为合同不存在其他风险</span>。
        </div>
      )}
      {!result.coverage && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          本结果由较早版本的引擎产出（未记录分层执行情况），仅包含规则引擎结论；如需分层覆盖，请重新审查。
        </div>
      )}

      {/* AI 增强层状态区：加载、待授权、失败都必须显式说出来，不做静默降级 */}
      {aiRequested && aiRunning && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm text-violet-800"
        >
          <span className="inline-flex h-3.5 w-3.5 animate-spin rounded-full border-2 border-violet-400 border-t-transparent" />
          <span>AI 增强审查进行中，下方为已完成的本地三层结果；AI 结论稍后追加，不会覆盖本地判定。</span>
          {onDropAi && (
            <button
              type="button"
              className="ml-auto rounded border border-violet-400 px-3 py-1 text-xs hover:bg-violet-100"
              onClick={onDropAi}
            >
              本次不使用 AI
            </button>
          )}
        </div>
      )}
      {aiRequested && !aiConsented && !integrated && !aiRunning && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          <p className="font-medium">AI 增强审查未执行：合同正文尚未获准上传。</p>
          <p className="mt-1 text-xs">
            当前展示的是本地三层审查结果，未调用任何模型、未发送任何文本。启用 AI 需要把合同正文发送给本项目的审查服务并转发至第三方模型。
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {onGrantConsent && (
              <button
                type="button"
                className="rounded border border-amber-500 bg-white px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                onClick={onGrantConsent}
              >
                同意上传并执行 AI 增强审查
              </button>
            )}
            {onDropAi && (
              <button
                type="button"
                className="rounded border border-slate-300 bg-white px-3 py-1 text-xs text-slate-600 hover:border-slate-400"
                onClick={onDropAi}
              >
                保持仅本地审查
              </button>
            )}
          </div>
        </div>
      )}
      {integrated && integrated.capability.length > 0 && (
        <div className="mb-4 space-y-2">
          {integrated.capability.map((notice, i) => (
            <p
              key={i}
              className={`rounded-lg border p-3 text-sm ${
                notice.level === 'warn'
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              {notice.text}
            </p>
          ))}
          {aiRetryable && onRetryAi && (
            <button
              type="button"
              className="rounded border border-violet-400 px-3 py-1 text-xs font-medium text-violet-700 hover:bg-violet-50"
              onClick={onRetryAi}
            >
              重试 AI 增强审查（本地结果不受影响）
            </button>
          )}
        </div>
      )}
      {integrated?.aiSummary && (
        <div className="mb-4 rounded-lg border border-violet-200 bg-violet-50/60 p-3 text-sm text-slate-700">
          <p className="text-xs font-medium text-violet-700">AI 总体概括（模型生成内容，未经原文校验，不构成结论）</p>
          <p className="mt-1 whitespace-pre-wrap">{integrated.aiSummary}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SourceHighlighter
          rawText={reviewedText}
          findings={findings}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="font-semibold">检查结果（{findings.length} 项）</h2>
            {merge && (
              <span className="text-xs text-slate-500">
                本地 {merge.localFindings} · AI 新增 {merge.aiAccepted}（需复核 {merge.aiNeedsReview}）· 并入本地{' '}
                {merge.aiFoldedIntoLocal} · 丢弃 {merge.aiRejected.length}
              </span>
            )}
            {isFiltering && (
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">筛选中 {visibleFindings.length} 项</span>
            )}
            <button
              type="button"
              className="ml-auto rounded border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:border-blue-400 hover:text-blue-700"
              onClick={saveRecord}
            >
              保存审计记录
            </button>
          </div>
          {saveNotice && (
            <p
              role="status"
              className={`mb-2 rounded border p-2 text-xs ${
                saveNotice.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {saveNotice.text}
            </p>
          )}
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索规则名 / 原文 / 建议…"
              aria-label="搜索风险项"
              className="min-w-40 flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
            />
            <div className="flex flex-wrap gap-1" role="group" aria-label="按结论筛选">
              {([
                { key: 'all', label: '全部', count: findings.length },
                { key: 'hit', label: '命中', count: hitCount },
                { key: 'needs_review', label: '需复核', count: reviewCount },
                { key: 'pass', label: '通过', count: passCount },
              ] as const).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={decisionFilter === opt.key}
                  onClick={() => setDecisionFilter(opt.key)}
                  className={`rounded border px-2 py-1 text-xs ${
                    decisionFilter === opt.key
                      ? 'border-blue-500 bg-blue-50 font-medium text-blue-700'
                      : 'border-slate-300 text-slate-600 hover:border-blue-400'
                  }`}
                >
                  {opt.label}
                  <span className="ml-1 tabular-nums text-slate-500">{opt.count}</span>
                </button>
              ))}
            </div>
          </div>
          {visibleFindings.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
              没有匹配的风险项，换个关键词或点「全部」清除筛选。
            </p>
          ) : (
            <ul className="cg-findings max-h-[32rem] space-y-2 overflow-auto">
              {visibleFindings.map((f) => (
                <FindingCard
                  key={f.id}
                  finding={f}
                  ruleName={ruleNames.get(f.ruleId) ?? f.ruleId}
                  selected={selectedId === f.id}
                  canLocate={locatableIds.has(f.id)}
                  onLocate={setSelectedId}
                  kb={legalKb}
                />
              ))}
            </ul>
          )}
          {aiRejected.length > 0 && (
            <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-600">
              <summary className="cursor-pointer text-slate-700">
                AI 被丢弃的 {aiRejected.length} 条结论及原因（未静默忽略）
              </summary>
              <ul className="mt-2 space-y-1">
                {aiRejected.map((r, i) => (
                  <li key={`${r.clientKey ?? 'x'}-${i}`}>
                    <span className="font-mono text-slate-400">{r.clientKey ?? `#${i + 1}`}</span> {r.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        以上为规则初筛{integrated && integrated.aiStatus === 'ok' ? '与 AI 辅助' : ''}
        结果，不构成法律意见；「需人工复核」表示证据不足，并非已证实违法或条款缺失。
      </p>
    </div>
  );
}
