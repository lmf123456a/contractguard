import { describe, expect, it } from 'vitest';
import * as engine from '../../src/engine';
import { parseContract } from '../../src/engine/parser';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import { contractSamples } from '../../src/data/samples/samples';
import { declaredStatuteRefs, REF_SHAPE } from './statuteRefs';
import type { ReviewInput, ReviewResult, Rule, RuleKind } from '../../src/types/contract';

const INCOMPLETE = `第一条 合作内容
甲方委托乙方加工夹具 40 套。

第二条 其他
未尽事宜由双方协商。`;

const COMPLETE = `第一条 交付
乙方于 2027 年 2 月 1 日前交货至甲方车间。

第二条 验收
甲方在到货后 10 日内完成验收并出具验收单。

第三条 付款
甲方于验收合格后 30 日内支付尾款。

第四条 质量保证
质保期 12 个月，由乙方免费保修。

第五条 违约责任
违约方承担相应赔偿责任。`;

// 带金额、免责与争议约定的合同：条文线索只会在这类输入上出现，用于核对依据是否全部来自静态声明表。
const RICH_AMOUNTS = `第一条 金额与价款
合同总价人民币 320,000 元（不含税 283,186 元，税额 36,814 元），结算金额以甲方审计结果为准。

第二条 责任限制
货物一经签收，甲方不得以任何理由要求乙方承担任何责任。

第三条 争议解决
因本合同发生争议，提交北京仲裁委员会仲裁，也可以向人民法院起诉。`;

function review(rawText: string): ReviewResult {
  return reviewContract({
    rawText,
    contractType: 'manufacturing_procurement',
    partySide: 'buyer',
    rulePack: loadDefaultRulePack(),
  });
}

describe('必备条款检查', () => {
  it('缺少证据时输出 needs_review 而不是断言缺失或违法', () => {
    const findings = review(INCOMPLETE).findings.filter((f) => f.ruleId === 'R-WAR-005');
    expect(findings).toHaveLength(1);
    expect(findings[0].decision).toBe('needs_review');
    expect(findings[0].clauseId).toBeUndefined();
    expect(findings[0].reason).toContain('未在文中可靠定位');
    expect(findings[0].suggestion).toContain('人工');
  });

  it('每条启用的存在性/语义规则都有结论，数据核对只在没有可比数据时沉默', () => {
    const pack = loadDefaultRulePack();
    const enabled = pack.rules.filter((r) => r.enabled);
    // 只有依赖合同里具体数字/日期的核对才允许「无数据即无结论」，其余必须给出判定。
    const ALWAYS_ANSWER: RuleKind[] = ['payment_days_max', 'required_clause', 'clause_balance', 'semantic_cross_check'];
    const DATA_DRIVEN: RuleKind[] = ['amount_consistency', 'date_logic'];
    for (const rule of enabled) {
      expect([...ALWAYS_ANSWER, ...DATA_DRIVEN], `${rule.id} ${rule.kind}`).toContain(rule.kind);
    }

    const ids = new Set(review(COMPLETE).findings.map((f) => f.ruleId));
    for (const rule of enabled) {
      if (DATA_DRIVEN.includes(rule.kind)) continue;
      // 同一条规则可以多产出（多个条款各自有风险），但至少要有结论
      expect(ids.has(rule.id), rule.id).toBe(true);
    }
    // 这份合同没有金额、争议解决、变更等约定，不得出现 hit，也不得把缺项写成 pass
    const result = review(COMPLETE);
    expect(result.findings.some((f) => f.decision === 'hit')).toBe(false);
    // 三层都必须真的执行并在结果里可见，否则页面无法区分「审过没问题」和「没审」
    const coverage = result.coverage;
    expect(coverage, 'coverage').toBeDefined();
    for (const layer of ['logic', 'rule', 'semantic'] as const) {
      expect(coverage?.[layer], layer).toBeGreaterThan(0);
    }

    // 合同给出可比数据时，两类数据核对必须随之产生结论（否则等于从未执行）
    const MISMATCH = `第一条 金额与价款
合同总价人民币 100,000 元（不含税 90,000 元，税额 9,000 元）。

第二条 履行期限
乙方应于 2027 年 1 月 1 日前完成图纸确认，于 2026 年 12 月 30 日前交付样品。`;
    const busyIds = new Set(review(MISMATCH).findings.map((f) => f.ruleId));
    for (const rule of enabled.filter((r) => DATA_DRIVEN.includes(r.kind))) {
      expect(busyIds.has(rule.id), rule.id).toBe(true);
    }
  });

  it('不虚构法律依据：依据类型合法，条文线索必须逐字来自静态声明', () => {
    const pack = loadDefaultRulePack();
    const declared = declaredStatuteRefs();
    for (const rule of pack.rules) {
      expect(['internal_policy', 'statute_reference']).toContain(rule.basisType);
      if (rule.basisType === 'internal_policy') expect(rule.statuteRefs, rule.id).toBeUndefined();
      else expect((rule.statuteRefs ?? []).length, rule.id).toBeGreaterThan(0);
    }
    let checked = 0;
    for (const text of [COMPLETE, INCOMPLETE, RICH_AMOUNTS]) {
      for (const f of review(text).findings) {
        for (const ref of f.basisRefs ?? []) {
          checked += 1;
          expect(ref, f.ruleId).toMatch(REF_SHAPE);
          expect(declared.has(ref), ref).toBe(true);
        }
      }
    }
    // 至少真的核对到若干条依据，否则本用例等于没跑
    expect(checked).toBeGreaterThan(0);
  });

  it('边界输入不导致崩溃', () => {
    expect(review('').findings[0].decision).toBe('needs_review');
    expect(review('随机的一句话，没有任何编号').findings[0].decision).toBe('needs_review');
    const repeated = `第一条 付款\n甲方于验收合格后 75 日内付款。\n\n第二条 复述\n甲方于验收合格后 75 日内付款。`;
    const hits = review(repeated).findings.filter((f) => f.decision === 'hit');
    expect(hits).toHaveLength(2);
    expect(hits[0].start).not.toBe(hits[1].start);
  });

  it('结果始终符合共享契约形状', () => {
    const result = review(COMPLETE);
    expect(result.reviewId).toMatch(/[0-9a-f-]{36}/);
    expect(Date.parse(result.createdAt)).not.toBeNaN();
    expect(result.rulePackId).toBe('pack-mfg-demo');
    expect(result.ruleVersion).toBe(loadDefaultRulePack().version);
    expect(result.partySide).toBe('buyer');
  });
});

