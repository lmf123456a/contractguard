import { describe, expect, it } from 'vitest';
import { runReview } from '../../src/app/reviewFlow';
import { reviewContract } from '../../src/engine/reviewer';
import {
  loadDefaultRulePack,
  loadEmploymentRulePack,
  validateRulePack,
} from '../../src/data/rules/rules';
import type { ReviewResult, RulePack } from '../../src/types/contract';
import { contractSamples } from '../../src/data/samples/samples';

// 劳动合同样例只放在本模块测试内：src/data/samples 归属未定，B 的界面样例集不应被引擎改动牵连。
const COMPLETE = `第一条 岗位与工作内容
乙方担任装配工，从事夹具组装作业，工作地点为苏州市工业园区星湖街 8 号装配车间。

第二条 合同期限
本合同为固定期限合同，自 2026 年 3 月 1 日起至 2029 年 2 月 28 日止，试用期 3 个月。

第三条 劳动报酬
月基本工资 6500 元，绩效按月考核发放，每月 15 日支付上月工资。

第四条 工时与休息休假
执行标准工时制，每周工作 5 天，休息日安排加班的按 200% 支付加班费。

第五条 社会保险
甲方自用工之日起 30 日内为乙方办理养老、医疗、失业、工伤、生育五项社会保险，个人承担部分由甲方代扣代缴。

第六条 违约责任
甲方逾期支付工资的，按日支付赔偿金；乙方解除合同的应提前 30 日书面通知。`;

/** 把某条劳动规则单独取出跑，避免其他规则的干扰。 */
function reviewOne(rawText: string, ruleId: string, mutate?: (pack: RulePack) => RulePack): ReviewResult {
  const pack = loadEmploymentRulePack();
  const target = pack.rules.find((r) => r.id === ruleId)!;
  const single: RulePack = { ...pack, rules: [{ ...target, enabled: true }] };
  return reviewContract({
    rawText,
    contractType: 'employment',
    partySide: 'employee',
    rulePack: mutate ? mutate(single) : single,
  });
}

function find(rawText: string, ruleId: string) {
  return reviewOne(rawText, ruleId).findings[0];
}

function withProbationLimit(months: number) {
  return (pack: RulePack): RulePack => ({
    ...pack,
    rules: pack.rules.map((r) => (r.kind === 'probation_months_max' ? { ...r, thresholdMonths: months } : r)),
  });
}

describe('劳动合同规则包', () => {
  it('规则包自述为劳动合同 + 劳动者立场，七条规则齐备', () => {
    const pack = loadEmploymentRulePack();
    expect(pack.id).toBe('pack-employment-v1');
    expect(pack.contractType).toBe('employment');
    expect(pack.partySide).toBe('employee');
    expect(pack.rules.map((r) => r.id)).toEqual([
      'R-EMP-001',
      'R-EMP-002',
      'R-EMP-003',
      'R-EMP-004',
      'R-EMP-005',
      'R-EMP-006',
      'R-EMP-007',
    ]);
  });

  it('全部依据都是内部规则，不出现任何法律出处', () => {
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    expect(loadEmploymentRulePack().rules.every((r) => r.basisType === 'internal_policy')).toBe(true);
    for (const f of result.findings) {
      expect(`${f.reason} ${f.suggestion}`).not.toMatch(/《[^》]*》|劳动法|劳动合同法|民法典|合同法|仲裁法/);
    }
    expect(result.findings).toHaveLength(7);
    expect(result.findings.every((f) => f.decision === 'pass')).toBe(true);
  });

  it('齐备合同时每个结论的引用都能原样切回原文', () => {
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    for (const f of result.findings) {
      expect(f.start).toBeTypeOf('number');
      expect(f.end).toBeTypeOf('number');
      expect(COMPLETE.slice(f.start!, f.end!)).toBe(f.quote);
    }
  });

  it('采购与劳动的检查项不能互相复制进对方规则包', () => {
    const pack = loadDefaultRulePack();
    expect(() =>
      validateRulePack({ ...pack, contractType: 'employment', partySide: 'employee' }),
    ).toThrow(/不适用于「劳动合同」/);
    const emp = loadEmploymentRulePack();
    const smuggled = { ...emp.rules[0], kind: 'payment_days_max' as const, target: 'payment' as const, thresholdDays: 30 };
    expect(() => validateRulePack({ ...emp, rules: [smuggled] })).toThrow(/不适用于/);
  });

  it('probation_months_max 缺少月数阈值时校验失败', () => {
    const emp = loadEmploymentRulePack();
    const broken = { ...emp.rules.find((r) => r.id === 'R-EMP-006')!, thresholdMonths: undefined };
    expect(() => validateRulePack({ ...emp, rules: [broken] })).toThrow(/thresholdMonths/);
  });

  it('集成 PR 已开放模式：runReview 不传规则包即使用劳动合同默认包', () => {
    const { result, rulePack } = runReview({ rawText: COMPLETE, contractType: 'employment', partySide: 'employee' });
    expect(rulePack.id).toBe('pack-employment-v1');
    expect(result.contractType).toBe('employment');
    expect(result.findings.length).toBeGreaterThan(0);
  });
});

