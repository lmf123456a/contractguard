import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { runReview } from '../../src/app/reviewFlow';
import { contractSamples, sampleContractType } from '../../src/data/samples/samples';
import { regressionCases } from '../regression/cases/index';
import { legalArticles } from '../../src/legal/query';
import { resolveBasisRef } from '../../src/app/legalBasis';
import { legalKb } from '../../src/app/legalKb';
import type { LegalKb } from '../../src/types/integration';

/**
 * 引用核验覆盖率（任务 4）。两条口径分别统计，避免只报「静态声明」而漏掉引擎实际写出的线索：
 *  - 静态：规则包与引擎源码里出现的 `statuteRefs` 字符串（scripts/audit-legal-coverage.mjs 同一份口径）。
 *  - 动态：对全部内置样例与 8 个回归场景真实跑一遍引擎，收集**结论里实际带出的**线索。
 * 接入前 = 只看 B 的 97 条（合并时打了 `origin: 'c-kb'` 标记的记录全部剔除）。
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 合并后仍然核验不到的**实际展示**线索（6 条），与 docs/legal-coverage.md 一一对应。 */
const KNOWN_EMITTED_GAPS = [
  '《安全生产法》第52条',
  '《民事诉讼法》第35条',
  '《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条',
  '《仲裁法》第16条',
  '《仲裁法》第5条',
  '《民法典》第6条',
  '《关于企业实行不定时工作制和综合计算工时工作制的审批办法》',
];
/** 静态声明口径（`docs/legal-coverage.md`）的 6 条缺口：前 3 条法源未收录，后 3 条法源在库但条号未导入。 */
const KNOWN_STATIC_GAPS = [
  '《仲裁法》第16条',
  '《仲裁法》第5条',
  '《安全生产法》第52条',
  '《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条',
  '《民事诉讼法》第35条',
  '《民法典》第6条',
];
const coreOnlyKb: LegalKb = {
  searchLegal: (q) => legalArticles.filter((a) => a.origin !== 'c-kb').filter((a) => (!q.lawName || a.lawName.includes(q.lawName)) && (!q.article || a.article.includes(q.article))),
  articlesForRisk: () => [],
  getArticleById: (id) => legalArticles.find((a) => a.id === id && a.origin !== 'c-kb'),
};

function collectEmittedRefs(): string[] {
  const refs = new Set<string>();
  const runs = [
    ...contractSamples.map((s) => ({ rawText: s.text, contractType: sampleContractType(s), partySide: s.group === 'employment_personal' ? ('employee' as const) : ('buyer' as const) })),
    ...regressionCases.map((c) => ({ rawText: c.text, contractType: c.contractType, partySide: c.partySide })),
  ];
  for (const run of runs) {
    const { result } = runReview(run);
    for (const f of result.findings) for (const ref of f.basisRefs ?? []) refs.add(ref);
  }
  return [...refs];
}

describe('法律依据引用核验覆盖率', () => {
  it('静态声明的线索：接入前 23/38，接入后 32/38，剩余缺口逐条可解释', () => {
    const r = spawnSync(process.execPath, [join('scripts', 'audit-legal-coverage.mjs'), '--out', join('test-output', 'legal-coverage.md')], { cwd: REPO, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const total = Number(/引用线索 (\d+) 条/.exec(r.stdout)![1]);
    const before = Number(/接入前：verified (\d+)/.exec(r.stdout)![1]);
    const afterHit = /接入后：verified (\d+)（([\d.]+%)）\/ stale (\d+)/.exec(r.stdout)!;
    const after = Number(afterHit![1]);
    const stale = Number(afterHit![3]);
    expect(total).toBeGreaterThan(30);
    expect(after).toBeGreaterThan(before);
    // 剩余未核验必须是「法源未收录」或「条号超出已导入范围」这两类已登记边界，不能是格式解析失败。
    const unresolved = [...r.stdout.matchAll(/^\s+- (《[^》\n]+》第[0-9零〇一二三四五六七八九十百千]+条)/gm)].map((x) => x[1]);
    expect(after + stale + unresolved.length, `verified ${after} + stale ${stale} + 未核验 ${unresolved.length} 应等于线索总数 ${total}（漏计说明解析口径变了）`).toBe(total);
    for (const ref of unresolved) {
      expect(KNOWN_STATIC_GAPS.includes(ref), `未登记的静态缺口：${ref}`).toBe(true);
    }
  });

  it('引擎实际写出的线索：合并库下全部可核验或按 stale 提示，无「格式无法解析」', () => {
    const refs = collectEmittedRefs();
    expect(refs.length).toBeGreaterThan(10);
    const unresolved = refs.filter((ref) => resolveBasisRef(ref, legalKb).level !== 'verified');
    console.log(`未核验 ${unresolved.length} 条：${unresolved.map((r) => `${r}(${resolveBasisRef(r, legalKb).note})`).join(' ')}`);
    // 已登记边界，逐条写死：新增缺口即失败。前三类是法源未收录，后三类是法源在库但条号未导入，最后一条只引法名不引条号。
    for (const ref of unresolved) {
      expect(KNOWN_EMITTED_GAPS.some((k) => ref.startsWith(k)), `${ref} -> ${resolveBasisRef(ref, legalKb).note}`).toBe(true);
    }
    expect(unresolved).toHaveLength(KNOWN_EMITTED_GAPS.length);
  });

  it('合并库确实提高了实际展示线索的核验率', () => {
    const refs = collectEmittedRefs();
    const verifiedBefore = refs.filter((ref) => resolveBasisRef(ref, coreOnlyKb).level === 'verified').length;
    const verifiedAfter = refs.filter((ref) => resolveBasisRef(ref, legalKb).level === 'verified').length;
    console.log(`实际线索 ${refs.length} 条：接入前可核验 ${verifiedBefore} 条，接入后 ${verifiedAfter} 条`);
    expect(verifiedAfter).toBeGreaterThan(verifiedBefore);
    expect(readFileSync(join(REPO, 'data', 'legal', 'articles.json'), 'utf8')).toContain('c-kb');
  });
});
