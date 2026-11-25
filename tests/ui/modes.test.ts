import { describe, expect, it } from 'vitest';
import { MODES, canStartReview, isModeOpen, modeInfo, sampleGroupsForMode } from '../../src/components/modes';
import { isValidModePair } from '../../src/data/rules/rules';
import { contractSamples, samplesForContractType } from '../../src/data/samples/samples';

describe('B-01 双模式入口逻辑', () => {
  it('模式元数据的类型与立场配对符合公共约定', () => {
    for (const m of MODES) {
      expect(isValidModePair(m.contractType, m.partySide)).toBe(true);
    }
    expect(modeInfo('manufacturing_procurement').partySide).toBe('buyer');
    expect(modeInfo('employment').partySide).toBe('employee');
  });

  it('开放状态来自真实模式路由：采购与劳动已开放，供应商未开放', () => {
    expect(isModeOpen('manufacturing_procurement', 'buyer')).toBe(true);
    expect(isModeOpen('employment', 'employee')).toBe(true);
    expect(isModeOpen('manufacturing_procurement', 'supplier')).toBe(false);
  });

  it('劳动模式开放后可开始审查', () => {
    expect(canStartReview('employment', 'employee', '任意劳动合同文本')).toBe(true);
    expect(canStartReview('employment', 'employee', '   \n  ')).toBe(false);
  });

  it('采购模式空白输入不可审查，75 天样例文本可审查', () => {
    expect(canStartReview('manufacturing_procurement', 'buyer', '')).toBe(false);
    expect(canStartReview('manufacturing_procurement', 'buyer', '   \n  ')).toBe(false);
    expect(canStartReview('manufacturing_procurement', 'buyer', contractSamples[0].text)).toBe(true);
  });

  it('未知模式抛出明确错误而不是静默降级', () => {
    expect(() => modeInfo('lease' as never)).toThrow(/未知合同模式/);
  });

  it('B 样例通道：侧栏分组与工作台样例都按当前模式过滤，两模式互不串线', () => {
    expect(sampleGroupsForMode('manufacturing_procurement')).toEqual(['enterprise_procurement', 'personal_procurement']);
    expect(sampleGroupsForMode('employment')).toEqual(['employment_personal']);
    const procurement = samplesForContractType('manufacturing_procurement').map((s) => s.id);
    const employment = samplesForContractType('employment').map((s) => s.id);
    expect(procurement).toEqual(expect.arrayContaining(['sample-payment-75', 'sample-payment-45', 'sample-incomplete', 'sample-payment-75-workdays']));
    expect(employment).toEqual(expect.arrayContaining(['sample-employment-clear-boundary', 'sample-employment-risk-review']));
    expect(procurement.every((id) => !employment.includes(id))).toBe(true);
  });
});
