import type { AiReviewRequest, LlmMessage } from './types.ts';
import type { LegalContext } from './legal.ts';

const SCENARIO_LABELS: Record<string, string> = {
  manufacturing_procurement: '制造业采购合同',
  employment: '劳动合同',
};

const PARTY_LABELS: Record<string, string> = {
  buyer: '采购方（买方）',
  supplier: '供应商（卖方）',
  employee: '劳动者',
};

/** 拼装提示词：合同全文 + 场景法条白名单。模型只允许引用白名单 articleId，quote 必须逐字摘自原文。 */
export function buildMessages(request: AiReviewRequest, context: LegalContext): LlmMessage[] {
  const system = [
    '你是 ContractGuard 的合同风险初筛助手，站在指定当事人立场对合同全文做语义审查，输出结构化 JSON。',
    '严格遵守以下规则：',
    '1. 只输出一个 JSON 对象，不要输出任何解释文字、Markdown 代码块或注释。',
    '2. JSON 结构：{"findings":[{"riskType":string|null,"title":string,"severity":"high"|"medium"|"low","quote":string,"suggestion":string,"legalBasis":string[],"needsReview":boolean}],"summary":string|null}。',
    '3. quote 必须是合同原文中逐字、连续出现的片段（含标点），不得改写、翻译、补全或拼接；无法逐字引用时不要输出该条发现。',
    `4. legalBasis 只能填写下列法条白名单中的 articleId（如 "${context.articles[0]?.id ?? 'law:条文'}"），不得编造法律名称、条号或条文内容；没有把握时留空数组并将 needsReview 设为 true。`,
    `5. riskType 只能取以下枚举值或 null：${context.riskTypes.join(', ')}。`,
    '6. 本产品仅做风险初筛，不构成法律意见；「付款期限 ≤ 60 天」之类阈值是模拟企业内部规则，不是普遍适用的法律规定。无法可靠判定的内容将 needsReview 设为 true 并在 suggestion 中给出人工复核建议，不得编造法律依据或断定条款缺失。',
    '7. findings 按严重程度从高到低排列，最多 50 条；summary 用一两句话概括总体风险。',
  ].join('\n');

  const scenarioLabel = SCENARIO_LABELS[request.scenario] ?? request.scenario;
  const partyLabel = request.partySide ? (PARTY_LABELS[request.partySide] ?? request.partySide) : '未指定（中立审阅）';
  const user = [
    `合同场景：${scenarioLabel}`,
    `审查立场：${partyLabel}`,
    '',
    '【合同全文（quote 只能逐字摘自这里）】',
    request.rawText,
    '',
    `【法条白名单（legalBasis 只能引用这里的 articleId；共 ${context.articles.length} 条）】`,
    context.articles.map((a) => `- articleId: ${a.id}\n  ${context.formatCitation(a)}`).join('\n'),
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}