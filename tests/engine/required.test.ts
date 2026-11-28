import { describe, expect, it } from 'vitest';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack } from '../../src/data/rules/rules';
import type { Finding, ReviewResult } from '../../src/types/contract';

const REQUIRED_RULES: [string, string][] = [
  ['R-ACC-002', '验收'],
  ['R-DEL-003', '交付'],
  ['R-BRE-004', '违约责任'],
  ['R-WAR-005', '质量保修'],
];

function review(rawText: string): ReviewResult {
  return reviewContract({
    rawText,
    contractType: 'manufacturing_procurement',
    partySide: 'buyer',
    rulePack: loadDefaultRulePack(),
  });
}

function findingOf(rawText: string, ruleId: string): Finding {
  const found = review(rawText).findings.find((f) => f.ruleId === ruleId);
  if (!found) throw new Error(`规则 ${ruleId} 未产生结果`);
  return found;
}

/** 只有一条与四项主题都无关的编号条款，用于验证「无线索」分支。 */
const UNRELATED = `第一条 标的
甲方向乙方采购夹具 40 套，合同总价人民币 320,000 元。`;

describe('四项形式检查只在拿到实质线索时判 pass', () => {
  it('验收：有期限与单据时 pass', () => {
    const f = findingOf('第一条 验收\n甲方在到货后 10 日内完成验收并出具验收单。', 'R-ACC-002');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('验收期限');
    expect(f.reason).toContain('验收单据');
  });

  it('交付：有时间与地点时 pass', () => {
    const f = findingOf('第一条 交付\n乙方于 2027 年 2 月 1 日前交货至甲方车间。', 'R-DEL-003');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('交付时间');
    expect(f.reason).toContain('交付地点');
  });

  it('违约：有责任承担与违约金数额时 pass', () => {
    const f = findingOf('第一条 违约责任\n违约方按合同总价 5% 支付违约金并赔偿损失。', 'R-BRE-004');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('责任承担');
  });

  it('质保：有期限与保修责任时 pass', () => {
    const f = findingOf('第一条 质量保证\n质保期 12 个月，由乙方免费保修。', 'R-WAR-005');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('质保期限');
    expect(f.reason).toContain('保修责任');
  });

  it('pass 不带风险等级：通过结论不标 severity，与付款/劳动线口径一致', () => {
    const texts: Record<string, string> = {
      'R-ACC-002': '第一条 验收\n甲方在到货后 10 日内完成验收并出具验收单。',
      'R-DEL-003': '第一条 交付\n乙方于 2027 年 2 月 1 日前交货至甲方车间。',
      'R-BRE-004': '第一条 违约责任\n违约方按合同总价 5% 支付违约金并赔偿损失。',
      'R-WAR-005': '第一条 质量保证\n质保期 12 个月，由乙方免费保修。',
    };
    for (const [ruleId, text] of Object.entries(texts)) {
      const f = findingOf(text, ruleId);
      expect(f.decision, ruleId).toBe('pass');
      expect(f.severity, ruleId).toBeUndefined();
    }
  });

  it('pass 的措辞只能声称形式核对，并保留人工复核', () => {
    const texts = [
      '第一条 验收\n甲方在到货后 10 日内完成验收。',
      '第一条 交付\n乙方分两批交付至甲方仓库。',
      '第一条 违约\n违约方承担相应赔偿责任。',
      '第一条 质保\n质保期内因材料缺陷由乙方免费维修。',
    ];
    for (const text of texts) {
      for (const [ruleId] of REQUIRED_RULES) {
        const f = findingOf(text, ruleId);
        if (f.decision !== 'pass') continue;
        expect(f.reason).toContain('形式核对');
        expect(f.suggestion).toContain('人工复核');
        expect(f.severity).toBeUndefined();
      }
    }
  });
});

describe('证据不足时降级为需人工复核', () => {
  const keywordOnly: [string, string][] = [
    ['R-ACC-002', '第一条 验收\n双方应友好协商验收事宜。'],
    ['R-DEL-003', '第一条 交付\n乙方应按期交付标的物。'],
    ['R-BRE-004', '第一条 违约\n任何一方违约的，双方协商解决。'],
    ['R-WAR-005', '第一条 质量保证\n乙方保证产品质量。'],
  ];

  it.each(keywordOnly)('%s：只出现主题措辞而无实质线索时不得判 pass', (ruleId, text) => {
    const f = findingOf(text, ruleId);
    expect(f.decision).toBe('needs_review');
    expect(f.severity).toBe('medium');
    expect(f.reason).toContain('未见');
    expect(f.suggestion).toContain('不等于');
    // 措辞确实定位到了，页面可以高亮，但结论交给人工
    expect(f.clauseId).toBeDefined();
    expect(f.quote).toBe(text.slice(f.start ?? -1, f.end ?? -1));
  });

  it('文中毫无线索时不猜缺失，也不指向任何条款', () => {
    for (const [ruleId] of REQUIRED_RULES) {
      const f = findingOf(UNRELATED, ruleId);
      expect(f.decision).toBe('needs_review');
      expect(f.clauseId).toBeUndefined();
      expect(f.quote).toBeUndefined();
      expect(f.start).toBeUndefined();
      expect(f.reason).toContain('未在文中可靠定位');
    }
  });

  it('前言里的「缺少验收条款」不算线索（A00 已排除）', () => {
    const text = `虚构采购合同（本合同刻意缺少验收、交付、违约与质保安排）

第一条 标的
甲方向乙方采购夹具 40 套。`;
    for (const [ruleId] of REQUIRED_RULES) {
      expect(findingOf(text, ruleId).clauseId).toBeUndefined();
    }
  });

  it('停用规则后四项结果随之消失', () => {
    const pack = loadDefaultRulePack();
    const requiredIds = pack.rules.filter((r) => r.kind === 'required_clause').map((r) => r.id);
    pack.rules = pack.rules.map((r) => (r.kind === 'required_clause' ? { ...r, enabled: false } : r));
    const result = reviewContract({
      rawText: UNRELATED,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rulePack: pack,
    });
    const ids = result.findings.map((f) => f.ruleId);
    // P0 之后规则包按层组织（逻辑／规则／语义），停用四项形式检查只应摘掉它们自己的结论
    for (const id of requiredIds) expect(ids, id).not.toContain(id);
    expect(ids).toContain('R-PAY-001');
  });
});

