import samplePayment75 from './sample-payment-75.txt?raw';
import samplePayment45 from './sample-payment-45.txt?raw';
import sampleIncomplete from './sample-incomplete.txt?raw';
import sampleWorkdays from './sample-payment-75-workdays.txt?raw';
import type { ContractType, PartySide } from '../../types/contract';

/** 侧栏「合同样例」的二级目录分组。 */
export type SampleGroup = 'enterprise_procurement' | 'personal_procurement';

export const sampleGroups: SampleGroup[] = ['enterprise_procurement', 'personal_procurement'];

export const sampleGroupLabel: Record<SampleGroup, string> = {
  enterprise_procurement: '企业采购合同',
  personal_procurement: '个人采购合同',
};

export interface ContractSample {
  id: string;
  title: string;
  purpose: string;
  text: string;
  group: SampleGroup;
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
