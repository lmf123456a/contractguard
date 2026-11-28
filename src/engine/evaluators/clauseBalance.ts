import type { Clause, Rule } from '../../types/contract';
import type { DraftFinding } from './payment';
import { buildSections, locateSections, type Section } from '../sections';

/**
 * 责任均衡性：不判断「有没有违约条款」，而是把同一批条款里双方的
 * 违约金比率、责任上限、弃权安排逐项对照，量化不对等倍数。
 * 结论只描述「比率不对等」这一可核对的事实，是否显失公平由人工认定。
 */

interface SideRate {
  party: 'A' | 'B';
  rate: number;
  sentence: string;
  start: number;
  end: number;
  quote: string;
  capped: boolean;
}

const RATE_RE = /([0-9]+(?:\.[0-9]+)?)\s*[%％]/;
const CAP_RE = /(?:最高|上限|不超过|至多|累计不超过)[^。；;\r\n]{0,12}([0-9]+(?:\.[0-9]+)?)\s*[%％]/;

function sentences(section: Section): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let cursor = 0;
  for (const line of section.text.split(/(?<=[。；;\r\n])/)) {
    const text = line.trim();
    if (text) out.push({ text, start: section.start + cursor });
    cursor += line.length;
  }
  return out;
}

/**
 * 责任主体按「比率之前最近的称呼」判定：
 * 「甲方逾期付款的，每日按逾期金额的 0.01% 向乙方支付违约金」讲的是甲方的责任，
 * 但句中也出现乙方；只看先后顺序会把两侧责任算到同一个人头上。
 */
function partyBefore(sentence: string, before: number): 'A' | 'B' | null {
  const last = (re: RegExp) => {
    let idx = -1;
    for (const m of sentence.matchAll(re)) if ((m.index ?? 0) < before) idx = m.index ?? 0;
    return idx;
  };
  const a = last(/甲方|需方|买方|采购人|发包方|用人单位|公司/g);
  const b = last(/乙方|供方|卖方|供应商|承包人|劳动者|员工/g);
  if (a < 0 && b < 0) return null;
  if (b < 0) return 'A';
  if (a < 0) return 'B';
  return b > a ? 'B' : 'A';
}

function collectRates(sections: Section[]): SideRate[] {
  const rates: SideRate[] = [];
  for (const section of sections) {
    for (const sentence of sentences(section)) {
      const hit = RATE_RE.exec(sentence.text);
      if (!hit) continue;
      const party = partyBefore(sentence.text, hit.index);
      if (!party) continue;
      if (/保证金|质保金|税率|比例支付|预付|付款比例|占[^。；;\r\n]{0,6}总价/.test(sentence.text) && !/违约|赔偿|罚金/.test(sentence.text)) continue;
      const offset = (hit.index ?? 0) + hit[0].indexOf(hit[1]);
      const cap = CAP_RE.exec(sentence.text);
      rates.push({
        party,
        rate: Number(hit[1]),
        sentence: sentence.text,
        start: sentence.start + offset,
        end: sentence.start + offset + hit[0].length,
        quote: hit[0],
        capped: cap !== null,
      });
    }
  }
  return rates;
}

