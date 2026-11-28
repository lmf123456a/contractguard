import type { ContractType, Finding, PartySide } from '../../src/types/contract';

/**
 * 回归用例的声明形状。
 *
 * 约定：预期风险清单是**从合同文本本身**推出的审查目标（一个人工审查者应指出的问题），
 * 不是把引擎当前输出抄回来当答案。每条都写清「什么样的结论算检出」，
 * 引擎改坏了会掉召回率；为了让数字好看而放宽匹配片段，属于本目录禁止的做法。
 */
export interface ExpectedRisk {
  /** 用例内唯一编号，报告里可直接引用。 */
  id: string;
  /** 人工可读的风险描述（写审查者关心的事，不写引擎实现细节）。 */
  label: string;
  /** 结论正文（reason + suggestion）必须同时包含这些片段。 */
  allOf?: string[];
  /** 结论正文至少包含其中一个片段。 */
  anyOf?: string[];
  /** 限定来自哪些规则；缺省表示任何规则给出均可。 */
  ruleIds?: string[];
  /** 期望的结论强度；缺省允许 hit 与 needs_review。 */
  decisions?: Array<Finding['decision']>;
  /** 是否要求该结论可定位回原文（默认要求）。 */
  needLocation?: boolean;
}

/** 明确「不该报」的写法：命中即计为误报，用来压住为了召回率而滥发的规则。 */
export interface ForbiddenFinding {
  id: string;
  label: string;
  /** 结论正文包含其中任一片段即视为误报。 */
  anyOf: string[];
  ruleIds?: string[];
  /** 仅在这些结论强度下才算误报；缺省只统计 hit。 */
  decisions?: Array<Finding['decision']>;
}

export interface RegressionCase {
  id: string;
  title: string;
  /** 用哪一套规则包跑（与 contractType 一致，写成字段方便报告读取）。 */
  pack: 'procurement' | 'employment';
  contractType: ContractType;
  partySide: PartySide;
  text: string;
  expected: ExpectedRisk[];
  forbidden?: ForbiddenFinding[];
}

export interface CaseReport {
  caseId: string;
  title: string;
  findings: Finding[];
  /** 检出的预期风险编号。 */
  detected: string[];
  /** 漏报的预期风险编号。 */
  missed: string[];
  /** 命中了禁用写法的结论（确认误报）。 */
  falsePositives: Array<{ riskId: string; ruleId: string; decision: string; reason: string }>;
  /** 未与任何预期风险对应的 hit，需要人工判定是新增有效风险还是过报。 */
  unmatchedHits: Array<{ ruleId: string; reason: string }>;
  /** 预期风险检出项中，偏移可原样回查的数量。 */
  locatedDetected: number;
}

function textOf(f: Finding): string {
  return `${f.reason} ${f.suggestion}`;
}

function matchesRisk(f: Finding, risk: ExpectedRisk): boolean {
  if (risk.ruleIds && !risk.ruleIds.includes(f.ruleId)) return false;
  if (risk.decisions && !risk.decisions.includes(f.decision)) return false;
  if (!risk.allOf && !risk.anyOf) return false;
  const text = textOf(f);
  if (risk.allOf && !risk.allOf.every((frag) => text.includes(frag))) return false;
  if (risk.anyOf && !risk.anyOf.some((frag) => text.includes(frag))) return false;
  return true;
}

/** 结论的偏移是否真能从原始文本切回同样的引用（前端高亮的硬条件）。 */
export function isLocatable(f: Finding, rawText: string): boolean {
  if (f.start === undefined || f.end === undefined || f.quote === undefined) return false;
  return rawText.slice(f.start, f.end) === f.quote;
}

export function evaluateCase(rc: RegressionCase, findings: Finding[]): CaseReport {
  const rawText = rc.text;
  const matchedFindings = new Set<Finding>();
  const detected: string[] = [];
  const missed: string[] = [];
  let locatedDetected = 0;
  for (const risk of rc.expected) {
    const hits = findings.filter((f) => matchesRisk(f, risk));
    if (hits.length === 0) {
      missed.push(risk.id);
      continue;
    }
    detected.push(risk.id);
    for (const f of hits) matchedFindings.add(f);
    const needLocation = risk.needLocation !== false;
    if (!needLocation || hits.some((f) => isLocatable(f, rawText))) locatedDetected += 1;
  }

  const falsePositives: CaseReport['falsePositives'] = [];
  for (const guard of rc.forbidden ?? []) {
    const decisions = guard.decisions ?? ['hit'];
    for (const f of findings) {
      if (!decisions.includes(f.decision)) continue;
      if (guard.ruleIds && !guard.ruleIds.includes(f.ruleId)) continue;
      if (!guard.anyOf.some((frag) => textOf(f).includes(frag))) continue;
      falsePositives.push({ riskId: guard.id, ruleId: f.ruleId, decision: f.decision, reason: f.reason });
    }
  }

  const unmatchedHits = findings
    .filter((f) => f.decision === 'hit' && !matchedFindings.has(f))
    .map((f) => ({ ruleId: f.ruleId, reason: f.reason }));

  return { caseId: rc.id, title: rc.title, findings, detected, missed, falsePositives, unmatchedHits, locatedDetected };
}

export interface Metrics {
  risks: number;
  detected: number;
  missed: number;
  hits: number;
  /** 命中且对应预期风险的结论数。 */
  usefulHits: number;
  /** 未对照的命中（可能是新增有效风险，也可能是过报），计入精确率分母。 */
  unmatchedHits: number;
  /** 明确撞上禁用写法的结论数。 */
  forbiddenHits: number;
  located: number;
  recall: number;
  precision: number;
  locationRate: number;
}

/**
 * 汇总口径（内部优化目标：召回率 ≥ 90%、精确率 ≥ 85%，不是对外宣称的成果）：
 * 召回率 = 检出风险 / 预期风险；
 * 精确率 = 预期内命中的结论数 / 全部命中数（把无法对照的命中也计入分母，宁可低估自己）；
 * 定位准确率 = 可原样回查的检出风险 / 检出风险。
 */
export function summarize(reports: CaseReport[], cases: RegressionCase[]): Metrics {
  const risks = cases.reduce((n, c) => n + c.expected.length, 0);
  const detected = reports.reduce((n, r) => n + r.detected.length, 0);
  const hits = reports.reduce((n, r) => n + r.findings.filter((f) => f.decision === 'hit').length, 0);
  const unmatchedHits = reports.reduce((n, r) => n + r.unmatchedHits.length, 0);
  const forbiddenHits = reports.reduce((n, r) => n + r.falsePositives.length, 0);
  const located = reports.reduce((n, r) => n + r.locatedDetected, 0);
  const usefulHits = hits - unmatchedHits;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    risks,
    detected,
    missed: risks - detected,
    hits,
    usefulHits,
    unmatchedHits,
    forbiddenHits,
    located,
    recall: risks === 0 ? 1 : round(detected / risks),
    precision: hits === 0 ? 1 : round(usefulHits / hits),
    locationRate: detected === 0 ? 1 : round(located / detected),
  };
}
