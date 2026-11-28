import type { AiFinding, AiLegalBasis, AiSeverity, LlmPayload } from './types.ts';
import type { LegalContext } from './legal.ts';
import { asString } from './parse.ts';

const SEVERITIES: AiSeverity[] = ['high', 'medium', 'low'];
const SEVERITY_RANK: Record<AiSeverity, number> = { high: 0, medium: 1, low: 2 };

export interface ValidatedFindings {
  findings: AiFinding[];
  warnings: string[];
  /** 模型输出了发现但全部被校验丢弃时为 true，调用方据此降级 needs_review。 */
  allDropped: boolean;
}

/** 语义校验：quote 必须逐字存在于 rawText；legalBasis 必须命中知识库白名单。
 *  不可靠的发现丢弃或降级 needs_review，绝不输出未经校验的引用或位置。 */
export function validateFindings(payload: LlmPayload, rawText: string, context: LegalContext): ValidatedFindings {
  const warnings: string[] = [];
  const findings: AiFinding[] = [];
  const seen = new Set<string>();
  let dropped = 0;

  payload.findings.forEach((item, index) => {
    const label = `第${index + 1}条发现`;
    const title = asString(item.title)?.trim();
    if (!title) {
      warnings.push(`${label}缺少 title，已丢弃`);
      dropped++;
      return;
    }
    const quote = asString(item.quote);
    if (!quote || !quote.trim()) {
      warnings.push(`${label}「${title}」缺少 quote，已丢弃`);
      dropped++;
      return;
    }
    const start = rawText.indexOf(quote);
    if (start < 0) {
      warnings.push(`${label}「${title}」的 quote 未通过原文逐字校验，已丢弃`);
      dropped++;
      return;
    }
    const dedupeKey = `${title}\u0000${quote}`;
    if (seen.has(dedupeKey)) {
      warnings.push(`${label}「${title}」与已有发现重复，已合并`);
      return;
    }
    seen.add(dedupeKey);

    let severity = asString(item.severity) as AiSeverity | null;
    if (!severity || !SEVERITIES.includes(severity)) {
      warnings.push(`${label}「${title}」severity 非法（${String(item.severity)}），按 medium 处理`);
      severity = 'medium';
    }

    let riskType = asString(item.riskType);
    if (riskType !== null && !context.riskTypes.includes(riskType)) {
      warnings.push(`${label}「${title}」riskType 不在枚举内（${riskType}），置为 null`);
      riskType = null;
    }

    const suggestion = asString(item.suggestion)?.trim() ?? '';
    let needsReview = item.needsReview === true;
    const reviewNotes: string[] = [];

    const basis: AiLegalBasis[] = [];
    const rawBasis = Array.isArray(item.legalBasis) ? item.legalBasis : [];
    if (!Array.isArray(item.legalBasis) && item.legalBasis != null)
      warnings.push(`${label}「${title}」legalBasis 非数组，按空处理`);
    let basisDropped = 0;
    for (const ref of rawBasis) {
      const id = asString(ref);
      const article = id !== null ? context.byId.get(id) : undefined;
      if (!id || !article || !context.allowedIds.has(id)) {
        basisDropped++;
        warnings.push(`${label}「${title}」法律依据 ${String(ref)} 未通过知识库校验，已移除`);
        continue;
      }
      if (basis.some((b) => b.articleId === id)) continue;
      basis.push({
        articleId: article.id,
        lawName: article.lawName,
        article: article.article,
        status: article.status,
        effectiveDate: article.effectiveDate,
        sourceUrl: article.sourceUrl,
      });
    }
    if (basisDropped > 0) {
      needsReview = true;
      reviewNotes.push('部分法律依据未通过知识库校验，需人工确认');
    }
    if (needsReview && reviewNotes.length === 0) reviewNotes.push('模型标记为不确定，需人工复核');

    findings.push({
      riskType,
      title: title.slice(0, 200),
      severity,
      quote,
      start,
      end: start + quote.length,
      suggestion: suggestion.slice(0, 2000),
      legalBasis: basis,
      needsReview,
      ...(reviewNotes.length > 0 ? { reviewNote: reviewNotes.join('；') } : {}),
    });
  });

  findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.start - b.start);
  return { findings, warnings, allDropped: payload.findings.length > 0 && dropped === payload.findings.length };
}