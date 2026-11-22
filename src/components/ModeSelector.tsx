import type { ContractType } from '../types/contract';
import { MODES, isModeOpen } from './modes';

interface Props {
  mode: ContractType;
  onChange: (mode: ContractType) => void;
}

/** 双模式入口卡片：说明适用对象、检查能力与数据本地处理方式；未开放模式明确标注建设中。 */
export function ModeSelector({ mode, onChange }: Props) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {MODES.map((m) => {
        const open = isModeOpen(m.contractType, m.partySide);
        const active = mode === m.contractType;
        return (
          <button
            key={m.contractType}
            type="button"
            aria-pressed={active}
            className={`cg-mode-card rounded-xl border p-4 text-left transition ${
              active ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-300' : 'border-slate-200 bg-white hover:border-blue-300'
            }`}
            onClick={() => onChange(m.contractType)}
          >
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold">{m.title}</span>
              {open ? (
                <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">可用</span>
              ) : (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-700">建设中</span>
              )}
            </div>
            <p className="mt-2 text-sm text-slate-600">适用对象：{m.audience}</p>
            <p className="mt-1 text-sm text-slate-600">检查能力：{m.capability}</p>
            <p className="mt-1 text-xs text-slate-400">合同正文仅在浏览器本地处理，不上传服务器。</p>
          </button>
        );
      })}
    </div>
  );
}
