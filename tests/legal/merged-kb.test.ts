import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { legalArticles, legalLaws, legalRiskMapping, legalRiskTypes, searchLegal } from '../../src/legal/query';
import { parseBasisRef, resolveBasisRef, toCnArticleNumber } from '../../src/app/legalBasis';
import { legalKb } from '../../src/app/legalKb';
import type { LegalKb } from '../../src/types/integration';

/**
 * 合并库（B 的 97 条 + C 的 740 条去重后）的不变量锁定。
 * 断言的不是「条数变多了」，而是 `resolveBasisRef` 依赖的前提：同法同条唯一、中文序号书写一致、
 * 追加条文确实可核验、无依据的链接不会被伪造出来、被废止的条文不会伪装成现行有效。
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const B_CORE_COUNT = 97;

interface KbLawFile {
  id: string;
  name: string;
  articles: { no: number; number: string; text: string }[];
}

function kbLaws(): KbLawFile[] {
  return readdirSync(join(REPO, 'legal-kb', 'laws'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(REPO, 'legal-kb', 'laws', f), 'utf8')) as KbLawFile);
}

describe('合并库结构不变量', () => {
  it('B 的 97 条原始记录一条不少，来源仍是国家法律法规数据库或最高法官网', () => {
    const core = legalArticles.filter((a) => a.origin !== 'c-kb');
    expect(core).toHaveLength(B_CORE_COUNT);
    for (const a of core) {
      expect(a.sourceUrl, a.id).toMatch(/^https:\/\/(flk\.npc\.gov\.cn|www\.court\.gov\.cn)/);
      expect(a.verifiedAt).toBe('2026-11-28');
    }
  });

  it('（法名, 条号）全库唯一，id 全库唯一', () => {
    const keys = legalArticles.map((a) => `${a.lawName}#${a.article}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(legalArticles.map((a) => a.id)).size).toBe(legalArticles.length);
  });

  it('每条记录的 lawId 都能在登记表内找到同名法源，施行日与法级现行版本一致', () => {
    for (const a of legalArticles) {
      const law = legalLaws[a.lawId];
      expect(law, a.id).toBeDefined();
      expect(a.lawName).toBe(law.name);
      expect(a.effectiveDate, a.id).toBe(law.sxrq);
    }
  });

  it('追加条文全部带存证快照与 sha256，快照文件仍在库内', () => {
    const merged = legalArticles.filter((a) => a.origin === 'c-kb');
    expect(merged.length).toBeGreaterThan(600);
    for (const a of merged) {
      expect(a.sha256, a.id).toMatch(/^[0-9a-f]{64}$/);
      expect(a.snapshot, a.id).toMatch(/^legal-kb\/raw\/.+\.html$/);
      expect(() => readFileSync(join(REPO, a.snapshot!), 'utf8'), a.snapshot).not.toThrow();
    }
  });

  it('风险映射仍是 B 的 19 类，且引用条文全部来自 B 基线（合并没有改动任何判定入口）', () => {
    expect(legalRiskTypes).toHaveLength(19);
    const mapped = new Set(legalRiskTypes.flatMap((rt) => legalRiskMapping[rt].articleIds));
    expect(mapped.size).toBeGreaterThan(50);
    for (const id of mapped) {
      const a = legalArticles.find((x) => x.id === id);
      expect(a, id).toBeDefined();
      expect(a!.origin !== 'c-kb', `${id} 不应由合并引入`).toBe(true);
    }
  });
});

describe('中文序号书写一致性', () => {
  it('toCnArticleNumber 复原 B 库 97 条与 C 库 740 条的全部书写（含百位后「一十」）', () => {
    for (const a of legalArticles.filter((x) => x.origin !== 'c-kb')) {
      const num = a.article.replace(/^第|条$/g, '');
      expect(toCnArticleNumber(fromCn(num)), a.id).toBe(num);
    }
    let total = 0;
    for (const law of kbLaws()) {
      for (const art of law.articles) {
        total += 1;
        expect(toCnArticleNumber(art.no), `${law.id}#${art.no}`).toBe(art.number.replace(/^第|条$/g, ''));
      }
    }
    expect(total).toBe(740);
  });

  it('合并库里每条 C 侧记录的 article 与 id 都由同一套序号规则生成', () => {
    for (const a of legalArticles.filter((x) => x.origin === 'c-kb')) {
      const num = a.article.replace(/^第|条$/g, '');
      expect(toCnArticleNumber(fromCn(num)), a.id).toBe(num);
      expect(a.id, a.article).toBe(`${a.lawId}:${num}`);
    }
  });

  it('C 的条文正文并入时只剥离条号前缀，逐字内容未改写', () => {
    const merged = new Map(legalArticles.map((a) => [a.id, a]));
    const lawList = Object.values(legalLaws);
    let checked = 0;
    for (const law of kbLaws()) {
      const target = lawList.find((l) => l.kbId === law.id || l.name === law.name);
      expect(target, law.id).toBeDefined();
      for (const art of law.articles) {
        const rec = merged.get(`${target!.id}:${art.number.replace(/^第|条$/g, '')}`);
        expect(rec, `${law.id}#${art.no}`).toBeDefined();
        checked += 1;
        expect(rec!.text.replace(/\s+/g, ''), rec!.id).toBe(art.text.replace(/^第[零〇一二三四五六七八九十百千两]+条/, '').replace(/\s+/g, ''));
      }
    }
    expect(checked).toBe(740);
  });
});

describe('合并后的条文核验行为', () => {
  it('C 独有条文接入后可核验并给出官方来源；未接入时一律 unresolved', () => {
    for (const ref of ['《民法典》第605条', '《劳动合同法》第36条', '《社会保险法》第86条', '《劳动法》第41条', '《保障中小企业款项支付条例》第15条']) {
      expect(resolveBasisRef(ref, undefined).level).toBe('unresolved');
      const r = resolveBasisRef(ref, legalKb);
      expect(r.level, ref).toBe('verified');
      expect(r.url, ref).toMatch(/^https:\/\//);
      expect(r.article?.text.length ?? 0, ref).toBeGreaterThan(10);
    }
  });

  it('五百一十条这类百位后带「一十」的条文不再被误判为「库中未收录」', () => {
    for (const ref of ['《民法典》第510条', '《民法典》第511条', '《民法典》第615条', '《民法典》第617条']) {
      const r = resolveBasisRef(ref, legalKb);
      expect(r.level, ref).toBe('verified');
      expect(r.article?.article, ref).toMatch(/一十/);
      expect(r.url).toContain('flk.npc.gov.cn');
    }
  });

  it('法名自带书名号的司法解释全称可解析、可核验', () => {
    const ref = '《最高人民法院关于适用《中华人民共和国民法典》合同编通则若干问题的解释》第53条';
    expect(parseBasisRef(ref)).toEqual({ law: '最高人民法院关于适用《中华人民共和国民法典》合同编通则若干问题的解释', article: '第五十三条' });
    const r = resolveBasisRef(ref, legalKb);
    expect(r.level).toBe('verified');
    expect(r.url).toContain('court.gov.cn');
    // 简称不在法名登记表内，只能落到「未收录」，不允许凭猜测给出链接
    const short = resolveBasisRef('《民法典合同编通则解释》第53条', legalKb);
    expect(short.level).toBe('unresolved');
    expect(short.note).toContain('未收录');
  });

  it('两条引用不会被吞成一个法名', () => {
    expect(parseBasisRef('《民法典》第577条与《劳动合同法》第19条')).toEqual({ law: '民法典', article: '第五百七十七条' });
  });

  it('被明令废止的条文只有一处，且按 stale 处理、不给链接', () => {
    const stale = legalArticles.filter((a) => !a.status.includes('现行有效'));
    expect(stale.map((a) => a.id)).toEqual(['jd1:三十二']);
    expect(stale[0].status).toContain('2025-09-01');
    expect(stale[0].statusBasis).toContain('法释〔2025〕12号');
    const kb: LegalKb = {
      searchLegal: () => stale,
      articlesForRisk: () => [],
      getArticleById: (id: string) => stale.find((a) => a.id === id),
    };
    const r = resolveBasisRef('《最高人民法院关于审理劳动争议案件适用法律问题的解释（一）》第三十二条', kb);
    expect(r.level).toBe('stale');
    expect(r.url ?? '').toBe('');
    expect(r.note).toContain('复核');
    expect(searchLegal({ lawName: '解释（一）', article: '第三十二条' })).toHaveLength(1);
  });

  it('库外的法与库外的条仍然不给链接', () => {
    for (const ref of ['《安全生产法》第25条', '《劳动合同法》第999条', '《民法典》第1条', '《不存在的法律》第3条']) {
      const r = resolveBasisRef(ref, legalKb);
      expect(r.level, ref).not.toBe('verified');
      expect(r.url ?? '', ref).toBe('');
    }
  });
});

describe('合并结果可复算', () => {
  it('node scripts/merge-legal-kb.mjs --check 幂等（运行时库 = B 基线 + C 库的确定性合并）', () => {
    const r = spawnSync(process.execPath, [join('scripts', 'merge-legal-kb.mjs'), '--check'], { cwd: REPO, encoding: 'utf8' });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    expect(r.stdout).toContain('merge:check ok');
  });
});

/** 中文序号 → 阿拉伯数字（覆盖本仓库出现的书写）。 */
function fromCn(s: string): number {
  const D: Record<string, number> = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const U: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
  let total = 0;
  let cur = 0;
  for (const ch of s) {
    if (ch in D) cur = D[ch];
    else if (ch in U) {
      total += (cur === 0 ? 1 : cur) * U[ch];
      cur = 0;
    } else throw new Error(`非法序号字符 ${ch}`);
  }
  return total + cur;
}
