import type { Rule, RulePack } from '../types/contract';
import { validateRulePack } from '../data/rules/rules';

export interface SaveDraftOutcome {
  /** 有实际变更且校验通过时返回新版本规则包；无变更或校验失败为 null。 */
  pack: RulePack | null;
  error: string | null;
  changed: boolean;
}

/**
 * 保存规则编辑副本（纯函数）：
 * - 只有规则内容真的变了才递增版本，空保存不产生新版本；
 * - contractType / partySide 永远沿用当前包，编辑不能篡改场景绕过校验；
 * - 提交前必须通过 A/C 的 validateRulePack，脏数据不进引擎。
 */
export function saveRuleDraft(current: RulePack, draftRules: Rule[]): SaveDraftOutcome {
  const changed = JSON.stringify(current.rules) !== JSON.stringify(draftRules);
  if (!changed) return { pack: null, error: null, changed: false };
  try {
    const next = validateRulePack({
      ...current,
      version: current.version + 1,
      rules: structuredClone(draftRules),
    });
    return { pack: next, error: null, changed: true };
  } catch (error) {
    return { pack: null, error: error instanceof Error ? error.message : String(error), changed: true };
  }
}
