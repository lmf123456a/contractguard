#!/usr/bin/env node
// 用法: node legal-kb/scripts/validate-legal-kb.mjs [--root <知识库目录>] [--rules <规则包目录>]
// 独立校验（零依赖、只读，临时目录除外）：
//   1. sources.json：官方域名白名单、字节数与 sha256、日期格式；
//   2. metadata.json：枚举/日期顺序、修正记录、versionEvidence 引句逐字存在于快照；
//   3. laws/*.json：与 metadata/sources 一致、条号连续、正文非空无占位符；
//   4. mappings/risk-map.json：风险类型唯一、规则 ID 与法条引用真实存在；
//   5. 确定性重导入：临时目录重新生成 laws 并逐字节比对。
// 任一错误退出码为 1。不修改任何库内文件。
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { htmlToLines, cn2int } from './import-legal-kb.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = join(SCRIPT_DIR, '..');

const CATEGORIES = new Set(['law', 'administrative-regulation', 'judicial-interpretation']);
const STATUSES = new Set(['现行有效', '部分失效', '已废止', '尚未生效']);
const SCENARIOS = new Set(['procurement', 'employment']);
const SEVERITIES = new Set(['low', 'medium', 'high']);
const ROLES = new Set(['law-text', 'version-evidence']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER_RE = /^第([零〇一二三四五六七八九十百千两]+)条$/;
const PLACEHOLDER_RE = /TODO|TBD|FIXME|PLACEHOLDER|待补充|待补|占位|XXX/i;

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function isDate(s) {
  return typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(s));
}

function norm(s) {
  return s.replace(/\s+/g, '');
}

