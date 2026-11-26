import { describe, expect, it } from 'vitest';
import { parseContract, STRUCTURAL_CLAUSE_ID } from '../../src/engine/parser';
import { contractSamples } from '../../src/data/samples/samples';
import type { Clause } from '../../src/types/contract';

// 这些字符用码位构造，避免源码里出现裸露的换行/全角空格/BOM 而被编辑器悄悄改掉
const CR = String.fromCharCode(0x0d);
const LF = String.fromCharCode(0x0a);
const FULLWIDTH_SPACE = String.fromCharCode(0x3000);
const BOM = String.fromCharCode(0xfeff);
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const toCRLF = (text: string) => text.replaceAll(LF, CR + LF);

/** 契约核心：每条都能从未改写的原文里原样切回，且标题是起点的连续前缀切片。 */
function assertOffsets(rawText: string, clauses: Clause[]) {
  for (const clause of clauses) {
    expect(clause.text).toBe(rawText.slice(clause.start, clause.end));
    expect(clause.end).toBeGreaterThan(clause.start);
    expect(clause.heading).toBe(rawText.slice(clause.start, clause.start + clause.heading.length));
    expect(clause.heading).not.toContain(LF);
    expect(clause.heading).not.toContain(CR);
    expect(clause.heading.length).toBeLessThanOrEqual(40);
  }
  for (let i = 1; i < clauses.length; i++) {
    expect(clauses[i].start).toBeGreaterThan(clauses[i - 1].start);
    // 两条之间允许出现的只有空白（缩进与换行），不能吞掉任何实际文字
    expect(clauses[i - 1].text.slice(-1).trim()).not.toBe('');
    expect(rawText.slice(clauses[i - 1].end, clauses[i].start).trim()).toBe('');
  }
}

describe('parseContract：编号识别', () => {
  it('「第一条 / 第二条」→ 2 条且偏移可回切', () => {
    const rawText = `第一条 总则${LF}双方就设备采购达成一致。${LF}${LF}第二条 付款${LF}验收合格后 75 日内付款。`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(2);
    expect(clauses[0].heading).toContain('总则');
    expect(clauses[1].heading).toContain('付款');
    assertOffsets(rawText, clauses);
  });

  it('「第1条 / 第2条」阿拉伯编号 → 结果稳定', () => {
    const rawText = `第1条 标的${LF}数量 40 套。${LF}第2条 交付${LF}2027 年 1 月 31 日前交货。`;
    const clauses = parseContract(rawText);
    expect(clauses.map((c) => c.id)).toEqual(['A01', 'A02']);
    assertOffsets(rawText, clauses);
  });

  it('中文数字、零、全角数字与编号内空格 → 都识别', () => {
    const rawText = [
      '第十一条 质保',
      '第十二条 违约',
      '第二十条 其他',
      '第一百零三条 争议解决',
      '第２条 补充',
      '第 3 条 附件',
    ].join(LF);
    expect(parseContract(rawText)).toHaveLength(6);
  });

  it('「1.1 / 1.2 / 1.1.2」点分编号的各种标点写法 → 识别', () => {
    const rawText = [
      '1.1 付款方式',
      '1.2 交付日期',
      '1.1.2 交货批次',
      '2.1、验收标准',
      '2.2. 质保范围',
      '3.1数量与价款',
    ].join(LF);
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(6);
    expect(clauses.map((c) => c.heading)).toEqual(rawText.split(LF));
    assertOffsets(rawText, clauses);
  });

  it('正文里的度量值与日期行首出现 → 不再被当成编号', () => {
    const body = [
      '75 日内付款。',
      '3.5万元预付款',
      '3.5 万元预付款',
      '2.0%折扣',
      '1.5倍以上',
      '1.5 倍以上',
      '2027.01.31 前交货',
      '2026.001 版本号',
      '1.1.2.2027 批次',
      '1、先付 30%',
    ].join(LF);
    expect(parseContract(body)).toEqual([]);

    // 同一个内容出现在真实条款正文里时，必须留在该条款里而不是切断条款
    const rawText = `第一条 总则${LF}${body}`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].text).toContain('3.5万元预付款');
    expect(clauses[0].text).toContain('2027.01.31 前交货');
    assertOffsets(rawText, clauses);
  });

  it('编号出现在正文句子中间（“见第1条”）→ 不切断', () => {
    const rawText = `第一条 总则${LF}乙方应遵守见第1条与第二条的约定。`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].text).toContain('见第1条与第二条');
  });

  it('第X条与点分编号混排 → 按出现顺序编号，不依赖原编号连续', () => {
    const rawText = `第一条 标的${LF}内容。${LF}1.1 数量${LF}40 套。${LF}第三条 付款${LF}75 日内付清。`;
    const clauses = parseContract(rawText);
    expect(clauses.map((c) => c.id)).toEqual(['A01', 'A02', 'A03']);
    expect(clauses[1].heading).toContain('数量');
    assertOffsets(rawText, clauses);
  });

  it('本版不支持的排版（第一章 /（1） / 1、）→ 归入邻近条款，文字不丢失', () => {
    const rawText = `第一章 总则${LF}第一条 标的${LF}（1）数量 40 套${LF}1、验收后付尾款`;
    const clauses = parseContract(rawText);
    expect(clauses.map((c) => c.id)).toEqual([STRUCTURAL_CLAUSE_ID, 'A01']);
    expect(clauses[0].heading).toBe('第一章 总则');
    expect(clauses[1].text).toContain('（1）数量 40 套');
    expect(clauses[1].text).toContain('1、验收后付尾款');
    assertOffsets(rawText, clauses);
  });
});

