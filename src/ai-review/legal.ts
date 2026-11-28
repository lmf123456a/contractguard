/** 法律上下文：结构兼容 B 的 src/legal/query.ts（LegalArticle / LegalRiskEntry）。
 *  核心模块不直接 import query.ts（其 JSON import 无 attribute，Node 原生运行不支持）；
 *  浏览器/测试侧经 index.ts 用 query.ts 接口构建，服务端用 fs 装载同构数据构建。 */

export interface LegalArticleLike {
  id: string;
  lawId: string;
  lawName: string;
  article: string;
  text: string;
  effectiveDate: string;
  status: string;
  sourceUrl: string;
  verifyUrl: string;
  verifiedAt: string;
}

export interface LegalRiskEntryLike {
  scenario: string;
  label: string;
  articleIds: string[];
}

export interface LegalContext {
  scenario: string;
  articles: LegalArticleLike[];
  byId: Map<string, LegalArticleLike>;
  allowedIds: Set<string>;
  riskTypes: string[];
  citations: string;
  formatCitation: (article: LegalArticleLike) => string;
}

export function buildLegalContext(
  articles: LegalArticleLike[],
  riskMapping: Record<string, LegalRiskEntryLike>,
  scenario: string,
  formatCitation: (article: LegalArticleLike) => string,
): LegalContext {
  const byId = new Map(articles.map((a) => [a.id, a]));
  return {
    scenario,
    articles,
    byId,
    allowedIds: new Set(byId.keys()),
    riskTypes: Object.keys(riskMapping),
    citations: articles.map(formatCitation).join('\n'),
    formatCitation,
  };
}

/** 与 query.ts formatArticleCitation 输出一致（服务端无法 import query.ts 时的同构实现）。 */
export function formatArticleCitationLike(article: LegalArticleLike): string {
  return `《${article.lawName}》${article.article}（${article.status}，施行 ${article.effectiveDate}）：${article.text}`;
}

/** 与 query.ts articlesForScenario 逻辑一致：按风险映射过滤场景条文。 */
export function articlesForScenarioLike(
  articles: LegalArticleLike[],
  riskMapping: Record<string, LegalRiskEntryLike>,
  scenario: string,
): LegalArticleLike[] {
  const ids = new Set<string>();
  for (const entry of Object.values(riskMapping)) {
    if (entry.scenario === scenario) for (const id of entry.articleIds) ids.add(id);
  }
  return articles.filter((a) => ids.has(a.id));
}