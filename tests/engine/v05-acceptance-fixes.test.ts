import { describe, expect, it } from 'vitest';
import { runReview } from '../../src/app/reviewFlow';

/**
 * B V0.5 独立验收缺陷修复的回归测试（P0-1）。
 * ① 正文质保期 vs 具名附件质保期口径冲突（另见 consistency.test.ts 的附件核对用例）
 * ② 数量调整后总价不变的勾稽
 * 全部用独立新写的合同片段，不复制既有样例文本；断言只依赖通用规则，不是样例答案硬编码。
 */

const BASE = `虚构设备采购合同（B-V05 验收专用）
合同编号：B-V05-FIX-001
采购方（甲方）：虚构智造有限公司
供应商（乙方）：虚构精密部件厂

第一条 标的与数量
甲方向乙方采购柔性装配单元 8 台，单价人民币 250,000 元，合同总价人民币 2,000,000 元。

第二条 交付
乙方应于 2026-09-30 前交付至甲方苏州工厂并完成安装调试。

第三条 验收
甲方应在交付后 10 个工作日内按技术条件表验收。

第四条 质量保证
整机质保期 12 个月，自验收合格之日起算。

第五条 争议解决
因本合同发生争议，提交苏州仲裁委员会仲裁。

第六条 签署
甲方（盖章）：____ 日期：____
乙方（盖章）：____ 日期：____`;

function review(extra: string) {
  return runReview({ rawText: `${BASE}\n\n${extra}`, contractType: 'manufacturing_procurement', partySide: 'buyer' });
}

describe('P0-1② 数量调整与总价勾稽', () => {
  it('正例：同句「数量由 8 台调整为 10 台，合同总价保持不变」→ R-AMO-006 命中', () => {
    const { result } = review(`第七条 补充条款
采购数量由 8 台调整为 10 台，合同总价保持不变。`);
    const hit = result.findings.find((f) => f.ruleId === 'R-AMO-006' && f.reason.includes('数量增加但总价未复核'));
    expect(hit, '应报出数量-总价矛盾').toBeDefined();
    expect(hit!.decision).toBe('hit');
    expect(hit!.severity).toBe('high');
    expect(hit!.riskCategory).toBe('consistency_error');
    expect(hit!.reason).toContain('25.0%');
    if (hit!.start !== undefined && hit!.end !== undefined && hit!.quote !== undefined) {
      expect(`${BASE}\n\n第七条 补充条款\n采购数量由 8 台调整为 10 台，合同总价保持不变。`.slice(hit!.start, hit!.end)).toBe(hit!.quote);
    }
  });

  it('正例：总价不变写在相邻句 → 转人工复核（不误断言为事实矛盾）', () => {
    const { result } = review(`第七条 补充条款
采购数量由 8 台调整为 10 台。
双方确认合同总价保持不变，交付期顺延。`);
    const f = result.findings.find((x) => x.ruleId === 'R-AMO-006' && x.reason.includes('数量调整与总价表述需人工核对'));
    expect(f, '跨句表述应转人工').toBeDefined();
    expect(f!.decision).toBe('needs_review');
  });

  it('反例：数量调整且总价随之改写 → 不报矛盾', () => {
    const { result } = review(`第七条 补充条款
采购数量由 8 台调整为 10 台，合同总价相应调整为 2,500,000 元。`);
    expect(result.findings.filter((f) => f.ruleId === 'R-AMO-006' && f.reason.includes('总价'))).toHaveLength(0);
  });

  it('反例：总价不变但写明单价同步下调说明 → 属合理商业安排，不报', () => {
    const { result } = review(`第七条 补充条款
采购数量由 8 台调整为 10 台，合同总价保持不变，单价同步下调并由双方书面确认。`);
    expect(result.findings.filter((f) => f.ruleId === 'R-AMO-006' && (f.reason.includes('数量增加但总价未复核') || f.reason.includes('需人工核对')))).toHaveLength(0);
  });

  it('反例：数量未变化（由 8 台调整为 8 台）不触发', () => {
    const { result } = review(`第七条 补充条款
采购数量由 8 台调整为 8 台，合同总价保持不变。`);
    expect(result.findings.filter((f) => f.ruleId === 'R-AMO-006' && f.reason.includes('总价未复核'))).toHaveLength(0);
  });
});

describe('P0-1① 正文与附件质保期冲突（独立夹具）', () => {
  it('正例：正文 12 个月 vs 附件《质保卡》6 个月 → 命中口径冲突', () => {
    const { result } = review(`第七条 附件约定
附件《质保卡》约定：本合同项下设备质保期为 6 个月，自交付之日起计算。`);
    const hit = result.findings.find((f) => f.ruleId === 'R-ATT-012' && f.reason.includes('质保期限口径冲突'));
    expect(hit, '应检出正文/附件质保期冲突').toBeDefined();
    expect(hit!.decision).toBe('hit');
    expect(hit!.reason).toContain('质保卡');
    expect(hit!.reason).toContain('12');
    expect(hit!.reason).toContain('6');
  });

  it('反例：附件质保期与正文一致 → 不报冲突', () => {
    const { result } = review(`第七条 附件约定
附件《质保卡》约定：本合同项下设备质保期为 12 个月，自验收合格之日起算。`);
    expect(result.findings.filter((f) => f.ruleId === 'R-ATT-012' && f.reason.includes('口径冲突'))).toHaveLength(0);
  });

  it('反例：附件未写明期限数值 → 不产生冲突结论（清单缺失另有提示）', () => {
    const { result } = review(`第七条 附件约定
附件《质保卡》约定：保修细则按厂家服务政策执行。`);
    expect(result.findings.filter((f) => f.ruleId === 'R-ATT-012' && f.reason.includes('口径冲突'))).toHaveLength(0);
  });
});
