import type { RuleTarget } from '../types/contract';
import type { LegalArticleView, LegalKb, ResolvedBasis, RiskTypeMap } from '../types/integration';

/**
 * 法律依据接缝（A）：把引擎输出的条文线索字符串对接到 B 的法律知识库。
 *
 * 为什么需要这一层：引擎的线索是「《劳动合同法》第19条」（简称 + 阿拉伯数字，见
 * `tests/engine/statuteRefs.ts` 的形状校验），B 的库里是「中华人民共和国劳动合同法 / 第十九条 / lct:十九」
 * （全称 + 中文序号）。两边口径不同，且**两边都不该为此各写一份转换**，故由集成方 A 提供唯一适配器。
 *
 * 本模块不 import `src/legal/query.ts`：只按 `LegalKb` 结构化类型消费，B 的分支合入前不影响本分支编译，
 * 合入后直接注入即可。任何未能核验的线索都不会被伪造出链接。
 */

/** 引擎 target → B 的 riskType（`data/legal/risk-mapping.json` 的 19 个键）。一个 target 可对应多个 riskType。 */
export const RISK_TYPE_BY_TARGET: RiskTypeMap = {
  payment: ['payment'],
  delivery: ['delivery'],
  acceptance: ['acceptance'],
  warranty: ['warranty'],
  breach: ['breach'],
  change_rights: ['unilateral_change'],
  exemption: ['unfair_exemption'],
  dispute_resolution: ['dispute_resolution'],
  probation: ['probation'],
  wage_remuneration: ['wages'],
  working_hours_leave: ['overtime'],
  social_insurance: ['social_insurance'],
  deposit_documents: ['deposit', 'document_retention'],
  termination_severance: ['severance', 'resignation', 'unlawful_termination'],
  non_compete: ['non_compete'],
  labor_protection: ['work_injury'],
};

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

/** 条号转中文序号（1–999）：与 B 的 `article` 字段「第一百八十八条」式书写对齐。 */
export function toCnArticleNumber(value: number): string {
  if (!Number.isInteger(value) || value < 1 || value > 999) return '';
  const under100 = (n: number): string => {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    if (tens === 0) return CN_DIGITS[ones];
    return (tens === 1 ? '十' : CN_DIGITS[tens] + '十') + (ones === 0 ? '' : CN_DIGITS[ones]);
  };
  if (value < 100) return under100(value);
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  if (rest === 0) return CN_DIGITS[hundreds] + '百';
  if (rest < 10) {
    // 中文序号百位后不足十位要补「零」：108 → 一百零八
    return CN_DIGITS[hundreds] + '百零' + CN_DIGITS[rest];
  }
  if (rest < 20) {
    // 百位后的 10–19 保留「一十」：510 → 五百一十。法律文本的官方书写与两套知识库（B 97 条 / C 740 条）
    // 全部如此；省略「一」会让这类条文在 resolveBasisRef 的精确匹配中查不到，被误标「库中未收录」。
    return CN_DIGITS[hundreds] + '百一十' + (rest === 10 ? '' : CN_DIGITS[rest - 10]);
  }
  return CN_DIGITS[hundreds] + '百' + under100(rest);
}

const REF_RE = /^《([^》\n]+)》第([0-9]{1,3}|[零〇一二三四五六七八九十百千]{1,8})条/;
/**
 * 法名本身带书名号的司法解释（「最高人民法院关于适用《中华人民共和国民法典》合同编通则若干问题的解释」）。
 * `REF_RE` 的字符类遇到第一个 》 就终止，这类全称永远解析不出来，接入 C 库后 69 条条文会全部落到「无法解析」；
 * 这里只允许成对的内层书名号，遇到未配对的 》 仍然立即终止，不会把两条引用吞成一个法名。
 */
const NESTED_REF_RE = /^《((?:[^》\n]|《[^》\n]*》)+)》第([0-9]{1,3}|[零〇一二三四五六七八九十百千]{1,8})条/;
/**
 * 无书名号形态：`partitionClaimedBasis` 核验通过后写回的规范全称就是
 * 「中华人民共和国劳动合同法第二十条」。少这一条分支，已核验的依据再解析一次会掉成「无法解析」，
 * 卡片于是给不出官方链接——同一个字符串在本模块内进出必须保持可核验。
 */
const LOOSE_REF_RE = /^《?([^》\n]+?)》?(第[零〇一二三四五六七八九十百千0-9]{1,8}条)/;

export interface ParsedBasisRef {
  /** 书名号内的法律简称。 */
  law: string;
  /** 归一化后的完整条文名，如「第十九条」；无法解析时为空。 */
  article: string;
}

