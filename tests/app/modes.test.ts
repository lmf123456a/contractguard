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

  it('V0.4 形状的旧规则包（无新字段）仍能通过校验并出结论，新增守卫不拦旧数据', () => {
    // 逐字段照抄 HEAD（892b599）的 src/data/rules/default-pack.json：没有 thresholdRatio、
    // 没有 statuteRefs、没有新 kind/target。旧数据必须继续能加载，否则违反「不破坏现有数据兼容性」。
    const legacy = {
      id: 'pack-mfg-demo',
      version: 1,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rules: [
        {
          id: 'R-PAY-001',
          name: '付款期限不超过 60 天',
          enabled: true,
          kind: 'payment_days_max',
          target: 'payment',
          thresholdDays: 60,
          severity: 'high',
          basisType: 'internal_policy',
          description: '模拟企业内部资金占用规则：采购合同付款期限自验收合格起不得超过阈值天数。非普遍适用的法律规定。',
        },
        {
          id: 'R-ACC-002',
          name: '应具备验收条款',
          enabled: true,
          kind: 'required_clause',
          target: 'acceptance',
          severity: 'medium',
          basisType: 'internal_policy',
          description: '企业内部采购合同模板要求明确约定验收方式与合格标准；未识别到时仅提示人工复核。',
        },
        {
          id: 'R-BRE-004',
          name: '应具备违约责任条款',
          enabled: true,
          kind: 'required_clause',
          target: 'breach',
          severity: 'medium',
          basisType: 'internal_policy',
          description: '企业内部采购合同模板要求约定双方违约责任；未识别到时仅提示人工复核。',
        },
      ],
    } as unknown as RulePack;

    const pack = validateRulePack(structuredClone(legacy));
    expect(pack.rules).toHaveLength(3);

    const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: pack });
    expect(result.rulePackId).toBe('pack-mfg-demo');
    expect(result.ruleVersion).toBe(1);
    expect(result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(true);
    // 旧包不含确定性与跨条款规则：两层计数必须为 0，界面据此声明能力范围，不能假装三层都跑过
    expect(result.coverage?.logic).toBe(0);
    expect(result.coverage?.semantic).toBe(0);
    expect(result.coverage?.rule).toBeGreaterThan(0);
    expect(events.find((e) => e.stage === 'review')?.meta?.enabledRules).toBe(3);
    // 旧包条目上没有的新字段不得被引擎凭空补出来
    for (const f of result.findings) expect(f.basisRefs, f.ruleId).toBeUndefined();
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