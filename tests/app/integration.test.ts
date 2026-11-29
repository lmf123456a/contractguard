import { describe, expect, it } from 'vitest';
import type {
  AiFindingDraft,
  AiReviewFailure,
  AiReviewProvider,
  AiReviewRequest,
  AiReviewResponse,
  IntegratedFinding,
  LegalArticleView,
  LegalKb,
  LegalKbQuery,
} from '../../src/types/integration';
import type { Finding } from '../../src/types/contract';
import {
  articlesForTargets,
  parseBasisRef,
  partitionClaimedBasis,
  resolveBasisRef,
  RISK_TYPE_BY_TARGET,
  toCnArticleNumber,
} from '../../src/app/legalBasis';
import { asIntegrated, capabilityNotices, compareFindings, integrateReview, mergeAiFindings } from '../../src/app/aiIntegration';
import { runReview, type RunReviewOutcome } from '../../src/app/reviewFlow';
import { listReviewRecords, saveReviewRecord } from '../../src/audit/history';
import { exportReviewRecord, verifyExportJson } from '../../src/audit/export';
import type { AiAggregate } from '../../src/audit/types';
import { memoryStorage } from '../audit/memory-storage';

/**
 * 集成接缝的契约测试（A）。B 的法律知识库与 C 的 AI 模块都还没合入本分支，
 * 这里用**形状与 B 的 `src/legal/query.ts` 逐字一致**的桩件把接口钉住，
 * 不等两边写完再对齐：任何一方改了字段名或口径，本文件先红。
 */

const RAW = `第一条 试用期
试用期为九个月，试用期工资为转正工资的 60%。

第二条 违约
乙方逾期交付的，按日支付合同总价 0.5% 的违约金。`;

/** 偏移一律由文本算出，避免手改合同文本后测试悄悄失真。 */
function span(text: string): { quote: string; start: number; end: number } {
  const start = RAW.indexOf(text);
  return { quote: text, start, end: start + text.length };
}

function article(partial: Partial<LegalArticleView> & { id: string; lawName: string; article: string }): LegalArticleView {
  return {
    lawId: partial.id.split(':')[0],
    text: `${partial.lawName}${partial.article}的逐字原文内容`,
    effectiveDate: '2021-01-01',
    status: '现行有效',
    sourceUrl: 'https://flk.npc.gov.cn/detail?id=dummy',
    verifyUrl: 'https://flk.npc.gov.cn/',
    verifiedAt: '2026-11-28',
    ...partial,
  };
}

const ARTICLES: LegalArticleView[] = [
  article({ id: 'lct:十九', lawName: '中华人民共和国劳动合同法', article: '第十九条' }),
  article({ id: 'lct:二十四', lawName: '中华人民共和国劳动合同法', article: '第二十四条' }),
  article({ id: 'mfd:五百八十五', lawName: '中华人民共和国民法典', article: '第五百八十五条' }),
  article({ id: 'htf:一条', lawName: '中华人民共和国合同法', article: '第一条', status: '已失效' }),
  // 同一法同一条文出现两条记录：必须落到「需人工确认」，不得任选一条冒充核验通过
  article({ id: 'arb:五#a', lawName: '中华人民共和国仲裁法', article: '第五条' }),
  article({ id: 'arb:五#b', lawName: '中华人民共和国仲裁法', article: '第五条' }),
];

const RISK_TYPES: Record<string, string[]> = { probation: ['lct:十九'], non_compete: ['lct:二十四'], payment: ['mfd:五百八十五'] };

function makeKb(risk: Record<string, string[]> = RISK_TYPES) {
  const kb: LegalKb & { calls: LegalKbQuery[] } = {
    calls: [],
    searchLegal(query: LegalKbQuery) {
      kb.calls.push(query);
      if (query.riskType) return ARTICLES.filter((a) => (risk[query.riskType!] ?? []).includes(a.id));
      return ARTICLES.filter((a) => {
        if (query.lawName && !a.lawName.includes(query.lawName)) return false;
        if (query.article && !a.article.includes(query.article)) return false;
        return true;
      });
    },
    articlesForRisk(riskType: string) {
      return ARTICLES.filter((a) => (risk[riskType] ?? []).includes(a.id));
    },
  };
  return kb;
}

