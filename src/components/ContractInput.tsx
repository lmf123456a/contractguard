import type { ContractSample } from '../data/samples/samples';

interface Props {
  value: string;
  onChange: (text: string) => void;
  /** 当前模式可用样例；劳动样例须等 C 交付预期结果后再接入，未交付时传空数组。 */
  samples: ContractSample[];
  samplesNote?: string;
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <path d="M12 15V4m0 0L8 8m4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 合同文本粘贴上传区：虚线面板 + 样例一键填入 + 字数/清空 + 隐私提醒。样例均为虚构。 */
export function ContractInput({ value, onChange, samples, samplesNote }: Props) {
  const empty = value.trim().length === 0;
  return (
    <section className="rounded-xl border border-dashed border-slate-300 bg-white p-5 sm:p-6">
      <div className="text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-blue-50 text-blue-500">
          <UploadIcon />
        </span>
        <p className="mt-3 text-sm text-slate-700">
          将合同文本粘贴到下方，或<span className="text-blue-600">选择虚构样例</span>
        </p>
        <p className="mt-1 text-xs text-slate-400">仅支持文本粘贴 · 正文只在浏览器本地处理，不上传服务器</p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-500">虚构样例（一键填入，仅演示）</span>
        <span className="ml-auto text-xs text-slate-400">{value.length} 字</span>
        <button
          type="button"
          className="rounded border border-slate-300 px-2 py-1 text-xs hover:border-red-400 hover:text-red-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
          disabled={value.length === 0}
          onClick={() => onChange('')}
        >
          清空
        </button>
      </div>

      {samples.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {samples.map((s) => (
            <button
              key={s.id}
              type="button"
              title={s.purpose}
              className={`rounded border px-2 py-1 text-xs ${
                value === s.text ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-300 hover:border-blue-400'
              }`}
              onClick={() => onChange(s.text)}
            >
              {s.title}
            </button>
          ))}
          {samples.filter((s) => value === s.text).map((s) => (
            <span key={s.id} className="text-xs text-blue-600">
              {s.purpose}
            </span>
          ))}
        </div>
      ) : (
        samplesNote && <p className="mt-2 text-xs text-amber-600">{samplesNote}</p>
      )}

      <textarea
        className="mt-3 h-64 w-full rounded-md border border-slate-300 bg-slate-50 p-3 text-sm leading-6 focus:border-blue-500 focus:bg-white focus:outline-none"
        placeholder="在此粘贴合同文本（仅浏览器本地处理）。建议先隐去姓名、证件号码、账户等敏感信息。"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />

      {empty && (
        <p className="mt-2 text-xs text-slate-500">尚未输入合同文本：粘贴正文或选择虚构样例后才能开始审查。</p>
      )}
      <p className="mt-2 text-xs text-slate-400">
        隐私提示：正文只在你的浏览器内解析，不调用第三方分析服务；演示请只使用虚构样例。
      </p>
    </section>
  );
}