// 前言（合同名称、甲乙方抬头、免责说明）会被解析成 A00 结构区，供 B 做原文定位，
// 但它不是条款：里面的关键词不能作为规则证据。
const PREAMBLE_NEGATION = `虚构设备采购合同
（本样例刻意缺少验收、交付、违约与质保安排，仅用于验证「需人工复核」提示。）

第一条 付款方式
甲方收到全额发票后 75 日内支付合同款。`;

describe('结构区 A00 不参与规则判定', () => {
  it('前言单独成条返回给页面，但不产生条款证据', () => {
    const result = review(PREAMBLE_NEGATION);
    expect(result.clauses.map((c) => c.id)).toEqual(['A00', 'A01']);
  });

  it.each(['R-ACC-002', 'R-DEL-003', 'R-BRE-004', 'R-WAR-005'])(
    '%s：前言里的「缺少验收、质保」不算证据，仍为 needs_review',
    (ruleId) => {
      const finding = review(PREAMBLE_NEGATION).findings.find((f) => f.ruleId === ruleId);
      expect(finding?.decision).toBe('needs_review');
      expect(finding?.clauseId).toBeUndefined();
    },
  );

  it('付款结果仍定位到真实条款，不引用前言', () => {
    const result = review(PREAMBLE_NEGATION);
    const hit = result.findings.find((f) => f.ruleId === 'R-PAY-001' && f.decision === 'hit');
    const clause = result.clauses.find((c) => c.id === 'A01');
    expect(hit?.clauseId).toBe('A01');
    expect(clause).toBeDefined();
    // 引用必须落在编号条款区间内，而不是覆盖 A00 前言
    expect(hit!.start!).toBeGreaterThanOrEqual(clause!.start);
    expect(hit!.end!).toBeLessThanOrEqual(clause!.end);
    expect(PREAMBLE_NEGATION.slice(hit?.start ?? -1, hit?.end ?? -1)).toBe(hit?.quote);
    expect(hit?.quote).toContain('75');
  });

  it.each(contractSamples)('样例 $id 的任何结果都不指向 A00', (sample) => {
    const result = review(sample.text);
    expect(result.clauses.some((c) => c.id === 'A00')).toBe(true);
    expect(result.findings.filter((f) => f.clauseId === 'A00')).toEqual([]);
  });
});

// 规则类型分派必须由 switch 显式登记：新增 kind 时不能悄悄落到别的执行器上产生假结论。
describe('规则类型分派', () => {
  it('未知 kind 只给需人工复核，不抛错也不借用其他执行器', () => {
    const pack = loadDefaultRulePack();
    const unknown: Rule = {
      ...pack.rules[0],
      id: 'R-NEW-999',
      name: '自动续约上限',
      kind: 'renewal_days_max' as unknown as Rule['kind'],
    };
    const result = reviewContract({
      rawText: COMPLETE,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rulePack: { ...pack, rules: [unknown] },
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].decision).toBe('needs_review');
    expect(result.findings[0].reason).toContain('没有对应的执行器');
    expect(result.findings[0].reason).toContain('renewal_days_max');
    expect(result.findings[0].start).toBeUndefined();
    expect(result.findings[0].quote).toBeUndefined();
  });
});

// C 的技术文档把 engine/index.ts 定为引擎公共出口：A/B 应从这一处取能力，而不是各摸各的文件路径。
describe('引擎公共出口', () => {
  const TEXT = `第一条 交付
乙方于 2027 年 2 月 1 日前交货至甲方车间。`;

  it('index.ts 只暴露 parseContract 与 reviewContract', () => {
    expect(Object.keys(engine).sort()).toEqual(['parseContract', 'reviewContract']);
  });

  it('出口与模块内直接引用得到同一结果', () => {
    expect(engine.parseContract(TEXT)).toEqual(parseContract(TEXT));
    const input: ReviewInput = {
      rawText: TEXT,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rulePack: loadDefaultRulePack(),
    };
    expect(engine.reviewContract(input).findings).toEqual(reviewContract(input).findings);
  });
});