describe('接口一：法律知识库查询接缝（B）', () => {
  it('引擎的阿拉伯数字线索能对上 B 的中文条号', () => {
    expect(toCnArticleNumber(19)).toBe('十九');
    expect(toCnArticleNumber(5)).toBe('五');
    expect(toCnArticleNumber(10)).toBe('十');
    expect(toCnArticleNumber(108)).toBe('一百零八');
    expect(toCnArticleNumber(585)).toBe('五百八十五');
    expect(parseBasisRef('《劳动合同法》第19条')).toEqual({ law: '劳动合同法', article: '第十九条' });
    expect(parseBasisRef('《民法典》第585条（格式条款）')).toEqual({ law: '民法典', article: '第五百八十五条' });
    expect(parseBasisRef('没有书名号的一条线索')).toBeNull();
  });

  it('核验通过才给出链接，且链接取自库内 sourceUrl', () => {
    const hit = resolveBasisRef('《劳动合同法》第19条', makeKb());
    expect(hit.level).toBe('verified');
    expect(hit.article?.id).toBe('lct:十九');
    expect(hit.url).toBe('https://flk.npc.gov.cn/detail?id=dummy');
  });

  it('未收录 / 已失效 / 记录重复都不冒充已核验，也不编造链接', () => {
    const kb = makeKb();
    const missing = resolveBasisRef('《安全生产法》第52条', kb);
    expect(missing.level).toBe('unresolved');
    expect(missing.url).toBeUndefined();
    const stale = resolveBasisRef('《合同法》第1条', kb);
    expect(stale.level).toBe('stale');
    expect(stale.url).toBeUndefined();
    const duplicated = resolveBasisRef('《仲裁法》第5条', kb);
    expect(duplicated.level).toBe('unresolved');
    expect(duplicated.note).toContain('重复');
  });

  it('知识库未注入时降级为「未核验」，审查照常完成', () => {
    const hit = resolveBasisRef('《劳动合同法》第19条', undefined);
    expect(hit.level).toBe('unresolved');
    expect(hit.note).toContain('未接入');
  });

  it('同一条文只查一次库（几十条结论共用线索时不重复全库扫描）', () => {
    const kb = makeKb();
    resolveBasisRef('《劳动合同法》第19条', kb);
    resolveBasisRef('《劳动合同法》第19条', kb);
    expect(kb.calls.filter((q) => Object.keys(q).length === 0)).toHaveLength(1);
  });

  it('target → riskType 只使用 B 已交付的 19 个键', () => {
    const delivered = [
      'payment',
      'delivery',
      'acceptance',
      'warranty',
      'breach',
      'unfair_exemption',
      'unilateral_change',
      'dispute_resolution',
      'probation',
      'wages',
      'overtime',
      'social_insurance',
      'deposit',
      'document_retention',
      'resignation',
      'unlawful_termination',
      'severance',
      'non_compete',
      'work_injury',
    ];
    const used = Object.values(RISK_TYPE_BY_TARGET).flatMap((v) => v ?? []);
    expect(used.length).toBeGreaterThan(0);
    for (const type of used) expect(delivered, type).toContain(type);
    // 未映射的 target 由 A 明确留空（属商业/一致性风险，B 库里本就没有对应法条）
    expect(RISK_TYPE_BY_TARGET.price_total).toBeUndefined();
    expect(RISK_TYPE_BY_TARGET.contract_term).toBeUndefined();
  });

  it('给 AI 的条文上下文按启用规则取，并跨风险类型去重', () => {
    const found = articlesForTargets(['probation', 'non_compete', 'payment', 'contract_term'], makeKb());
    expect(found.map((a) => a.id).sort()).toEqual(['lct:二十四', 'lct:十九', 'mfd:五百八十五'].sort());
    expect(articlesForTargets(['probation'], undefined)).toEqual([]);
  });

  it('模型自称的法条：核验过的才进 basisRefs，其余留在待核对声明', () => {
    const split = partitionClaimedBasis(['《劳动合同法》第19条', '《安全生产法》第52条'], makeKb());
    expect(split.verified).toEqual(['中华人民共和国劳动合同法第十九条']);
    expect(split.unverified).toEqual(['《安全生产法》第52条']);
    expect(partitionClaimedBasis(undefined, makeKb())).toEqual({ verified: [], unverified: [] });
  });
});

function local(partial: Partial<Finding> & { id: string; ruleId: string; reason: string }): Finding {
  return { decision: 'hit', severity: 'high', suggestion: '人工复核', source: 'rule', riskCategory: 'commercial_risk', ...partial };
}

const LOCAL: Finding[] = [
  local({
    id: 'L1',
    ruleId: 'R-EMP-008',
    reason: '试用期超过法定上限',
    riskCategory: 'legal_suspect',
    basisRefs: ['《劳动合同法》第19条'],
    ...span('试用期为九个月'),
  }),
  // 存在性「通过」：条款确实在，但实质安排可能有问题
  local({ id: 'L2', ruleId: 'R-ACC-002', decision: 'pass', severity: undefined, reason: '已具备验收条款', riskCategory: 'missing_info', ...span('第二条 违约') }),
  local({ id: 'L3', ruleId: 'R-EMP-009', decision: 'needs_review', severity: 'medium', reason: '工资比例需人工核对', ...span('试用期工资为转正工资的 60%') }),
];

