import type { ContractType, PartySide, RulePack } from '../../types/contract';
import { contractTypeLabel, partySideLabel } from '../samples/samples';
import defaultPackJson from './default-pack.json';
import employmentPackJson from './employment-pack.json';

const CONTRACT_TYPES = ['manufacturing_procurement', 'employment'] as const;
const PARTY_SIDES = ['buyer', 'supplier', 'employee'] as const;
const RULE_KINDS = ['payment_days_max', 'required_clause', 'probation_months_max', 'employee_penalty_flag'] as const;
const TARGETS = [
  'payment',
  'acceptance',
  'delivery',
  'breach',
  'warranty',
  'job_duties_location',
  'contract_term',
  'wage_remuneration',
  'working_hours_leave',
  'social_insurance',
  'probation',
  'penalty',
] as const;
const SEVERITIES = ['high', 'medium', 'low'] as const;

// 比赛版实际开放的审查模式。2026-11-23 集成 PR：C 的劳动者视角规则包（C-05/C-06）测试通过后开启劳动合同模式。
const OPEN_MODES: ReadonlyArray<{ contractType: ContractType; partySide: PartySide }> = [
  { contractType: 'manufacturing_procurement', partySide: 'buyer' },
  { contractType: 'employment', partySide: 'employee' },
];

// 每个场景只允许使用自己的检查项：把采购规则复制进劳动规则包（或反向）在运行时即被拒绝，不依赖界面自觉。
// `required_clause` 两种场景通用，具体查什么由 target 决定；其余 kind 为场景专属。
const TARGETS_BY_TYPE: Record<ContractType, ReadonlyArray<string>> = {
  manufacturing_procurement: ['payment', 'acceptance', 'delivery', 'breach', 'warranty'],
  employment: [
    'job_duties_location',
    'contract_term',
    'wage_remuneration',
    'working_hours_leave',
    'social_insurance',
    'probation',
    'penalty',
  ],
};
const SHARED_KINDS = ['required_clause'] as const;
const KINDS_BY_TYPE: Record<ContractType, ReadonlyArray<string>> = {
  manufacturing_procurement: ['payment_days_max'],
  employment: ['probation_months_max', 'employee_penalty_flag'],
};

export function loadDefaultRulePack(): RulePack {
  return validateRulePack(structuredClone(defaultPackJson));
}

/** 劳动者视角的劳动合同规则包；模式开关仍在 `OPEN_MODES`，由 A 的集成 PR 决定何时对用户开放。 */
export function loadEmploymentRulePack(): RulePack {
  return validateRulePack(structuredClone(employmentPackJson));
}

export function isValidModePair(contractType: ContractType, partySide: PartySide): boolean {
  if (contractType === 'employment') return partySide === 'employee';
  return partySide === 'buyer' || partySide === 'supplier';
}

/** 在执行引擎前做模式路由校验；不开放或不匹配的组合一律拒绝，绝不落到采购规则。 */
export function assertReviewModeSupported(contractType: ContractType, partySide: PartySide): void {
  if (!CONTRACT_TYPES.includes(contractType)) {
    throw new Error(`不支持的合同类型「${String(contractType)}」：仅支持制造业采购合同与劳动合同。`);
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
    // 场景一致性：规则条目必须属于规则包声明的那个审查场景，防止两个场景的规则互相复制
    if (!TARGETS_BY_TYPE[pack.contractType].includes(rule.target)) {
      throw new Error(
        `规则 ${rule.id} 的检查项「${rule.target}」不适用于「${contractTypeLabel[pack.contractType]}」，` +
          '请把规则包改回对应场景，不要复制其他场景的规则条目。',
      );
    }
    const allowedKinds = KINDS_BY_TYPE[pack.contractType];
    if (!SHARED_KINDS.includes(rule.kind as (typeof SHARED_KINDS)[number]) && !allowedKinds.includes(rule.kind)) {
      throw new Error(
        `规则 ${rule.id} 的类型「${rule.kind}」不属于「${contractTypeLabel[pack.contractType]}」可用的规则类型。`,
      );
    }
    if (rule.kind === 'payment_days_max' && !(Number.isInteger(rule.thresholdDays) && (rule.thresholdDays ?? 0) > 0)) {
      throw new Error(`规则 ${rule.id} 需要正整数 thresholdDays。`);
    }
    if (
      rule.kind === 'probation_months_max' &&
      !(Number.isInteger(rule.thresholdMonths) && (rule.thresholdMonths ?? 0) > 0)
    ) {
      throw new Error(`规则 ${rule.id} 需要正整数 thresholdMonths（试用期按月数配置，不与天换算）。`);
    }
  }
  return pack;
}