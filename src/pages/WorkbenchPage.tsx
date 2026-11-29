import type { ContractType, RulePack } from '../types/contract';
import { partySideLabel, samplesForContractType } from '../data/samples/samples';
import { ContractInput } from '../components/ContractInput';
import { canStartReview, isModeOpen, modeInfo, MODES } from '../components/modes';

interface Props {
  mode: ContractType;
  onModeChange: (mode: ContractType) => void;
  rawText: string;
  onRawTextChange: (text: string) => void;
  /** 当前模式的规则包；劳动合同规则未交付时为 null，不得用采购包顶替。 */
  rulePack: RulePack | null;
  onStartReview: () => void;
  reviewError: string | null;
  onOpenRules?: () => void;
  /** AI 增强开关（默认关闭）。仅工作台本地态，不写存储，刷新即回落到「纯本地」。 */
  aiEnabled: boolean;
  /** 当前部署是否接入了 AI 审查服务；未接入时开关不可用，界面不假装能开启。 */
  aiAvailable: boolean;
  /** 置灰原因：'unopened' 为本版本未开放，'not_configured' 为部署未配端点，null 为可用。 */
  aiNotice?: 'unopened' | 'not_configured' | null;
  aiConsented: boolean;
  onAiChange: (next: boolean) => void;
  onAiConsentChange: (next: boolean) => void;
}

