import type { ContractType } from '../types/contract';
import { sampleContractType, type ContractSample } from '../data/samples/samples';

export type DraftMap = Record<ContractType, string>;

/**
 * 点击合同样例后的状态落点：通道与草稿都跟随样例分组。
 * 页面只负责把结果写进 state，不许自行判定「样例一律属于采购」。
 */
export function loadSampleIntoChannel(drafts: DraftMap, sample: ContractSample): { mode: ContractType; drafts: DraftMap } {
  const mode = sampleContractType(sample);
  return { mode, drafts: { ...drafts, [mode]: sample.text } };
}
