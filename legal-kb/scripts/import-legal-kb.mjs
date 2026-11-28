#!/usr/bin/env node
// 用法: node legal-kb/scripts/import-legal-kb.mjs [--out <目录>] [--root <知识库目录>]
// 从 raw/ 官方快照确定性地提取条文，结合 metadata.json 生成 laws/*.json。
// 零依赖；不调用网络；不使用 AI 改写——条文文本仅做去标签、实体解码与行整理。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN_UNITS = { 十: 10, 百: 100, 千: 1000 };
const CN_NUM = '[零〇一二三四五六七八九十百千两]+';

const ARTICLE_RE = new RegExp(`^第(${CN_NUM})条(?!第)`);
const HEADING_RES = [
  { level: 1, re: new RegExp(`^第${CN_NUM}编`) },
  { level: 2, re: new RegExp(`^第${CN_NUM}分编`) },
  { level: 3, re: new RegExp(`^第${CN_NUM}章`) },
  { level: 4, re: new RegExp(`^第${CN_NUM}节`) },
  { level: 3, re: /^[一二三四五六七八九十]+、/ },
];
const STOP_RE =
  /^(网站声明|责任编辑|相关链接|相关报道|上一篇|下一篇|附件下载|打印本页|关闭窗口|来源：|发布时间：|字号：|当前位置|中国共产党新闻网|中国政府网|法律声明|联系我们|使用帮助|主办：|版权所有|扫一扫|分享到|浏览次数|解读$)/;

const NAMED_ENTITIES = {
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  quot: '"',
  lt: '<',
  gt: '>',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  middot: '·',
};

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-zA-Z]+);/g, (m, name) =>
      name === 'amp' ? '&' : Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : m,
    );
}

export function htmlToLines(html) {
  let h = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  h = h.replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/td|\/th|\/h[1-6]|\/table|p|div|li|tr|td|th|h[1-6]|table)[^>]*>/gi, '\n');
  h = h.replace(/<[^>]+>/g, '');
  h = decodeEntities(h);
  return h
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

export function cn2int(s) {
  let total = 0;
  let current = 0;
  for (const ch of s) {
    if (Object.prototype.hasOwnProperty.call(CN_DIGITS, ch)) {
      current = CN_DIGITS[ch];
    } else if (Object.prototype.hasOwnProperty.call(CN_UNITS, ch)) {
      total += (current === 0 ? 1 : current) * CN_UNITS[ch];
      current = 0;
    } else {
      return null;
    }
  }
  return total + current;
}

// 逐条记录章节路径：在每条起始时快照当前标题栈。
function parseWithChapters(lines) {
  const articles = [];
  const stack = [];
  let cur = null;
  let stopped = false;
  for (const line of lines) {
    if (articles.length > 0 && STOP_RE.test(line)) {
      stopped = true;
      break;
    }
    const m = ARTICLE_RE.exec(line);
    if (m) {
      const no = cn2int(m[1]);
      if (no === null || no <= 0) throw new Error(`条号解析失败: ${line.slice(0, 30)}`);
      cur = {
        no,
        number: `第${m[1]}条`,
        chapter: stack.length ? stack.map((s) => s.label).join(' / ') : null,
        lines: [line],
      };
      articles.push(cur);
      continue;
    }
    const heading = HEADING_RES.find((h) => h.re.test(line));
    if (heading) {
      while (stack.length && stack[stack.length - 1].level >= heading.level) stack.pop();
      stack.push({ level: heading.level, label: line.replace(/\s+/g, '') });
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  if (!stopped) throw new Error('未遇到页脚停止标记，快照可能不完整');
  return articles.map((a) => ({ no: a.no, number: a.number, chapter: a.chapter, text: a.lines.join('\n') }));
}

function assertContiguous(articles, label) {
  for (let i = 0; i < articles.length; i++) {
    if (articles[i].no !== i + 1) {
      throw new Error(`${label}: 条号不连续，期望第${i + 1}条，实际${articles[i].number}（快照可能缺条或含伪条号）`);
    }
    if (!articles[i].text || articles[i].text.length <= articles[i].number.length) {
      throw new Error(`${label}: ${articles[i].number} 正文为空`);
    }
  }
}

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const kbRoot = argValue('--root') ? resolve(argValue('--root')) : DEFAULT_ROOT;
  const outDir = argValue('--out') ? resolve(argValue('--out')) : join(kbRoot, 'laws');

  const sources = JSON.parse(readFileSync(join(kbRoot, 'sources.json'), 'utf8'));
  const metadata = JSON.parse(readFileSync(join(kbRoot, 'metadata.json'), 'utf8'));
  const byId = new Map(sources.sources.map((s) => [s.id, s]));

  mkdirSync(outDir, { recursive: true });
  const summary = [];
  for (const law of metadata.laws) {
    const src = byId.get(law.sourceId);
    if (!src) throw new Error(`${law.id}: 找不到来源 ${law.sourceId}`);
    const buf = readFileSync(join(kbRoot, src.file));
    const sha = createHash('sha256').update(buf).digest('hex');
    if (sha !== src.sha256) throw new Error(`${law.id}: raw 快照 sha256 与 sources.json 不一致（文件被改动？）`);

    const all = parseWithChapters(htmlToLines(buf.toString('utf8')));
    assertContiguous(all, law.id);

    let articles = all;
    if (law.scope.articleRange) {
      const [lo, hi] = law.scope.articleRange;
      articles = all.filter((a) => a.no >= lo && a.no <= hi);
      for (let i = 0; i < articles.length; i++) {
        if (articles[i].no !== lo + i) throw new Error(`${law.id}: 范围内条号不连续`);
      }
    }
    if (articles.length !== law.expectedArticleCount) {
      throw new Error(`${law.id}: 条数 ${articles.length} ≠ 预期 ${law.expectedArticleCount}`);
    }

    const out = {
      id: law.id,
      name: law.name,
      category: law.category,
      enactingBody: law.enactingBody,
      documentNumber: law.documentNumber,
      ...(law.documentNumberNote ? { documentNumberNote: law.documentNumberNote } : {}),
      status: law.status,
      statusNote: law.statusNote,
      passedDate: law.passedDate,
      promulgatedDate: law.promulgatedDate,
      effectiveDate: law.effectiveDate,
      amendments: law.amendments,
      scope: law.scope,
      articleNotes: law.articleNotes,
      source: {
        id: src.id,
        url: src.url,
        publisher: src.publisher,
        retrievedAt: src.retrievedAt,
        sha256: src.sha256,
      },
      versionEvidence: law.versionEvidence,
      articleCount: articles.length,
      articles,
    };
    writeFileSync(join(outDir, `${law.id}.json`), JSON.stringify(out, null, 2) + '\n', 'utf8');
    summary.push(
      `${law.id}: ${articles.length}条 (全快照${all.length}条) 首${articles[0].number} 末${articles[articles.length - 1].number}`,
    );
  }
  console.log(summary.join('\n'));
  console.log(`已写入 ${outDir}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();