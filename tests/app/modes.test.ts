import { describe, expect, it } from 'vitest';
import { runReview } from '../../src/app/reviewFlow';
import { loadDefaultRulePack, validateRulePack } from '../../src/data/rules/rules';
import type { ContractType, RulePack } from '../../src/types/contract';

const CONTRACT = `第一条 付款
甲方于验收合格后 75 日内付款。`;

function employmentPack(): RulePack {
  return {
    id: 'pack-employment-test',
    version: 1,
    contractType: 'employment',
    partySide: 'employee',
    rules: [],
  };
}

describe('审查模式路由（A-09）', () => {
  it('A-T01 采购合同 + buyer 保持原有结论', () => {
    const { result } = runReview({ rawText: CONTRACT, contractType: 'manufacturing_procurement', partySide: 'buyer' });
    expect(result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(true);
  });

  it('未传 contractType 时按采购合同过渡兼容', () => {
    const { result } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    expect(result.contractType).toBe('manufacturing_procurement');
  });

  it('A-T03 劳动合同 + employee 已由集成 PR 开放，缺省规则包绝不回落采购规则', () => {
    const { result, rulePack } = runReview({ rawText: CONTRACT, contractType: 'employment', partySide: 'employee' });
    expect(result.contractType).toBe('employment');
    expect(rulePack.contractType).toBe('employment');
    expect(result.findings.every((f) => f.ruleId !== 'R-PAY-001')).toBe(true);
  });

  it('劳动合同输入显式塞采购规则包时拒绝', () => {
    expect(() =>
      runReview({
        rawText: CONTRACT,
        contractType: 'employment',
        partySide: 'employee',
        rulePack: loadDefaultRulePack(),
      }),
    ).toThrow(/合同类型不匹配/);
  });

  it('A-T04 场景与立场不匹配的组合一律拒绝', () => {
    expect(() => runReview({ rawText: CONTRACT, contractType: 'employment', partySide: 'buyer' })).toThrow(
      /场景与立场不匹配/,
    );
    expect(() =>
      runReview({ rawText: CONTRACT, contractType: 'manufacturing_procurement', partySide: 'employee' }),
    ).toThrow(/场景与立场不匹配/);
  });

  it('A-T05 采购合同 + supplier 拒绝，改规则包标签不能绕过', () => {
    const relabeled: RulePack = { ...loadDefaultRulePack(), partySide: 'supplier' };
    expect(() =>
      runReview({ rawText: CONTRACT, contractType: 'manufacturing_procurement', partySide: 'supplier', rulePack: relabeled }),
    ).toThrow(/供应商立场暂未开放/);
  });

  it('A-T06 规则包合同类型与输入不一致时拒绝', () => {
    expect(() =>
      runReview({
        rawText: CONTRACT,
        contractType: 'manufacturing_procurement',
        partySide: 'buyer',
        rulePack: employmentPack(),
      }),
    ).toThrow(/合同类型不匹配/);
  });

  it('立场与规则包声明不一致时拒绝', () => {
    const supplierPack: RulePack = { ...loadDefaultRulePack(), partySide: 'supplier' };
    expect(() => runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: supplierPack })).toThrow(/立场不一致/);
  });

  it('未知合同类型与未知立场在运行时被拒绝', () => {
    const badType = 'lease' as unknown as ContractType;
    expect(() => runReview({ rawText: CONTRACT, contractType: badType, partySide: 'buyer' })).toThrow(/不支持的合同类型/);
    const badSide = 'boss' as unknown as RulePack['partySide'];
    expect(() => runReview({ rawText: CONTRACT, partySide: badSide })).toThrow(/不支持的审查立场/);
  });
});

describe('规则包运行时校验（A-09）', () => {
  it('缺少 contractType 的规则包被拒绝', () => {
    const rest: Record<string, unknown> = { ...loadDefaultRulePack() };
    delete rest.contractType;
    expect(() => validateRulePack(rest)).toThrow(/contractType/);
  });

  it('非法 partySide 被拒绝', () => {
    const pack = { ...loadDefaultRulePack(), partySide: 'boss' };
    expect(() => validateRulePack(pack)).toThrow(/partySide/);
  });

  it('employee 立场只能声明在劳动合同规则包上', () => {
    const pack = { ...loadDefaultRulePack(), partySide: 'employee' };
    expect(() => validateRulePack(pack)).toThrow(/立场与合同类型不匹配/);
    expect(() => validateRulePack(employmentPack())).not.toThrow();
  });

  it('规则条目必要字段缺失或 basisType 非 internal_policy 被拒绝', () => {
    const base = loadDefaultRulePack();
    const noEnabled = { ...base, rules: base.rules.map((r, i) => (i === 0 ? { ...r, enabled: 'yes' } : r)) };
    expect(() => validateRulePack(noEnabled)).toThrow(/enabled/);
    const lawBasis = { ...base, rules: base.rules.map((r, i) => (i === 0 ? { ...r, basisType: 'law' } : r)) };
    expect(() => validateRulePack(lawBasis)).toThrow(/basisType/);
    const unknownKind = { ...base, rules: base.rules.map((r, i) => (i === 0 ? { ...r, kind: 'probation_max' } : r)) };
    expect(() => validateRulePack(unknownKind)).toThrow(/kind 不受支持/);
  });
});