describe('试用期长度检查', () => {
  const CLAUSE = `第一条 试用期
试用期 3 个月，自入职之日起算。`;

  it('未超过内部上限时通过', () => {
    const f = find(CLAUSE, 'R-EMP-006');
    expect(f.decision).toBe('pass');
    expect(f.quote).toBe('3 个月');
    expect(f.reason).toContain('未超过内部规则上限 6 个月');
  });

  it('超过内部上限时命中，阈值可改', () => {
    const f = reviewOne(CLAUSE, 'R-EMP-006', withProbationLimit(2)).findings[0];
    expect(f.decision).toBe('hit');
    expect(f.reason).toContain('超过内部规则上限 2 个月');
  });

  it('通过与命中都声明只是阈值单项比较，不代表法律合规判断', () => {
    for (const limit of [6, 2]) {
      const f = reviewOne(CLAUSE, 'R-EMP-006', withProbationLimit(limit)).findings[0];
      expect(f.reason, `limit=${limit}`).toContain('单项比较');
      expect(f.reason, `limit=${limit}`).toContain('不代表法律合规判断');
    }
  });

  it('试用期结论必须提示合同期限未被本项核对，也不暗示法定上限已满足', () => {
    for (const limit of [6, 2]) {
      const f = reviewOne(CLAUSE, 'R-EMP-006', withProbationLimit(limit)).findings[0];
      expect(f.suggestion, `limit=${limit}`).toContain('合同期限');
      expect(`${f.reason}${f.suggestion}`, `limit=${limit}`).not.toMatch(/法定|法律上限/);
    }
  });

  it('阈值是可编辑的内部数字：同一文本改阈值即改结论', () => {
    expect(find(CLAUSE, 'R-EMP-006').decision).toBe('pass');
    expect(reviewOne(CLAUSE, 'R-EMP-006', withProbationLimit(2)).findings[0].decision).toBe('hit');
  });

  it('约定长度等于上限判通过：内部基线语义是「不超过」而非「小于」', () => {
    const f = reviewOne(CLAUSE, 'R-EMP-006', withProbationLimit(3)).findings[0];
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('未超过内部规则上限 3 个月');
  });

  it('中文数字与全角数字按字面读出不算推断', () => {
    expect(find(`第一条 试用期\n试用期三个月。`, 'R-EMP-006').decision).toBe('pass');
    expect(find(`第一条 试用期\n试用期两个月。`, 'R-EMP-006').decision).toBe('pass');
    expect(find(`第一条 试用期\n试用期１０个月。`, 'R-EMP-006').decision).toBe('hit');
    expect(find(`第一条 试用期\n试用期十二个月。`, 'R-EMP-006').decision).toBe('hit');
    expect(find(`第一条 试用期\n试用期若干个月。`, 'R-EMP-006').decision).toBe('needs_review');
  });

  it('以天书写时不换算月数，转人工复核', () => {
    const f = find(`第一条 试用期\n试用期 90 天。`, 'R-EMP-006');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('不做天与月的换算');
  });

  it('起止日期里的月份不是试用期时长', () => {
    const f = find(`第一条 试用期\n试用期自 2026 年 3 月 1 日起至 2026 年 8 月 31 日止。`, 'R-EMP-006');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('没有可解析的月数');
  });

  it('上限式与含糊写法不能当成约定长度', () => {
    for (const text of ['试用期最长不超过 6 个月。', '试用期待定。', '试用期约 3 个月。', '试用期 3 个月左右。']) {
      const f = find(`第一条 试用期\n${text}`, 'R-EMP-006');
      expect(f.decision, text).toBe('needs_review');
    }
  });

  it('同一处出现两个月数时不替用户挑选', () => {
    const f = find(`第一条 试用期\n试用期 6 个月，考核优秀可缩短为 2 个月。`, 'R-EMP-006');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('2 个月数');
    expect(f.quote).toBe('6 个月，考核优秀可缩短为 2 个月');
  });

  it('只有「试用期」标题时不给通过', () => {
    const f = find(`第一条 试用期\n双方另行约定。`, 'R-EMP-006');
    expect(f.decision).toBe('needs_review');
    expect(f.quote).toBe('第一条 试用期');
  });

  it('找不到试用期表述时不断言未约定，也不填位置', () => {
    const f = find(COMPLETE.replace(`，试用期 3 个月`, ''), 'R-EMP-006');
    expect(f.decision).toBe('needs_review');
    expect(f.clauseId).toBeUndefined();
    expect(f.start).toBeUndefined();
    expect(f.reason).toContain('未在文中可靠定位');
  });
});