/** B-01 审查工作台：hero 标题、场景/立场选择、粘贴上传区与审查触发。 */
export function WorkbenchPage({
  mode,
  onModeChange,
  rawText,
  onRawTextChange,
  rulePack,
  onStartReview,
  reviewError,
  onOpenRules,
  aiEnabled,
  aiAvailable,
  aiNotice = null,
  aiConsented,
  onAiChange,
  onAiConsentChange,
}: Props) {
  const info = modeInfo(mode);
  const open = isModeOpen(mode, info.partySide);
  const ready = canStartReview(mode, info.partySide, rawText);
  const isEmployment = mode === 'employment';
  const enabledCount = rulePack ? rulePack.rules.filter((r) => r.enabled).length : 0;
  const noRules = open && rulePack !== null && enabledCount === 0;

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <header className="mb-6 mt-4 text-center">
        <h1 className="text-3xl font-bold sm:text-4xl">
          <span className="text-blue-600">合同风险</span>初筛 一览无余
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          精准定位条款原文，提供风险判断、分析与修改建议；规则初筛，不构成法律意见。
        </p>
      </header>

      <div className="mb-4 flex flex-wrap items-center justify-center gap-3 text-sm">
        <label className="flex items-center gap-2 text-slate-600">
          合同场景
          <select
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5"
            value={mode}
            onChange={(e) => onModeChange(e.target.value as ContractType)}
          >
            {MODES.map((m) => (
              <option key={m.contractType} value={m.contractType}>
                {m.title}
              </option>
            ))}
          </select>
        </label>
        <span className="flex items-center gap-2 text-slate-600">
          审查立场
          <span className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-700">
            {partySideLabel[info.partySide]}
          </span>
        </span>
        {open ? (
          <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">可用</span>
        ) : (
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-700">建设中</span>
        )}
      </div>

      {!open && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
          {isEmployment
            ? '劳动合同规则准备中：劳动者视角规则包尚未完成并通过验收，暂不能开始审查。我们不会用采购规则替代劳动规则，也不会展示虚构结果。'
            : '当前模式暂未开放，请等待规则包交付后再使用。'}
        </div>
      )}

      {!open && info.plannedChecks && (
        <section className="mb-4 rounded-xl border border-dashed border-slate-300 bg-white p-4" aria-label="劳动规则包规划预览">
          <h2 className="text-sm font-semibold text-slate-600">规划中的检查项</h2>
          <p className="mt-1 text-xs text-slate-500">
            规则包完成验收交付后，以下检查项将出现在规则中心并可勾选启停；当前不展示任何推测结果。
          </p>
          <ul className="mt-3 space-y-2">
            {info.plannedChecks.map((label) => (
              <li key={label} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-slate-300" />
                <span>{label}</span>
                <span className="ml-auto shrink-0 text-xs text-slate-500">待交付</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ContractInput
        value={rawText}
        onChange={onRawTextChange}
        samples={samplesForContractType(mode)}
      />

      <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4" aria-label="AI 增强审查开关">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-blue-600 disabled:cursor-not-allowed"
            checked={aiEnabled}
            disabled={!aiAvailable}
            onChange={(e) => onAiChange(e.target.checked)}
          />
          <span>
            <span className="font-medium text-slate-700">启用 AI 增强审查（可选，默认关闭）</span>
            {aiNotice === 'unopened' && (
              <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 align-middle text-[11px] text-slate-500">暂未开放</span>
            )}
            <span className="block text-xs text-slate-500">
              关闭时只执行浏览器本地三层审查：不调用任何模型、不上传合同正文，历史记录与其余功能完全不受影响。
            </span>
          </span>
        </label>

        {!aiAvailable ? (
          <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-600">
            {aiNotice === 'unopened'
              ? 'AI 增强审查暂未开放：本版本为纯前端部署，不连接任何模型服务，合同正文不会离开本机。本地三层审查、法律依据展示与官方来源仍可正常使用。'
              : '当前部署未接入 AI 审查服务，本版本只提供本地规则初筛。开启服务端后可在此处使用。'}
          </p>
        ) : (
          aiEnabled && (
            <>
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <p className="font-medium">开启前请确认：合同正文将被上传</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  <li>勾选下方同意后，合同<b>正文全文</b>会发送到本项目的 AI 审查服务，并由其转发给第三方大模型处理。</li>
                  <li>请勿上传含真实姓名、证件号、银行账号或商业秘密的合同，建议先做脱敏。</li>
                  <li>模型密钥只存在于服务端环境变量，浏览器不接触；请求超时或失败时本地结果照常保留。</li>
                  <li>AI 结论属于辅助判断，仍要经原文定位与法律知识库核验，不构成法律意见。</li>
                </ul>
              </div>
              <label className="mt-2 flex items-start gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={aiConsented}
                  onChange={(e) => onAiConsentChange(e.target.checked)}
                />
                <span>我已阅读上述提示，同意本次会话内上传合同正文进行 AI 增强审查。</span>
              </label>
              {!aiConsented && (
                <p className="mt-1 text-xs text-slate-500">
                  未勾选同意时，审查只执行本地三层链路，不会发起任何网络请求；结果页也可以再决定是否授权。
                </p>
              )}
            </>
          )
        )}
      </section>

      {noRules && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
          当前规则包已停用全部规则：审查不会执行任何检查，也不会给出「通过」结论。请先到规则中心启用至少一项规则。
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          className="rounded-md bg-blue-600 px-8 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed"
          disabled={!ready || noRules}
          title={noRules ? '没有启用任何规则，无法开始审查' : undefined}
          onClick={onStartReview}
        >
          {open ? '开始合同审查' : '劳动合同规则准备中'}
        </button>
        {onOpenRules && (
          <button
            type="button"
            className="rounded-md border border-slate-300 bg-white px-6 py-2.5 text-sm text-slate-700 hover:border-blue-400 hover:text-blue-600"
            onClick={onOpenRules}
          >
            审查清单管理
          </button>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-slate-500">
        {rulePack
          ? `规则包 ${rulePack.id} · v${rulePack.version} · 启用 ${rulePack.rules.filter((r) => r.enabled).length}/${rulePack.rules.length} 项`
          : '规则包未交付'}
        {open && rawText.trim().length === 0 ? ' · 输入合同文本后即可开始审查' : ''}
      </p>

      {reviewError && (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 p-2 text-center text-sm text-red-700">
          {reviewError}
        </p>
      )}
    </div>
  );
}
