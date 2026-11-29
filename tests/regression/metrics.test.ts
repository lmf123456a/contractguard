import { describe, expect, it } from 'vitest';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack, loadEmploymentRulePack } from '../../src/data/rules/rules';
import { evaluateCase, isLocatable, summarize, type CaseReport, type RegressionCase } from './harness';
import { regressionCases } from './cases';

/**
 * 八类场景的回归指标表。
 *
 * 阈值口径（写进 PR 与验收报告，不对外宣称成果）：
 * 召回率 ≥ 0.90、精确率 ≥ 0.85 是**内部优化目标**；
 * 「偏移可原样回查」与「不得命中已声明的禁用写法」是硬条件，任何一条不满足即测试失败。
 */

const packs = { procurement: loadDefaultRulePack(), employment: loadEmploymentRulePack() };

function run(rc: RegressionCase): CaseReport {
  const result = reviewContract({
    rawText: rc.text,
    contractType: rc.contractType,
    partySide: rc.partySide,
    rulePack: packs[rc.pack],
  });
  return evaluateCase(rc, result.findings);
}

const reports = regressionCases.map(run);

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + ' '.repeat(width - value.length);
}

describe('八类场景回归指标', () => {
  it.each(regressionCases.map((rc) => rc.id))('%s', (caseId) => {
    const rc = regressionCases.find((c) => c.id === caseId) as RegressionCase;
    const report = run(rc);
    const metrics = summarize([report], [rc]);
    const missed = rc.expected.filter((r) => report.missed.includes(r.id));
    console.log(
      `\n[${rc.id}] ${rc.title}\n` +
        `  结论 ${report.findings.length} 条｜预期风险 ${rc.expected.length}｜检出 ${report.detected.length}｜漏报 ${report.missed.length}｜误报 ${report.falsePositives.length}｜未对照命中 ${report.unmatchedHits.length}\n` +
        `  召回 ${metrics.recall} ｜精确 ${metrics.precision} ｜定位 ${metrics.locationRate}`,
    );
    for (const risk of missed) console.log(`  漏报 ${risk.id}: ${risk.label}`);
    for (const fp of report.falsePositives) console.log(`  误报 ${fp.riskId}: ${fp.ruleId} ${fp.reason}`);
    for (const extra of report.unmatchedHits) console.log(`  未对照 ${extra.ruleId}: ${extra.reason}`);

    // 硬条件一：所有带偏移的结论必须能从原文原样切回，否则前端不会高亮
    for (const f of report.findings) {
      if (f.start === undefined) continue;
      expect(isLocatable(f, rc.text), `${rc.id} ${f.ruleId} 偏移无法回查: ${f.reason.slice(0, 30)}`).toBe(true);
    }
    // 硬条件二：已声明的「不该报」写法一条都不能出现
    expect(report.falsePositives, `${rc.id} 出现确认误报`).toEqual([]);
    // 优化目标：召回率（漏报清单直接指向要补的检查）
    expect(metrics.recall, `${rc.id} 召回率 ${metrics.recall} < 0.9，漏报 ${report.missed.join('、')}`).toBeGreaterThanOrEqual(0.9);
  });

  it('汇总指标与内部目标', () => {
    const m = summarize(reports, regressionCases);
    const lines = [
      `场景数=${reports.length} 预期风险=${m.risks} 检出=${m.detected} 漏报=${m.missed}`,
      `命中结论=${m.hits} 预期内命中=${m.usefulHits} 未对照命中=${m.unmatchedHits} 确认误报=${m.forbiddenHits}`,
      `召回率=${m.recall}（内部目标 ≥0.90） 精确率=${m.precision}（内部目标 ≥0.85） 定位准确率=${m.locationRate}（硬条件 =1.00）`,
    ];
    console.log('\n' + '  ' + lines.join('\n  '));
    for (const r of reports) {
      const one = summarize([r], [regressionCases.find((c) => c.id === r.caseId) as RegressionCase]);
      console.log('  ' + pad(r.caseId, 30) + pad(`风险${one.risks}`, 10) + pad(`检出${one.detected}`, 10) + pad(`漏报${one.missed}`, 10) + pad(`命中${one.hits}`, 8) + `召回${one.recall}`);
    }
    expect(m.locationRate).toBe(1);
    expect(m.forbiddenHits).toBe(0);
    expect(m.recall, `汇总召回率 ${m.recall}`).toBeGreaterThanOrEqual(0.9);
    expect(m.precision, `汇总精确率 ${m.precision}`).toBeGreaterThanOrEqual(0.85);
  });
});
