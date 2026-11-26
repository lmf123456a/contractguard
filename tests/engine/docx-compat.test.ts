import { describe, expect, it } from 'vitest';
import { parseContract } from '../../src/engine/parser';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack, loadEmploymentRulePack } from '../../src/data/rules/rules';

/**
 * C-P1-04 与 B 的 DOCX 联调（B 分支 feature/b-docx-import，零依赖 ZIP + WordprocessingML 抽取）。
 * 这里不导入 B 的组件，只锁定其输出形态：LF 换行、段间空行归一为 \n\n、w:br 软换行变 \n、
 * w:tab 变 \t、自动编号不在 XML 文本里（抽取后行首编号丢失）。引擎必须对这些形态保守判定。
 */
const BODY = '甲方于验收合格后 75 日内付款至乙方账户。';

function procurement(rawText: string) {
  return reviewContract({
    rawText,
    contractType: 'manufacturing_procurement',
    partySide: 'buyer',
    rulePack: loadDefaultRulePack(),
  });
}

function paymentOf(rawText: string) {
  return procurement(rawText).findings.filter((f) => f.ruleId === 'R-PAY-001');
}

describe('DOCX 抽取形态的引擎兼容（C-P1-04）', () => {
  it('LF 与 CRLF 的条款切分与结论一致', () => {
    const lf = `第一条 付款\n${BODY}\n\n第二条 质保\n乙方提供 12 个月质保。`;
    const crlf = lf.replace(/\n/g, '\r\n');
    const a = procurement(lf);
    const b = procurement(crlf);
    expect(a.clauses.map((c) => c.id)).toEqual(b.clauses.map((c) => c.id));
    expect(a.findings.map((f) => [f.ruleId, f.decision])).toEqual(b.findings.map((f) => [f.ruleId, f.decision]));
    for (const [result, text] of [
      [a, lf],
      [b, crlf],
    ] as const) {
      for (const f of result.findings) {
        if (f.start === undefined || f.end === undefined) continue;
        expect(f.quote).toBe(text.slice(f.start, f.end));
      }
    }
  });

  it('制表符缩进的编号与数字单位间的制表符都不影响判定', () => {
    const text = `第一条\t付款\n甲方于验收合格后 75\t日内付款。`;
    const clauses = parseContract(text);
    expect(clauses.filter((c) => c.id !== 'A00')).toHaveLength(1);
    const payment = paymentOf(text);
    expect(payment.map((f) => f.decision)).toEqual(['hit']);
    expect(payment[0].quote).toBe(text.slice(payment[0].start ?? -1, payment[0].end ?? -1));
  });

  it('w:br 软换行产生的续行并入同一条款，账期照常命中', () => {
    const text = `第一条 付款\n甲方于验收合格后\n75 日内付款至乙方账户。`;
    const clauses = parseContract(text);
    expect(clauses.filter((c) => c.id !== 'A00')).toHaveLength(1);
    const payment = paymentOf(text);
    expect(payment.map((f) => f.decision)).toEqual(['hit']);
    expect(payment[0].quote).toBe('75 日内付款');
  });

  it('段间空行归一为两个换行时不产生多余条款', () => {
    const text = `第一条 付款\n${BODY}\n\n\n第二条 质保\n乙方提供 12 个月质保。`;
    expect(parseContract(text).filter((c) => c.id !== 'A00')).toHaveLength(2);
  });

  it('Word 自动编号丢失后没有行首编号：降级复核，不假装通过', () => {
    const text = `付款\n${BODY}`;
    expect(parseContract(text)).toEqual([]);
    const result = procurement(text);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].decision).toBe('needs_review');
    expect(result.findings[0].ruleId).toBe('-');
  });

  it('劳动线软换行切断句子时保守降级，不产出虚假通过', () => {
    const probation = reviewContract({
      rawText: '第一条 试用期\n试用期约\n3 个月。',
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    expect(probation.findings.find((f) => f.ruleId === 'R-EMP-006')?.decision).toBe('needs_review');
    const penalty = reviewContract({
      rawText: '第一条 违约责任\n乙方提前离职的，应向甲方\n支付违约金 20000 元。',
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadEmploymentRulePack(),
    });
    expect(penalty.findings.find((f) => f.ruleId === 'R-EMP-007')?.decision).toBe('needs_review');
  });

  /**
   * P1-4 已修复（fix/c-docx-soft-break-hedge）：单个 LF 视为软换行，限定词窗口跨行查找；
   * 空行与 CR 仍是硬边界。引用仍只取期限成分，不圈进上一行。
   */
  it('软换行切断含糊限定词时仍降级复核，引用不圈进上一行', () => {
    for (const [text, hedge] of [
      [`第一条 付款\n甲方于验收合格后约\n75 日内付款。`, '「约」'],
      [`第一条 付款\n付款时间另行协商\n甲方于验收合格后 75 日内付款。`, '另行协商'],
    ] as const) {
      const payment = paymentOf(text);
      expect(payment, text).toHaveLength(1);
      expect(payment[0].decision, text).toBe('needs_review');
      expect(payment[0].reason, text).toContain(hedge);
      expect(payment[0].quote).toBe(text.slice(payment[0].start ?? -1, payment[0].end ?? -1));
    }
  });

  it('软换行切在数字与单位之间时不猜期限，落未定位复核', () => {
    const text = `第一条 付款\n甲方于验收合格后 75 日\n左右付款。`;
    const payment = paymentOf(text);
    expect(payment).toHaveLength(1);
    expect(payment[0].decision).toBe('needs_review');
    expect(payment[0].reason).toContain('未能在合同中可靠定位');
    expect(payment[0].quote).toBeUndefined();
  });

  it('空行仍是硬边界：上一段的限定词不污染本段期限', () => {
    const text = `第一条 付款\n付款时间另行协商\n\n第二条 付款\n甲方于验收合格后 75 日内付款。`;
    const payment = paymentOf(text);
    expect(payment.map((f) => f.decision)).toEqual(['hit']);
    expect(payment[0].quote).toBe('75 日内付款');
  });
});