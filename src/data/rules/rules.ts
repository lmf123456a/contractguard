import type { RulePack } from '../../types/contract';
import defaultPackJson from './default-pack.json';

const RULE_KINDS = ['payment_days_max', 'required_clause'] as const;
const TARGETS = ['payment', 'acceptance', 'delivery', 'breach', 'warranty'] as const;
const SEVERITIES = ['high', 'medium', 'low'] as const;

export function loadDefaultRulePack(): RulePack {
  return validateRulePack(structuredClone(defaultPackJson));
}

// B 从界面提交编辑副本时同样经过这里，避免脏数据进入引擎
export function validateRulePack(input: unknown): RulePack {
  const pack = input as RulePack;
  if (typeof pack?.id !== 'string' || !Array.isArray(pack.rules)) {
    throw new Error('规则包格式不正确：缺少 id 或 rules。');
  }
  if (!Number.isInteger(pack.version) || pack.version < 1) {
    throw new Error('规则包版本号必须为正整数。');
  }
  for (const rule of pack.rules) {
    if (!RULE_KINDS.includes(rule.kind)) throw new Error(`规则 ${rule.id} 的 kind 不受支持。`);
    if (!TARGETS.includes(rule.target)) throw new Error(`规则 ${rule.id} 的 target 不受支持。`);
    if (!SEVERITIES.includes(rule.severity)) throw new Error(`规则 ${rule.id} 的 severity 不受支持。`);
    if (rule.kind === 'payment_days_max' && !(Number.isInteger(rule.thresholdDays) && (rule.thresholdDays ?? 0) > 0)) {
      throw new Error(`规则 ${rule.id} 需要正整数 thresholdDays。`);
    }
  }
  return pack;
}
