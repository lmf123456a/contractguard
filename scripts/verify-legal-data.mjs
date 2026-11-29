#!/usr/bin/env node
// 法律知识库数据核验脚本：node scripts/verify-legal-data.mjs
// 校验 schema、官方域名白名单、映射完整性、引用一致性、合并来源存证；任何不合规项即退出码 1。
// 合并库（B 97 条 + C 740 条去重）由 scripts/merge-legal-kb.mjs 生成，本脚本校验其不变量。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OFFICIAL_HOSTS = ['flk.npc.gov.cn', 'gov.cn', 'court.gov.cn', 'npc.gov.cn'];
const laws = JSON.parse(readFileSync('data/legal/laws.json', 'utf8'));
const articles = JSON.parse(readFileSync('data/legal/articles.json', 'utf8'));
const mapping = JSON.parse(readFileSync('data/legal/risk-mapping.json', 'utf8'));

const errors = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };

for (const [id, law] of Object.entries(laws)) {
  // 合并后允许登记「部分失效」的法源：必须说明废止依据，且其余条文效力已交代（解释（一）第32条第一款）。
  if (law.status.includes('现行有效')) {
    check(/^现行有效(\(\d{4}(修正|修订)\))?$/.test(law.status), `law ${id} 效力状态书写异常: ${law.status}`);
  } else {
    check(law.status === '部分失效', `law ${id} 效力状态非现行有效: ${law.status}`);
    check(typeof law.statusNote === 'string' && law.statusNote.includes('废止'), `law ${id} 标为部分失效但缺少废止依据说明`);
    check(articles.some((a) => a.lawId === id && a.status.includes('部分失效')), `law ${id} 标为部分失效但没有逐条失效记录，口径不一致`);
  }
  check(/^\d{4}-\d{2}-\d{2}$/.test(law.sxrq), `law ${id} 施行日期格式错误`);
  check(/^https:\/\/.+/.test(law.src), `law ${id} 来源 URL 缺失`);
  if (law.origin === 'c-kb') check(/^[0-9a-f]{64}$/.test(law.sha256 ?? ''), `law ${id} 缺少存证快照 sha256`);
}

const ids = new Set();
const lawArticle = new Set();
for (const a of articles) {
  check(!ids.has(a.id), `条文 id 重复: ${a.id}`);
  ids.add(a.id);
  // resolveBasisRef 按「法名 + 条号」精确匹配并要求唯一，重复即整条检索失效。
  const key = `${a.lawName}#${a.article}`;
  check(!lawArticle.has(key), `（法名, 条号）重复: ${key}`);
  lawArticle.add(key);
  check(a.text.length > 10, `条文原文过短: ${a.id}`);
  check(!/<[a-zA-Z/]/.test(a.text), `条文含 HTML 残留: ${a.id}`);
  check(/^第[零一二三四五六七八九十百零]+条$/.test(a.article), `条文编号格式异常: ${a.article}`);
  for (const u of [a.sourceUrl, a.verifyUrl]) {
    const host = new URL(u).hostname;
    check(OFFICIAL_HOSTS.some((h) => host === h || host.endsWith('.' + h)), `来源域名不在官方白名单: ${a.id} -> ${host}`);
  }
  check(laws[a.lawId]?.name === a.lawName, `法律名称与登记表不一致: ${a.id}`);
  check(a.effectiveDate === laws[a.lawId]?.sxrq, `条文施行日与登记表现行版本不一致: ${a.id}`);
  check(/^\d{4}-\d{2}-\d{2}$/.test(a.verifiedAt), `核验日期格式错误: ${a.id}`);
  if (a.status.includes('现行有效') || a.status.startsWith('部分失效')) {
    // 逐条效力允许「部分失效（…自YYYY-MM-DD废止）」，且必须写明依据。
    if (!a.status.includes('现行有效')) {
      check(/^部分失效（.+自\d{4}-\d{2}-\d{2}废止）$/.test(a.status), `条文效力状态书写异常: ${a.id} -> ${a.status}`);
      check(!!a.statusBasis, `条文标为部分失效但缺少废止依据: ${a.id}`);
    }
  } else {
    errors.push(`条文效力状态既非现行有效也非可解释的部分失效: ${a.id} -> ${a.status}`);
  }
  if (a.origin === 'c-kb') {
    check(/^[0-9a-f]{64}$/.test(a.sha256 ?? ''), `合并条文缺少快照 sha256: ${a.id}`);
    check(/^legal-kb\/raw\/.+\.html$/.test(a.snapshot ?? ''), `合并条文快照路径异常: ${a.id}`);
    check(existsSync(join(process.cwd(), a.snapshot ?? '')), `合并条文快照文件不存在: ${a.id} -> ${a.snapshot}`);
  }
}

const expectedProcurement = ['payment', 'delivery', 'acceptance', 'warranty', 'breach', 'unfair_exemption', 'unilateral_change', 'dispute_resolution'];
const expectedEmployment = ['probation', 'wages', 'overtime', 'social_insurance', 'deposit', 'document_retention', 'resignation', 'unlawful_termination', 'severance', 'non_compete', 'work_injury'];
const allRisk = [...expectedProcurement, ...expectedEmployment];
for (const rt of allRisk) {
  const entry = mapping[rt];
  check(!!entry, `缺少风险映射: ${rt}`);
  if (!entry) continue;
  check(entry.articleIds.length > 0, `风险映射无条文: ${rt}`);
  for (const id of entry.articleIds) check(ids.has(id), `映射引用不存在条文: ${rt} -> ${id}`);
}
for (const rt of Object.keys(mapping)) check(allRisk.includes(rt), `未知风险类型: ${rt}`);

console.log(`laws=${Object.keys(laws).length} articles=${articles.length} risks=${Object.keys(mapping).length}`);
if (errors.length) {
  console.error('核验失败:');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}
console.log('法律知识库数据核验全部通过');
