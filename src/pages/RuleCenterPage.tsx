import { useState } from 'react';
import type { ContractType, RulePack } from '../types/contract';
import { contractTypeLabel, partySideLabel } from '../data/samples/samples';
import { RuleEditor } from '../components/RuleEditor';

interface Props {
  mode: ContractType;
  /** 当前模式的规则包；劳动合同规则未交付时为 null。 */
  pack: RulePack | null;
  /** 本会话已保存的全部版本快照（含初始 v1），按版本升序；仅采购模式提供。 */
  history: RulePack[];
  onSaved: (next: RulePack) => void;
}

/** B-03 规则中心：展示规则包元信息与可视化编辑；不同模式的编辑副本互相隔离。 */
export function RuleCenterPage({ mode, pack, history, onSaved }: Props) {
  // null 表示正在查看当前版本；非 null 表示回看某个历史版本（只读）
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const viewing =
    pack && viewVersion !== null && viewVersion !== pack.version
      ? history.find((h) => h.version === viewVersion) ?? null
      : null;
  const shownPack = viewing ?? pack;

  function restoreViewing() {
    if (!viewing || !pack) return;
    onSaved({ ...structuredClone(viewing), version: pack.version + 1 });
    setViewVersion(null);
  }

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
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-slate-600">
              <span>适用场景：{contractTypeLabel[pack.contractType]}</span>
              <span>审查立场：{partySideLabel[pack.partySide]}</span>
              <span>
                规则包 <span className="font-mono">{pack.id}</span>
              </span>
              <span>
                当前版本 <span className="font-semibold">v{pack.version}</span>
              </span>
              {history.length > 1 && (
                <label className="flex items-center gap-2">
                  查看版本
                  <select
                    className="rounded border border-slate-300 bg-white px-2 py-1"
                    value={String(viewVersion ?? pack.version)}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setViewVersion(v === pack.version ? null : v);
                    }}
                  >
                    {history.map((h) => (
                      <option key={h.version} value={h.version}>
                        v{h.version}
                        {h.version === pack.version ? '（当前）' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <span>
                启用 {pack.rules.filter((r) => r.enabled).length}/{pack.rules.length} 项
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              场景与立场为只读字段，不能通过修改它们绕过校验。规则编辑副本与版本历史仅保存在本次会话内存中，刷新页面后恢复默认（是否持久化由团队统一决定）。
            </p>
          </section>

          {viewing && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              <span>
                正在回看历史版本 v{viewing.version}（只读），当前生效版本为 v{pack.version}；历史版本不参与审查。
              </span>
              <button
                type="button"
                className="ml-auto rounded border border-amber-500 px-3 py-1 text-xs font-medium hover:bg-amber-100"
                onClick={restoreViewing}
              >
                以此内容新建版本 v{pack.version + 1}
              </button>
            </div>
          )}

          <RuleEditor pack={shownPack ?? pack} onSaved={onSaved} readOnly={viewing !== null} />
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