/** 解析条文线索；解析失败返回 null，交由调用方标为待核对，不做猜测。 */
export function parseBasisRef(ref: string): ParsedBasisRef | null {
  const text = ref.trim();
  const hit = REF_RE.exec(text) ?? NESTED_REF_RE.exec(text) ?? LOOSE_REF_RE.exec(text);
  if (!hit) return null;
  const raw = hit[2];
  if (/^[0-9]+$/.test(raw)) {
    const cn = toCnArticleNumber(Number(raw));
    return cn ? { law: hit[1], article: `第${cn}条` } : null;
  }
  // 已是中文序号的声明也接受，但补「第/条」外壳以匹配 B 的书写
  return { law: hit[1], article: `第${raw.replace(/^第|条$/g, '')}条` };
}

const cache = new WeakMap<LegalKb, Map<string, ResolvedBasis>>();

function lawNameMatches(full: string, short: string): boolean {
  return full === short || full.replace(/^中华人民共和国/, '') === short;
}

/** 同一规则包内会有几十条结论引用同几个条文，按 KB 实例缓存解析结果，避免重复全库扫描。 */
function cached(kb: LegalKb, ref: string, resolve: () => ResolvedBasis): ResolvedBasis {
  let byRef = cache.get(kb);
  if (!byRef) {
    byRef = new Map();
    cache.set(kb, byRef);
  }
  const seen = byRef.get(ref);
  if (seen) return seen;
  const made = resolve();
  byRef.set(ref, made);
  return made;
}

/**
 * 逐条核对依据线索。三种结果：
 * - `verified`：库中有该法该条且效力状态含「现行有效」→ 可给出官方链接，界面仍只说「已核对条文存在」。
 * - `stale`：条文在库中但效力状态已非现行有效 → 提示按旧版处理，需人工复核。
 * - `unresolved`：知识库未接入、法律简称有歧义、或查不到该条 → 不给链接，标「未能在法律知识库中核验」。
 */
export function resolveBasisRef(ref: string, kb?: LegalKb): ResolvedBasis {
  if (!kb) return { ref, level: 'unresolved', note: '法律知识库未接入，本条依据未经核验' };
  return cached(kb, ref, () => {
    const parsed = parseBasisRef(ref);
    if (!parsed) return { ref, level: 'unresolved', note: '条文线索格式无法解析，请人工核对' };
    const all = kb.searchLegal({});
    const lawNames = new Set(all.filter((a) => lawNameMatches(a.lawName, parsed.law)).map((a) => a.lawName));
    if (lawNames.size === 0) return { ref, level: 'unresolved', note: `法律知识库未收录「${parsed.law}」` };
    if (lawNames.size > 1) {
      return { ref, level: 'unresolved', note: `「${parsed.law}」在库中对应多部法律（${[...lawNames].join('、')}），需人工指明` };
    }
    const lawName = [...lawNames][0];
    const matched = all.filter((a) => a.lawName === lawName && a.article === parsed.article);
    if (matched.length === 0) return { ref, level: 'unresolved', note: `库中未收录「${lawName}」${parsed.article}` };
    if (matched.length > 1) return { ref, level: 'unresolved', note: '库中同一条文存在重复记录，需人工确认' };
    const article = matched[0];
    if (!article.status.includes('现行有效')) {
      return { ref, level: 'stale', article, note: `该条文效力状态为「${article.status}」，请以最新文本复核` };
    }
    return { ref, level: 'verified', article, url: article.sourceUrl, note: `条文已核验（${article.verifiedAt}）` };
  });
}

export function resolveBasisRefs(refs: readonly string[] | undefined, kb?: LegalKb): ResolvedBasis[] {
  if (!refs || refs.length === 0) return [];
  return refs.map((ref) => resolveBasisRef(ref, kb));
}

/** 把 AI 模型自称的法条拆成「可核验 / 不可核验」两堆；不可核验的只能作为待核对声明展示。 */
export function partitionClaimedBasis(
  refs: readonly string[] | undefined,
  kb?: LegalKb,
): { verified: string[]; unverified: string[] } {
  const verified: string[] = [];
  const unverified: string[] = [];
  for (const item of resolveBasisRefs(refs, kb)) {
    if (item.level === 'verified' && item.article) verified.push(`${item.article.lawName}${item.article.article}`);
    else unverified.push(item.ref);
  }
  return { verified, unverified };
}

/** 供 AI 请求使用的条文上下文：按本次命中的检查项取相关条文，去重后交给 C，C 不再自带法条。 */
export function articlesForTargets(targets: Iterable<RuleTarget>, kb?: LegalKb): LegalArticleView[] {
  if (!kb) return [];
  const riskTypes = new Set<string>();
  for (const target of targets) for (const type of RISK_TYPE_BY_TARGET[target] ?? []) riskTypes.add(type);
  const byId = new Map<string, LegalArticleView>();
  for (const riskType of riskTypes) {
    const viaRisk = kb.articlesForRisk?.(riskType) ?? kb.searchLegal({ riskType });
    for (const article of viaRisk) if (!byId.has(article.id)) byId.set(article.id, article);
  }
  return [...byId.values()];
}
