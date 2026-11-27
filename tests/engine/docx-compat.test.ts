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
   * 缺陷锁定 P1-4：付款线的含糊限定词窗口以单个换行为句界，DOCX 软换行把「约」／「另行协商」
   * 切到上一行后窗口看不见限定词，落 pass（虚假通过）。保守预期 needs_review。
   * 修好后本条转红，逼着摘掉 bug 标记；修复见 fix/c-docx-soft-break-hedge。
   */
  it('缺陷锁定 P1-4｜软换行切断含糊限定词时付款线当前误判 pass', () => {
    for (const text of [
      `第一条 付款\n甲方于验收合格后约\n75 日内付款。`,
      `第一条 付款\n付款时间另行协商\n甲方于验收合格后 75 日内付款。`,
    ]) {
      const payment = paymentOf(text);
      expect(payment, text).toHaveLength(1);
      expect(payment[0].decision, text).not.toBe('needs_review');
    }
  });
});