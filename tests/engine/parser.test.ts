import { describe, expect, it } from 'vitest';
import { parseContract } from '../../src/engine/parser';

const TEXT = `第一条 总则
双方就设备采购达成一致。

第二条 付款
验收合格后 75 日内付款。

2.1 补充
质保期为 12 个月。`;

describe('parseContract', () => {
  it('识别「第X条」与「2.1」两种编号', () => {
    const clauses = parseContract(TEXT);
    expect(clauses).toHaveLength(3);
    expect(clauses[0].heading).toContain('总则');
    expect(clauses[2].heading).toContain('补充');
  });

  it('偏移必须能原样回切原文', () => {
    for (const c of parseContract(TEXT)) {
      expect(TEXT.slice(c.start, c.end)).toBe(c.text);
    }
  });

  it('空文本与无编号文本返回空数组而不是抛错', () => {
    expect(parseContract('')).toEqual([]);
    expect(parseContract('   \n  ')).toEqual([]);
    expect(parseContract('这是一段没有任何条款编号的文字')).toEqual([]);
  });
});
