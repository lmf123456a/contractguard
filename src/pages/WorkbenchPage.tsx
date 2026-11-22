import type { ContractType, RulePack } from '../types/contract';
import { contractSamples, contractTypeLabel } from '../data/samples/samples';
import { ModeSelector } from '../components/ModeSelector';
import { ContractInput } from '../components/ContractInput';
import { canStartReview, isModeOpen, modeInfo } from '../components/modes';

interface Props {
  mode: ContractType;
  onModeChange: (mode: ContractType) => void;
  rawText: string;
  onRawTextChange: (text: string) => void;
  /** 当前模式的规则包；劳动合同规则未交付时为 null，不得用采购包顶替。 */
  rulePack: RulePack | null;
  onStartReview: () => void;
  reviewError: string | null;
}

/** B-01 双模式审查工作台：入口选择、文本输入、规则包概览与审查触发。 */
export function WorkbenchPage({ mode, onModeChange, rawText, onRawTextChange, rulePack, onStartReview, reviewError }: Props) {
  const info = modeInfo(mode);
  const open = isModeOpen(mode, info.partySide);
  const ready = canStartReview(mode, info.partySide, rawText);
  const isEmployment = mode === 'employment';

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold">ContractGuard 审查工作台</h1>
        <p className="mt-1 text-sm text-slate-500">
          合同风险初筛工具：依据规则给出初步提示，不构成法律意见。样例合同均为虚构。
        </p>
      </header>

      <ModeSelector mode={mode} onChange={onModeChange} />

      {!open && (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          {isEmployment
            ? '劳动合同规则准备中：劳动者视角规则包尚未完成并通过验收，暂不能开始审查。我们不会用采购规则替代劳动规则，也不会展示虚构结果。'
            : '当前模式暂未开放，请等待规则包交付后再使用。'}
        </div>
      )}

      {!open && info.plannedChecks && (
        <section
          className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4"
          aria-label="劳动规则包规划预览"
        >
          <h2 className="text-sm font-semibold text-slate-600">规划中的检查项</h2>
          <p className="mt-1 text-xs text-slate-500">
            规则包完成验收交付后，以下检查项将出现在规则中心并可勾选启停；当前不展示任何推测结果。
          </p>
          <ul className="mt-3 space-y-2">
            {info.plannedChecks.map((label) => (
              <li
                key={label}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
              >
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-slate-300" />
                <span>{label}</span>
                <span className="ml-auto shrink-0 text-xs text-slate-400">待交付</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-4">
        <ContractInput
          value={rawText}
          onChange={onRawTextChange}
          samples={isEmployment ? [] : contractSamples}
          samplesNote={isEmployment ? '劳动合同虚构样例将在审查引擎交付并验收后提供。' : undefined}
        />
      </div>

      <section className="sticky bottom-2 z-10 mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-[var(--cg-shadow-lift)] sm:static sm:shadow-none">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-sm text-slate-600">
            <span className="font-medium">{contractTypeLabel[mode]}</span>
            {rulePack ? (
              <span className="ml-2 text-slate-500">
                规则包 {rulePack.id} · v{rulePack.version} · 启用 {rulePack.rules.filter((r) => r.enabled).length}/{rulePack.rules.length} 项
              </span>
            ) : (
              <span className="ml-2 text-amber-600">规则包未交付</span>
            )}
          </div>
          <button
            type="button"
            className="ml-auto rounded bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            disabled={!ready}
            onClick={onStartReview}
          >
            {open ? '开始审查' : '劳动合同规则准备中'}
          </button>
        </div>
        {open && rawText.trim().length === 0 && (
          <p className="mt-2 text-xs text-slate-400">输入合同文本后即可开始审查。</p>
        )}
        {reviewError && (
          <p role="alert" className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700">
            {reviewError}
          </p>
        )}
      </section>
    </div>
  );
}
