#!/usr/bin/env node
// 用法:
//   node scripts/merge-legal-kb.mjs            生成（覆写 data/legal/laws.json + articles.json）
//   node scripts/merge-legal-kb.mjs --check     重新生成并逐字节比对，不一致即失败（知识库完整性校验）
//   node scripts/merge-legal-kb.mjs --stats <f> 额外写出合并统计 JSON
//
// 把 C 的 740 条知识库（`legal-kb/laws/*.json`，由 sha256 存证的官方快照确定性提取）并入运行时库，
// 供 B 的 `src/legal/query.ts` 与 `src/app/legalBasis.ts` 原样消费——不改查询接口、不改审查规则。
//
// 合并规则（确定性的，任何一次运行都产出同一份字节）：
//  1. B 的原始记录（`origin: 'b-core'`）不改不删，只作为去重基线；C 侧记录每次整体重算。
//  2. 去重键 = `lawId + 规范中文条号`（即 `id`）。重复条文保留 B 的记录：B 的法级元数据已按现行版本
//     标注（如「现行有效(2018修正)」），且逐条链接来自国家法律法规数据库。
//  3. 重复条文的文本必须与 B 实质一致（忽略空白与条号前缀），否则**直接判失败**——两套库说法不同时
//     不允许静默挑一个，必须先人工确定现行版本。
//  4. 只收录互补条文：C 独有的追加；B 独有的（工伤保险条例、劳动争议调解仲裁法、仲裁法、
//     民法典合同编范围外条文）保留。
//  5. 版本与效力：法级元数据优先取 B 的登记表；B 未收录的法取 C 的 metadata，并按其 amendments /
//     statusNote / articleNotes 写明修正年份、现行文本施行日与逐条废止情况，不做任何推断。
//  6. `resolveBasisRef` 按「法名 + 条号」精确匹配且要求同键唯一，故合并后出现重复 (lawName, article)
//     即判失败；核验状态非「现行有效」的条文（如解释（一）第32条第一款已废止）保留真实状态，
//     界面会按 stale 处理而不是给出官方链接。
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(REPO, 'data', 'legal');
const KB = join(REPO, 'legal-kb');

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 与 `src/app/legalBasis.ts:toCnArticleNumber` 同口径；一致性由 tests/legal/merged-kb.test.ts 锁定。 */
function toCn(value) {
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
}

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** 正文归一：剥离行首「第X条」前缀、去掉行末空白与空行。逐字内容不改写，段落（款）边界保留为换行。 */
function normalizeText(number, raw) {
  if (typeof raw !== 'string' || !raw.startsWith(number)) {
    throw new Error(`正文未以条号开头，无法安全剥离: ${number} / ${String(raw).slice(0, 24)}`);
  }
  const body = raw
    .slice(number.length)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0\u3000]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
  if (!body) throw new Error(`${number} 剥离条号后正文为空`);
  return body;
}

const squash = (t) => t.replace(/\s+/g, '');

/**
 * B 未收录的 3 部法源按 B 的 id 口径（英文首字母 / 解释类用 jd+序号）另立短 id，
 * 原 `legal-kb` 目录名保留在 `kbId` 字段里以便回溯。
 */
const NEW_LAW_IDS = {
  'contract-general-interpretation': 'cgi',
  'labor-dispute-interpretation-1': 'jd1',
  'sales-contract-interpretation': 'sci',
};

/**
 * 逐条效力冲突：C 的 metadata 里唯一一处明令失效的条文（解释（一）第32条第一款）。
 * 状态短语与依据照抄 `legal-kb/laws/labor-dispute-interpretation-1.json` 的 `articleNotes.32`，
 * 下面的 `build()` 会核对二者仍然一致——C 的 metadata 一改，合并就失败，不允许悄悄过期。
 */
const ARTICLE_STATUS_OVERRIDE = {
  'labor-dispute-interpretation-1:32': {
    status: '部分失效（第一款自2025-09-01废止）',
    basis: '法释〔2025〕12号第二十一条',
    requires: ['第一款', '2025年9月1日', '废止', '法释〔2025〕12号第二十一条'],
  },
};

