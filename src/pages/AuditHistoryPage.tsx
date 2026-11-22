import { useState } from 'react';
import type { AuditRecord } from '../audit/types';
import { isLegacyRecord, listReviewRecords } from '../audit/history';
import { exportReviewRecord, verifyExportJson } from '../audit/export';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';
import { AuditTimeline } from '../components/AuditTimeline';
import { countDecisions, filterRecords, sortBySavedAtDesc, type RecordFilter } from '../components/auditView';

const FILTER_LABEL: Record<RecordFilter, string> = {
  all: '全部记录',
  manufacturing_procurement: '制造业采购合同',
  employment: '劳动合同',
  legacy: '旧版本数据',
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

/** B-04 审计历史页：真实本地记录、类型筛选、事件时间轴、导出与完整性校验。 */
export function AuditHistoryPage() {
  const [initial] = useState(readRecords);
  const [records, setRecords] = useState<AuditRecord[]>(initial.records);
  const [storageError, setStorageError] = useState<string | null>(initial.error);
  const [filter, setFilter] = useState<RecordFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [lastExport, setLastExport] = useState('');
  const [pasteText, setPasteText] = useState('');

  function refresh() {
    const next = readRecords();
    setRecords(next.records);
    setStorageError(next.error);
  }

  async function exportRecord(recordId: string) {
    try {
      const text = await exportReviewRecord(recordId);
      setLastExport(text);
      downloadJson(text, `contractguard-${recordId.slice(0, 8)}.json`);
      setNotice({ ok: true, text: '已导出 JSON。可用下方「校验最近导出」验证完整性。' });
    } catch (error) {
      setNotice({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  }

  async function verify(text: string) {
    const outcome = await verifyExportJson(text);
    setNotice(
      outcome.ok
        ? { ok: true, text: '校验通过：SHA-256 摘要与记录内容一致。' }
        : { ok: false, text: `校验失败：${outcome.reason}` },
    );
  }

  const visible = filterRecords(records, filter);

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold">审计历史</h1>
        <p className="mt-1 text-sm text-slate-500">
          当前设备浏览器本地记录（最多 50 条），不跨设备同步；不保存完整合同原文。SHA-256
          摘要仅用于导出文件完整性校验，不具备法律存证效力。
        </p>
      </header>

      {storageError && (
        <p role="alert" className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {storageError}
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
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

      {visible.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
          {records.length === 0
            ? '暂无历史记录：先在工作台完成一次审查，并在结果页点击「保存审计记录」。'
            : '该筛选条件下没有记录。'}
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((r) => {
            const counts = countDecisions(r);
            const legacy = isLegacyRecord(r);
            const expanded = expandedId === r.recordId;
            return (
              <li key={r.recordId} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-slate-500">{new Date(r.savedAt).toLocaleString()}</span>
                  <span className={legacy ? 'rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600' : 'font-medium'}>
                    {legacy ? '旧版本数据 / 未知合同类型' : contractTypeLabel[r.result.contractType]}
                  </span>
                  {!legacy && <span className="text-xs text-slate-500">{partySideLabel[r.result.partySide]}</span>}
                  <span className="text-xs text-slate-500">规则 v{r.rulePack.version}</span>
                  <span className="text-xs text-slate-500">
                    命中 {counts.hit} · 复核 {counts.needsReview} · 通过 {counts.pass}
                  </span>
                  <div className="ml-auto flex gap-2">
                    <button
                      type="button"
                      className="text-blue-600 hover:underline"
                      onClick={() => setExpandedId(expanded ? null : r.recordId)}
                    >
                      {expanded ? '收起详情' : '查看详情'}
                    </button>
                    <button type="button" className="text-blue-600 hover:underline" onClick={() => exportRecord(r.recordId)}>
                      导出 JSON
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-3 grid grid-cols-1 gap-4 border-t border-slate-100 pt-3 md:grid-cols-2">
                    <div>
                      <h3 className="mb-2 text-sm font-semibold">执行事件（真实发生）</h3>
                      <AuditTimeline events={r.events} />
                    </div>
                    <div>
                      <h3 className="mb-2 text-sm font-semibold">结果摘要</h3>
                      <p className="mb-2 text-xs text-slate-400">
                        历史不保存完整原文，以下仅为审查时留下的短引文与结论。
                      </p>
                      <ul className="max-h-64 space-y-2 overflow-auto text-sm">
                        {r.result.findings.map((f) => (
                          <li key={f.id} className="rounded border border-slate-100 p-2">
                            <span className="text-xs text-slate-400">
                              {DECISION_LABEL[f.decision]} · {f.ruleId}
                            </span>
                            {f.quote && <p className="mt-1 text-slate-700">「{f.quote}」</p>}
                            <p className="mt-1 text-slate-600">{f.reason}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="font-semibold">导出完整性校验</h2>
        <p className="mt-1 text-xs text-slate-400">
          粘贴导出的 JSON 即可校验；改动其中任何字段后再校验，应当失败。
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
    </div>
  );
}
