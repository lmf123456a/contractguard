import type { ContractType, PartySide } from '../types/contract';
import { assertReviewModeSupported } from '../data/rules/rules';
import { sampleGroupContractType, sampleGroups, type SampleGroup } from '../data/samples/samples';

export interface ModeInfo {
  contractType: ContractType;
  partySide: PartySide;
  title: string;
  audience: string;
  capability: string;
  /** 未开放模式的规划检查项预览，仅作预告，不展示任何结果。 */
  plannedChecks?: string[];
}

/** 双模式入口元数据。立场与合同类型的配对遵循公共类型约定，不在 UI 里另造一套。 */
export const MODES: ModeInfo[] = [
  {
    contractType: 'manufacturing_procurement',
    partySide: 'buyer',
    title: '企业采购合同',
    audience: '制造业企业采购 / 法务人员（采购方立场）',
    capability: '付款期限、验收、交付、违约、质保等 5 项模拟企业内部规则初筛',
  },
  {
    contractType: 'employment',
    partySide: 'employee',
    title: '个人劳动合同',
    audience: '个人劳动者（劳动者立场）',
    capability: '试用期、违约金、必备条款等 7 项模拟企业内部规则初筛',
    plannedChecks: ['试用期期限与工资折扣检查', '违约金与培训服务期条款检查', '劳动合同必备条款完整性检查'],
  },
];

export function modeInfo(contractType: ContractType): ModeInfo {
  const found = MODES.find((m) => m.contractType === contractType);
  if (!found) throw new Error(`未知合同模式：${String(contractType)}`);
  return found;
}

/**
 * 模式是否开放：直接询问 A 的模式路由校验，不在前端复制 OPEN_MODES。
 * A 通过集成 PR 开放劳动合同后，这里自动变为可用，无需改 UI 代码。
 */
export function isModeOpen(contractType: ContractType, partySide: PartySide): boolean {
  try {
    assertReviewModeSupported(contractType, partySide);
    return true;
  } catch {
    return false;
  }
}

/** 开始审查的前置条件：模式已开放且输入非空白。 */
export function canStartReview(contractType: ContractType, partySide: PartySide, rawText: string): boolean {
  return isModeOpen(contractType, partySide) && rawText.trim().length > 0;
}

/** 侧栏样例目录按当前模式过滤；分组→模式映射唯一依据 A 的 sampleGroupContractType，不另造逻辑。 */
export function sampleGroupsForMode(mode: ContractType): SampleGroup[] {
  return sampleGroups.filter((g) => sampleGroupContractType[g] === mode);
}
