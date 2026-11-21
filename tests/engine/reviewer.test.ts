import { describe, expect, it } from 'vitest';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import type { ReviewResult } from '../../src/types/contract';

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

  it('五项规则齐备时产生对应数量的结果', () => {
    expect(review(COMPLETE).findings).toHaveLength(5);
  });

  it('不虚构法律依据：依据类型只能是内部规则', () => {
    for (const rule of loadDefaultRulePack().rules) {
      expect(rule.basisType).toBe('internal_policy');
    }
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
    expect(result.ruleVersion).toBe(1);
    expect(result.partySide).toBe('buyer');
  });
});
