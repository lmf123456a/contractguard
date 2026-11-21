import { useMemo, useRef, useState } from 'react';
import type { AuditEvent, Finding, PartySide, ReviewResult, RulePack } from './types/contract';
import { runReview } from './app/reviewFlow';
import { loadDefaultRulePack } from './data/rules/rules';
import { contractSamples, partySideLabel } from './data/samples/samples';

// 首日最小闭环页面：仅用于验证「输入 → 判断 → 显示 → 记录」全链路。
// B 的正式实现放在 src/pages/ 与 src/components/，本文件届时替换。
const DECISION_LABEL: Record<Finding['decision'], string> = {
  hit: '命中风险',
  pass: '检查通过',
  needs_review: '需人工复核',
};

export default function App() {
  const [rawText, setRawText] = useState(contractSamples[0].text);
  const [partySide, setPartySide] = useState<PartySide>('buyer');
  const [thresholdDays, setThresholdDays] = useState(60);
  const [pack, setPack] = useState<RulePack>(() => loadDefaultRulePack());
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
    const outcome = runReview({ rawText, partySide, rulePack: nextPack });
    setResult(outcome.result);
    setEvents(outcome.events);
    setSelectedId(null);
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
          {(Object.keys(partySideLabel) as PartySide[]).map((side) => (
            <option key={side} value={side}>
              {partySideLabel[side]}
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
        <span className="text-neutral-500">
          规则包 {pack.id} v{pack.version}
        </span>
      </section>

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
    </div>
  );
}
