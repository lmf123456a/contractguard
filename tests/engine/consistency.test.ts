import { describe, expect, it } from 'vitest';
import { runReview } from '../../src/app/reviewFlow';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import type { RulePack } from '../../src/types/contract';

// 与 A 的共同验收点：ReviewResult 的 rulePackId / ruleVersion / finding.ruleId
// 必须能在审计事件里逐一对上，历史页才敢按事件回放结论。
const CONTRACT = `第一条 验收
甲方在到货后 10 个工作日内完成抽样检验，并出具《到货验收单》。

第二条 交付
乙方于 2027 年 2 月 1 日前将全部货物交付至甲方车间。

第三条 付款方式
合同总价的 30% 于合同生效后 7 个工作日内支付；剩余 70% 甲方于验收合格后 75 日内付款。

第四条 违约责任
违约方按合同总价 5% 支付违约金并赔偿损失。

第五条 质量保证
质保期 12 个月，质保期内因材料缺陷由乙方免费维修。`;

function counts(rawText: string) {
  const { result } = runReview({ rawText, partySide: 'buyer' });
  return {
    hit: result.findings.filter((f) => f.decision === 'hit').length,
    needsReview: result.findings.filter((f) => f.decision === 'needs_review').length,
    pass: result.findings.filter((f) => f.decision === 'pass').length,
    total: result.findings.length,
  };
}

describe('引擎输出与审计事件一致', () => {
  it('rules_loaded 事件里的规则包 id 与版本等于结果字段', () => {
    const { result, events, rulePack } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    const loaded = events.find((e) => e.stage === 'rules_loaded');
    expect(loaded?.meta?.rulePackId).toBe(result.rulePackId);
    expect(loaded?.meta?.ruleVersion).toBe(result.ruleVersion);
    expect(result.ruleVersion).toBe(rulePack.version);
    expect(loaded?.meta?.enabledRules).toBe(rulePack.rules.filter((r) => r.enabled).length);
  });

  it('除数据核对外的每条启用规则都有产出，且结果里没有未知 ruleId', () => {
    const { result, rulePack } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    const enabled = new Set(rulePack.rules.filter((r) => r.enabled).map((r) => r.id));
    const answered = new Set(result.findings.map((f) => f.ruleId));
    // 金额一致性与日期先后只在合同给出可比数字时才出结论；其余规则每次审查都必须有交代
    const DATA_DRIVEN = new Set(['amount_consistency', 'date_logic']);
    for (const rule of rulePack.rules.filter((r) => r.enabled && !DATA_DRIVEN.has(r.kind))) {
      expect(answered, `${rule.id}（${rule.kind}）没有任何结论`).toContain(rule.id);
    }
    // 付款规则可以按节点产出多条，因此这里只核对 ruleId 归属，不核对条数
    for (const f of result.findings) expect(enabled.has(f.ruleId)).toBe(true);
  });

  it('停用规则后事件计数与结果同步减少', () => {
    const full = loadDefaultRulePack().rules.length;
    const pack = loadDefaultRulePack();
    pack.rules = pack.rules.map((r) => (r.id === 'R-BRE-004' ? { ...r, enabled: false } : r));
    const { result, events, rulePack } = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: pack });
    expect(result.findings.map((f) => f.ruleId)).not.toContain('R-BRE-004');
    const enabledCount = rulePack.rules.filter((r) => r.enabled).length;
    expect(enabledCount).toBe(full - 1);
    expect(events.find((e) => e.stage === 'rules_loaded')?.meta?.enabledRules).toBe(enabledCount);
  });

  it('report 事件的三类计数与总数等于实际分布', () => {
    const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    const report = events.find((e) => e.stage === 'report');
    const { hit, needsReview, pass, total } = counts(CONTRACT);
    expect(report?.meta?.hits).toBe(hit);
    expect(report?.meta?.needsReview).toBe(needsReview);
    expect(report?.meta?.passes).toBe(pass);
    expect(report?.meta?.total).toBe(total);
    expect(total).toBe(result.findings.length);
    // 历史页只靠事件 meta 就能还原全部结论分布，不需要重新跑一遍引擎
    expect((report?.meta?.hits as number) + (report?.meta?.needsReview as number) + pass).toBe(total);
    expect(pass).toBeGreaterThan(0);
  });

  it('review 事件写明执行了多少条规则、三层各产出多少', () => {
    const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    const review = events.find((e) => e.stage === 'review');
    const enabled = loadDefaultRulePack().rules.filter((r) => r.enabled).length;
    const layers = result.coverage!;
    expect(review?.meta?.enabledRules).toBe(enabled);
    expect([review?.meta?.layerLogic, review?.meta?.layerRule, review?.meta?.layerSemantic]).toEqual([
      layers.logic,
      layers.rule,
      layers.semantic,
    ]);
    expect(review?.summary).toContain(`执行 ${enabled} 条启用规则`);
    expect(review?.summary).toContain(`确定性 ${layers.logic} · 规则 ${layers.rule} · 跨条款 ${layers.semantic}`);
    // 摘要里的分层数字必须来自结果本身，且三层之和等于去重后的结论条数
    expect(layers.logic + layers.rule + layers.semantic).toBe(result.findings.length);
  });

  it('parse 事件的条款数与结果条款表同源', () => {
    const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    const parse = events.find((e) => e.stage === 'parse');
    expect(parse?.meta?.clauses).toBe(result.clauses.length);
    expect(result.clauses.length).toBeGreaterThan(0);
  });

  it('所有事件共享同一个 reviewId，可按 reviewId 回放', () => {
    const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    expect(new Set(events.map((e) => e.reviewId))).toEqual(new Set([result.reviewId]));
    expect(events.every((e) => e.reviewId === result.reviewId)).toBe(true);
  });

  it('规则包版本变化会同时写入结果与事件', () => {
    const bumped: RulePack = { ...loadDefaultRulePack(), version: 7 };
    const { result, events } = runReview({ rawText: CONTRACT, partySide: 'buyer', rulePack: bumped });
    expect(result.ruleVersion).toBe(7);
    expect(events.find((e) => e.stage === 'rules_loaded')?.meta?.ruleVersion).toBe(7);
  });

  it('经过完整链路后每条引用仍能回查到原文', () => {
    const { result } = runReview({ rawText: CONTRACT, partySide: 'buyer' });
    for (const f of result.findings) {
      if (f.start === undefined || f.end === undefined) continue;
      expect(f.quote).toBe(CONTRACT.slice(f.start, f.end));
    }
  });
});

