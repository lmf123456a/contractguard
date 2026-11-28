import { describe, expect, it } from 'vitest';
import {
  contractSamples,
  sampleContractType,
  sampleGroupContractType,
  sampleGroupLabel,
  sampleGroups,
  samplesForContractType,
} from '../../src/data/samples/samples';
import { loadDefaultRulePack, loadEmploymentRulePack } from '../../src/data/rules/rules';
import { runReview } from '../../src/app/reviewFlow';
import { modeInfo } from '../../src/components/modes';

function sampleById(sampleId: string) {
  const sample = contractSamples.find((s) => s.id === sampleId);
  if (!sample) throw new Error(`缺少样例 ${sampleId}`);
  return sample;
}

function findings(sampleId: string) {
  return runReview({ rawText: sampleById(sampleId).text, partySide: 'buyer' }).result;
}

describe('演示样例的预期结论', () => {
  it('样例 A 命中 60 天付款上限', () => {
    const result = findings('sample-payment-75');
    const hit = result.findings.find((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit');
    expect(hit?.quote).toBe('75 日内付款');
  });

  it('样例 B 不命中付款超期', () => {
    const result = findings('sample-payment-45');
    expect(result.findings.some((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit')).toBe(false);
  });

  it('样例 C 对缺失主题只给需人工复核提示', () => {
    const result = findings('sample-incomplete');
    for (const ruleId of ['R-ACC-002', 'R-DEL-003', 'R-BRE-004', 'R-WAR-005']) {
      expect(result.findings.filter((f) => f.ruleId === ruleId).map((f) => f.decision), ruleId).toEqual(['needs_review']);
    }
    // 缺失主题一条都不能被标成通过；命中只允许来自「有保证却无救济」这类跨条款核对
    expect(result.findings.filter((f) => f.decision === 'hit').map((f) => f.ruleId)).toEqual(['R-SEM-013']);
  });

  it('样例 D 的「75 个工作日」不按自然日判违规', () => {
    const result = findings('sample-payment-75-workdays');
    const payment = result.findings.filter((f) => f.ruleId === 'R-PAY-001');
    expect(payment.every((f) => f.decision === 'needs_review')).toBe(true);
  });

  it('切换样例确实改变结果（验收清单 T02）', () => {
    const a = findings('sample-payment-75');
    const b = findings('sample-payment-45');
    expect(a.findings.map((f) => f.decision)).not.toEqual(b.findings.map((f) => f.decision));
  });
});

describe('侧栏样例二级目录分组', () => {
  it('每条样例都归属已声明的分组', () => {
    for (const s of contractSamples) expect(sampleGroups).toContain(s.group);
  });

  it('现有 4 条样例归入企业采购合同，个人采购合同为空组待交付', () => {
    expect(contractSamples.filter((s) => s.group === 'enterprise_procurement')).toHaveLength(4);
    expect(contractSamples.filter((s) => s.group === 'personal_procurement')).toHaveLength(0);
    expect(sampleGroupLabel.enterprise_procurement).toBe('企业采购合同');
    expect(sampleGroupLabel.personal_procurement).toBe('个人采购合同');
  });

  it('劳动合同样例归入个人劳动合同组，且按模式取样例不会串到采购通道', () => {
    expect(contractSamples.filter((s) => s.group === 'employment_personal')).toHaveLength(2);
    expect(sampleGroupLabel.employment_personal).toBe('个人劳动合同');
    expect(samplesForContractType('employment').map((s) => s.id)).toEqual([
      'sample-employment-clear-boundary',
      'sample-employment-risk-review',
    ]);
    // 采购通道拿到的样例里不得出现劳动合同文本，反之亦然
    expect(samplesForContractType('manufacturing_procurement').every((s) => s.group !== 'employment_personal')).toBe(true);
    expect(samplesForContractType('employment').every((s) => !s.text.includes('付款期限'))).toBe(true);
  });
});

describe('A-P1-05 劳动合同演示样例的预期结论', () => {
  function employmentReview(sampleId: string) {
    const sample = sampleById(sampleId);
    const { result } = runReview({
      rawText: sample.text,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    return { sample, result };
  }

  it('样例 E 边界清晰：试用期 6 个月等于内部上限，判通过而非命中', () => {
    const { result } = employmentReview('sample-employment-clear-boundary');
    const probation = result.findings.find((f) => f.ruleId === 'R-EMP-006');
    expect(probation?.decision).toBe('pass');
    expect(probation?.quote).toBe('6 个月');
    expect(result.findings.some((f) => f.decision === 'hit')).toBe(false);
  });

  it('样例 E 的违约金付款方向是甲方→乙方，不记作对劳动者设定违约金', () => {
    const { result } = employmentReview('sample-employment-clear-boundary');
    const penalty = result.findings.find((f) => f.ruleId === 'R-EMP-007');
    expect(penalty?.decision).toBe('pass');
    expect(penalty?.reason).toContain('用人单位向劳动者支付');
  });

  it('样例 E 五项必备主题各给一条通过，且只说形式核对不评价公平性', () => {
    const { result } = employmentReview('sample-employment-clear-boundary');
    const required = result.findings.filter((f) => /^R-EMP-00[1-5]$/.test(f.ruleId));
    expect(required).toHaveLength(5);
    expect(required.every((f) => f.decision === 'pass')).toBe(true);
    expect(required.every((f) => f.suggestion.includes('人工复核'))).toBe(true);
  });

  it('样例 F 命中试用期超限、对劳动者违约金与单方定薪，并给出原文定位', () => {
    const { result } = employmentReview('sample-employment-risk-review');
    const hits = result.findings.filter((f) => f.decision === 'hit');
    expect(hits.map((f) => f.ruleId).sort()).toEqual(['R-EMP-003', 'R-EMP-006', 'R-EMP-007', 'R-EMP-008']);
    expect(hits.find((f) => f.ruleId === 'R-EMP-006')?.quote).toBe('9 个月');
    expect(hits.find((f) => f.ruleId === 'R-EMP-007')?.quote).toContain('20000 元');
    // 高薪类命中给 medium，触及法定/内部上限的三项给 high
    expect(hits.filter((f) => ['R-EMP-006', 'R-EMP-007', 'R-EMP-008'].includes(f.ruleId)).every((f) => f.severity === 'high')).toBe(true);
    for (const f of hits) expect(f.start, f.ruleId).toBeTypeOf('number');
  });

  it('样例 F 对未定位到的主题只提示人工复核，不断言条款缺失', () => {
    const { result } = employmentReview('sample-employment-risk-review');
    for (const ruleId of ['R-EMP-004', 'R-EMP-005']) {
      const list = result.findings.filter((f) => f.ruleId === ruleId);
      expect(list.map((f) => f.decision), ruleId).toEqual(['needs_review']);
      expect(list[0].start, ruleId).toBeUndefined();
      expect(list[0].quote, ruleId).toBeUndefined();
      expect(list[0].reason, ruleId).toContain('未在文中可靠定位');
      expect(list[0].suggestion, ruleId).toContain('勿据此直接认定条款缺失');
    }
    // 所有「未定位」结论一律不带位置，页面不可能把猜测画成高亮
    const unlocated = result.findings.filter((f) => f.reason.includes('未在文中可靠定位'));
    expect(unlocated.length).toBeGreaterThan(0);
    expect(unlocated.every((f) => f.start === undefined && f.quote === undefined && f.clauseId === undefined)).toBe(true);
  });

  it('两份劳动样例走的是劳动者规则包，绝不含采购规则编号', () => {
    for (const id of ['sample-employment-clear-boundary', 'sample-employment-risk-review']) {
      const { result } = employmentReview(id);
      expect(result.rulePackId).toBe('pack-employment-v1');
      expect(result.findings.every((f) => f.ruleId.startsWith('R-EMP-'))).toBe(true);
    }
  });

  it('全部样例（采购 4 + 劳动 2）的引文都能从原文原样切回', () => {
    for (const sample of contractSamples) {
      const contractType = sampleGroupContractType[sample.group];
      const { result } = runReview({
        rawText: sample.text,
        contractType,
        partySide: contractType === 'employment' ? 'employee' : 'buyer',
      });
      for (const f of result.findings) {
        if (f.quote === undefined) {
          // 无可靠位置时不得留下偏移，也不得编造引用
          expect(f.start).toBeUndefined();
          expect(f.end).toBeUndefined();
          continue;
        }
        expect(f.quote).toBe(sample.text.slice(f.start, f.end));
      }
      // 条款区间同样必须可回查
      for (const c of result.clauses) expect(c.text).toBe(sample.text.slice(c.start, c.end));
    }
  });

  it('劳动样例正文都明确标注虚构，不含真实主体与个人敏感信息', () => {
    for (const sample of contractSamples.filter((s) => s.group === 'employment_personal')) {
      expect(sample.text).toContain('虚构');
      expect(sample.text).toContain('不对应任何真实用工关系');
      expect(sample.text).not.toMatch(/身份证|手机号|银行账号|社会保障卡号/);
    }
  });
});

// PR #10 审查发现的缺陷：侧栏曾把所有样例统一写进采购通道，
// 于是「每月 15 日支付上月工资」被采购规则当成付款期限判 pass。点击路径见 tests/app/sample-intake.test.ts。
describe('按样例落点通道审查时规则包不串线', () => {
  const PROCUREMENT_IDS = loadDefaultRulePack().rules.map((r) => r.id);
  const EMPLOYMENT_IDS = loadEmploymentRulePack().rules.map((r) => r.id);

  it('每条样例在自己的通道里只拿到本通道的规则', () => {
    for (const sample of contractSamples) {
      const contractType = sampleContractType(sample);
      const { result } = runReview({
        rawText: sample.text,
        contractType,
        partySide: modeInfo(contractType).partySide,
      });
      const own = contractType === 'employment' ? EMPLOYMENT_IDS : PROCUREMENT_IDS;
      const foreign = contractType === 'employment' ? PROCUREMENT_IDS : EMPLOYMENT_IDS;
      expect(result.rulePackId).toBe(contractType === 'employment' ? 'pack-employment-v1' : 'pack-mfg-demo');
      // '-' 是场景/零规则守卫的占位结论，不属于任何通道
      for (const f of result.findings) {
        expect(f.ruleId === '-' || own.includes(f.ruleId), `${sample.id} ${f.ruleId}`).toBe(true);
      }
      expect(result.findings.filter((f) => foreign.includes(f.ruleId))).toEqual([]);
    }
  });
});