describe('对劳动者约定违约金的检查', () => {
  it('无服务期与竞业语境的对劳动者违约金命中', () => {
    const f = find(`第一条 违约责任
乙方提前离职的，应向甲方支付违约金 20000 元。`, 'R-EMP-007');
    expect(f.decision).toBe('hit');
    expect(f.severity).toBe('high');
    expect(f.reason).toContain('20000 元');
    expect(f.quote).toBe('乙方提前离职的，应向甲方支付违约金 20000 元');
  });

  it('服务期写在另一条款时，命中理由只声明本句与本条款的检查范围', () => {
    const f = find(`第一条 违约责任
乙方提前离职的，应向甲方支付违约金 20000 元。

第二条 培训服务期
甲方出资送乙方专项培训，双方约定服务期 3 年。`, 'R-EMP-007');
    expect(f.decision).toBe('hit');
    expect(f.reason).toContain('该句及其所在条款');
    expect(f.reason).not.toMatch(/文中[^。]*未见于/);
    expect(f.suggestion).toContain('其他条款');
    expect(f.quote).toBe('乙方提前离职的，应向甲方支付违约金 20000 元');
  });

  it('培训服务期与竞业限制语境转人工判断', () => {
    for (const text of [
      '乙方违反竞业限制约定的，应向甲方支付违约金 50000 元。',
      '乙方未完成培训服务期即离职的，应支付违约金 8000 元。',
    ]) {
      const f = find(`第一条 违约责任\n${text}`, 'R-EMP-007');
      expect(f.decision, text).toBe('needs_review');
      expect(f.reason, text).toContain('需人工判断');
    }
  });

  it('未写明承担主体时不猜测是对劳动者的约定', () => {
    const f = find(`第一条 违约责任
违约方应向守约方支付违约金 10000 元。`, 'R-EMP-007');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('未写明由哪一方承担');
  });

  it('对劳动者约定违约金但没有数额时转人工', () => {
    const f = find(`第一条 违约责任
乙方违约的，应承担违约责任。`, 'R-EMP-007');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('没有出现具体数额');
  });

  it('责任条款只对用人单位设限时通过', () => {
    const f = find(`第一条 违约责任
甲方逾期支付工资的，按日支付赔偿金。`, 'R-EMP-007');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('未发现对劳动者一方约定违约金');
  });

  it('付款方向是用人单位赔给劳动者时，不算对劳动者设定的违约金', () => {
    const f = find(`第一条 违约责任\n甲方逾期不支付工资的，应向乙方员工支付违约金 500 元。`, 'R-EMP-007');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('付款方向');
  });

  it('同一条款里双向违约金只针对劳动者一方出结论', () => {
    const result = reviewOne(
      `第一条 违约责任
甲方违约的，应向乙方支付违约金 1000 元。
乙方未提前通知即离职的，应支付违约金 3000 元。`,
      'R-EMP-007',
    );
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].decision).toBe('hit');
    expect(result.findings[0].quote).toBe('乙方未提前通知即离职的，应支付违约金 3000 元');
  });

  it('找不到违约责任条款时只提示人工核查', () => {
    const f = find(`第一条 休假
乙方每年享有 10 天年假。`, 'R-EMP-007');
    expect(f.decision).toBe('needs_review');
    expect(f.clauseId).toBeUndefined();
    expect(f.quote).toBeUndefined();
  });
});

