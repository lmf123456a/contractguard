import { describe, expect, it } from 'vitest';
import { runReview } from '../../src/app/reviewFlow';
import { loadDefaultRulePack, loadEmploymentRulePack } from '../../src/data/rules/rules';
import { listReviewRecords, saveReviewRecord } from '../../src/audit/history';
import type { RulePack } from '../../src/types/contract';
import { memoryStorage } from '../audit/memory-storage';

const PROCUREMENT = `第一条 付款
甲方于验收合格后 75 日内付款。`;

const EMPLOYMENT = `第一条 合同期限
固定期限三年，试用期 9 个月。

第二条 劳动报酬
月基本工资 6500 元。`;

function disableAll(pack: RulePack): RulePack {
  return { ...pack, rules: pack.rules.map((r) => ({ ...r, enabled: false })) };
}

describe('A-P0-02 全部规则停用时入口阻断', () => {
  it('采购规则包全部停用：抛清晰错误，不执行审查', () => {
    expect(() =>
      runReview({
        rawText: PROCUREMENT,
        contractType: 'manufacturing_procurement',
        partySide: 'buyer',
        rulePack: disableAll(loadDefaultRulePack()),
      }),
    ).toThrow(/没有启用任何规则/);
  });

  it('劳动规则包全部停用：同样阻断，绝不回落采购或显示全通过', () => {
    expect(() =>
      runReview({
        rawText: EMPLOYMENT,
        contractType: 'employment',
        partySide: 'employee',
        rulePack: disableAll(loadEmploymentRulePack()),
      }),
    ).toThrow(/没有启用任何规则/);
  });

  it('空规则数组也被阻断（every 对空集为真）', () => {
    const empty: RulePack = { ...loadDefaultRulePack(), rules: [] };
    expect(() => runReview({ rawText: PROCUREMENT, partySide: 'buyer', rulePack: empty })).toThrow(
      /没有启用任何规则/,
    );
  });

  it('至少启用一条规则时正常审查，且只产出该规则的结果', () => {
    const pack = loadDefaultRulePack();
    const onlyPayment: RulePack = {
      ...pack,
      rules: pack.rules.map((r) => ({ ...r, enabled: r.kind === 'payment_days_max' })),
    };
    const { result } = runReview({ rawText: PROCUREMENT, partySide: 'buyer', rulePack: onlyPayment });
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((f) => f.ruleId === 'R-PAY-001')).toBe(true);
    expect(result.findings.some((f) => f.decision === 'hit')).toBe(true);
  });

  it('阻断不产生错误的历史记录：按界面流程 try/catch 后存储仍为空', () => {
    const store = memoryStorage();
    // 模拟工作台：审查成功才保存；全停用被阻断则不保存
    try {
      const outcome = runReview({
        rawText: PROCUREMENT,
        partySide: 'buyer',
        rulePack: disableAll(loadDefaultRulePack()),
      });
      saveReviewRecord(outcome.result, outcome.rulePack, outcome.events, store);
    } catch {
      // 阻断分支：不应走到 saveReviewRecord
    }
    expect(listReviewRecords(store)).toEqual([]);
  });
});