/** 现行文本的施行日：有修正记录时取末次修正的施行日，否则取原始施行日。 */
function currentEffectiveDate(law) {
  const last = law.amendments?.[law.amendments.length - 1];
  return last?.effectiveDate ?? law.effectiveDate;
}

function currentVersionStatus(law) {
  const last = law.amendments?.[law.amendments.length - 1];
  if (law.status !== '现行有效') return law.status;
  return last ? `现行有效(${last.date.slice(0, 4)}修正)` : '现行有效';
}

function build() {
  const bLawsFile = readJson(join(DATA, 'laws.json'));
  const bArticlesFile = readJson(join(DATA, 'articles.json'));

  // 基线只认 B 的原始记录（无 `origin: 'c-kb'` 标记）；C 侧记录每次由 legal-kb/ 重新推导，
  // 因此重复运行字节一致，且 B 的 97 条记录在合并后与合并前完全相同。
  const baseline = bArticlesFile.filter((a) => a.origin !== 'c-kb');
  const bCoreLaws = Object.fromEntries(Object.entries(bLawsFile).filter(([, l]) => l.origin !== 'c-kb'));
  const baselineByLaw = new Map();
  for (const a of baseline) {
    if (!baselineByLaw.has(a.lawId)) baselineByLaw.set(a.lawId, new Map());
    baselineByLaw.get(a.lawId).set(a.id, a);
  }

  const sources = new Map(readJson(join(KB, 'sources.json')).sources.map((s) => [s.id, s]));
  const kbLaws = readdirSync(join(KB, 'laws'))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => readJson(join(KB, 'laws', f)));

  const bLawByName = new Map(Object.values(bCoreLaws).map((l) => [l.name, l]));
  const newLaws = [];
  const appended = [];
  const duplicates = [];
  const failures = [];

  for (const law of kbLaws) {
    const bLaw = bLawByName.get(law.name);
    const lawId = bLaw ? bLaw.id : NEW_LAW_IDS[law.id] ?? law.id;
    if (!bLaw && bCoreLaws[lawId]) {
      failures.push(`${law.id}: 新法 id 与 B 登记表的既有 id 冲突（不同法名同名 id）`);
      continue;
    }
    // 法级口径：B 已登记的法沿用 B 的现行版本状态与施行日，保证同法记录书写一致。
    // C 侧「部分失效」的法（解释（一））：失效只落在被明令废止的具体条文上，其余条文按 C 的 statusNote 记为现行有效，
    // 法级登记表仍保留「部分失效」+ statusNote，不掩盖。
    const partialRepeal = !bLaw && law.status === '部分失效';
    if (partialRepeal && !law.statusNote?.includes('现行有效')) {
      failures.push(`${law.id}: 法级状态「部分失效」但 statusNote 未说明其余条文效力，无法逐条定性`);
    }
    const lawStatus = bLaw ? bLaw.status : partialRepeal ? '现行有效' : currentVersionStatus(law);
    const lawEffective = bLaw ? bLaw.sxrq : currentEffectiveDate(law);
    if (bLaw && Object.keys(law.articleNotes ?? {}).length) {
      failures.push(`${law.id}: C 标注了逐条失效，但 B 的登记表仍按整部法律现行有效收录，需人工核对`);
    }
    const src = sources.get(law.source.id);
    if (!src) failures.push(`${law.id}: sources.json 缺少来源 ${law.source.id}`);
    if (src && src.sha256 !== law.source.sha256) failures.push(`${law.id}: laws 与 sources 的 sha256 不一致`);

    for (const art of law.articles) {
      const cn = toCn(art.no);
      if (!cn) {
        failures.push(`${law.id}: 条号 ${art.no} 超出中文序号转换范围（>999 需先扩展适配器）`);
        continue;
      }
      const article = `第${cn}条`;
      const id = `${lawId}:${cn}`;
      const text = normalizeText(art.number, art.text);
      const dup = baselineByLaw.get(lawId)?.get(id);
      if (dup) {
        const same = squash(dup.text) === squash(text) || squash(dup.text) === `${squash(art.number)}${squash(text)}`;
        duplicates.push({ id, lawId, identical: same });
        if (!same) failures.push(`${id}: B 与 C 的同一条文文本不一致，需人工确定现行版本`);
        continue;
      }
      if (baseline.some((a) => a.lawName === law.name && a.article === article)) {
        failures.push(`${id}: 与既有记录同法同条但 id 书写不同，需人工统一`);
        continue;
      }
      // 逐条效力：C 的 articleNotes 记明废止的条文，状态必须带废止说明（不得标成现行有效）。
      const note = law.articleNotes?.[String(art.no)]?.note;
      if (typeof note === 'string' && note.includes('废止')) {
        const o = ARTICLE_STATUS_OVERRIDE[`${law.id}:${art.no}`];
        if (!o) {
          failures.push(`${law.id} 第${art.no}条: C 标注逐条失效但合并表未登记，需人工补充`);
          continue;
        }
        for (const needle of o.requires) {
          if (!note.includes(needle) || !law.statusNote?.includes(needle)) {
            failures.push(`${law.id} 第${art.no}条: 失效依据与 C 的 metadata 不再一致（缺「${needle}」），需重新核对`);
          }
        }
      }
      const override = ARTICLE_STATUS_OVERRIDE[`${law.id}:${art.no}`];
      const status = override ? override.status : lawStatus;

      appended.push({
        id,
        lawId,
        lawName: law.name,
        article,
        text,
        effectiveDate: lawEffective,
        status,
        // 追加条文取自 C 的存证快照：B 已登记的法用 B 登记表里的法律主页作官方来源，快照页作为核对来源；
        // B 未收录的法（3 部司法解释）只有 C 的官方页面，两处一致。
        sourceUrl: bLaw ? bLaw.flk || bLaw.src || law.source.url : law.source.url,
        verifyUrl: law.source.url,
        verifiedAt: law.source.retrievedAt,
        origin: 'c-kb',
        ...(override ? { statusBasis: override.basis, statusNote: note } : {}),
        snapshot: `legal-kb/${src?.file ?? `raw/${law.source.id}.html`}`,
        sha256: law.source.sha256,
      });
    }

    if (bLaw) continue;
    newLaws.push({
      id: lawId,
      kbId: law.id,
      name: law.name,
      issuer: law.enactingBody,
      gbrq: law.promulgatedDate ?? law.passedDate ?? '',
      sxrq: currentEffectiveDate(law),
      status: currentVersionStatus(law),
      doc: law.documentNumber ?? '',
      flk: null,
      src: law.source.url,
      origin: 'c-kb',
      category: law.category,
      ...(law.statusNote ? { statusNote: law.statusNote } : {}),
      ...(law.amendments?.length ? { amendments: law.amendments.map((x) => ({ date: x.date, document: x.promulgationDocument, effectiveDate: x.effectiveDate })) } : {}),
      sha256: law.source.sha256,
      snapshot: `legal-kb/${src?.file ?? `raw/${law.source.id}.html`}`,
    });
  }

  const mergedLaws = { ...structuredClone(bCoreLaws) };
  for (const l of newLaws) mergedLaws[l.id] = l;
  const mergedArticles = [...structuredClone(baseline), ...appended];

  // 合并后不变量：同法同条唯一（resolveBasisRef 的精确匹配依赖这一点），且每条记录的 lawId 都在登记表内。
  const seenKey = new Map();
  for (const a of mergedArticles) {
    const key = `${a.lawName}#${a.article}`;
    if (seenKey.has(key)) throw new Error(`合并结果出现重复 (法名, 条号): ${key} → ${seenKey.get(key)} / ${a.id}`);
    seenKey.set(key, a.id);
    if (!mergedLaws[a.lawId]) throw new Error(`记录 ${a.id} 的 lawId 不在登记表内`);
    if (mergedLaws[a.lawId].name !== a.lawName) throw new Error(`${a.id}: lawName 与登记表名称不一致`);
  }

  // 风险映射必须仍可解析（不改 risk-mapping.json 是本次的边界）。
  const mapping = readJson(join(DATA, 'risk-mapping.json'));
  const idSet = new Set(mergedArticles.map((a) => a.id));
  let mappedRefs = 0;
  for (const [riskType, entry] of Object.entries(mapping)) {
    for (const id of entry.articleIds) {
      mappedRefs += 1;
      if (!idSet.has(id)) failures.push(`risk-mapping.${riskType} 指向不存在的条文 id: ${id}`);
    }
  }

  const byLaw = {};
  for (const a of mergedArticles) byLaw[a.lawId] = (byLaw[a.lawId] ?? 0) + 1;

  return {
    mergedLaws,
    mergedArticles,
    stats: {
      bCoreArticles: baseline.length,
      cTotalArticles: kbLaws.reduce((n, l) => n + l.articleCount, 0),
      cLawCount: kbLaws.length,
      duplicates: duplicates.length,
      duplicateIdentical: duplicates.filter((d) => d.identical).length,
      appended: appended.length,
      bOnlyLaws: Object.keys(bCoreLaws).filter((id) => !kbLaws.some((l) => bLawByName.get(l.name)?.id === id)),
      cOnlyLaws: kbLaws.filter((l) => !bLawByName.has(l.name)).map((l) => l.id),
      lawsAdded: newLaws.map((l) => l.id),
      mergedLaws: Object.keys(mergedLaws).length,
      mergedArticles: mergedArticles.length,
      riskTypes: Object.keys(mapping).length,
      riskMappingRefs: mappedRefs,
      perLaw: byLaw,
      stale: mergedArticles.filter((a) => !a.status.includes('现行有效')).map((a) => `${a.id} ${a.status}`),
      failures,
    },
  };
}