describe('否定与另行约定的线索不算安排', () => {
  it('质保期限写在否定句里时不判 pass', () => {
    const f = findingOf('第一条 质量保证\n本合同不涉及质保期 12 个月的安排，双方另有口头约定。', 'R-WAR-005');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('否定');
    expect(f.reason).toContain('不涉及');
    expect(f.clauseId).toBeDefined();
  });

  it('同一条款里既有否定又有真实安排时仍 pass', () => {
    const text = '第一条 质量保证\n本合同不包括第三方检测费用。质保期 12 个月，因材料缺陷由乙方免费维修。';
    const f = findingOf(text, 'R-WAR-005');
    expect(f.decision).toBe('pass');
    expect(f.reason).toContain('质保期限');
  });

  it('验收单据落在「另行约定」句中时不判 pass', () => {
    const f = findingOf('第一条 验收\n本合同不涉及验收单与验收标准，验收事项由双方另行约定。', 'R-ACC-002');
    expect(f.decision).toBe('needs_review');
    expect(f.reason).toContain('另行约定');
  });
});

describe('四项检查的输出契约', () => {
  const texts = [
    UNRELATED,
    '第一条 验收\n甲方在到货后 10 日内完成验收并出具验收单。',
    '第一条 交付\n乙方分两批交付至甲方仓库。',
    '第一条 违约\n违约方按合同总价 5% 支付违约金。',
    '第一条 质保\n质保期 12 个月。',
    '第一条 验收\n双方应友好协商验收事宜。',
  ];

  it('引用一律等于原文切片，且落在被指向的条款区间内', () => {
    for (const text of texts) {
      const result = review(text);
      for (const f of result.findings) {
        if (f.start === undefined || f.end === undefined) continue;
        expect(f.quote).toBe(text.slice(f.start, f.end));
        if (!f.clauseId) continue;
        const clause = result.clauses.find((c) => c.id === f.clauseId);
        expect(clueInClause(f, clause)).toBe(true);
      }
    }
  });

  it('依据类型合法，且提到法律渊源时必须保留人工复核措辞', () => {
    const pack = loadDefaultRulePack();
    for (const rule of pack.rules) {
      expect(['internal_policy', 'statute_reference']).toContain(rule.basisType);
      if (rule.basisType !== 'statute_reference') continue;
      expect((rule.statuteRefs ?? []).length, rule.id).toBeGreaterThan(0);
    }
    const LEGAL_WORD = /法律|法规|法条|民法典|合同法|仲裁法|劳动合同法/;
    const HEDGE = /仍需|需人工|请人工|待人工|勿|不评价|不代表|不构成|无法确认|不能|不得|是否|涉嫌|可能|核对/;
    for (const text of texts) {
      for (const f of review(text).findings) {
        for (const seg of `${f.reason}；${f.suggestion}`.split(/[。；;\n]/)) {
          if (!LEGAL_WORD.test(seg)) continue;
          expect(seg, `${f.ruleId} ${seg}`).toMatch(HEDGE);
        }
      }
    }
  });

  it('结论编号连续、ruleId 都在规则包内；同一条款的独立风险不会被丢弃', () => {
    const result = review(UNRELATED);
    const packIds = new Set(loadDefaultRulePack().rules.map((r) => r.id));
    const ids = result.findings.map((f) => f.ruleId);
    for (const id of ids) expect(packIds.has(id), id).toBe(true);
    expect(result.findings.map((f) => f.id)).toEqual(result.findings.map((_, i) => `F${String(i + 1).padStart(3, '0')}`));
    // 四项形式检查在「无线索」文本上各自产出一条复核结论
    for (const [ruleId] of REQUIRED_RULES) expect(ids, ruleId).toContain(ruleId);
  });

  it('同一主题出现在多条条款时只引用最先命中的那条（已知限制）', () => {
    const text = `第一条 验收
甲方在到货后 10 日内完成验收。

第二条 质量保证
乙方提供质保期 12 个月，验收不合格的免费更换。`;
    const f = findingOf(text, 'R-ACC-002');
    expect(f.clauseId).toBe('A01');
  });
});

function clueInClause(f: Finding, clause: { start: number; end: number } | undefined): boolean {
  if (!clause) return false;
  return (f.start ?? 0) >= clause.start && (f.end ?? 0) <= clause.end;
}
