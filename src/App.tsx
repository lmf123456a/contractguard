import { useMemo, useRef, useState } from 'react';
import type { AuditEvent, Finding, PartySide, ReviewResult, RulePack } from './types/contract';
import type { AuditRecord } from './audit/types';
import { runReview } from './app/reviewFlow';
import { loadDefaultRulePack } from './data/rules/rules';
import { contractSamples, contractTypeLabel, partySideLabel } from './data/samples/samples';
import { isLegacyRecord, listReviewRecords, saveReviewRecord } from './audit/history';
import { exportReviewRecord, verifyExportJson } from './audit/export';

// 首日最小闭环页面：仅用于验证「输入 → 判断 → 显示 → 记录 → 导出」全链路。
// B 的正式实现放在 src/pages/ 与 src/components/，本文件届时替换。
const DECISION_LABEL: Record<Finding['decision'], string> = {
  hit: '命中风险',
  pass: '检查通过',
  needs_review: '需人工复核',
};

function downloadJson(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function readRecords(): AuditRecord[] {
  try {
    return listReviewRecords();
  } catch {
    return [];
  }
}

export default function App() {
  const [rawText, setRawText] = useState(contractSamples[0].text);
  const [partySide, setPartySide] = useState<PartySide>('buyer');
  const [thresholdDays, setThresholdDays] = useState(60);
  const [pack, setPack] = useState<RulePack>(() => loadDefaultRulePack());
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [reviewedPack, setReviewedPack] = useState<RulePack | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [records, setRecords] = useState<AuditRecord[]>(readRecords);
  const [notice, setNotice] = useState('');
  const [lastExport, setLastExport] = useState('');
  const [pasteText, setPasteText] = useState('');
  const highlightRef = useRef<HTMLElement | null>(null);

  const highlights = useMemo(() => {
    if (!result) return [];
    // 检查通过的条款不高亮，避免与风险视觉混淆；缺失项本就没有可靠偏移
    return result.findings.filter(
      (f): f is Finding & { start: number; end: number; quote: string } =>
        f.decision !== 'pass' && f.start !== undefined && f.end !== undefined && typeof f.quote === 'string',
    );
  }, [result]);

  function run(nextPack: RulePack = pack) {
    try {
      const outcome = runReview({ rawText, contractType: 'manufacturing_procurement', partySide, rulePack: nextPack });
      setResult(outcome.result);
      setEvents(outcome.events);
      setReviewedPack(outcome.rulePack);
      setSelectedId(null);
      setNotice('');
    } catch (error) {
      setResult(null);
      setEvents([]);
      setReviewedPack(null);
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  function saveThreshold(days: number) {
    const next: RulePack = {
      ...pack,
      version: pack.version + 1,
      rules: pack.rules.map((r) => (r.kind === 'payment_days_max' ? { ...r, thresholdDays: days } : r)),
    };
    setPack(next);
    setThresholdDays(days);
    run(next);
  }

  function saveCurrent() {
    if (!result || !reviewedPack) return;
    try {
      saveReviewRecord(result, reviewedPack, events);
      setRecords(readRecords());
      setNotice('已保存到本机浏览器历史（不含完整合同原文）。');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  async function exportRecord(recordId: string) {
    try {
      const text = await exportReviewRecord(recordId);
      setLastExport(text);
      downloadJson(text, `contractguard-${recordId.slice(0, 8)}.json`);
      setNotice('已导出 JSON，可用下方「校验最近导出」验证完整性。');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }

  async function verify(text: string) {
    const outcome = await verifyExportJson(text);
    setNotice(outcome.ok ? '校验通过：摘要与记录内容一致。' : `校验失败：${outcome.reason}`);
  }

  function scrollTo(findingId: string) {
    setSelectedId(findingId);
    requestAnimationFrame(() => highlightRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }

  const segments = useMemo(() => {
    if (!result) return [{ text: rawText, findingId: null as string | null }];
    const points = [...highlights].sort((a, b) => a.start - b.start);
    const out: { text: string; findingId: string | null }[] = [];
    let cursor = 0;
    for (const f of points) {
      if (f.start < cursor) continue;
      out.push({ text: rawText.slice(cursor, f.start), findingId: null });
      out.push({ text: rawText.slice(f.start, f.end), findingId: f.id });
      cursor = f.end;
    }
    out.push({ text: rawText.slice(cursor), findingId: null });
    return out;
  }, [result, highlights, rawText]);

  return (
    <div className="mx-auto max-w-6xl p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold">ContractGuard · 首日最小闭环</h1>
        <p className="mt-1 text-sm text-neutral-500">
          仅对合同做风险初筛，依据为模拟企业内部规则，不构成法律审核结论。样例合同均为虚构。
        </p>
      </header>

      <section className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {contractSamples.map((s) => (
          <button
            key={s.id}
            className="rounded border border-neutral-300 bg-white px-3 py-1 hover:border-blue-500"
            onClick={() => {
              setRawText(s.text);
              setResult(null);
              setEvents([]);
              setReviewedPack(null);
            }}
          >
            {s.title}
          </button>
        ))}
        <select
          className="rounded border border-neutral-300 bg-white px-2 py-1"
          value={partySide}
          onChange={(e) => setPartySide(e.target.value as PartySide)}
        >
          {(['buyer', 'supplier'] as PartySide[]).map((side) => (
            <option key={side} value={side} disabled={side === 'supplier'}>
              {partySideLabel[side]}
              {side === 'supplier' ? '（暂未开放）' : ''}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          付款上限
          <input
            className="w-16 rounded border border-neutral-300 px-2 py-1"
            type="number"
            min={1}
            value={thresholdDays}
            onChange={(e) => setThresholdDays(Number(e.target.value))}
          />
          天
        </label>
        <button className="rounded bg-blue-600 px-4 py-1 text-white hover:bg-blue-700" onClick={() => run()}>
          开始审查
        </button>
        <button
          className="rounded border border-blue-600 px-4 py-1 text-blue-700 hover:bg-blue-50"
          onClick={() => saveThreshold(thresholdDays)}
        >
          保存为新版本并重跑
        </button>
        <button
          className="rounded border border-emerald-600 px-4 py-1 text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
          disabled={!result}
          onClick={saveCurrent}
        >
          保存本次记录
        </button>
        <span className="text-neutral-500">
          规则包 {pack.id} v{pack.version}
        </span>
      </section>

      {notice && <p className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm">{notice}</p>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <article className="rounded border border-neutral-200 bg-white p-4">
          <h2 className="mb-2 font-medium">合同原文</h2>
          {result ? (
            <div className="max-h-[28rem] overflow-auto whitespace-pre-wrap text-sm leading-6">
              {segments.map((seg, i) =>
                seg.findingId ? (
                  <mark
                    key={i}
                    ref={seg.findingId === selectedId ? highlightRef : undefined}
                    className={seg.findingId === selectedId ? 'contract-selected' : 'contract-hit'}
                  >
                    {seg.text}
                  </mark>
                ) : (
                  <span key={i}>{seg.text}</span>
                ),
              )}
            </div>
          ) : (
            <textarea
              className="h-[28rem] w-full rounded border border-neutral-300 p-2 text-sm"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
          )}
        </article>

        <div className="space-y-4">
          <article className="rounded border border-neutral-200 bg-white p-4">
            <h2 className="mb-2 font-medium">审查结果</h2>
            {!result && <p className="text-sm text-neutral-500">尚未运行审查。</p>}
            {result && (
              <ul className="space-y-2 text-sm">
                {result.findings.map((f) => (
                  <li key={f.id} className="rounded border border-neutral-200 p-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={
                          f.decision === 'hit'
                            ? 'rounded bg-red-100 px-2 py-0.5 text-red-700'
                            : f.decision === 'needs_review'
                              ? 'rounded bg-amber-100 px-2 py-0.5 text-amber-700'
                              : 'rounded bg-emerald-100 px-2 py-0.5 text-emerald-700'
                        }
                      >
                        {DECISION_LABEL[f.decision]}
                      </span>
                      <span className="text-neutral-500">{f.ruleId}</span>
                      {f.start !== undefined && f.decision !== 'pass' && (
                        <button className="ml-auto text-blue-600 hover:underline" onClick={() => scrollTo(f.id)}>
                          定位原文
                        </button>
                      )}
                    </div>
                    {f.quote && <p className="mt-1 text-neutral-700">「{f.quote}」</p>}
                    <p className="mt-1">{f.reason}</p>
                    <p className="mt-1 text-neutral-500">建议：{f.suggestion}</p>
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="rounded border border-neutral-200 bg-white p-4">
            <h2 className="mb-2 font-medium">审计事件（本次真实执行）</h2>
            {events.length === 0 && <p className="text-sm text-neutral-500">暂无事件。</p>}
            <ul className="space-y-1 text-sm">
              {events.map((e) => (
                <li key={e.id} className="flex gap-2">
                  <span className="w-24 shrink-0 text-neutral-500">{e.stage}</span>
                  <span>{e.summary}</span>
                </li>
              ))}
            </ul>
          </article>
        </div>
      </div>

      <article className="mt-4 rounded border border-neutral-200 bg-white p-4">
        <h2 className="mb-1 font-medium">审计历史（仅本机浏览器）</h2>
        <p className="mb-2 text-xs text-neutral-500">
          历史保存在 localStorage，不保存完整合同原文，不同步云端；SHA-256 摘要仅用于导出文件完整性校验，不具备法律存证效力。
        </p>
        {records.length === 0 && <p className="text-sm text-neutral-500">暂无历史记录，先运行审查并点击「保存本次记录」。</p>}
        <ul className="space-y-2 text-sm">
          {records.map((r) => (
            <li key={r.recordId} className="flex flex-wrap items-center gap-2 rounded border border-neutral-200 p-2">
              <span className="text-neutral-500">{new Date(r.savedAt).toLocaleString()}</span>
              <span>{isLegacyRecord(r) ? '旧版本数据' : contractTypeLabel[r.result.contractType]}</span>
              <span className="text-neutral-500">{partySideLabel[r.result.partySide]}</span>
              <span>规则 v{r.rulePack.version}</span>
              <span className="text-neutral-500">
                命中 {r.result.findings.filter((f) => f.decision === 'hit').length} · 复核{' '}
                {r.result.findings.filter((f) => f.decision === 'needs_review').length}
              </span>
              <button className="ml-auto text-blue-600 hover:underline" onClick={() => exportRecord(r.recordId)}>
                导出 JSON
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <button
            className="rounded border border-neutral-300 px-3 py-1 disabled:opacity-40"
            disabled={!lastExport}
            onClick={() => verify(lastExport)}
          >
            校验最近导出
          </button>
          <textarea
            className="h-16 flex-1 rounded border border-neutral-300 p-2 text-xs"
            placeholder="粘贴导出 JSON（可手动改一个字段再校验，验证篡改检测）"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <button
            className="rounded border border-neutral-300 px-3 py-1 disabled:opacity-40"
            disabled={!pasteText.trim()}
            onClick={() => verify(pasteText)}
          >
            校验粘贴内容
          </button>
        </div>
      </article>
    </div>
  );
}