describe('劳动合同必备条款检查', () => {
  it.each([
    ['R-EMP-001', '岗位与工作内容'],
    ['R-EMP-002', '合同期限'],
    ['R-EMP-003', '劳动报酬'],
    ['R-EMP-004', '工时与休息休假'],
    ['R-EMP-005', '社会保险'],
  ])('%s：%s 写明具体安排时通过', (ruleId, label) => {
    const f = find(COMPLETE, ruleId);
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain(label);
    expect(f.reason).toContain('形式核对通过');
  });

  it.each([
    ['R-EMP-001', '第三条 岗位\n双方另行约定。'],
    ['R-EMP-003', '第三条 劳动报酬\n工资标准按公司制度执行。'],
    ['R-EMP-005', '第五条 社会保险\n双方按国家规定办理。'],
    ['R-EMP-004', '第四条 工作时间\n按公司安排执行。'],
    ['R-EMP-002', '第二条 合同期限\n另行协商。'],
  ])('%s：只有主题措辞、没有可核对线索时不判通过', (ruleId, text) => {
    const f = find(text, ruleId);
    expect(f.decision).toBe('needs_review');
    expect(f.suggestion).toContain('人工');
  });

  it('合同里没有该主题时给「未定位」而不是断言缺失', () => {
    const f = find(`第一条 休假\n乙方每年享有 10 天年假。`, 'R-EMP-005');
    expect(f.decision).toBe('needs_review');
    expect(f.clauseId).toBeUndefined();
    expect(f.reason).toContain('未在文中可靠定位');
  });

  it('前言里的否定句不构成劳动条款证据', () => {
    const preamble = `虚构劳动合同
（本合同刻意缺少社会保险与试用期安排，仅用于验证需人工复核提示。）

第一条 劳动报酬
月基本工资 6000 元，每月 10 日支付。`;
    const result = reviewContract({
      rawText: preamble,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    expect(result.clauses.map((c) => c.id)).toEqual(['A00', 'A01']);
    expect(result.findings.filter((f) => f.clauseId === 'A00')).toEqual([]);
    expect(result.findings.find((f) => f.ruleId === 'R-EMP-005')?.decision).toBe('needs_review');
    expect(result.findings.find((f) => f.ruleId === 'R-EMP-006')?.decision).toBe('needs_review');
  });

  it('禁用某条规则后结果里不再出现该项', () => {
    const pack = loadEmploymentRulePack();
    pack.rules = pack.rules.map((r) => (r.id === 'R-EMP-004' ? { ...r, enabled: false } : r));
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    expect(result.findings.map((f) => f.ruleId)).not.toContain('R-EMP-004');
    expect(result.findings).toHaveLength(6);
  });

  it('结果字段与劳动场景一致，finding 顺序编号连续', () => {
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    expect(result.contractType).toBe('employment');
    expect(result.partySide).toBe('employee');
    expect(result.rulePackId).toBe('pack-employment-v1');
    expect(result.ruleVersion).toBe(1);
    expect(result.findings.map((f) => f.id)).toEqual(['F001', 'F002', 'F003', 'F004', 'F005', 'F006', 'F007']);
  });
});

/**
 * 回复 A-P1-05（docs/demo-employment-samples.md §2）的三个口径问题：
 * 1) 等于上限判通过（「不超过」语义）；2) 付款方向为甲方→乙方时判通过，只认方向不评价优劣；
 * 3) 未定位到工时/社保给 needs_review，不断言缺失。结论由引擎实算，不写死在引擎里。
 */
describe('E/F 劳动样例口径确认（C 复核）', () => {
  const MATRIX: Record<string, Record<string, 'pass' | 'hit' | 'needs_review'>> = {
    'sample-employment-clear-boundary': {
      'R-EMP-001': 'pass',
      'R-EMP-002': 'pass',
      'R-EMP-003': 'pass',
      'R-EMP-004': 'pass',
      'R-EMP-005': 'pass',
      'R-EMP-006': 'pass',
      'R-EMP-007': 'pass',
    },
    'sample-employment-risk-review': {
      'R-EMP-001': 'pass',
      'R-EMP-002': 'pass',
      'R-EMP-003': 'pass',
      'R-EMP-004': 'needs_review',
      'R-EMP-005': 'needs_review',
      'R-EMP-006': 'hit',
      'R-EMP-007': 'hit',
    },
  };

  it.each(Object.keys(MATRIX))('%s 的七条结论与汇总计数符合口径', (id) => {
    const sample = contractSamples.find((s) => s.id === id)!;
    const result = reviewContract({
      rawText: sample.text,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    for (const [ruleId, decision] of Object.entries(MATRIX[id])) {
      const f = result.findings.find((x) => x.ruleId === ruleId);
      expect(f, `${id} 缺少 ${ruleId}`).toBeDefined();
      expect(f!.decision, `${id} ${ruleId}：${f!.reason}`).toBe(decision);
    }
    const count = (d: string) => result.findings.filter((f) => f.decision === d).length;
    if (id === 'sample-employment-clear-boundary') {
      expect([count('hit'), count('needs_review'), count('pass')]).toEqual([0, 0, 7]);
    } else {
      expect([count('hit'), count('needs_review'), count('pass')]).toEqual([2, 2, 3]);
    }
  });

  it('样例 E 的违约金通过只认付款方向，不评价条款优劣', () => {
    const sample = contractSamples.find((s) => s.id === 'sample-employment-clear-boundary')!;
    const result = reviewContract({
      rawText: sample.text,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    const f = result.findings.find((x) => x.ruleId === 'R-EMP-007')!;
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('付款方向');
  });

  it('样例 F 的工时/社保是未定位复核，不是断言缺失', () => {
    const sample = contractSamples.find((s) => s.id === 'sample-employment-risk-review')!;
    const result = reviewContract({
      rawText: sample.text,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    for (const ruleId of ['R-EMP-004', 'R-EMP-005']) {
      const f = result.findings.find((x) => x.ruleId === ruleId)!;
      expect(f.decision).toBe('needs_review');
      expect(f.clauseId).toBeUndefined();
      expect(f.reason).toContain('未在文中可靠定位');
      expect(f.suggestion).toContain('人工');
    }
  });
});
