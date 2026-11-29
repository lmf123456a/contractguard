import { useState } from 'react';
import type { Rule, RulePack } from '../types/contract';
import { saveRuleDraft } from './ruleEditing';

interface Props {
  pack: RulePack;
  /** 校验通过并真正产生新版本时回调；父级负责更新共享状态。 */
  onSaved: (next: RulePack) => void;
  /** 历史版本回看：全部控件禁用，不出现保存操作。 */
  readOnly?: boolean;
}

const KIND_LABEL: Record<Rule['kind'], string> = {
  payment_days_max: '付款期限上限（自然日）',
  required_clause: '必备条款核查',
  probation_months_max: '试用期上限（月）',
  employee_penalty_flag: '劳动者违约金核查',
  amount_consistency: '金额与清单一致性（确定性计算）',
  date_logic: '履行时间逻辑（确定性计算）',
  clause_balance: '双方责任均衡性',
  statute_ceiling: '法定上限数值比对',
  semantic_cross_check: '跨条款关联分析',
};

const RATIO_KINDS: ReadonlyArray<Rule['kind']> = ['clause_balance', 'statute_ceiling'];

/** 规则编辑器：只改阈值与启停；场景与立场只读，保存必须过 validateRulePack。 */
export function RuleEditor({ pack, onSaved, readOnly = false }: Props) {
  const [draft, setDraft] = useState<Rule[]>(() => structuredClone(pack.rules));
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // 外部保存新版本后在渲染期同步草稿（React 推荐的状态调整模式，避免 effect 级联渲染）
  const [lastPack, setLastPack] = useState(pack);
  if (lastPack !== pack) {
    setLastPack(pack);
    setDraft(structuredClone(pack.rules));
  }

  function patchRule(id: string, patch: Partial<Rule>) {
    setDraft((rules) => rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setNotice(null);
  }

  function setAllEnabled(enabled: boolean) {
    setDraft((rules) => rules.map((r) => ({ ...r, enabled })));
    setNotice(null);
  }

  function save() {
    const outcome = saveRuleDraft(pack, draft);
    if (!outcome.changed) {
      setNotice({ ok: true, text: '没有检测到变更，未产生新版本。' });
      return;
    }
    if (outcome.error || !outcome.pack) {
      setNotice({ ok: false, text: `保存被拒绝：${outcome.error ?? '未知校验错误'}` });
      return;
    }
    onSaved(outcome.pack);
    setNotice({ ok: true, text: `已保存为 v${outcome.pack.version}。已完成的审查不受影响，如需生效请重新审查。` });
  }

  const enabledCount = draft.filter((r) => r.enabled).length;
  const changedCount = draft.filter((r, i) => JSON.stringify(r) !== JSON.stringify(pack.rules[i])).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-500">批量操作：</span>
        <button
          type="button"
          onClick={() => setAllEnabled(true)}
          disabled={readOnly || draft.every((r) => r.enabled)}
          className="rounded border border-slate-300 px-2 py-1 text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
        >
          全部启用
        </button>
        <button
          type="button"
          onClick={() => setAllEnabled(false)}
          disabled={readOnly || draft.every((r) => !r.enabled)}
          className="rounded border border-slate-300 px-2 py-1 text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
        >
          全部停用
        </button>
        <span className="ml-auto text-slate-500">启用 {enabledCount}/{draft.length} 项</span>
      </div>
      <ul className="space-y-3">
        {draft.map((rule) => (
          <li key={rule.id} className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{rule.name}</span>
              <span className="font-mono text-xs text-slate-400">{rule.id}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{KIND_LABEL[rule.kind]}</span>
              <label className="ml-auto flex items-center gap-1 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  disabled={readOnly}
                  onChange={(e) => patchRule(rule.id, { enabled: e.target.checked })}
                />
                启用
              </label>
            </div>
            <p className="mt-1 text-xs text-slate-500">{rule.description}</p>
            {rule.kind === 'payment_days_max' && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                内部上限
                <input
                  type="number"
                  min={1}
                  step={1}
                  disabled={readOnly}
                  className="w-20 rounded border border-slate-300 px-2 py-1"
                  value={rule.thresholdDays ?? ''}
                  onChange={(e) => patchRule(rule.id, { thresholdDays: Number(e.target.value) })}
                />
                天（模拟企业内部规则，非法律规定）
              </label>
            )}
            {rule.kind === 'probation_months_max' && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                内部上限
                <input
                  type="number"
                  min={1}
                  step={1}
                  disabled={readOnly}
                  className="w-20 rounded border border-slate-300 px-2 py-1"
                  value={rule.thresholdMonths ?? ''}
                  onChange={(e) => patchRule(rule.id, { thresholdMonths: Number(e.target.value) })}
                />
                个月（模拟企业内部规则，非法律规定）
              </label>
            )}
            {RATIO_KINDS.includes(rule.kind) && (
              <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                阈值
                <input
                  type="number"
                  min={0.1}
                  step={0.1}
                  disabled={readOnly}
                  className="w-20 rounded border border-slate-300 px-2 py-1"
                  value={rule.thresholdRatio ?? ''}
                  onChange={(e) => patchRule(rule.id, { thresholdRatio: Number(e.target.value) })}
                />
                <span className="text-xs text-slate-500">
                  {rule.kind === 'clause_balance' ? '倍（双方违约金比率差距达到该倍数即提示不对等）' : '比例（如 0.8 表示不低于 80%）'}
                </span>
              </label>
            )}
            {rule.basisType === 'statute_reference' && rule.statuteRefs && rule.statuteRefs.length > 0 && (
              <p className="mt-2 text-xs text-slate-500">
                依据线索（需人工核对现行有效文本，不构成违法认定）：{rule.statuteRefs.join('；')}
              </p>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {readOnly ? (
          <p className="text-xs text-slate-500">历史版本只读，不能保存；如需生效请在上方「以此内容新建版本」。</p>
        ) : (
          <>
            <button
              type="button"
              className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              disabled={changedCount === 0}
              title={changedCount === 0 ? '与当前版本相比没有更改' : undefined}
              onClick={save}
            >
              {changedCount > 0 ? `保存 ${changedCount} 项变更` : '保存变更'}
            </button>
            <button
              type="button"
              className="rounded border border-slate-300 px-3 py-2 text-sm hover:border-blue-400"
              onClick={() => {
                setDraft(structuredClone(pack.rules));
                setNotice(null);
              }}
            >
              放弃草稿
            </button>
          </>
        )}
        {notice && (
          <p role="status" className={`text-sm ${notice.ok ? 'text-emerald-700' : 'text-red-700'}`}>
            {notice.text}
          </p>
        )}
      </div>
    </div>
  );
}
