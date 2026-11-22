import type { ContractSample } from '../data/samples/samples';

interface Props {
  value: string;
  onChange: (text: string) => void;
  /** 当前模式可用样例；劳动样例须等 C 交付预期结果后再接入，未交付时传空数组。 */
  samples: ContractSample[];
  samplesNote?: string;
}

/** 合同文本输入区：粘贴、字数提示、清空、样例切换与隐私提醒。样例均为虚构内容。 */
export function ContractInput({ value, onChange, samples, samplesNote }: Props) {
  const empty = value.trim().length === 0;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">合同原文</h2>
        <span className="text-xs text-slate-400">{value.length} 字</span>
        <button
          type="button"
          className="ml-auto rounded border border-slate-300 px-2 py-1 text-xs hover:border-red-400 hover:text-red-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
          disabled={value.length === 0}
          onClick={() => onChange('')}
        >
          清空
        </button>
      </div>

      {samples.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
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
        </div>
      ) : (
        samplesNote && <p className="mt-3 text-xs text-amber-600">{samplesNote}</p>
      )}

      <textarea
        className="mt-3 h-72 w-full rounded border border-slate-300 p-3 text-sm leading-6 focus:border-blue-500 focus:outline-none"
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
