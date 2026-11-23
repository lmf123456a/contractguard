import { describe, expect, it } from 'vitest';
import { MODES, canStartReview, isModeOpen, modeInfo } from '../../src/components/modes';
import { isValidModePair } from '../../src/data/rules/rules';
import { contractSamples } from '../../src/data/samples/samples';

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
});