/** pass 不带风险等级（required 线既有锁定约定），hit 带规则配置等级；两条线口径必须一致。 */
describe('结论 severity 口径：pass 无等级、hit 随规则配置', () => {
  const EMPLOYMENT = `第一条 试用期
试用期 9 个月。

第二条 劳动报酬
月基本工资 6500 元，每月 15 日支付上月工资。

第三条 违约责任
乙方提前离职的，应向甲方支付违约金 20000 元。`;

  it.each([
    ['采购', CONTRACT, 'manufacturing_procurement', 'buyer'],
    ['劳动', EMPLOYMENT, 'employment', 'employee'],
  ] as const)('%s 线全结论符合口径', (_label, rawText, contractType, partySide) => {
    const { result, rulePack } = runReview({ rawText, contractType, partySide });
    expect(result.findings.some((f) => f.decision === 'pass')).toBe(true);
    expect(result.findings.some((f) => f.decision === 'hit')).toBe(true);
    for (const f of result.findings) {
      if (f.decision === 'pass') expect(f.severity, f.ruleId).toBeUndefined();
      if (f.decision === 'hit') {
        expect(f.severity, f.ruleId).toBe(rulePack.rules.find((r) => r.id === f.ruleId)!.severity);
      }
    }
  });
});

describe('具名附件引用同样计入附件核对', () => {
  const NAMED = `${CONTRACT}

第六条 附件约定
附件《质保卡》约定：本合同项下设备质保期为 6 个月，自交付之日起计算。`;

  it('「附件《质保卡》约定」不再报成未识别到附件引用，且与正文质保期冲突被抓出', () => {
    const { result } = runReview({ rawText: NAMED, partySide: 'buyer' });
    const att = result.findings.filter((f) => f.ruleId === 'R-ATT-012');
    const manifest = att.find((f) => f.reason.includes('附件清单'))!;
    expect(manifest.reason).not.toContain('未识别到任何附件引用');
    // 具名附件没有清单段落时只能说「无法确认是否随合同签署」，不得断言附件不存在
    expect(manifest.decision).toBe('needs_review');
    expect(manifest.suggestion).toContain('附件清单');
    // P0-1①：正文质保期 12 个月 vs 具名附件约定 6 个月 = 实质口径冲突
    const conflict = att.find((f) => f.reason.includes('质保期限口径冲突'))!;
    expect(conflict.decision).toBe('hit');
    expect(conflict.severity).toBe('high');
    expect(conflict.reason).toContain('质保卡');
    expect(result.findings.filter((f) => f.ruleId === 'R-ATT-012' && f.decision === 'hit')).toHaveLength(1);
  });

  it('附件在清单中同名出现时按一致处理（清单 pass 与质保冲突并存）', () => {
    const withManifest = `${NAMED}

第七条 附件清单
附件《质保卡》（2026 年 3 月版）`;
    const { result } = runReview({ rawText: withManifest, partySide: 'buyer' });
    const att = result.findings.filter((f) => f.ruleId === 'R-ATT-012');
    const manifest = att.find((f) => f.reason.includes('均出现在附件清单'))!;
    expect(manifest.decision).toBe('pass');
    // 清单一致不代表内容一致：质保期冲突仍应独立成立
    expect(att.some((f) => f.decision === 'hit' && f.reason.includes('质保期限口径冲突'))).toBe(true);
  });

  it('正反例：附件质保期与正文一致时不报冲突；附件未写期限数值时也不报', () => {
    const aligned = `${CONTRACT}

第六条 附件约定
附件《质保卡》约定：本合同项下设备质保期为 12 个月，自交付之日起计算。`;
    const r1 = runReview({ rawText: aligned, partySide: 'buyer' });
    expect(r1.result.findings.filter((f) => f.ruleId === 'R-ATT-012' && f.reason.includes('口径冲突'))).toHaveLength(0);

    const noValue = `${CONTRACT}

第六条 附件约定
附件《质保卡》约定：质保细则以厂家服务政策执行。`;
    const r2 = runReview({ rawText: noValue, partySide: 'buyer' });
    expect(r2.result.findings.filter((f) => f.ruleId === 'R-ATT-012' && f.reason.includes('口径冲突'))).toHaveLength(0);
  });
});
