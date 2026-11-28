import { useEffect, useState } from 'react';
import type { AuditRecord } from '../audit/types';
import { deleteReviewRecords, isLegacyRecord, listReviewRecords } from '../audit/history';
import { exportReviewRecords, verifyExportJson } from '../audit/export';
import { AI_LAYER_LABEL } from '../app/aiIntegration';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';
import { AuditTimeline } from '../components/AuditTimeline';
import { countDecisions, applyRecordView, sortBySavedAtDesc, type RecordFilter, type RiskProfile } from '../components/auditView';

const FILTER_LABEL: Record<RecordFilter, string> = {
  all: '全部记录',
  manufacturing_procurement: '制造业采购合同',
  employment: '劳动合同',
  legacy: '旧版本数据',
};

const PROFILE_LABEL: Record<RiskProfile, string> = {
  all: '全部',
  has_hit: '含命中',
  has_review: '含需复核',
  clean: '全通过',
};

const DECISION_LABEL = { hit: '命中风险', needs_review: '需人工复核', pass: '检查通过' } as const;

function downloadJson(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function readRecords(): { records: AuditRecord[]; error: string | null } {
  try {
    return { records: sortBySavedAtDesc(listReviewRecords()), error: null };
  } catch (error) {
    return { records: [], error: error instanceof Error ? error.message : String(error) };
  }
}

interface Props {
  /** 记录增删后通知外壳刷新左侧栏「最近记录」。 */
  onRecordsChanged?: () => void;
  /** 从左侧栏「最近记录」点入：自动展开该条详情并滚动到可见。 */
  focusRecordId?: string | null;
}

/** B-04 审计历史页：真实本地记录、筛选搜索、事件时间轴、批量导出与删除、完整性校验。 */
export function AuditHistoryPage({ onRecordsChanged, focusRecordId = null }: Props) {
  const [initial] = useState(readRecords);
  const [records, setRecords] = useState<AuditRecord[]>(initial.records);
  const [storageError, setStorageError] = useState<string | null>(initial.error);
  const [filter, setFilter] = useState<RecordFilter>('all');
  const [profile, setProfile] = useState<RiskProfile>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  // 删除是破坏性操作：单条与批量统一弹出确认对话框，确认后才真正删除
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [lastExport, setLastExport] = useState('');
  const [pasteText, setPasteText] = useState('');

  function reload(): AuditRecord[] {
    const next = readRecords();
    setRecords(next.records);
    setStorageError(next.error);
    return next.records;
  }

  function refresh() {
    reload();
  }

  function toggleSelected(recordId: string) {
    setSelected((s) => (s.includes(recordId) ? s.filter((id) => id !== recordId) : [...s, recordId]));
  }

  const visible = applyRecordView(records, filter, profile, query);
  const visibleIds = visible.map((r) => r.recordId);
  const allVisibleSelected = visible.length > 0 && visibleIds.every((id) => selected.includes(id));

  function toggleAllVisible() {
    setSelected(allVisibleSelected ? selected.filter((id) => !visibleIds.includes(id)) : [...new Set([...selected, ...visibleIds])]);
  }

  function deleteSelected(ids: string[]) {
    try {
      const removed = deleteReviewRecords(ids);
      const rest = reload();
      const alive = new Set(rest.map((r) => r.recordId));
      setSelected((s) => s.filter((id) => alive.has(id)));
      setDeleteTargets(null);
      setNotice({ ok: true, text: `已删除 ${removed} 条本地记录，其余记录不受影响。` });
      onRecordsChanged?.();
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  }

  async function exportSelected() {
    try {
      const text = await exportReviewRecords(selected);
      setLastExport(text);
      downloadJson(text, `contractguard-audit-${selected.length}-records.json`);
      setNotice({ ok: true, text: `已导出 ${selected.length} 条记录（JSON 数组）。可用下方「校验最近导出」验证完整性。` });
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  }

  async function verify(text: string) {
    const outcome = await verifyExportJson(text);
    setNotice(
      outcome.ok
        ? { ok: true, text: `校验通过：${outcome.records.length} 条记录的 SHA-256 摘要与内容一致。` }
        : { ok: false, text: `校验失败：${outcome.reason}` },
    );
  }

  const isFiltering = query.trim().length > 0 || profile !== 'all' || filter !== 'all';

  // 删除确认弹窗打开期间：Esc 取消
  useEffect(() => {
    if (!deleteTargets) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDeleteTargets(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTargets]);

  // 侧栏点入：若目标被当前筛选挡住则先清除筛选，再展开详情并滚动到该条
  useEffect(() => {
    if (!focusRecordId) return;
    if (!records.some((r) => r.recordId === focusRecordId)) return;
    if (!visible.some((r) => r.recordId === focusRecordId)) {
      setFilter('all');
      setProfile('all');
      setQuery('');
    }
    setExpandedId(focusRecordId);
    const timer = setTimeout(() => {
      document.getElementById(`record-${focusRecordId}`)?.scrollIntoView({ block: 'start' });
    }, 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRecordId]);

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold">审计历史</h1>
        <p className="mt-1 text-sm text-slate-500">
          当前设备浏览器本地记录（最多 50 条），不跨设备同步；不保存完整合同原文。SHA-256
          摘要仅用于导出文件完整性校验，不具备法律存证效力。删除后不可恢复。
        </p>
      </header>

      {storageError && (
        <p role="alert" className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {storageError}
        </p>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索合同类型 / 规则 / 引文 / 事件…"
          aria-label="搜索审计记录"
          className="min-w-40 flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
        />
        <div className="flex flex-wrap gap-1" role="group" aria-label="按风险构成筛选">
          {(Object.keys(PROFILE_LABEL) as RiskProfile[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={profile === key}
              onClick={() => setProfile(key)}
              className={`rounded border px-2 py-1 text-xs ${
                profile === key
                  ? 'border-blue-500 bg-blue-50 font-medium text-blue-700'
                  : 'border-slate-300 text-slate-600 hover:border-blue-400'
              }`}
            >
              {PROFILE_LABEL[key]}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <label className="text-slate-600">
          筛选
          <select
            className="ml-2 rounded border border-slate-300 bg-white px-2 py-1"
            value={filter}
            onChange={(e) => setFilter(e.target.value as RecordFilter)}
          >
            {(Object.keys(FILTER_LABEL) as RecordFilter[]).map((key) => (
              <option key={key} value={key}>
                {FILTER_LABEL[key]}
              </option>
            ))}
          </select>
        </label>
        {isFiltering && (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">筛选中 {visible.length} 条</span>
        )}
        <span className="text-slate-400">
          {visible.length}/{records.length} 条
        </span>
        <button
          type="button"
          className="ml-auto rounded border border-slate-300 px-3 py-1 hover:border-blue-400"
          onClick={refresh}
        >
          刷新列表
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
        <label className="flex items-center gap-2 text-slate-600">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            onChange={toggleAllVisible}
            aria-label="全选当前列表中的记录"
            disabled={visible.length === 0}
          />
          全选当前 {visible.length} 条
        </label>
        <span className="text-xs text-slate-500">已选 {selected.length} 条</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1 hover:border-blue-400 hover:text-blue-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
            disabled={selected.length === 0}
            onClick={exportSelected}
          >
            导出选中 JSON
          </button>
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1 hover:border-red-400 hover:text-red-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
            disabled={selected.length === 0}
            onClick={() => setDeleteTargets(selected)}
          >
            删除选中
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
          {records.length === 0
            ? '暂无历史记录：先在工作台完成一次审查，并在结果页点击「保存审计记录」。'
            : '没有匹配的记录，换个关键词或清除筛选条件。'}
        </p>
      ) : (
        <ul className="cg-records space-y-2">
          {visible.map((r) => {
            const counts = countDecisions(r);
            const legacy = isLegacyRecord(r);
            const expanded = expandedId === r.recordId;
            return (
              <li key={r.recordId} id={`record-${r.recordId}`} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.includes(r.recordId)}
                    onChange={() => toggleSelected(r.recordId)}
                    aria-label={`选择 ${new Date(r.savedAt).toLocaleString()} 的记录`}
                  />
                  <span className="text-slate-500">{new Date(r.savedAt).toLocaleString()}</span>
                  <span className={legacy ? 'rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600' : 'font-medium'}>
                    {legacy ? '旧版本数据 / 未知合同类型' : contractTypeLabel[r.result.contractType]}
                  </span>
                  {!legacy && <span className="text-xs text-slate-500">{partySideLabel[r.result.partySide]}</span>}
                  <span className="text-xs text-slate-500">规则 v{r.rulePack.version}</span>
                  {r.result.ai && (
                    <span className="text-xs text-slate-500">
                      AI 增强 {r.result.ai.merge.aiAccepted + r.result.ai.merge.aiFoldedIntoLocal} 条 · {AI_LAYER_LABEL[r.result.ai.aiStatus]}
                      {r.result.ai.aiLabel ? ` · ${r.result.ai.aiLabel}` : ''}
                      {r.result.ai.merge.aiRejected.length > 0 ? ` · 丢弃 ${r.result.ai.merge.aiRejected.length} 条` : ''}
                    </span>
                  )}
                  <span className="text-xs text-slate-500">
                    {counts.hit + counts.needsReview + counts.pass === 0
                      ? '未形成有效审查结论'
                      : `命中 ${counts.hit} · 复核 ${counts.needsReview} · 通过 ${counts.pass}`}
                  </span>
                  <div className="ml-auto flex gap-2">
                    <button
                      type="button"
                      className="text-blue-600 hover:underline"
                      onClick={() => setExpandedId(expanded ? null : r.recordId)}
                    >
                      {expanded ? '收起详情' : '查看详情'}
                    </button>
                    <button
                      type="button"
                      className="text-red-600 hover:underline"
                      onClick={() => setDeleteTargets([r.recordId])}
                    >
                      删除
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <h3 className="mb-2 text-sm font-semibold">正文详情</h3>
                    <p className="mb-2 text-xs text-slate-500">
                      历史不保存完整原文，以下仅为审查时留下的短引文与结论。
                    </p>
                    <ul className="max-h-64 space-y-2 overflow-auto text-sm">
                      {r.result.findings.map((f) => (
                        <li key={f.id} className="rounded border border-slate-100 p-2">
                          <span className="text-xs text-slate-500">
                            {DECISION_LABEL[f.decision]} · {f.ruleId}
                          </span>
                          {f.quote && <p className="mt-1 text-slate-700">「{f.quote}」</p>}
                          <p className="mt-1 text-slate-600">{f.reason}</p>
                        </li>
                      ))}
                    </ul>
                    <h3 className="mb-2 mt-4 text-sm font-semibold">执行事件（真实发生）</h3>
                    <AuditTimeline events={r.events} layout="horizontal" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="font-semibold">导出完整性校验</h2>
        <p className="mt-1 text-xs text-slate-500">
          粘贴导出的 JSON（单条对象或批量数组）即可校验；SHA-256 摘要覆盖记录内容本身，改动记录中任何字段后再校验应当失败（导出时间等外层字段不在摘要范围内）。
        </p>
        <div className="mt-3 flex flex-wrap items-start gap-2 text-sm">
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
            disabled={!lastExport}
            onClick={() => verify(lastExport)}
          >
            校验最近导出
          </button>
          <textarea
            className="h-20 min-w-52 flex-1 rounded border border-slate-300 p-2 text-xs"
            placeholder="粘贴导出 JSON 内容"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
            disabled={!pasteText.trim()}
            onClick={() => verify(pasteText)}
          >
            校验粘贴内容
          </button>
        </div>
        {notice && (
          <p
            role="status"
            className={`mt-3 rounded border p-2 text-sm ${
              notice.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {notice.text}
          </p>
        )}
      </section>

      {deleteTargets && (
        <div
          role="presentation"
          className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setDeleteTargets(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cg-delete-title"
            className="cg-fade-up w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="cg-delete-title" className="text-base font-semibold">
              确认删除 {deleteTargets.length} 条审计记录？
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              记录仅存于本机浏览器，删除后不可恢复；已完成的审查结果与导出文件不受影响。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                className="rounded border border-slate-300 px-4 py-1.5 text-sm hover:border-blue-400"
                onClick={() => setDeleteTargets(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="rounded bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700"
                onClick={() => deleteSelected(deleteTargets)}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
