import lawsJson from '../../data/legal/laws.json';
import articlesJson from '../../data/legal/articles.json';
import mappingJson from '../../data/legal/risk-mapping.json';

/** 法律知识库独立查询模块（B 交付）：按场景 / 风险类型 / 法律名称 / 条文编号检索。
 *  数据与规则包、审查引擎完全解耦；本模块不导入 src/engine 与 src/app。 */

export type LegalScenario = 'manufacturing_procurement' | 'employment';

export interface LegalLawMeta {
  id: string;
  name: string;
  issuer: string;
  gbrq: string;
  sxrq: string;
  status: string;
  doc: string;
  flk: string | null;
  src: string;
  /** 合并库追加的可选元信息（scripts/merge-legal-kb.mjs 写入）：来源库、存证快照与逐条效力说明。 */
  origin?: 'b-core' | 'c-kb';
  kbId?: string;
  category?: string;
  statusNote?: string;
  sha256?: string;
  snapshot?: string;
  amendments?: { date: string; document: string; effectiveDate: string }[];
}

export interface LegalArticle {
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
  /** 合并库追加的可选元信息：`c-kb` 记录带存证快照路径与 sha256，被废止的条文带效力依据。 */
  origin?: 'b-core' | 'c-kb';
  statusBasis?: string;
  statusNote?: string;
  sha256?: string;
  snapshot?: string;
}

export interface LegalRiskEntry {
  scenario: LegalScenario;
  label: string;
  articleIds: string[];
}

export const legalLaws = lawsJson as unknown as Record<string, LegalLawMeta>;
export const legalArticles = articlesJson as unknown as LegalArticle[];
export const legalRiskMapping = mappingJson as unknown as Record<string, LegalRiskEntry>;

export const legalRiskTypes = Object.keys(legalRiskMapping);

const articleById = new Map(legalArticles.map((a) => [a.id, a]));

export function getArticleById(id: string): LegalArticle | undefined {
  return articleById.get(id);
}

export function articlesForRisk(riskType: string): LegalArticle[] {
  const entry = legalRiskMapping[riskType];
  if (!entry) return [];
  return entry.articleIds.map((id) => articleById.get(id)).filter((a): a is LegalArticle => a !== undefined);
}

export function articlesForScenario(scenario: LegalScenario): LegalArticle[] {
  const ids = new Set<string>();
  for (const entry of Object.values(legalRiskMapping)) {
    if (entry.scenario === scenario) for (const id of entry.articleIds) ids.add(id);
  }
  return legalArticles.filter((a) => ids.has(a.id));
}

export interface LegalSearchQuery {
  scenario?: LegalScenario;
  riskType?: string;
  lawName?: string;
  article?: string;
}

/** 组合检索：各条件 AND；lawName/article 为包含匹配（如「劳动合同法」「第二十三条」）。 */
export function searchLegal(query: LegalSearchQuery): LegalArticle[] {
  let pool = legalArticles;
  if (query.scenario) {
    const scenario = query.scenario;
    pool = pool.filter((a) => articlesForScenario(scenario).some((x) => x.id === a.id));
  }
  if (query.riskType) {
    const ids = new Set(legalRiskMapping[query.riskType]?.articleIds ?? []);
    pool = pool.filter((a) => ids.has(a.id));
  }
  if (query.lawName) pool = pool.filter((a) => a.lawName.includes(query.lawName!));
  if (query.article) pool = pool.filter((a) => a.article.includes(query.article!));
  return pool;
}

/** 给 AI 审查接入方的提示词拼装入口：输出条文引用块，不含任何推断性结论。 */
export function formatArticleCitation(article: LegalArticle): string {
  return `《${article.lawName}》${article.article}（${article.status}，施行 ${article.effectiveDate}）：${article.text}`;
}