/** 合并测试只需要 provider 的名字，不需要真的调用模型。 */
const NO_CALL_PROVIDER: AiReviewProvider = {
  egress: 'local',
  label: '测试模型 · v0',
  review: () => Promise.resolve({ status: 'ok', findings: [] }),
};

function stubProvider(
  impl: (request: AiReviewRequest) => Promise<AiReviewResponse | AiReviewFailure> | AiReviewResponse | AiReviewFailure,
  over: Partial<AiReviewProvider> = {},
): AiReviewProvider & { calls: number; last?: AiReviewRequest } {
  const provider = {
    egress: 'local',
    label: '测试模型 · v0',
    calls: 0,
    review(request: AiReviewRequest) {
      provider.calls += 1;
      provider.last = request;
      return impl(request) as ReturnType<AiReviewProvider['review']>;
    },
    ...over,
  } as unknown as AiReviewProvider & { calls: number; last?: AiReviewRequest };
  return provider;
}

function outcomeStub(): RunReviewOutcome {
  return {
    result: {
      reviewId: 'rev-1',
      createdAt: '2026-11-28T00:00:00.000Z',
      contractType: 'employment',
      partySide: 'employee',
      rulePackId: 'pack-employment-v1',
      ruleVersion: 2,
      clauses: [{ id: 'A01', heading: '第一条 试用期', text: '试用期为九个月', start: 0, end: 21 }],
      findings: LOCAL.map((f) => ({ ...f })),
      coverage: { logic: 1, rule: 2, semantic: 0 },
    },
    events: [],
    rulePack: {
      id: 'pack-employment-v1',
      version: 2,
      contractType: 'employment',
      partySide: 'employee',
      rules: [
        { id: 'R-EMP-008', name: '试用期上限', enabled: true, kind: 'probation_months_max', target: 'probation', thresholdMonths: 6, severity: 'high', basisType: 'internal_policy', description: '' },
        { id: 'R-EMP-010', name: '竞业限制', enabled: false, kind: 'statute_ceiling', target: 'non_compete', severity: 'high', basisType: 'statute_reference', statuteRefs: ['《劳动合同法》第24条'], description: '' },
      ],
    },
  };
}