describe('parseContract：偏移、换行与缩进', () => {
  it('Windows CRLF 合同 → 条款数一致且偏移精确', () => {
    const lfText = `第一条 总则${LF}双方达成一致。${LF}${LF}第二条 付款${LF}75 日内付款。`;
    const crlfText = toCRLF(lfText);
    const clauses = parseContract(crlfText);
    expect(clauses).toHaveLength(2);
    expect(clauses[0].start).toBe(crlfText.indexOf('第一条'));
    expect(clauses[1].heading).toBe('第二条 付款');
    assertOffsets(crlfText, clauses);
  });

  it('行首缩进不算入 start：偏移落在编号字符本身', () => {
    const rawText = `  第一条 总则${LF}    正文一行。`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].start).toBe(2);
    expect(clauses[0].text.startsWith('第一条')).toBe(true);
    assertOffsets(rawText, clauses);
  });

  it('全角空格与 BOM 缩进 → 跳过且不产生伪前言', () => {
    const rawText = `${BOM}${FULLWIDTH_SPACE}第一条 总则${LF}正文。`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].id).toBe('A01');
    expect(clauses[0].start).toBe(rawText.indexOf('第一条'));
    assertOffsets(rawText, clauses);
  });

  it('U+2028 行分隔符换行 → 标题不含该字符', () => {
    const rawText = `第一条 总则${LINE_SEPARATOR}第二条 付款`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(2);
    expect(clauses[1].heading).toBe('第二条 付款');
    expect(clauses[0].heading).toBe('第一条 总则');
    assertOffsets(rawText, clauses);
  });

  it('emoji（代理对）前后偏移仍按 UTF-16 索引', () => {
    const rawText = `🎉 合同标题${LF}第一条 总则${LF}乙方保证 🎉🎉 按期交付。`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(2);
    expect(clauses[1].start).toBe(rawText.indexOf('第一条'));
    assertOffsets(rawText, clauses);
  });

  it('重复句子出现两次 → 两条各指自己的偏移，不都指向第一次出现处', () => {
    const sentence = '甲方于验收合格后 75 日内付款。';
    const rawText = `第一条 付款${LF}${sentence}${LF}${LF}第二条 复述${LF}${sentence}`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(2);
    const first = clauses[0].text.indexOf(sentence);
    const second = clauses[1].text.indexOf(sentence);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThanOrEqual(0);
    expect(clauses[0].start + first).not.toBe(clauses[1].start + second);
    expect(rawText.slice(clauses[1].start + second, clauses[1].start + second + sentence.length)).toBe(sentence);
    assertOffsets(rawText, clauses);
  });

  it('最后一条只有编号、无正文 → end 抵达原文末尾', () => {
    const rawText = `第一条 总则${LF}正文。${LF}${LF}第三条`;
    const clauses = parseContract(rawText);
    expect(clauses.map((c) => c.id)).toEqual(['A01', 'A02']);
    expect(clauses[1].text).toBe('第三条');
    expect(clauses[1].end).toBe(rawText.length);
    assertOffsets(rawText, clauses);
  });

  it('同一输入两次调用结果一致（纯函数、无内部状态）', () => {
    const rawText = `设备采购合同${LF}${LF}第一条 标的${LF}数量 40 套。${LF}第二条 付款${LF}75 日内付款。`;
    const copy = rawText;
    const once = parseContract(rawText);
    const twice = parseContract(rawText);
    expect(twice).toEqual(once);
    expect(rawText).toBe(copy);
    assertOffsets(rawText, once);
  });
});

