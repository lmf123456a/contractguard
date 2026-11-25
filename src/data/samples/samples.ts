import samplePayment75 from './sample-payment-75.txt?raw';
import samplePayment45 from './sample-payment-45.txt?raw';
import sampleIncomplete from './sample-incomplete.txt?raw';
import sampleWorkdays from './sample-payment-75-workdays.txt?raw';
import sampleEmploymentClear from './sample-employment-clear-boundary.txt?raw';
import sampleEmploymentRisk from './sample-employment-risk-review.txt?raw';
import type { ContractType, PartySide } from '../../types/contract';

/** 侧栏「合同样例」的二级目录分组。 */
export type SampleGroup = 'enterprise_procurement' | 'personal_procurement' | 'employment_personal';

export const sampleGroups: SampleGroup[] = ['enterprise_procurement', 'personal_procurement', 'employment_personal'];

export const sampleGroupLabel: Record<SampleGroup, string> = {
  enterprise_procurement: '企业采购合同',
  personal_procurement: '个人采购合同',
  employment_personal: '个人劳动合同',
};

/**
 * 分组与审查场景的对应关系：页面按当前模式取样例，绝不把采购样例塞进劳动合同通道。
 * UI 只需调用 samplesForContractType(mode)，新增分组时在此登记即可，不必改页面逻辑。
 */
export const sampleGroupContractType: Record<SampleGroup, ContractType> = {
  enterprise_procurement: 'manufacturing_procurement',
  personal_procurement: 'manufacturing_procurement',
  employment_personal: 'employment',
};

export interface ContractSample {
  id: string;
  title: string;
  purpose: string;
  text: string;
  group: SampleGroup;
}

export function samplesForContractType(contractType: ContractType): ContractSample[] {
  return contractSamples.filter((s) => sampleGroupContractType[s.group] === contractType);
}

export const contractSamples: ContractSample[] = [
  {
    id: 'sample-payment-75',
    title: '样例 A · 付款期限 75 天',
    purpose: '应命中内部 60 天上限规则',
    text: samplePayment75,
    group: 'enterprise_procurement',
  },
  {
    id: 'sample-payment-45',
    title: '样例 B · 付款期限 45 天',
    purpose: '不应命中付款超期规则',
    text: samplePayment45,
    group: 'enterprise_procurement',
  },
  {
    id: 'sample-incomplete',
    title: '样例 C · 关键条款缺失',
    purpose: '应输出「可能缺失，需人工复核」',
    text: sampleIncomplete,
    group: 'enterprise_procurement',
  },
  {
    id: 'sample-payment-75-workdays',
    title: '样例 D · 75 个工作日',
    purpose: '工作日口径不得当作自然日计算',
    text: sampleWorkdays,
    group: 'enterprise_procurement',
  },
  {
    id: 'sample-employment-clear-boundary',
    title: '样例 E · 试用期正好 6 个月',
    purpose: '边界值：试用期等于内部 6 个月上限应判通过，违约金方向为甲方→乙方也应判通过',
    text: sampleEmploymentClear,
    group: 'employment_personal',
  },
  {
    id: 'sample-employment-risk-review',
    title: '样例 F · 试用期 9 个月与劳动者违约金',
    purpose: '同时演示命中（试用期超限、对劳动者违约金）与需人工复核（工时休假、社会保险未定位）',
    text: sampleEmploymentRisk,
    group: 'employment_personal',
  },
];

export const partySideLabel: Record<PartySide, string> = {
  buyer: '采购方立场',
  supplier: '供应商立场',
  employee: '劳动者立场',
};

export const contractTypeLabel: Record<ContractType, string> = {
  manufacturing_procurement: '制造业采购合同',
  employment: '劳动合同',
};
