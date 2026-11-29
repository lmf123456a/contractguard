#!/usr/bin/env node
// 用法: node scripts/audit-legal-coverage.mjs [--out <report.md>]
//
// 法律依据引用核验覆盖率统计（任务 4）。把引擎与规则包里声明的**全部**条文线索抽出来，
// 分别按「接入 C 库之前（只有 B 的 97 条）」和「接入之后（合并 752 条）」两个视图解析：
//   verified  = 库内有该法该条且效力为现行有效 → 界面可给官方来源链接
//   stale     = 条文在库但效力已非现行有效 → 界面提示按旧版复核、不给链接
//   unresolved= 法名未收录 / 条号未收录 / 有歧义 → 界面标「未能在法律知识库中核验」
// 口径与 src/app/legalBasis.ts 完全一致；tests/legal/merged-kb.test.ts 交叉核对两者结论一致。
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 全量扫描 src 下所有源码里的条文线索（规则包 JSON、判定器里的 basisRefs 字面量、条款模式表），
// 排除法律库数据本身，避免把「库内条文」当成「被引用的线索」。
const SCAN_ROOT = 'src';
const SCAN_SKIP = [/^src\/data\/legal\//, /\.d\.ts$/];
const SCAN_EXT = /\.(ts|json)$/;

function listSourceFiles(dir = SCAN_ROOT, out = []) {
  for (const ent of readdirSync(join(REPO, dir), { withFileTypes: true })) {
    const rel = `${dir}/${ent.name}`;
    if (ent.isDirectory()) {
      if (!SCAN_SKIP.some((re) => re.test(rel))) listSourceFiles(rel, out);
    } else if (SCAN_EXT.test(ent.name) && !SCAN_SKIP.some((re) => re.test(rel))) {
      out.push(rel);
    }
  }
  return out;
}

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const toCn = (value) => {
  if (!Number.isInteger(value) || value < 1 || value > 999) return '';
  const under100 = (n) => {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    if (tens === 0) return CN_DIGITS[ones];
    return (tens === 1 ? '十' : CN_DIGITS[tens] + '十') + (ones === 0 ? '' : CN_DIGITS[ones]);
  };
  if (value < 100) return under100(value);
  const hundreds = CN_DIGITS[Math.floor(value / 100)] + '百';
  const rest = value % 100;
  if (rest === 0) return hundreds;
  if (rest < 10) return `${hundreds}零${CN_DIGITS[rest]}`;
  if (rest < 20) return `${hundreds}一十${rest === 10 ? '' : CN_DIGITS[rest - 10]}`;
  return hundreds + under100(rest);
};

const REF_RE = /^《([^》\n]+)》第([0-9]{1,3}|[零〇一二三四五六七八九十百千]{1,8})条/;
const NESTED_REF_RE = /^《((?:[^》\n]|《[^》\n]*》)+)》第([0-9]{1,3}|[零〇一二三四五六七八九十百千]{1,8})条/;
const LOOSE_REF_RE = /^《?([^》\n]+?)》?(第[零〇一二三四五六七八九十百千0-9]{1,8}条)/;
const SCAN_RE = /《(?:[^》]|《[^》]*》)+》第[0-9零〇一二三四五六七八九十百千]{1,8}条/g;

/** 与 src/app/legalBasis.ts:parseBasisRef 同口径。 */
function parseRef(ref) {
  const text = ref.trim();
  const hit = REF_RE.exec(text) ?? NESTED_REF_RE.exec(text) ?? LOOSE_REF_RE.exec(text);
  if (!hit) return null;
  const raw = hit[2];
  if (/^[0-9]+$/.test(raw)) {
    const cn = toCn(Number(raw));
    return cn ? { law: hit[1], article: `第${cn}条` } : null;
  }
  return { law: hit[1], article: `第${raw.replace(/^第|条$/g, '')}条` };
}

const matchesLaw = (full, short) => full === short || full.replace(/^中华人民共和国/, '') === short;

function resolveIn(ref, articles, laws) {
  const parsed = parseRef(ref);
  if (!parsed) return { level: 'unparsed' };
  const names = new Set(articles.filter((a) => matchesLaw(a.lawName, parsed.law)).map((a) => a.lawName));
  if (names.size === 0) return { level: 'missing-law', law: parsed.law };
  if (names.size > 1) return { level: 'ambiguous', law: parsed.law };
  const name = [...names][0];
  const hit = articles.filter((a) => a.lawName === name && a.article === parsed.article);
  if (hit.length === 0) return { level: 'missing-article', law: name, article: parsed.article, lawId: Object.keys(laws).find((k) => laws[k].name === name) };
  if (hit.length > 1) return { level: 'duplicate' };
  if (!hit[0].status.includes('现行有效')) return { level: 'stale', id: hit[0].id };
  return { level: 'verified', id: hit[0].id, url: hit[0].sourceUrl };
}

function main() {
  const laws = JSON.parse(readFileSync(join(REPO, 'data', 'legal', 'laws.json'), 'utf8'));
  const all = JSON.parse(readFileSync(join(REPO, 'data', 'legal', 'articles.json'), 'utf8'));
  const core = all.filter((a) => a.origin !== 'c-kb');

  const files = listSourceFiles();
  const refs = new Set();
  const hitFiles = {};
  for (const f of files) {
    const found = readFileSync(join(REPO, f), 'utf8').match(SCAN_RE) ?? [];
    for (const r of found) refs.add(r);
    if (found.length) hitFiles[f] = new Set(found).size;
  }
  // 库内条文本身也写成「《中华人民共和国XX法》第X条」，只统计源码里作为线索声明的简称/解释名。
  console.log(`扫描 ${files.length} 个源码文件，出现线索的文件：${Object.entries(hitFiles).map(([k, v]) => `${k}(${v})`).join('、')}`);

  const list = [...refs].sort();
  const rows = list.map((ref) => ({
    ref,
    before: resolveIn(ref, core, laws),
    after: resolveIn(ref, all, laws),
  }));

  const count = (key, level) => rows.filter((r) => r[key].level === level).length;
  const newVerified = rows.filter((r) => r.before.level !== 'verified' && r.after.level === 'verified');
  const stillUnverified = rows.filter((r) => r.after.level !== 'verified');

  const pct = (n) => `${((n / rows.length) * 100).toFixed(1)}%`;
  console.log(`引用线索 ${list.length} 条（含条号的完整线索串，已跨文件去重）`);
  const bareLawRe = new RegExp('《([^》\\n]{2,40})》(?!第)', 'g');
  // 书名号里带 `${}` 或括号/反斜杠的是模板占位符与正则字面量（如「《([^》\n]+)》」），不是真实法名，跳过。
  const isRealLawName = (s) => !/[$\\{}()[\]?]/.test(s);
  const bareLaws = new Set();
  for (const f of files) {
    for (const m of readFileSync(join(REPO, f), 'utf8').matchAll(bareLawRe)) {
      if (isRealLawName(m[1])) bareLaws.add(m[1]);
    }
  }
  console.log(`仅引用法名、不带条号的线索 ${bareLaws.size} 部：${[...bareLaws].join('、')}`);
  console.log(`接入前：verified ${count('before', 'verified')}（${pct(count('before', 'verified'))}）/ stale ${count('before', 'stale')} / 未核验 ${rows.length - count('before', 'verified') - count('before', 'stale')}`);
  console.log(`接入后：verified ${count('after', 'verified')}（${pct(count('after', 'verified'))}）/ stale ${count('after', 'stale')} / 未核验 ${rows.length - count('after', 'verified') - count('after', 'stale')}`);
  console.log(`本次新增可核验 ${newVerified.length} 条`);

  const gaps = {};
  for (const r of stillUnverified) {
    const k = r.after.level;
    (gaps[k] ??= []).push(r);
  }
  for (const [level, items] of Object.entries(gaps)) {
    console.log(`\n未核验（${level}）${items.length} 条:`);
    for (const it of items) {
      const a = it.after;
      console.log(`  - ${it.ref} → ${a.level === 'missing-law' ? `法源未收录（${a.law ?? '无法解析'}）` : `${a.law} ${a.article} 法源在库（${a.lawId ?? '?'}）但条号未导入`}`);
    }
  }

  const outIdx = process.argv.indexOf('--out');
  if (outIdx > 0 && process.argv[outIdx + 1]) {
    const md = [
      '# 法律依据引用核验覆盖率（scripts/audit-legal-coverage.mjs 生成）',
      '',
      `- 生成时间：${new Date().toISOString().slice(0, 10)}（重新运行本脚本即覆盖）。`,
      `- 扫描范围：${SCAN_ROOT}/ 下 ${files.length} 个 .ts/.json 源码文件（不含法律库数据本身）。`,
      `- 接入 C 库之前（B 的 ${core.length} 条）：verified **${count('before', 'verified')}**（${pct(count('before', 'verified'))}）、stale ${count('before', 'stale')}、unresolved ${rows.length - count('before', 'verified') - count('before', 'stale')}。`,
      `- 接入并去重之后（合并 ${all.length} 条）：verified **${count('after', 'verified')}**（${pct(count('after', 'verified'))}）、stale ${count('after', 'stale')}、unresolved ${rows.length - count('after', 'verified') - count('after', 'stale')}。`,
      `- 本次新增可核验条文：**${newVerified.length} 条**。`,
      '',
      '## 仍未核验的线索及原因',
      '',
      '| 线索 | 结论 | 说明 |',
      '| --- | --- | --- |',
      ...stillUnverified.map((r) => `| ${r.ref} | ${r.after.level} | ${r.after.article ? `法源在库，条号未收录（${r.after.lawId ?? '—'}）` : r.after.law ? '法源未收录' : '线索无法解析'} |`),
      '',
      '## 逐条明细',
      '',
      '| 线索 | 接入前 | 接入后 | 命中 id |',
      '| --- | --- | --- | --- |',
      ...rows.map((r) => `| ${r.ref} | ${r.before.level} | ${r.after.level} | ${r.after.id ?? '—'} |`),
      '',
    ].join('\n');
    const outPath = resolve(process.argv[outIdx + 1]);
    // 干净检出（npm ci / CI）没有 test-output/，写报告前先建目录，否则门禁在 fresh clone 必挂。
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${md}\n`, 'utf8');
    console.log(`\n报告写入 ${outPath}`);
  }
  return { rows, core: core.length, all: all.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { main, parseRef, resolveIn, listSourceFiles };