function main() {
  const root = argValue('--root') ? resolve(argValue('--root')) : DEFAULT_ROOT;
  const rulesDir = argValue('--rules') ? resolve(argValue('--rules')) : join(DEFAULT_ROOT, '..', 'src', 'data', 'rules');
  const errors = [];
  const err = (msg) => errors.push(msg);
  const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));

  // ---- 1. sources.json ----
  const sources = readJson('sources.json');
  if (sources.schemaVersion !== 1) err('sources.json: schemaVersion 应为 1');
  const byId = new Map();
  for (const s of sources.sources) {
    if (byId.has(s.id)) err(`sources.json: 来源 id 重复 ${s.id}`);
    byId.set(s.id, s);
    if (!ROLES.has(s.role)) err(`sources/${s.id}: role 非法 ${s.role}`);
    if (!s.name || !s.publisher) err(`sources/${s.id}: name/publisher 缺失`);
    if (!isDate(s.retrievedAt)) err(`sources/${s.id}: retrievedAt 非法 ${s.retrievedAt}`);
    let host = '';
    try {
      host = new URL(s.url).hostname;
    } catch {
      err(`sources/${s.id}: url 非法 ${s.url}`);
    }
    if (host && !host.endsWith('.gov.cn')) err(`sources/${s.id}: 非官方域名 ${host}`);
    const file = join(root, s.file);
    if (!existsSync(file)) {
      err(`sources/${s.id}: 快照文件缺失 ${s.file}`);
      continue;
    }
    const buf = readFileSync(file);
    if (buf.length !== s.bytes) err(`sources/${s.id}: 字节数 ${buf.length} ≠ 清单 ${s.bytes}`);
    const sha = createHash('sha256').update(buf).digest('hex');
    if (sha !== s.sha256) err(`sources/${s.id}: sha256 与清单不一致（快照被改动？）`);
  }

  // ---- 2. metadata.json ----
  const metadata = readJson('metadata.json');
  const lawIds = new Set();
  const snapshotText = new Map();
  const normalizedSnapshot = (sourceId) => {
    if (!snapshotText.has(sourceId)) {
      const s = byId.get(sourceId);
      const text = s && existsSync(join(root, s.file)) ? norm(htmlToLines(readFileSync(join(root, s.file), 'utf8')).join('')) : '';
      snapshotText.set(sourceId, text);
    }
    return snapshotText.get(sourceId);
  };
  let evidenceQuotes = 0;
  for (const law of metadata.laws) {
    if (lawIds.has(law.id)) err(`metadata: 法律 id 重复 ${law.id}`);
    lawIds.add(law.id);
    if (!byId.has(law.sourceId)) err(`metadata/${law.id}: sourceId 不存在 ${law.sourceId}`);
    if (!CATEGORIES.has(law.category)) err(`metadata/${law.id}: category 非法 ${law.category}`);
    if (!STATUSES.has(law.status)) err(`metadata/${law.id}: status 非法 ${law.status}`);
    for (const k of ['passedDate', 'effectiveDate']) {
      if (!isDate(law[k])) err(`metadata/${law.id}: ${k} 非法 ${law[k]}`);
    }
    // promulgatedDate 允许为 null：原始公布日期未见于所采官方快照时不编造。
    if (law.promulgatedDate != null && !isDate(law.promulgatedDate))
      err(`metadata/${law.id}: promulgatedDate 非法 ${law.promulgatedDate}`);
    if (isDate(law.passedDate) && isDate(law.promulgatedDate) && law.passedDate > law.promulgatedDate)
      err(`metadata/${law.id}: 通过日期晚于公布日期`);
    if (isDate(law.promulgatedDate) && isDate(law.effectiveDate) && law.promulgatedDate > law.effectiveDate)
      err(`metadata/${law.id}: 公布日期晚于施行日期`);
    if (isDate(law.passedDate) && isDate(law.effectiveDate) && law.passedDate > law.effectiveDate)
      err(`metadata/${law.id}: 通过日期晚于施行日期`);
    if (!Number.isInteger(law.expectedArticleCount) || law.expectedArticleCount <= 0)
      err(`metadata/${law.id}: expectedArticleCount 非法`);
    const range = law.scope?.articleRange;
    if (range != null && (!Array.isArray(range) || range.length !== 2 || !Number.isInteger(range[0]) || !Number.isInteger(range[1]) || range[0] < 1 || range[0] > range[1]))
      err(`metadata/${law.id}: scope.articleRange 非法`);
    for (const a of law.amendments ?? []) {
      if (!isDate(a.date) || !isDate(a.effectiveDate) || !a.decisionName || !a.promulgationDocument)
        err(`metadata/${law.id}: 修正记录字段缺失或日期非法`);
      else if (a.date > a.effectiveDate) err(`metadata/${law.id}: 修正决定日期晚于其施行日期`);
    }
    if (!Array.isArray(law.versionEvidence) || law.versionEvidence.length === 0)
      err(`metadata/${law.id}: versionEvidence 缺失`);
    for (const ev of law.versionEvidence ?? []) {
      if (!byId.has(ev.sourceId)) {
        err(`metadata/${law.id}: 证据 sourceId 不存在 ${ev.sourceId}`);
        continue;
      }
      const text = normalizedSnapshot(ev.sourceId);
      for (const q of ev.quotes ?? []) {
        evidenceQuotes++;
        if (!q || !norm(q) || !text.includes(norm(q)))
          err(`metadata/${law.id}: 证据引句未逐字出现在快照 ${ev.sourceId}: ${String(q).slice(0, 30)}…`);
      }
    }
  }

  // ---- 3. laws/*.json ----
  const lawFiles = readdirSync(join(root, 'laws')).filter((f) => f.endsWith('.json'));
  const fileIds = new Set(lawFiles.map((f) => f.slice(0, -5)));
  for (const id of lawIds) if (!fileIds.has(id)) err(`laws: 缺少 ${id}.json`);
  for (const id of fileIds) if (!lawIds.has(id)) err(`laws: 多余文件 ${id}.json（metadata 未登记）`);
  const lawArticles = new Map();
  let totalArticles = 0;
  for (const law of metadata.laws) {
    if (!fileIds.has(law.id)) continue;
    const out = readJson(join('laws', `${law.id}.json`));
    for (const k of ['id', 'name', 'category', 'enactingBody', 'documentNumber', 'documentNumberNote', 'status', 'statusNote', 'passedDate', 'promulgatedDate', 'effectiveDate', 'amendments', 'scope', 'articleNotes', 'versionEvidence']) {
      if (JSON.stringify(out[k]) !== JSON.stringify(law[k])) err(`laws/${law.id}: 字段 ${k} 与 metadata 不一致`);
    }
    const src = byId.get(law.sourceId);
    const expectedSource = src && { id: src.id, url: src.url, publisher: src.publisher, retrievedAt: src.retrievedAt, sha256: src.sha256 };
    if (JSON.stringify(out.source) !== JSON.stringify(expectedSource)) err(`laws/${law.id}: source 与 sources.json 不一致`);
    const arts = out.articles ?? [];
    lawArticles.set(law.id, new Set(arts.map((a) => a.no)));
    totalArticles += arts.length;
    if (out.articleCount !== arts.length || arts.length !== law.expectedArticleCount)
      err(`laws/${law.id}: 条数 articleCount=${out.articleCount} articles=${arts.length} 预期=${law.expectedArticleCount}`);
    const lo = law.scope?.articleRange?.[0] ?? 1;
    for (let i = 0; i < arts.length; i++) {
      const a = arts[i];
      if (a.no !== lo + i) err(`laws/${law.id}: 条号不连续，期望第${lo + i}条，实际 ${a.number}`);
      const m = NUMBER_RE.exec(a.number ?? '');
      if (!m || cn2int(m[1]) !== a.no) err(`laws/${law.id}: 条号文本与数值不符 ${a.number} ≠ ${a.no}`);
      if (!a.text || a.text.length <= (a.number ?? '').length) err(`laws/${law.id}: ${a.number} 正文为空`);
      if (PLACEHOLDER_RE.test(a.text ?? '')) err(`laws/${law.id}: ${a.number} 正文含占位符`);
      if (a.chapter != null && (typeof a.chapter !== 'string' || a.chapter.length === 0))
        err(`laws/${law.id}: ${a.number} chapter 非法`);
    }
    for (const key of Object.keys(law.articleNotes ?? {})) {
      if (!lawArticles.get(law.id).has(Number(key))) err(`laws/${law.id}: articleNotes 指向不存在的条文 ${key}`);
    }
  }

  // ---- 4. mappings/risk-map.json ----
  const ruleIds = new Set();
  if (!existsSync(rulesDir)) err(`规则包目录不存在 ${rulesDir}`);
  else
    for (const f of readdirSync(rulesDir).filter((f) => f.endsWith('.json'))) {
      const pack = JSON.parse(readFileSync(join(rulesDir, f), 'utf8'));
      for (const r of pack.rules ?? []) ruleIds.add(r.id);
    }
  const map = readJson(join('mappings', 'risk-map.json'));
  if (map.schemaVersion !== 1) err('risk-map: schemaVersion 应为 1');
  const riskIds = new Set();
  let articleRefs = 0;
  let coveredCount = 0;
  for (const rt of map.riskTypes ?? []) {
    if (riskIds.has(rt.id)) err(`risk-map: 风险 id 重复 ${rt.id}`);
    riskIds.add(rt.id);
    if (!SCENARIOS.has(rt.scenario)) err(`risk-map/${rt.id}: scenario 非法 ${rt.scenario}`);
    if (typeof rt.covered !== 'boolean') err(`risk-map/${rt.id}: covered 非布尔`);
    if (rt.covered === true) coveredCount++;
    if (rt.covered === true && (rt.existingRuleIds ?? []).length === 0) err(`risk-map/${rt.id}: covered 但无规则`);
    if (rt.covered === false && (rt.existingRuleIds ?? []).length > 0) err(`risk-map/${rt.id}: 未覆盖但引用了规则`);
    for (const id of rt.existingRuleIds ?? []) if (!ruleIds.has(id)) err(`risk-map/${rt.id}: 规则 ID 不存在 ${id}`);
    if (rt.suggestedSeverity != null && !SEVERITIES.has(rt.suggestedSeverity)) err(`risk-map/${rt.id}: suggestedSeverity 非法`);
    if (!rt.coverageNote) err(`risk-map/${rt.id}: coverageNote 缺失`);
    if (!Array.isArray(rt.legalBasis) || rt.legalBasis.length === 0) err(`risk-map/${rt.id}: legalBasis 缺失`);
    for (const b of rt.legalBasis ?? []) {
      if (!lawArticles.has(b.lawId)) {
        err(`risk-map/${rt.id}: 引用了不存在的法律 ${b.lawId}`);
        continue;
      }
      if (!b.note) err(`risk-map/${rt.id}/${b.lawId}: note 缺失`);
      for (const no of b.articles ?? []) {
        articleRefs++;
        if (!lawArticles.get(b.lawId).has(no)) err(`risk-map/${rt.id}: ${b.lawId} 不存在第${no}条`);
      }
    }
  }

  // ---- 5. 确定性重导入比对 ----
  const tmp = mkdtempSync(join(tmpdir(), 'legal-kb-validate-'));
  try {
    const r = spawnSync(process.execPath, [join(SCRIPT_DIR, 'import-legal-kb.mjs'), '--root', root, '--out', join(tmp, 'laws')], { encoding: 'utf8' });
    if (r.status !== 0) {
      err(`重导入失败: ${String(r.stderr || r.stdout).trim().split('\n').slice(-2).join(' | ')}`);
    } else {
      for (const id of lawIds) {
        const a = join(root, 'laws', `${id}.json`);
        const b = join(tmp, 'laws', `${id}.json`);
        if (!existsSync(b) || !readFileSync(a).equals(readFileSync(b))) err(`laws/${id}: 与确定性重导入结果不一致（库文件被手工改动？）`);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  if (errors.length > 0) {
    console.error(`校验失败（${errors.length} 项）:`);
    for (const e of errors) console.error('  - ' + e);
    process.exitCode = 1;
    return;
  }
  console.log(
    `校验通过: ${sources.sources.length} 快照 / ${metadata.laws.length} 法律 / ${totalArticles} 条文 / ${evidenceQuotes} 证据引句 / ${map.riskTypes.length} 风险类型（覆盖 ${coveredCount}，缺口 ${map.riskTypes.length - coveredCount}）/ ${articleRefs} 条文引用`,
  );
}

main();