describe('接口三：AI 增强审查开关', () => {
  it('关闭时不调用 provider，本地结论逐条原样保留', async () => {
    const provider = stubProvider(() => ({ status: 'ok', findings: [{ reason: 'x', suggestion: 'y' }] }));
    const merged = await integrateReview(outcomeStub(), RAW, { mode: 'off', provider });
    expect(provider.calls).toBe(0);
    expect(merged.findings.map((f) => f.id)).toEqual(LOCAL.map((f) => f.id));
    expect(merged.coverage.ai).toBe(0);
    expect(merged.aiStatus).toBe('off');
    expect(merged.result.findings).toEqual(LOCAL);
    expect(merged.capability[0].level).toBe('info');
  });

  it('开启但没有 provider 时显式声明能力受限，而不是显示「无风险」', async () => {
    const merged = await integrateReview(outcomeStub(), RAW, { mode: 'on' });
    expect(merged.aiStatus).toBe('no_provider');
    expect(merged.findings.map((f) => f.id)).toEqual(LOCAL.map((f) => f.id));
    expect(merged.capability[0].level).toBe('warn');
    expect(merged.capability[0].text).toContain('不能据此认为合同不存在其他风险');
  });

  it('文本要出浏览器却未取得同意：拒绝调用并保留本地结果', async () => {
    const provider = stubProvider(() => ({ status: 'ok', findings: [] }), { egress: 'server' });
    const merged = await integrateReview(outcomeStub(), RAW, { mode: 'on', provider });
    expect(provider.calls).toBe(0);
    expect(merged.aiStatus).toBe('consent_required');
    expect(merged.findings).toHaveLength(LOCAL.length);
  });

  it('取得同意后正文与条文上下文一并交给 C（C 不必自带法条）', async () => {
    const provider = stubProvider(() => ({ status: 'ok', findings: [] }), { egress: 'server' });
    await integrateReview(outcomeStub(), RAW, { mode: 'on', provider, consent: true, kb: makeKb() });
    const request = provider.last;
    expect(request?.rawText).toBe(RAW);
    expect(request?.egress).toBe('server');
    expect(request?.contractType).toBe('employment');
    expect(request?.clauses[0].id).toBe('A01');
    expect(request?.localFindings.map((f) => f.ruleId)).toEqual(['R-EMP-008', 'R-ACC-002', 'R-EMP-009']);
    // 只取启用规则的 target：R-EMP-010 已停用，其竞业条文不应进入上下文
    expect(request?.legalArticles.map((a) => a.id)).toEqual(['lct:十九']);
    expect(request?.signal).toBeInstanceOf(AbortSignal);
  });

  it('正文超过模型输入上限时不「静默截断后照跑」', async () => {
    const provider = stubProvider(() => ({ status: 'ok', findings: [] }), { maxInputChars: 10 });
    const merged = await integrateReview(outcomeStub(), RAW, { mode: 'on', provider });
    expect(provider.calls).toBe(0);
    expect(merged.aiStatus).toBe('truncated');
    expect(merged.capability[0].text).toContain('截断');
  });

  it('超时后中止并把状态写进审计事件，本地结果不受影响', async () => {
    const provider = stubProvider(
      (request) =>
        new Promise<AiReviewResponse>((_resolve, reject) => {
          request.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const merged = await integrateReview(outcomeStub(), RAW, { mode: 'on', provider, timeoutMs: 20 });
    expect(merged.aiStatus).toBe('timeout');
    expect(merged.findings).toHaveLength(LOCAL.length);
    expect(merged.events[0].status).toBe('warning');
    expect(merged.events[0].meta?.aiStatus).toBe('timeout');
    expect(merged.events[0].summary).toContain(`本地 ${LOCAL.length} 条结论保持不变`);
  });

  it('provider 抛异常 / 返回结构不合约定 / 自报失败，都降级为可见状态', async () => {
    const boom = stubProvider(() => {
      throw new Error('网络中断');
    });
    expect((await integrateReview(outcomeStub(), RAW, { mode: 'on', provider: boom })).aiStatus).toBe('failed');
    const junk = stubProvider(() => ({ status: 'ok', findings: '不是数组' }) as unknown as AiReviewResponse);
    expect((await integrateReview(outcomeStub(), RAW, { mode: 'on', provider: junk })).aiStatus).toBe('invalid');
    const selfReported = stubProvider(() => ({ status: 'failed', message: '上游服务不可用' }) satisfies AiReviewFailure);
    const merged = await integrateReview(outcomeStub(), RAW, { mode: 'on', provider: selfReported });
    expect(merged.aiStatus).toBe('failed');
    expect(merged.findings).toHaveLength(LOCAL.length);
  });
});

describe('接口二与接口四：AI 结论的输入校验、合并与去重', () => {
  const profile = { mode: 'on' as const, kb: makeKb() };

  it('无位置的 AI 结论仍可保留，但判定只能是命中或需复核', () => {
    const { findings, report } = mergeAiFindings(LOCAL, [{ reason: '全文未约定送达地址', suggestion: '建议补充' }], RAW, NO_CALL_PROVIDER, profile);
    const added = findings.find((f) => f.source === 'ai');
    expect(added?.decision).toBe('needs_review');
    expect(added?.start).toBeUndefined();
    expect(report.aiAccepted).toBe(1);
    expect(report.localFindings).toBe(LOCAL.length);
  });

  it('引用切不回原文、或在正文出现多次的结论一律丢弃并说明原因', () => {
    const bogus: AiFindingDraft = { quote: '合同里根本没有的这句话', start: 3, end: 9, reason: '假引用', suggestion: '核对' };
    const ambiguous: AiFindingDraft = { quote: '试用期', reason: '多处出现', suggestion: '核对' };
    const { report } = mergeAiFindings(LOCAL, [bogus, ambiguous], RAW, NO_CALL_PROVIDER, profile);
    expect(report.aiAccepted).toBe(0);
    expect(report.finalFindings).toBe(LOCAL.length);
    expect(report.aiRejected.map((r) => r.reason).every((r) => r.includes('定位'))).toBe(true);
  });

  it('AI 不能给出「通过」判定来覆盖本地命中', () => {
    const { report } = mergeAiFindings(LOCAL, [{ decision: 'pass', reason: '其实没问题', suggestion: '无需处理' }], RAW, NO_CALL_PROVIDER, profile);
    expect(report.aiAccepted).toBe(0);
    expect(report.aiRejected[0].reason).toContain('通过');
  });

  it('真重复折叠进本地结论：本地 ruleId 与来源不变，AI 建议作为补充保留', () => {
    const sameSpot: AiFindingDraft = {
      ...span('试用期为九个月'),
      reason: '试用期上限问题',
      suggestion: '按第十九条核对',
      riskCategory: 'legal_suspect',
      claimedBasisRefs: ['《劳动合同法》第19条'],
    };
    const { findings, report } = mergeAiFindings(LOCAL, [sameSpot], RAW, NO_CALL_PROVIDER, profile);
    expect(report.aiFoldedIntoLocal).toBe(1);
    expect(report.aiAccepted).toBe(0);
    const folded = findings.find((f) => f.id === 'L1');
    expect(folded?.source).toBe('rule');
    expect(folded?.ruleId).toBe('R-EMP-008');
    expect(folded?.suggestion).toContain('AI 补充');
  });

  it('折叠时模型谎称的法条也要留在卡面上，不能随结论一起消失', () => {
    const fabricated: AiFindingDraft = {
      ...span('试用期为九个月'),
      reason: '试用期超过法定上限',
      suggestion: '按第十九条核对',
      riskCategory: 'legal_suspect',
      claimedBasisRefs: ['《中华人民共和国数据安全法》第二十一条'],
    };
    const { findings, report } = mergeAiFindings(LOCAL, [fabricated], RAW, NO_CALL_PROVIDER, profile);
    expect(report.aiFoldedIntoLocal).toBe(1);
    const folded = findings.find((f) => f.id === 'L1');
    // 未核验的线索只披露、不进入依据，也不给官方链接
    expect(folded?.aiProvenance?.unverifiedClaims).toEqual(['《中华人民共和国数据安全法》第二十一条']);
    expect(folded?.basisRefs).toEqual(['《劳动合同法》第19条']);
    expect(folded?.source).toBe('rule');
  });

  it('同一条款的存在性「通过」不掩盖 AI 提出的实质风险', () => {
    const againstPass: AiFindingDraft = { ...span('第二条 违约'), reason: '违约条款只约束乙方', suggestion: '补充对等约定', riskCategory: 'commercial_risk' };
    const { findings, report } = mergeAiFindings(LOCAL, [againstPass], RAW, NO_CALL_PROVIDER, profile);
    expect(report.aiAccepted).toBe(1);
    expect(findings.some((f) => f.id === 'L2' && f.decision === 'pass')).toBe(true);
    expect(findings.some((f) => f.source === 'ai')).toBe(true);
  });

  it('重叠原文但风险性质不同 → 各自保留，不因重叠被吞掉', () => {
    const distinct: AiFindingDraft = { ...span('试用期为九个月'), reason: '试用期次数也需核对', suggestion: '核对第19条第2款', riskCategory: 'consistency_error' };
    const { report } = mergeAiFindings(LOCAL, [distinct], RAW, NO_CALL_PROVIDER, profile);
    expect(report.aiAccepted).toBe(1);
    expect(report.aiFoldedIntoLocal).toBe(0);
  });

  it('自称法条未通过知识库核验时不冒充 basisRefs，「涉嫌违规」定性随之降级', () => {
    const claim: AiFindingDraft = {
      ...span('乙方逾期交付的，按日支付合同总价 0.5% 的违约金'),
      reason: '该免责条款涉嫌无效',
      suggestion: '核对条文',
      riskCategory: 'legal_suspect',
      claimedBasisRefs: ['《产品质量法》第26条'],
    };
    const { findings } = mergeAiFindings(LOCAL, [claim], RAW, NO_CALL_PROVIDER, profile);
    const added = findings.find((f) => f.source === 'ai');
    expect(added?.basisRefs).toBeUndefined();
    expect(added?.riskCategory).toBe('commercial_risk');
    expect(added?.aiProvenance?.unverifiedClaims).toEqual(['《产品质量法》第26条']);
    expect(added?.aiProvenance?.provider).toBe('测试模型 · v0');
  });

  it('核验过的条文才写入 basisRefs，并换成库内全称', () => {
    const good: AiFindingDraft = {
      ...span('乙方逾期交付的，按日支付合同总价 0.5% 的违约金'),
      reason: '竞业限制期限超过二年',
      suggestion: '核对第二十四条',
      riskCategory: 'legal_suspect',
      claimedBasisRefs: ['《劳动合同法》第24条'],
    };
    const { findings } = mergeAiFindings(LOCAL, [good], RAW, NO_CALL_PROVIDER, profile);
    const added = findings.find((f) => f.source === 'ai');
    expect(added?.basisRefs).toEqual(['中华人民共和国劳动合同法第二十四条']);
    expect(added?.riskCategory).toBe('legal_suspect');
  });

  it('排序：命中优先 → 高风险优先 → 同级本地在 AI 之前 → 按原文位置', () => {
    const aiHigh: AiFindingDraft = { reason: 'AI 高风险补充', suggestion: '核对', decision: 'hit', severity: 'high' };
    const aiMedium: AiFindingDraft = { reason: 'AI 中风险补充', suggestion: '核对', decision: 'hit', severity: 'medium' };
    const { findings } = mergeAiFindings(LOCAL, [aiMedium, aiHigh], RAW, NO_CALL_PROVIDER, profile);
    expect(findings.map((f) => f.id)).toEqual(['L1', 'AI-2', 'AI-1', 'L3', 'L2']);
  });

  it('缺少正文的结论按原因丢弃，不产出空白卡片', () => {
    const { report } = mergeAiFindings(LOCAL, [{ reason: '  ', suggestion: '核对' }, { reason: '有结论', suggestion: '' }], RAW, NO_CALL_PROVIDER, profile);
    expect(report.aiRejected.map((r) => r.reason)).toEqual(['缺少结论正文 reason', '缺少复核建议 suggestion']);
  });
});

describe('接口五：能力声明与既有链路兼容', () => {
  const base = { localFindings: 3, aiRawFindings: 2, aiAccepted: 1, aiFoldedIntoLocal: 1, aiNeedsReview: 0, aiRejected: [], finalFindings: 4 };

  it('AI 成功且完整时给出条数账，不写能力受限', () => {
    const notices = capabilityNotices('ok', base);
    expect(notices[0].level).toBe('info');
    expect(notices[0].text).toContain('新增 1 条');
    expect(notices[0].text).not.toContain('不能据此认为');
  });

  it('有被丢弃的 AI 结论时必须披露条数', () => {
    const notices = capabilityNotices('ok', { ...base, aiRejected: [{ reason: '假引用' }] });
    expect(notices.some((n) => n.level === 'warn' && n.text.includes('未静默忽略'))).toBe(true);
  });

  it('截断但有产出时说「可能不完整」，而不是笼统说未完成', () => {
    const notices = capabilityNotices('truncated', { ...base, aiFoldedIntoLocal: 0 }, true);
    expect(notices[0].level).toBe('warn');
    expect(notices[0].text).toContain('可能不完整');
    expect(notices[0].text).toContain('已并入 1 条');
  });

  it('完全没跑成时给出「只覆盖本地三层」的声明', () => {
    const notices = capabilityNotices('failed', { ...base, aiAccepted: 0, aiFoldedIntoLocal: 0, finalFindings: 3 });
    expect(notices[0].text).toContain('本报告只覆盖本地三层已执行的检查');
  });

  it('接真实引擎：本地结论逐条不变，AI 补充项满足同一套偏移不变量', async () => {
    const outcome = runReview({ rawText: RAW, contractType: 'employment', partySide: 'employee' });
    const provider = stubProvider(() => ({
      status: 'ok',
      findings: [{ ...span('试用期工资为转正工资的 60%'), reason: '试用期工资低于转正工资的 80%', suggestion: '按第二十条核对', riskCategory: 'legal_suspect', claimedBasisRefs: ['《劳动合同法》第20条'] }],
    }));
    const merged = await integrateReview(outcome, RAW, { mode: 'on', provider, kb: makeKb({ probation: ['lct:十九'], wages: ['lct:十九'] }) });
    expect(merged.result.findings.map((f) => f.id)).toEqual(outcome.result.findings.map((f) => f.id));
    const added = merged.findings.filter((f) => f.source === 'ai');
    expect(added).toHaveLength(1);
    // 硬条件：合并后每条带偏移的结论仍能从未改写的原文切回，前端高亮才不会指错位置
    for (const f of merged.findings) {
      if (f.start === undefined || f.end === undefined || f.quote === undefined) continue;
      expect(RAW.slice(f.start, f.end), f.ruleId).toBe(f.quote);
    }
    // 《劳动合同法》第20条 不在桩知识库里，故只能作为待核对声明，不得写入 basisRefs
    expect(added[0].basisRefs).toBeUndefined();
    expect(added[0].aiProvenance?.unverifiedClaims).toEqual(['《劳动合同法》第20条']);
    expect(merged.events[0].reviewId).toBe(merged.result.reviewId);
  });

  it('合并只影响展示列表：本地 ReviewResult 引用与内容不变，历史保存与导出链路照旧', async () => {
    const outcome = outcomeStub();
    const provider = stubProvider(() => ({ status: 'ok', findings: [{ reason: 'AI 补充风险', suggestion: '核对' }] }));
    const merged = await integrateReview(outcome, RAW, { mode: 'on', provider, kb: makeKb() });
    expect(merged.result).toBe(outcome.result);
    expect(merged.result.findings).toHaveLength(LOCAL.length);
    expect(merged.findings).toHaveLength(LOCAL.length + 1);
    expect(merged.events).toHaveLength(1);
    expect(merged.events[0].stage).toBe('review');
    expect(merged.events[0].reviewId).toBe('rev-1');
    expect(merged.coverage).toEqual({ logic: 1, rule: 2, semantic: 0, ai: 1 });
  });
});

describe('结果页数据接缝：来源标识、统计与排序', () => {
  const kb = makeKb({ probation: ['lct:十九'], wages: ['lct:十九'] });

  it('AI 折叠进本地结论时，两套依据并列但来源层与规则号不被改写', () => {
    const draft: AiFindingDraft = {
      clientKey: 'ai-1',
      title: '试用期约定超过法定上限',
      ...span('试用期为九个月'),
      reason: '试用期约定超过法定上限',
      suggestion: '改为不超过六个月',
      riskCategory: 'legal_suspect',
      claimedBasisRefs: ['《劳动合同法》第19条'],
    };
    const { findings, report } = mergeAiFindings(LOCAL, [draft], RAW, NO_CALL_PROVIDER, { mode: 'on', kb });
    expect(report.aiFoldedIntoLocal).toBe(1);
    expect(report.aiAccepted).toBe(0);
    const carrier = findings.find((f) => f.id === 'L1')!;
    expect(carrier.source).toBe('rule');
    expect(carrier.ruleId).toBe('R-EMP-008');
    expect(carrier.basisRefs).toContain('《劳动合同法》第19条');
    expect(carrier.basisRefs).toContain('中华人民共和国劳动合同法第十九条');
  });

  it('需人工复核的 AI 结论单独计数，界面才能区分模型的确信程度', () => {
    const { report } = mergeAiFindings(
      LOCAL,
      [
        { decision: 'needs_review', reason: '付款节奏可能不利', suggestion: '核对' },
        { decision: 'needs_review', reason: '送达地址缺失', suggestion: '补充' },
        { decision: 'hit', reason: '违约金比例过高', suggestion: '下调', ...span('按日支付合同总价 0.5% 的违约金') },
      ],
      RAW,
      NO_CALL_PROVIDER,
      { mode: 'on', kb },
    );
    expect(report.aiAccepted).toBe(3);
    expect(report.aiNeedsReview).toBe(2);
  });

  it('AI 结论自带标题，页面不会退化成「AI:ai-2」这种读者看不懂的编号', () => {
    const { findings } = mergeAiFindings(LOCAL, [{ clientKey: 'ai-7', title: '质保期短于行业标准', reason: '质保期仅 3 个月', suggestion: '延长质保期' }], RAW, NO_CALL_PROVIDER, { mode: 'on', kb });
    const added = findings.find((f) => f.source === 'ai')!;
    expect(added.title).toBe('质保期短于行业标准');
    expect(added.ruleId).toBe('AI:ai-7');
  });

  it('本地结论补齐来源层，页面只处理一种列表类型', () => {
    const list = asIntegrated(LOCAL);
    expect(list.every((f) => f.source !== undefined)).toBe(true);
    expect(asIntegrated([{ ...LOCAL[0], source: 'semantic' }])[0].source).toBe('semantic');
  });

  it('排序先按结论再按风险等级，同级同层本地优先于 AI', () => {
    const aiHigh: IntegratedFinding = { id: 'A1', ruleId: 'AI:ai-1', decision: 'hit', severity: 'high', reason: 'r', suggestion: 's', source: 'ai' };
    const aiLow: IntegratedFinding = { id: 'A2', ruleId: 'AI:ai-2', decision: 'needs_review', severity: 'low', reason: 'r', suggestion: 's', source: 'ai' };
    const localMedium: IntegratedFinding = { id: 'L9', ruleId: 'R-9', decision: 'hit', severity: 'medium', reason: 'r', suggestion: 's', source: 'rule' };
    const pass: IntegratedFinding = { id: 'P1', ruleId: 'R-8', decision: 'pass', reason: 'r', suggestion: 's', source: 'rule' };
    expect([pass, aiLow, localMedium, aiHigh].sort(compareFindings).map((f) => f.id)).toEqual(['A1', 'L9', 'A2', 'P1']);
  });

  it('模型名随响应进入 aiLabel 与审计事件，记录的是实际调用的模型', async () => {
    const outcome = outcomeStub();
    const provider = stubProvider(() => ({ status: 'ok', findings: [{ reason: 'AI 补充', suggestion: '核对' }], model: 'third-party-model-x' }));
    const merged = await integrateReview(outcome, RAW, { mode: 'on', provider, kb });
    expect(merged.aiLabel).toContain('third-party-model-x');
    expect(merged.events[0].meta?.aiLabel).toContain('third-party-model-x');
    expect(merged.aiSummary).toBeUndefined();
  });

  it('模型概括只在有内容时透出，界面据此标注为模型生成而非结论', async () => {
    const outcome = outcomeStub();
    const provider = stubProvider(() => ({ status: 'ok', findings: [{ reason: 'AI 补充', suggestion: '核对' }], summary: '整体风险可控，重点关注付款节奏' }));
    const merged = await integrateReview(outcome, RAW, { mode: 'on', provider, kb });
    expect(merged.aiSummary).toBe('整体风险可控，重点关注付款节奏');
    expect(merged.findings).toHaveLength(LOCAL.length + 1);
  });
});

describe('AI 合并结果写入审计历史（结果页保存口径）', () => {
  type Merged = Awaited<ReturnType<typeof integrateReview>>;

  /** 与 ResultPage 的两个映射保持一致：页面改了口径，这里必须一起红。 */
  function toSavedResult(integrated: Merged) {
    return { ...integrated.result, findings: integrated.findings, coverage: integrated.coverage };
  }
  function toAiAggregate(integrated: Merged): AiAggregate {
    return {
      aiStatus: integrated.aiStatus,
      merge: integrated.merge,
      capability: integrated.capability,
      ...(integrated.aiLabel ? { aiLabel: integrated.aiLabel } : {}),
      ...(integrated.aiSummary ? { aiSummary: integrated.aiSummary } : {}),
    };
  }

  it('保存的是合并后的列表：AI 补充项、统计与能力声明一起进历史', async () => {
    const outcome = outcomeStub();
    const provider = stubProvider(() => ({
      status: 'ok',
      model: 'stub-7b',
      summary: '整体风险偏高',
      findings: [
        { clientKey: 'ai-1', reason: '单方变更权过大', suggestion: '改为协商一致', ...span('乙方逾期交付的，按日支付合同总价 0.5% 的违约金') },
        { reason: '缺少正文', suggestion: '' },
      ],
    }));
    const integrated = await integrateReview(outcome, RAW, { mode: 'on', provider, kb: makeKb() });
    const store = memoryStorage();
    saveReviewRecord(toSavedResult(integrated), outcome.rulePack, [...outcome.events, ...integrated.events], store, toAiAggregate(integrated));

    const record = listReviewRecords(store)[0];
    expect(record.result.findings).toHaveLength(LOCAL.length + 1);
    const added = record.result.findings.filter((f) => f.source === 'ai');
    expect(added.map((f) => f.ruleId)).toEqual(['AI:ai-1']);
    expect(record.result.coverage).toEqual({ logic: 1, rule: 2, semantic: 0, ai: 1 });
    expect(record.result.ai?.aiStatus).toBe('ok');
    expect(record.result.ai?.aiLabel).toContain('stub-7b');
    expect(record.result.ai?.merge).toMatchObject({ localFindings: LOCAL.length, aiAccepted: 1, aiRejected: [{ reason: '缺少复核建议 suggestion' }] });
    expect(record.result.ai?.capability[0].text).toContain('丢弃 1 条');
    // 历史时间轴里要能看到 AI 层那条事件，否则审计回放只剩本地三层
    expect(record.events.some((e) => String(e.summary).includes('AI 增强层'))).toBe(true);
  });

  it('导出与完整性校验覆盖 AI 字段：改动合并统计后校验必须失败', async () => {
    const outcome = outcomeStub();
    const provider = stubProvider(() => ({ status: 'ok', findings: [{ reason: 'AI 补充风险', suggestion: '核对' }] }));
    const integrated = await integrateReview(outcome, RAW, { mode: 'on', provider, kb: makeKb() });
    const store = memoryStorage();
    saveReviewRecord(toSavedResult(integrated), outcome.rulePack, integrated.events, store, toAiAggregate(integrated));
    const record = listReviewRecords(store)[0];

    const text = await exportReviewRecord(record.recordId, store);
    await expect(verifyExportJson(text)).resolves.toMatchObject({ ok: true });

    const payload = JSON.parse(text) as { record: { result: { ai: { merge: { aiAccepted: number } } } } };
    expect(payload.record.result.ai.merge.aiAccepted).toBe(1);
    payload.record.result.ai.merge.aiAccepted = 99;
    await expect(verifyExportJson(JSON.stringify(payload))).resolves.toMatchObject({ ok: false });
  });
});