describe('parseContract：前言与结构不确定', () => {
  it('第一个编号之前的抬头 → 单条 A00，真实条款仍从 A01 起', () => {
    const rawText = [
      '虚构设备采购合同',
      '合同编号：XN-CG-2026-001',
      '采购方（甲方）：虚构智造有限公司',
      '',
      '第一条 标的与数量',
      '夹具 40 套。',
      '第二条 付款方式',
      '验收合格后 75 日内付款。',
    ].join(LF);
    const clauses = parseContract(rawText);
    expect(clauses.map((c) => c.id)).toEqual([STRUCTURAL_CLAUSE_ID, 'A01', 'A02']);
    expect(clauses[0].heading).toBe('虚构设备采购合同');
    expect(clauses[0].start).toBe(0);
    expect(clauses[0].text).toContain('合同编号：XN-CG-2026-001');
    expect(clauses[0].end).toBeLessThan(clauses[1].start);
    expect(clauses[1].start).toBe(rawText.indexOf('第一条'));
    assertOffsets(rawText, clauses);
  });

  it('BOM 与空行前导 → 不算前言', () => {
    const rawText = `${BOM}${LF}${LF}第一条 总则${LF}正文。`;
    const clauses = parseContract(rawText);
    expect(clauses).toHaveLength(1);
    expect(clauses[0].id).toBe('A01');
    assertOffsets(rawText, clauses);
  });

  it('无编号文本 → 空数组，不抛错也不伪造条款', () => {
    expect(parseContract('这是一段没有任何条款编号的文字，只提到双方应当诚信履约。')).toEqual([]);
  });

  it('空串与纯空白 → 空数组，不抛错', () => {
    expect(parseContract('')).toEqual([]);
    expect(parseContract(`   ${LF}  ${FULLWIDTH_SPACE}  `)).toEqual([]);
    expect(parseContract(toCRLF(`${LF}${LF}`))).toEqual([]);
  });

  const expectedNumbered: Record<string, number> = {
    'sample-payment-75': 7,
    'sample-payment-45': 6,
    'sample-incomplete': 4,
    'sample-payment-75-workdays': 6,
    // A-P1-05 新增劳动合同样例（A 补登记，待 C 复核）：编号条款数 = parseContract 结果去掉前言 A00
    'sample-employment-clear-boundary': 7,
    'sample-employment-risk-review': 5,
  };

  it.each(contractSamples)('样例 $id → 偏移可回切、区间不重叠、前言成 A00', (sample) => {
    const clauses = parseContract(sample.text);
    const numbered = clauses.filter((c) => c.id !== STRUCTURAL_CLAUSE_ID);
    expect(numbered).toHaveLength(expectedNumbered[sample.id]);
    expect(clauses[0].id).toBe(STRUCTURAL_CLAUSE_ID);
    expect(numbered.map((c) => c.id)).toEqual(numbered.map((_, i) => `A${String(i + 1).padStart(2, '0')}`));
    assertOffsets(sample.text, clauses);
  });

  it('样例 A 的付款条款标题定位正确，供原文高亮使用', () => {
    const sample = contractSamples.find((s) => s.id === 'sample-payment-75');
    if (!sample) throw new Error('缺少样例 sample-payment-75');
    const payment = parseContract(sample.text)
      .filter((c) => c.id !== STRUCTURAL_CLAUSE_ID)
      .find((c) => c.heading.includes('付款'));
    expect(payment?.id).toBe('A04');
    expect(payment?.heading).toContain('付款方式');
    expect(payment?.text.startsWith('第四条')).toBe(true);
    // 前言（合同名称、甲乙方抬头）单独成条，B 才能定位这一段；它自己不是条款
    expect(parseContract(sample.text)[0].text).toContain('虚构设备采购合同');
  });
});
