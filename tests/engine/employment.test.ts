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
import { declaredStatuteRefs, REF_SHAPE } from './statuteRefs';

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
  it('规则包自述为劳动合同 + 劳动者立场，必备条款与法定上限规则齐备', () => {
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
      'R-EMP-008',
      'R-EMP-009',
      'R-EMP-010',
      'R-EMP-011',
      'R-EMP-012',
      'R-EMP-013',
      'R-EMP-014',
      'R-EMP-015',
      'R-EMP-016',
      'R-EMP-017',
      'R-EMP-018',
    ]);
    // P0 要求的劳动场景重点项，每项都要有对应规则承接
    const targets = new Set(pack.rules.map((r) => r.target));
    for (const target of [
      'probation',
      'wage_remuneration',
      'social_insurance',
      'working_hours_leave',
      'deposit_documents',
      'termination_severance',
      'non_compete',
      'labor_protection',
    ]) {
      expect(targets, `缺少 ${target} 的检查规则`).toContain(target);
    }
    const kinds = new Set(pack.rules.map((r) => r.kind));
    expect(kinds).toContain('statute_ceiling');
    expect(kinds).toContain('amount_consistency');
    expect(kinds).toContain('clause_balance');
    expect(kinds).toContain('semantic_cross_check');
  });

  it('法律依据只来自静态声明的可核验条文线索，且一律用「涉嫌／需核对」措辞', () => {
    const pack = loadEmploymentRulePack();
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    const declared = declaredStatuteRefs();
    let refsChecked = 0;
    for (const f of result.findings) {
      const refs = f.basisRefs ?? [];
      const text = `${f.reason} ${f.suggestion}`;
      for (const ref of refs) {
        refsChecked += 1;
        expect(ref, `${f.ruleId} ${ref}`).toMatch(REF_SHAPE);
        expect(declared.has(ref), ref).toBe(true);
      }
      if (refs.length === 0) {
        // 没有条文依据的内部基线，绝不能把自己说成法律规定
        expect(text, `${f.ruleId} 无依据却引用了法条`).not.toMatch(/《[^》]*》|劳动合同法|劳动法|社会保险法|安全生产法|工伤保险条例|仲裁法/);
      } else {
        // 有依据线索时必须保留「待核对」限定，不得直接认定违法，也不得宣称已符合法定要求
        expect(text, `${f.ruleId} 缺少待核对限定`).toMatch(/涉嫌|核对|需人工|人工复核|可能|不代表|不评价/);
      }
      if (f.decision === 'pass') expect(f.severity, `${f.ruleId} 通过结论不应标等级`).toBeUndefined();
    }
    expect(refsChecked).toBeGreaterThan(0);
    // 三层都有产出：确定性计算、规则引擎、跨条款关联
    expect(result.coverage?.rule ?? 0).toBeGreaterThan(0);
    expect(result.coverage?.semantic ?? 0).toBeGreaterThan(0);
    // 齐备合同上几乎所有规则都要给出结论（缺数据无法比对的核对项允许沉默）
    const enabledIds = new Set(pack.rules.filter((r) => r.enabled).map((r) => r.id));
    for (const f of result.findings) expect(enabledIds.has(f.ruleId), f.ruleId).toBe(true);
    expect(new Set(result.findings.map((f) => f.ruleId)).size).toBeGreaterThan(15);
  });

  it('齐备合同时每个结论的引用都能原样切回原文', () => {
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    let located = 0;
    for (const f of result.findings) {
      if (f.start === undefined) {
        // 「未定位到」的结论允许没有位置，但绝不能一边说没定位、一边指向某个条款
        expect(f.clauseId, `${f.ruleId} 无位置却指向条款`).toBeUndefined();
        expect(f.quote, f.ruleId).toBeUndefined();
        continue;
      }
      located += 1;
      expect(f.end, f.ruleId).toBeTypeOf('number');
      expect(COMPLETE.slice(f.start, f.end!), f.ruleId).toBe(f.quote);
    }
    expect(located).toBeGreaterThan(0);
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

describe('第19条试用期档位：期限未知与依法不得约定试用期是两种状态', () => {
  /** 期限类型、合同期限与试用期写在同一条款里，档位取本合同自己的写法。 */
  const term = (months: number, probation: number) =>
    `第一条 合同期限与试用期\n本合同为固定期限劳动合同，期限 ${months} 个月，试用期 ${probation} 个月。`;

  it('期限不满三个月属依法不得约定试用期：判命中，不得降级为通过或「无法比对」', () => {
    for (const months of [1, 2]) {
      const f = find(term(months, 1), 'R-EMP-008');
      expect(f.decision, `期限 ${months} 个月`).toBe('hit');
      expect(f.severity, `期限 ${months} 个月`).toBe('high');
      expect(f.reason, `期限 ${months} 个月`).toContain(`合同期限 ${months} 个月不满三个月`);
      expect(f.reason, `期限 ${months} 个月`).toContain('依法不得约定试用期');
      expect(f.basisRefs, `期限 ${months} 个月`).toEqual(['《劳动合同法》第19条']);
    }
  });

  it('法定界限是三个月而非二个月：三个月起才进入可比较档位', () => {
    const three = find(term(3, 1), 'R-EMP-008');
    expect(three.decision).toBe('pass');
    expect(three.reason).toContain('三个月以上不满一年，试用期上限一个月');
    expect(three.reason).not.toContain('不得约定试用期');
    expect(find(term(3, 2), 'R-EMP-008').decision).toBe('hit');
  });

  it('档位边界按「以上含本数」跳档：3/11 一个月、12/35 二个月、36 六个月', () => {
    const tiers: Array<[number, number, string]> = [
      [3, 1, '三个月以上不满一年'],
      [11, 1, '三个月以上不满一年'],
      [12, 2, '一年以上不满三年'],
      [35, 2, '一年以上不满三年'],
      [36, 6, '三年以上固定期限或无固定期限'],
    ];
    for (const [months, ceiling, label] of tiers) {
      const atCeiling = find(term(months, ceiling), 'R-EMP-008');
      expect(atCeiling.decision, `${months} 个月 / 试用期 ${ceiling}`).toBe('pass');
      expect(atCeiling.reason, `${months} 个月`).toContain(label);
      expect(atCeiling.reason, `${months} 个月`).toContain(`上限 ${ceiling} 个月`);
      const oneOver = find(term(months, ceiling + 1), 'R-EMP-008');
      expect(oneOver.decision, `${months} 个月 / 试用期 ${ceiling + 1}`).toBe('hit');
      expect(oneOver.reason, `${months} 个月`).toContain('涉嫌超出法定上限');
    }
  });

  it('以完成一定工作任务为期限的合同不得约定试用期，即便同句写了起止写法', () => {
    const text = `第一条 合同期限与试用期
本合同为以完成一定工作任务为期限的劳动合同，自 2026 年 3 月 1 日起至本项目整线验收之日止，试用期 1 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('hit');
    expect(f.reason).toContain('以完成一定工作任务为期限');
    expect(f.reason).toContain('依法不得约定试用期');
    expect(f.quote).toBe('试用期 1 个月');
  });

  it('合同期限没写时只报「未识别」，不冒充不得约定试用期也不给通过', () => {
    const f = find(`第一条 试用期\n试用期 2 个月，自入职之日起算。`, 'R-EMP-008');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('合同期限未识别');
    expect(f.reason).not.toContain('不得约定试用期');
    expect(f.suggestion).toContain('补齐合同期限');
  });

  it('禁止档与档位命中都保留可回查的原文偏移', () => {
    for (const text of [term(2, 1), term(6, 2), term(24, 3)]) {
      const f = find(text, 'R-EMP-008');
      expect(f.quote).toBe(text.slice(f.start, f.end));
    }
  });
});

/** 引用必须能原样切回原文，否则界面高亮会指错位置。 */
function expectLocatable(text: string, f: { quote?: string; start?: number; end?: number }) {
  expect(f.start, `${f.quote} 缺起始偏移`).toBeTypeOf('number');
  expect(f.end, `${f.quote} 缺结束偏移`).toBeTypeOf('number');
  expect(text.slice(f.start!, f.end!), '偏移与引用不一致').toBe(f.quote);
}

describe('试用期收口一：期限类型识别排除否定表述与未选择的合同类型', () => {
  it('勾选模板里被选中的「以完成一定工作任务为期限」仍按禁止档命中', () => {
    const text = `第一条 合同期限与试用期
合同类型（在□内打√）：□ 固定期限　□ 无固定期限　☑ 以完成一定工作任务为期限
乙方参与整线调试，试用期 2 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('hit');
    expect(f.reason).toContain('以完成一定工作任务为期限');
    expect(f.reason).toContain('依法不得约定试用期');
    expectLocatable(text, f);
  });

  it('「不属于以完成一定工作任务为期限」是否定表述，不得当成禁止档', () => {
    const text = `第一条 合同期限与试用期
本合同不属于以完成一定工作任务为期限的劳动合同，为固定期限劳动合同，期限自 2026 年 3 月 1 日起至 2029 年 2 月 28 日止，试用期 3 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.reason).not.toContain('不得约定试用期');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('上限 6 个月');
  });

  it('整列未勾选的类型模板不构成期限类型，按起止日期定档', () => {
    const text = `第一条 合同期限与试用期
合同类型（在□内打√）：□ 固定期限　□ 无固定期限　□ 以完成一定工作任务为期限
本合同期限自 2026 年 3 月 1 日起至 2027 年 2 月 28 日止，试用期 2 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.reason).not.toContain('不得约定试用期');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('上限 2 个月');
  });

  it('两种互斥类型同时勾选时类型存在歧义，转人工而不是猜档位', () => {
    const text = `第一条 合同期限与试用期
合同类型：☑ 固定期限　☑ 以完成一定工作任务为期限
本合同期限自 2026 年 3 月 1 日起至 2029 年 2 月 28 日止，试用期 3 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('期限类型存在歧义');
    expect(f.reason).not.toContain('依法不得约定试用期');
    expect(f.reason).not.toContain('未超过');
    expect(f.suggestion).toContain('人工');
  });
});

describe('试用期收口二：排除否定写法与其他期限，禁止误提取为试用期长度', () => {
  it('「不设试用期」判本项不适用，引用连同否定词一起可回查', () => {
    const text = `第一条 合同期限与试用期
本合同为固定期限三年，不设试用期，员工到岗即按正式岗位待遇执行。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('pass');
    expect(f.quote).toBe('不设试用期');
    expect(f.reason).toContain('不约定试用期');
    expect(f.severity, 'pass 不携带风险等级').toBeUndefined();
    expectLocatable(text, f);
  });

  it('「无需约定试用期」同样排除，两条规则都判本项不适用', () => {
    const text = `第一条 合同期限与试用期
双方确认无需约定试用期，员工到岗即按正式岗位待遇执行。`;
    for (const ruleId of ['R-EMP-008', 'R-EMP-006']) {
      const f = find(text, ruleId);
      expect(f.decision, ruleId).toBe('pass');
      expect(f.reason, ruleId).toContain('无需约定试用期');
      expect(f.reason, ruleId).not.toContain('超过');
      expectLocatable(text, f);
    }
  });

  it('否定写法与肯定写法并存时不断定未约定试用期，转人工复核', () => {
    const text = `第一条 合同期限与试用期
本合同不设置试用期，但试用期工资按转正工资的 80% 发放。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).not.toContain('不约定试用期');
  });

  it('培训期、考核期的数字不算试用期长度', () => {
    const text = `第一条 合同期限与试用期
本合同为固定期限劳动合同，期限自 2026 年 3 月 1 日起至 2026 年 5 月 31 日止，不设试用期，培训期 3 个月、考核期 2 个月。`;
    for (const ruleId of ['R-EMP-008', 'R-EMP-006']) {
      const findings = reviewOne(text, ruleId).findings;
      for (const f of findings) {
        expect(f.reason, `${ruleId} ${f.reason}`).not.toContain('试用期 3 个月');
        expect(f.reason, `${ruleId} ${f.reason}`).not.toContain('试用期 2 个月');
      }
      expect(findings.some((f) => f.decision === 'hit'), ruleId).toBe(false);
    }
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('pass');
    expect(f.quote).toBe('不设试用期');
  });

  it('只有「试用期」字样而数字属于另一种期限时，转人工而不是判合规', () => {
    const text = `第一条 试用期
转正前设考核期 2 个月，试用期时长由双方另行商定。`;
    for (const ruleId of ['R-EMP-008', 'R-EMP-006']) {
      const f = find(text, ruleId);
      expect(f.decision, ruleId).toBe('needs_review');
      expect(f.reason, ruleId).not.toContain('试用期 2 个月');
    }
  });

  it('正常的试用期约定不受排除逻辑影响，仍按档位比对', () => {
    const text = `第一条 合同期限与试用期
本合同为固定期限劳动合同，期限自 2026 年 3 月 1 日起至 2027 年 2 月 28 日止，试用期 5 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('hit');
    expect(f.reason).toContain('试用期 5 个月超过');
  });
});

describe('试用期收口三：起止日期按日数计算，算不准就转人工', () => {
  const ranged = (start: string, end: string, probation: number) => `第一条 合同期限与试用期
本合同为固定期限劳动合同，期限自 ${start} 日起至 ${end} 日止，试用期 ${probation} 个月。`;

  it('三年期（至次年 2 月 28 日止）满 36 个月，按最高档不再误判超限', () => {
    const f = find(ranged('2026 年 3 月 1 日', '2029 年 2 月 28 日', 6), 'R-EMP-008');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('上限 6 个月');
    expect(f.reason).not.toContain('上限 2 个月');
  });

  it('满一年（至次年 2 月 28 日止）按「一年以上」档', () => {
    const pass = find(ranged('2026 年 3 月 1 日', '2027 年 2 月 28 日', 2), 'R-EMP-008');
    expect(pass.decision).toBe('pass');
    expect(pass.reason).toContain('上限 2 个月');
    const over = find(ranged('2026 年 3 月 1 日', '2027 年 2 月 28 日', 3), 'R-EMP-008');
    expect(over.decision).toBe('hit');
  });

  it('满三个月进入可比档，少一天则落入禁止档', () => {
    const exactly = find(ranged('2026 年 3 月 1 日', '2026 年 5 月 31 日', 2), 'R-EMP-008');
    expect(exactly.reason).not.toContain('不得约定试用期');
    expect(exactly.decision).toBe('hit');
    expect(exactly.reason).toContain('上限 1 个月');
    const short = find(ranged('2026 年 3 月 1 日', '2026 年 5 月 30 日', 2), 'R-EMP-008');
    expect(short.decision).toBe('hit');
    expect(short.reason).toContain('不满三个月');
  });

  it('未写日号且两端跨档时不定档位，转人工而不是给通过', () => {
    const text = `第一条 合同期限与试用期
本合同为固定期限劳动合同，期限自 2026 年 3 月 起至 2029 年 2 月 止，试用期 6 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('未写明日号');
    expect(f.reason).not.toContain('未超过');
    expect(f.reason).not.toContain('超过');
  });

  it('未写日号但两端同档时仍给出档位结论，不是一律转人工', () => {
    const text = `第一条 合同期限与试用期
本合同为固定期限劳动合同，期限自 2026 年 4 月 起至 2027 年 8 月 止，试用期 2 个月。`;
    const f = find(text, 'R-EMP-008');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('上限 2 个月');
  });

  it('日号越界或起止颠倒时不猜档位，转人工复核', () => {
    for (const text of [
      ranged('2026 年 2 月 30 日', '2029 年 2 月 28 日', 6),
      ranged('2029 年 3 月 1 日', '2026 年 2 月 28 日', 6),
    ]) {
      const f = find(text, 'R-EMP-008');
      expect(f.decision).toBe('needs_review');
      expect(f.reason).not.toContain('未超过');
    }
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

describe('试用期工资的比例写法同样要按 80% 下限比对', () => {
  const RAW = `第一条 劳动报酬
乙方月工资为 4000 元，试用期工资为转正工资的 60%。`;

  it('「试用期工资为转正工资的 60%」直接给出比例，不再落到「未写明转正工资」', () => {
    const f = find(RAW, 'R-EMP-009');
    expect(f.decision).toBe('hit');
    expect(f.reason).toContain('60%');
    expect(f.reason).toContain('80%');
    expect(f.basisRefs).toContain('《劳动合同法》第20条');
    // 引用必须是原文切片，界面高亮才不会指错
    const raw = RAW;
    expect(raw.slice(f.start, f.end)).toBe(f.quote);
  });

  it('比例等于或高于下限时判通过，并保留最低工资仍需人工核对的提示', () => {
    for (const [pct, word] of [
      ['80%', '不低于'],
      ['100%', '不低于'],
    ] as const) {
      const f = find(`第一条 劳动报酬\n乙方月工资为 4000 元，试用期工资为转正工资的 ${pct}。`, 'R-EMP-009');
      expect(f.decision, pct).toBe('pass');
      expect(f.reason, pct).toContain(word);
      expect(f.suggestion, pct).toContain('最低工资');
    }
  });

  it('同句里另有百分数时不串成试用期比例，仍按数额比对', () => {
    const f = find(
      `第一条 劳动报酬
乙方月工资为 8,000 元，试用期工资为 6,000 元，绩效不超过工资的 20%。`,
      'R-EMP-009',
    );
    expect(f.reason).toContain('6,000 元低于约定工资 8,000 元的 80%');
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
    // 同一条规则现在可以同时给出「实质风险」与「形式核对」两类结论，所以按整组结论判定，
    // 硬条件是：绝不允许出现 pass。
    const findings = reviewOne(text, ruleId).findings;
    expect(findings.length, ruleId).toBeGreaterThan(0);
    for (const f of findings) {
      expect(f.decision, `${ruleId} ${f.reason}`).not.toBe('pass');
      expect(f.suggestion.length, ruleId).toBeGreaterThan(0);
      if (f.decision === 'needs_review') expect(f.suggestion, ruleId).toContain('人工');
    }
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
    const baseline = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    }).findings;
    const pack = loadEmploymentRulePack();
    pack.rules = pack.rules.map((r) => (r.id === 'R-EMP-004' ? { ...r, enabled: false } : r));
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    expect(result.findings.map((f) => f.ruleId)).not.toContain('R-EMP-004');
    // 停用一条规则只摘掉它自己的结论，其他规则的结论一条都不能少
    const others = (list: ReviewResult['findings']) => list.filter((f) => f.ruleId !== 'R-EMP-004').map((f) => `${f.ruleId}|${f.decision}`).sort();
    expect(others(result.findings)).toEqual(others(baseline));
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
    expect(result.ruleVersion).toBe(loadEmploymentRulePack().version);
    expect(result.findings.map((f) => f.id)).toEqual(result.findings.map((_, i) => `F${String(i + 1).padStart(3, '0')}`));
    // 结论编号必须连续无空洞，且条数不再等于规则数（一条规则可多产出、数据核对可沉默）
    expect(result.findings.length).toBeGreaterThan(7);
  });
});

/**
 * 回复 A-P1-05（docs/demo-employment-samples.md §2）的三个口径问题：
 * 1) 等于上限判通过（「不超过」语义）；2) 付款方向为甲方→乙方时判通过，只认方向不评价优劣；
 * 3) 未定位到工时/社保给 needs_review，不断言缺失。结论由引擎实算，不写死在引擎里。
 */
describe('E/F 劳动样例口径确认（C 复核）', () => {
  /** 每条规则在样例上必须出现的结论强度；同一条规则允许多条结论（如「形式核对通过」与「实质风险」并存）。 */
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
      'R-EMP-003': 'hit',
      'R-EMP-004': 'needs_review',
      'R-EMP-005': 'needs_review',
      'R-EMP-006': 'hit',
      'R-EMP-007': 'hit',
    },
  };

  /** 样例上允许命中（hit）的规则全集：多一条即过报，少一条即漏报。 */
  const HITS: Record<string, string[]> = {
    'sample-employment-clear-boundary': [],
    'sample-employment-risk-review': ['R-EMP-003', 'R-EMP-006', 'R-EMP-007', 'R-EMP-008'],
  };

  it.each(Object.keys(MATRIX))('%s 的结论口径与命中全集一致', (id) => {
    const sample = contractSamples.find((s) => s.id === id)!;
    const result = reviewContract({
      rawText: sample.text,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    for (const [ruleId, decision] of Object.entries(MATRIX[id])) {
      const got = result.findings.filter((x) => x.ruleId === ruleId).map((x) => x.decision);
      expect(got, `${id} ${ruleId}：${got.join('/')}`).toContain(decision);
    }
    const hitRules = [...new Set(result.findings.filter((f) => f.decision === 'hit').map((f) => f.ruleId))].sort();
    expect(hitRules, id).toEqual([...HITS[id]].sort());
    // 存在性 pass 不得掩盖同一条款的实质风险：样例 F 的劳动报酬既给出 pass 也给出 hit
    if (id === 'sample-employment-risk-review') {
      const wage = result.findings.filter((f) => f.ruleId === 'R-EMP-003').map((f) => f.decision);
      expect(wage).toContain('pass');
      expect(wage).toContain('hit');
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
