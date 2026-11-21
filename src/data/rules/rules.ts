import type { ContractType, PartySide, RulePack } from '../../types/contract';
import { contractTypeLabel, partySideLabel } from '../samples/samples';
import defaultPackJson from './default-pack.json';

const CONTRACT_TYPES = ['manufacturing_procurement', 'employment'] as const;
const PARTY_SIDES = ['buyer', 'supplier', 'employee'] as const;
const RULE_KINDS = ['payment_days_max', 'required_clause'] as const;
const TARGETS = ['payment', 'acceptance', 'delivery', 'breach', 'warranty'] as const;
const SEVERITIES = ['high', 'medium', 'low'] as const;

// 比赛版实际开放的审查模式。劳动合同模式须等 C 的规则包完成并测试通过后，由集成 PR 在此开启。
const OPEN_MODES: ReadonlyArray<{ contractType: ContractType; partySide: PartySide }> = [
  { contractType: 'manufacturing_procurement', partySide: 'buyer' },
];

export function loadDefaultRulePack(): RulePack {
  return validateRulePack(structuredClone(defaultPackJson));
}

export function isValidModePair(contractType: ContractType, partySide: PartySide): boolean {
  if (contractType === 'employment') return partySide === 'employee';
  return partySide === 'buyer' || partySide === 'supplier';
}

/** 在执行引擎前做模式路由校验；不开放或不匹配的组合一律拒绝，绝不落到采购规则。 */
export function assertReviewModeSupported(contractType: ContractType, partySide: PartySide): void {
  if (!CONTRACT_TYPES.includes(contractType)) {
    throw new Error(`不支持的合同类型「${String(contractType)}」：当前仅支持制造业采购合同，劳动合同模式暂未开放。`);
  }
  if (!PARTY_SIDES.includes(partySide)) {
    throw new Error(`不支持的审查立场「${String(partySide)}」。`);
  }
  if (!isValidModePair(contractType, partySide)) {
    throw new Error(
      `场景与立场不匹配：「${contractTypeLabel[contractType]}」不适用「${partySideLabel[partySide]}」。` +
        '劳动者立场仅适用于劳动合同，采购方/供应商立场仅适用于采购合同。',
    );
  }
  if (OPEN_MODES.some((m) => m.contractType === contractType && m.partySide === partySide)) return;
  if (contractType === 'employment') {
    throw new Error(
      '劳动合同审查模式暂未开放：劳动者视角规则包尚未完成并验证，不能用采购规则替代。请等待引擎负责人交付后再启用。',
    );
  }
  throw new Error(
    '供应商立场暂未开放：当前没有供应商专属规则包，修改规则包立场标签不能绕过本限制。请使用采购方立场或等待后续版本。',
  );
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
  if (!CONTRACT_TYPES.includes(pack.contractType)) {
    throw new Error('规则包必须声明有效的 contractType（manufacturing_procurement 或 employment）。');
  }
  if (!PARTY_SIDES.includes(pack.partySide)) {
    throw new Error(`规则包 ${pack.id} 的 partySide 不受支持。`);
  }
  if (!isValidModePair(pack.contractType, pack.partySide)) {
    throw new Error(
      `规则包 ${pack.id} 的立场与合同类型不匹配：「${contractTypeLabel[pack.contractType]}」不能声明「${partySideLabel[pack.partySide]}」。`,
    );
  }
  for (const rule of pack.rules) {
    if (typeof rule?.id !== 'string' || typeof rule.name !== 'string' || typeof rule.description !== 'string') {
      throw new Error('规则条目缺少必要的 id / name / description 字段。');
    }
    if (typeof rule.enabled !== 'boolean') throw new Error(`规则 ${rule.id} 的 enabled 必须为布尔值。`);
    if (rule.basisType !== 'internal_policy') throw new Error(`规则 ${rule.id} 的 basisType 只能是 internal_policy。`);
    if (!RULE_KINDS.includes(rule.kind)) throw new Error(`规则 ${rule.id} 的 kind 不受支持。`);
    if (!TARGETS.includes(rule.target)) throw new Error(`规则 ${rule.id} 的 target 不受支持。`);
    if (!SEVERITIES.includes(rule.severity)) throw new Error(`规则 ${rule.id} 的 severity 不受支持。`);
    if (rule.kind === 'payment_days_max' && !(Number.isInteger(rule.thresholdDays) && (rule.thresholdDays ?? 0) > 0)) {
      throw new Error(`规则 ${rule.id} 需要正整数 thresholdDays。`);
    }
  }
  return pack;
}