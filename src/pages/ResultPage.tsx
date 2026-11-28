import { useMemo, useState } from 'react';
import type { RunReviewOutcome } from '../app/reviewFlow';
import type { Decision } from '../types/contract';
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
}

/** B-02 审查结果页：桌面双栏 / 手机单栏，左原文右结果，全部由 ReviewResult 驱动。 */
export function ResultPage({ outcome, reviewedText, rulesChanged = false, onRerun, onBack, onRecordSaved }: Props) {
  const { result, rulePack } = outcome;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'all' | Decision>('all');

  const locatableIds = useMemo(() => getLocatableIds(reviewedText, result.findings), [reviewedText, result.findings]);
  const ruleNames = useMemo(() => new Map(rulePack.rules.map((r) => [r.id, r.name])), [rulePack]);

  const hitCount = result.findings.filter((f) => f.decision === 'hit').length;
  const reviewCount = result.findings.filter((f) => f.decision === 'needs_review').length;
  const passCount = result.findings.filter((f) => f.decision === 'pass').length;

  const visibleFindings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return result.findings.filter((f) => {
      if (decisionFilter !== 'all' && f.decision !== decisionFilter) return false;
      if (!q) return true;
      const name = ruleNames.get(f.ruleId) ?? f.ruleId;
      return `${name} ${f.ruleId} ${f.quote ?? ''} ${f.reason} ${f.suggestion}`.toLowerCase().includes(q);
    });
  }, [result.findings, query, decisionFilter, ruleNames]);

  const isFiltering = query.trim().length > 0 || decisionFilter !== 'all';

  function saveRecord() {
    try {
      // 必须使用本次审查锁定的规则快照，而不是界面编辑中的副本
      saveReviewRecord(result, outcome.rulePack, outcome.events);
      setSaveNotice({ ok: true, text: '已保存到本机浏览器审计历史（不含完整合同原文）。' });
      onRecordSaved?.();
    } catch (error) {
      setSaveNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  }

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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SourceHighlighter
          rawText={reviewedText}
          findings={result.findings}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="font-semibold">检查结果（{result.findings.length} 项）</h2>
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
                { key: 'all', label: '全部', count: result.findings.length },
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
                />
              ))}
            </ul>
          )}
        </section>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        以上为规则初筛结果，不构成法律意见；「需人工复核」表示证据不足，并非已证实违法或条款缺失。
      </p>
    </div>
  );
}
