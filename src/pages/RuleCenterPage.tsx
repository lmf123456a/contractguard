import type { ContractType, RulePack } from '../types/contract';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';
import { RuleEditor } from '../components/RuleEditor';

interface Props {
  mode: ContractType;
  /** 当前模式的规则包；劳动合同规则未交付时为 null。 */
  pack: RulePack | null;
  onSaved: (next: RulePack) => void;
}

/** B-03 规则中心：展示规则包元信息与可视化编辑；不同模式的编辑副本互相隔离。 */
export function RuleCenterPage({ mode, pack, onSaved }: Props) {
  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold">规则中心</h1>
        <p className="mt-1 text-sm text-slate-500">
          规则为模拟企业内部标准，不构成法律依据。编辑只影响之后的审查，不改动已完成的结果与历史。
        </p>
      </header>

      {pack ? (
        <>
          <section className="mb-4 rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-600">
              <span>适用场景：{contractTypeLabel[pack.contractType]}</span>
              <span>审查立场：{partySideLabel[pack.partySide]}</span>
              <span>
                规则包 <span className="font-mono">{pack.id}</span>
              </span>
              <span>
                当前版本 <span className="font-semibold">v{pack.version}</span>
              </span>
              <span>
                启用 {pack.rules.filter((r) => r.enabled).length}/{pack.rules.length} 项
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              场景与立场为只读字段，不能通过修改它们绕过校验。规则编辑副本仅保存在本次会话内存中，刷新页面后恢复默认（是否持久化由团队统一决定）。
            </p>
          </section>
          <RuleEditor pack={pack} onSaved={onSaved} />
        </>
      ) : (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
          {mode === 'employment'
            ? '劳动合同规则包尚未交付：规则由引擎负责人完成并经团队验收后在此展示。届时法定上限类规则只提供可读说明与来源，不提供随意改大法定标准的控件。'
            : '当前模式没有可用规则包。'}
        </div>
      )}
    </div>
  );
}
