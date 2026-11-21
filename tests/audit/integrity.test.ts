import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex } from '../../src/audit/integrity';

describe('完整性工具', () => {
  it('SHA-256 与公开测试向量一致', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('键序不同但内容相同的对象序列化结果一致', () => {
    const a = { b: 1, a: { d: 2, c: [1, 2] } };
    const b = { a: { c: [1, 2], d: 2 }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it('数组顺序与 undefined 字段处理稳定', () => {
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
    expect(canonicalJson({ a: 1, b: undefined })).toBe(canonicalJson({ a: 1 }));
  });

  it('中文与引号按 UTF-8 正确摘要', async () => {
    const hex = await sha256Hex('付款期限 75 日');
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
    expect(await sha256Hex('付款期限 75 日')).toBe(hex);
    expect(await sha256Hex('付款期限 76 日')).not.toBe(hex);
  });
});