const serialize = (v) => `${JSON.stringify(v, null, 2)}\n`;

function main() {
  const check = process.argv.includes('--check');
  const statsIdx = process.argv.indexOf('--stats');
  const { mergedLaws, mergedArticles, stats } = build();

  if (stats.failures.length) {
    console.error('合并前置校验失败（未写入任何文件）:');
    for (const f of stats.failures.slice(0, 25)) console.error(`  - ${f}`);
    console.error(`共 ${stats.failures.length} 项`);
    process.exit(1);
  }

  const lawsOut = serialize(mergedLaws);
  const articlesOut = serialize(mergedArticles);
  if (check) {
    if (!existsSync(join(DATA, 'laws.json')) || !existsSync(join(DATA, 'articles.json'))) {
      console.error('data/legal 下缺少 laws.json / articles.json');
      process.exit(1);
    }
    const drift = [];
    if (readFileSync(join(DATA, 'laws.json'), 'utf8') !== lawsOut) drift.push('data/legal/laws.json');
    if (readFileSync(join(DATA, 'articles.json'), 'utf8') !== articlesOut) drift.push('data/legal/articles.json');
    if (drift.length) {
      console.error(`运行时知识库与「B 基线 + C 库」的确定性合并结果不一致: ${drift.join(', ')}（请运行 node scripts/merge-legal-kb.mjs）`);
      process.exit(1);
    }
    console.log(
      `merge:check ok — B基线${stats.bCoreArticles} + C追加${stats.appended} = ${stats.mergedArticles}条 / ${stats.mergedLaws}部（重复且文本一致 ${stats.duplicateIdentical}/${stats.duplicates}，失效标注 ${stats.stale.length}）`,
    );
  } else {
    writeFileSync(join(DATA, 'laws.json'), lawsOut, 'utf8');
    writeFileSync(join(DATA, 'articles.json'), articlesOut, 'utf8');
    console.log(
      `已合并：B 基线 ${stats.bCoreArticles} 条 + C 追加 ${stats.appended} 条 = ${stats.mergedArticles} 条 / ${stats.mergedLaws} 部法源` +
        `（重复保留 B ${stats.duplicates} 条，文本一致 ${stats.duplicateIdentical} 条；新增法源 ${stats.lawsAdded.join(',') || '无'}；B 独有法源 ${stats.bOnlyLaws.join(',') || '无'}）`,
    );
  }

  if (statsIdx > 0 && process.argv[statsIdx + 1]) {
    writeFileSync(resolve(process.argv[statsIdx + 1]), serialize(stats), 'utf8');
    console.log(`统计写入 ${process.argv[statsIdx + 1]}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { build, toCn, normalizeText };