export function evaluateClauseBalance(rule: Rule, clauses: Clause[], rawText: string): DraftFinding[] {
  const sections = buildSections(clauses, rawText);
  const breachSections = locateSections(sections, /违约|责任|赔偿|解除/, /违约|违约金|赔偿责任|逾期/);
  const target = breachSections.length > 0 ? breachSections.map((s) => s.section) : sections;
  const rates = collectRates(target);
  const drafts: DraftFinding[] = [];
  const base = (section: Section, quote: string, start: number, end: number) => ({
    ruleId: rule.id,
    clauseId: section.id,
    quote,
    start,
    end,
    source: 'rule' as const,
    severity: rule.severity,
  });

  const aRates = rates.filter((r) => r.party === 'A');
  const bRates = rates.filter((r) => r.party === 'B');

  if (aRates.length > 0 && bRates.length > 0) {
    const worstA = aRates.reduce((m, r) => (r.rate > m.rate ? r : m));
    const worstB = bRates.reduce((m, r) => (r.rate > m.rate ? r : m));
    const ratio = rule.thresholdRatio ?? 3;
    const high = Math.max(worstA.rate, worstB.rate);
    const low = Math.min(worstA.rate, worstB.rate);
    const heavier = worstA.rate >= worstB.rate ? worstA : worstB;
    const host = target.find((s) => heavier.start >= s.start && heavier.start < s.end) ?? target[0];
    if (low > 0 && high / low >= ratio) {
      drafts.push({
        ...base(host, heavier.quote, heavier.start, heavier.end),
        decision: 'hit',
        riskCategory: 'commercial_risk',
        reason:
          `双方违约责任比率不对等：${heavier.party === 'A' ? '甲方／需方' : '乙方／供方'}按 ${high}% 计，` +
          `另一方仅按 ${low}% 计，相差 ${(high / low).toFixed(1)} 倍（示例阈值 ${ratio} 倍）。`,
        suggestion: '建议把双方逾期违约金统一到同一比率与同一上限，或按对等原则分别设定并写明计算基数。',
      });
    }
    if (worstA.capped !== worstB.capped) {
      const uncapped = worstA.capped ? worstB : worstA;
      const host2 = target.find((s) => uncapped.start >= s.start && uncapped.start < s.end) ?? target[0];
      drafts.push({
        ...base(host2, uncapped.quote, uncapped.start, uncapped.end),
        decision: 'needs_review',
        riskCategory: 'commercial_risk',
        reason: `一方违约责任设有上限、另一方按 ${uncapped.rate}% 累计却未见上限，长期逾期时责任敞口不可预估。`,
        suggestion: '建议为双方设置相同的违约金上限，并约定超过上限后的解除权与损失赔偿衔接方式。',
      });
    }
  } else if (rates.length > 0 && target.length > 0) {
    const only = rates[0];
    drafts.push({
      ...base(target.find((s) => only.start >= s.start && only.start < s.end) ?? target[0], only.quote, only.start, only.end),
      decision: 'needs_review',
      riskCategory: 'commercial_risk',
      reason: `违约责任中只见到${only.party === 'A' ? '甲方／需方' : '乙方／供方'}一方的量化责任（${only.rate}%），另一方的逾期或违约后果没有对称约定。`,
      suggestion: '建议补充对等的一侧违约责任，或明确说明单方承担责任的商业理由与适用情形。',
    });
  }

  // 弃权与「视为放弃」类安排
  for (const section of target) {
    for (const sentence of sentences(section)) {
      const m = /视为(?:自动)?放弃([^。；;\r\n]{0,12})/.exec(sentence.text);
      if (!m) continue;
      const offset = m.index + m[0].indexOf(m[1]);
      drafts.push({
        ...base(section, m[1], sentence.start + offset, sentence.start + offset + m[1].length),
        decision: 'hit',
        riskCategory: 'commercial_risk',
        severity: 'medium',
        reason: `条款以「视为放弃${m[1]}」设定失权后果，一旦未在指定期限内行动即丧失该项权利，且通常只约束一方。`,
        suggestion: '建议把失权期限调整为可实际完成的时长，并保留合理的补救程序（书面催告后再行失效）。',
      });
    }
  }

  if (drafts.length === 0) {
    drafts.push({
      ruleId: rule.id,
      decision: 'needs_review',
      severity: 'low',
      source: 'rule',
      riskCategory: 'missing_info',
      reason: '未能从违约条款中提取到可比对的双方责任比率（可能只写了「依法承担赔偿责任」等定性表述），无法判断是否对等。',
      suggestion: '建议把双方违约责任写成可比较的形式（比率、计算基数、上限），便于核对；本项不代表责任对等。',
    });
  }
  return drafts;
}
