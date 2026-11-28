import { describe, expect, it } from 'vitest';
import { reviewContract } from '../../src/engine/reviewer';
import { loadDefaultRulePack, loadEmploymentRulePack } from '../../src/data/rules/rules';
import type { ContractType, Decision, Finding, RulePack } from '../../src/types/contract';

/**
 * C-P0-01 反例驱动的误判审计集：预期结果直接取自 V0.4 任务书第 2 节那张表，
 * 每行给出唯一保守预期。已确认不达预期的行带 `bug` 编号，注册成「缺陷锁定」用例而不是留在红区，
 * 这样门禁可过、缺陷有可复现证据、修复时会转红提醒摘除标记。风险汇总见
 * `docs/c-v04-audit-risk-list.md`。
 */
interface Row {
  readonly ruleId: string;
  readonly case: string;
  readonly text: string;
  readonly expect: Decision;
  readonly pack?: 'employment' | 'procurement';
  /** 显式指定输入场景，用来构造「规则包与场景不一致」的跨场景直调。 */
  readonly scenario?: ContractType;
  /** 标注该用例当前暴露的缺陷编号，对应用例行注册成「缺陷锁定」用例，修复后需摘掉标记。 */
  readonly bug?: string;
  /** 该写法会在多个条款里各产生一条结论（P0 之后不再只取第一条），预期值表示「其中一条必须是它」。 */
  readonly multiClause?: boolean;
}

const PROBATION = (body: string) => `虚构劳动合同\n\n第一条 试用期\n${body}`;
const PENALTY = (body: string) => `虚构劳动合同\n\n第一条 违约责任\n${body}`;

const rows: readonly Row[] = [
  // ── 试用期 ──────────────────────────────────────────────────────────────
  { ruleId: 'R-EMP-006', case: '明确 3 个月（上限 6）', text: PROBATION('试用期 3 个月，自入职之日起算。'), expect: 'pass' },
  { ruleId: 'R-EMP-006', case: '明确 7 个月（上限 6）', text: PROBATION('试用期 7 个月。'), expect: 'hit' },
  { ruleId: 'R-EMP-006', case: '中文数字六个月', text: PROBATION('试用期六个月。'), expect: 'pass' },
  { ruleId: 'R-EMP-006', case: '起止日期里的月份数字不是时长', text: PROBATION('试用期自 2026 年 3 月 1 日起至 2026 年 8 月 31 日止。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '含糊「约 3 个月」', text: PROBATION('试用期约 3 个月。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '「另行商定」', text: PROBATION('试用期时长由双方另行商定。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '同一条款两种时长', text: PROBATION('试用期 6 个月，表现优异可缩短为 2 个月。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '延长表述', text: PROBATION('试用期 3 个月，经双方同意可延长 3 个月。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '上限式「不超过 6 个月」', text: PROBATION('试用期不超过 6 个月。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '天数写法不换算', text: PROBATION('试用期 90 天。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '工作日写法不换算', text: PROBATION('试用期 20 个工作日。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '指向制度文件', text: PROBATION('试用期含在合同期限内，具体时长按公司制度执行。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '只有标题一行', text: PROBATION('双方另订补充协议。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-006', case: '合同期限条款内嵌试用期', text: `虚构劳动合同\n\n第一条 合同期限\n本合同为固定期限合同，自 2026 年 3 月 1 日起至 2029 年 2 月 28 日止，试用期 3 个月。`, expect: 'pass' },
  {
    ruleId: 'R-EMP-006',
    case: '前言否定句不构成证据',
    text: `虚构劳动合同\n（本合同刻意缺少试用期与社会保险约定，仅用于验证人工复核提示。）\n\n第一条 劳动报酬\n月基本工资 8000 元，每月 15 日发放。`,
    expect: 'needs_review',
  },

  // ── 违约金 ──────────────────────────────────────────────────────────────
  { ruleId: 'R-EMP-007', case: '用人单位赔给劳动者', text: PENALTY('甲方违约的，应向乙方支付违约金 5000 元。'), expect: 'pass' },
  { ruleId: 'R-EMP-007', case: '劳动者向公司支付高额违约金', text: PENALTY('乙方提前离职的，应向甲方支付违约金 500000 元。'), expect: 'hit' },
  { ruleId: 'R-EMP-007', case: '竞业限制语境', text: PENALTY('乙方违反竞业限制约定的，应支付违约金 50000 元。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-007', case: '培训服务期语境', text: PENALTY('乙方未完成培训服务期即离职的，应支付违约金 8000 元。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-007', case: '服务期被提及但条件不清', text: PENALTY('乙方违反服务期约定的应支付违约金，具体数额由双方另行约定。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-007', case: '未指明承担主体', text: PENALTY('违约方应向守约方支付违约金 10000 元。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-007', case: '对劳动者违约但无数额', text: PENALTY('乙方违约的，应承担违约责任。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-007', case: '损失赔偿无具体数额', text: PENALTY('乙方违约的，应赔偿甲方因此遭受的全部损失。'), expect: 'needs_review' },
  { ruleId: 'R-EMP-007', case: '中文数字数额不被读成金额', text: PENALTY('乙方违约的，应支付违约金贰万元。'), expect: 'needs_review' },
  {
    ruleId: 'R-EMP-007',
    case: '服务期写在另一条款',
    text: `虚构劳动合同\n\n第一条 违约责任\n乙方提前离职的，应向甲方支付违约金 20000 元。

第二条 培训服务期
甲方出资送乙方专项培训，双方约定服务期 3 年。`,
    expect: 'hit',
  },
  { ruleId: 'R-EMP-007', case: '没有违约责任条款', text: `虚构劳动合同\n\n第一条 休假\n乙方每年享有 10 天年假。`, expect: 'needs_review' },

  // ── 必备主题：不能只凭关键词通过 ────────────────────────────────────────
  { ruleId: 'R-EMP-005', case: '只有标题与泛化措辞', text: `虚构劳动合同\n\n第三条 社会保险\n双方按国家规定办理。`, expect: 'needs_review' },
  { ruleId: 'R-EMP-005', case: '只说「缴纳社保」无险种', text: `虚构劳动合同\n\n第三条 社会保险\n甲方为乙方缴纳社保。`, expect: 'needs_review' },
  { ruleId: 'R-EMP-005', case: '否定句提到五险', text: `虚构劳动合同\n\n第三条 社会保险\n本合同不涉及养老、医疗、失业、工伤、生育保险。`, expect: 'needs_review' },
  { ruleId: 'R-EMP-003', case: '工资另订', text: `虚构劳动合同\n\n第三条 劳动报酬\n工资标准由双方另行协商确定。`, expect: 'needs_review' },
  { ruleId: 'R-EMP-003', case: '写明数额与支付日', text: `虚构劳动合同\n\n第三条 劳动报酬\n月基本工资 8000 元，每月 15 日发放。`, expect: 'pass' },
  { ruleId: 'R-EMP-001', case: '岗位仅见标题', text: `虚构劳动合同\n\n第一条 岗位与工作内容\n具体岗位详见《岗位说明书》附件。`, expect: 'needs_review' },
  { ruleId: 'R-EMP-001', case: '写明职责与地点', text: `虚构劳动合同\n\n第一条 岗位与工作内容\n乙方担任装配工，工作地点为苏州工业园区星湖街 8 号。`, expect: 'pass' },
  { ruleId: 'R-EMP-002', case: '期限泛化', text: `虚构劳动合同\n\n第二条 合同期限\n本合同期限按法律规定执行。`, expect: 'needs_review' },
  { ruleId: 'R-EMP-002', case: '写明起止与类型', text: `虚构劳动合同\n\n第二条 合同期限\n固定期限，自 2026 年 3 月 1 日起至 2029 年 2 月 28 日止。`, expect: 'pass' },
  { ruleId: 'R-EMP-004', case: '工时仅见标题', text: `虚构劳动合同\n\n第四条 工作时间\n按公司安排执行。`, expect: 'needs_review' },

  // ── 结构与定位 ──────────────────────────────────────────────────────────
  { ruleId: 'R-EMP-006', case: '「1.1」式编号', text: `虚构劳动合同\n\n1.1 试用期\n试用期 3 个月。`, expect: 'pass' },
  { ruleId: 'R-EMP-006', case: '「第1条」式编号', text: `虚构劳动合同\n\n第1条 试用期\n试用期 7 个月。`, expect: 'hit' },
  { ruleId: 'R-EMP-006', case: '两段都写试用期', text: `虚构劳动合同\n\n第一条 试用期\n试用期 3 个月。\n\n第二条 补充\n试用期为 3 个月，最长不超过 6 个月。`, expect: 'pass', multiClause: true },
  {
    ruleId: 'R-EMP-006',
    case: '未编号排版',
    text: `我们约定试用期三个月，工资每月十五号发。`,
    expect: 'needs_review',
  },

  // ── 跨场景：劳动规则包不得在采购文本上出结论，反之亦然 ──────────────────
  {
    ruleId: 'R-EMP-003',
    case: '劳动规则包遇到采购合同文本',
    text: `虚构设备采购合同\n\n第一条 付款\n甲方于验收合格后 45 日内支付合同款 12 万元。`,
    expect: 'needs_review',
  },
  {
    ruleId: 'R-PAY-001',
    pack: 'procurement',
    case: '采购规则包遇到劳动合同文本',
    text: `虚构劳动合同\n\n第三条 劳动报酬\n甲方于每月 15 日支付乙方工资 8000 元。`,
    expect: 'needs_review',
  },
  {
    ruleId: 'R-PAY-001',
    pack: 'procurement',
    scenario: 'employment',
    case: '采购规则包被直调进劳动场景',
    // 用真实账期写法，避免与 P0-1 的日期点修复互相掩盖：这里考的是场景守卫本身
    text: `虚构劳动合同\n\n第一条 报酬支付\n甲方于验收合格后 75 日内支付乙方报酬。`,
    expect: 'needs_review',
  },
];

function singleRulePack(row: Row): RulePack {
  const pack = row.pack === 'procurement' ? loadDefaultRulePack() : loadEmploymentRulePack();
  const rule = pack.rules.find((r) => r.id === row.ruleId);
  if (!rule) throw new Error(`规则包缺少 ${row.ruleId}`);
  return { ...pack, rules: [{ ...rule, enabled: true }] };
}

function findingsOfRow(row: Row): Finding[] {
  const { result } = reviewRow(row);
  const own = result.findings.filter((f) => f.ruleId === row.ruleId);
  // 场景守卫、空文本这类整体降级本来就不产出规则结论，只能拿占位结论来判定
  return own.length > 0 ? own : result.findings;
}

function reviewRow(row: Row): { result: ReturnType<typeof reviewContract>; finding: Finding } {
  const pack = singleRulePack(row);
  const result = reviewContract({
    rawText: row.text,
    contractType: row.scenario ?? pack.contractType,
    partySide: pack.partySide,
    rulePack: pack,
  });
  const findings = result.findings.filter((f) => f.ruleId === row.ruleId);
  return { result, finding: findings[0] ?? result.findings[0] };
}

const greenRows = rows.filter((r) => !r.bug);
const defectRows = rows.filter((r) => r.bug);

describe('C-P0-01 反例驱动的劳动合同误判审计', () => {
  it.each(greenRows)('$ruleId｜$case', (row) => {
    const findings = findingsOfRow(row);
    expect(findings.length, `${row.case} 未产出结论`).toBeGreaterThan(0);
    const decisions = findings.map((f) => f.decision);
    if (row.multiClause) {
      // 试用期分写在两个条款时，每一段都要单独有结论，含糊那段不能借前一段通过
      expect(decisions, row.case).toContain(row.expect);
      expect(new Set(decisions).size, row.case).toBeGreaterThan(1);
      return;
    }
    expect(decisions, `${row.case} → ${findings[0].reason}`).toEqual([row.expect]);
  });

  /**
   * 缺陷锁定：断言的是「当前实际行为与保守预期不符」，用来证明缺陷可复现，不是认可该行为。
   * 修好后这条立刻转红，逼着把 rows[].bug 标记一起摘掉，风险清单与测试集不会脱节。
   * 正确的期望值写在行数据的 expect 列，修复 PR 里直接引用。
   */
  for (const row of defectRows) {
    it(`缺陷锁定 ${row.bug}｜${row.ruleId}｜${row.case}（保守预期为 ${row.expect}）`, () => {
      const { finding } = reviewRow(row);
      expect(finding, `${row.case} 未产出结论`).toBeDefined();
      expect(finding.decision).not.toBe(row.expect);
    });
  }

  it('每条结论的引用要么是原文切片，要么完全不填位置', () => {
    for (const row of rows) {
      for (const finding of findingsOfRow(row)) {
        if (finding.start === undefined || finding.end === undefined) {
          expect(finding.quote, `${row.case} 无位置却带引用`).toBeUndefined();
          continue;
        }
        expect(row.text.slice(finding.start, finding.end), row.case).toBe(finding.quote);
        expect(finding.start, row.case).toBeLessThan(finding.end);
      }
    }
  });

  it('任何结论都不引用 A00 前言作为条款证据', () => {
    for (const row of rows) {
      for (const finding of findingsOfRow(row)) {
        expect(finding.clauseId, row.case).not.toBe('A00');
      }
    }
  });

  /**
   * 结论措辞可以提到法律，但同一分句必须带人工复核的限定，
   * 不能出现「依法」「违法」「无效」这类没有退路的断言。
   */
  it('措辞不越出引擎能力：法律类字眼必须落在复核限定里', () => {
    const LEGAL_WORD = /法律|法规|合法|违法|依法|无效|有效|合规/;
    const HEDGE = /仍需|需人工|请人工|待人工|勿|不评价|不代表|不构成|无法确认|不能|不得|是否/;
    for (const row of rows) {
      for (const finding of findingsOfRow(row)) {
        for (const seg of `${finding.reason}；${finding.suggestion}`.split(/[。；;\n]/)) {
          if (LEGAL_WORD.test(seg)) expect(seg, row.case).toMatch(HEDGE);
        }
      }
    }
  });

  it('试用期结论声明只是与配置阈值的单项比较，不代表法律合规判断', () => {
    for (const body of ['试用期 3 个月。', '试用期 7 个月。']) {
      const { finding } = reviewRow({ ruleId: 'R-EMP-006', case: body, text: PROBATION(body), expect: 'pass' });
      expect(finding.reason).toContain('内部规则上限');
      expect(`${finding.reason}${finding.suggestion}`).toMatch(/不代表法律合规判断/);
    }
  });

  it('合同期限未知时不暗示法定试用期已被满足', () => {
    const { finding } = reviewRow({ ruleId: 'R-EMP-006', case: '期限未知', text: PROBATION('试用期 6 个月。'), expect: 'pass' });
    expect(`${finding.reason}${finding.suggestion}`).not.toMatch(/法定|法律上限|不超过六个月即合法/);
    expect(finding.suggestion).toContain('合同期限');
  });

  it('服务期在另一条款时，命中理由只声明本句与本条款的检查范围', () => {
    const row = rows.find((r) => r.case === '服务期写在另一条款')!;
    const { finding } = reviewRow(row);
    expect(finding.decision).toBe('hit');
    expect(finding.reason).toMatch(/该句及其所在条款|本条款内/);
    expect(finding.reason).not.toMatch(/文中[^。]*未见于/);
    expect(finding.suggestion).toContain('其他条款');
  });
});

describe('C-P0-03 直调引擎的场景守卫（P0-3 已修复）', () => {
  const TEXT = `虚构劳动合同\n\n第一条 报酬支付\n甲方于验收合格后 75 日内支付乙方报酬。`;

  it('采购规则包直调进劳动场景时只给占位复核，不产出采购结论', () => {
    const result = reviewContract({
      rawText: TEXT,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadDefaultRulePack(),
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].ruleId).toBe('-');
    expect(result.findings[0].decision).toBe('needs_review');
    expect(result.findings[0].reason).toContain('不一致');
    expect(result.findings[0].reason).toContain('未执行任何规则');
    expect(result.findings[0].start).toBeUndefined();
    expect(result.findings[0].quote).toBeUndefined();
  });

  it('劳动规则包直调进采购场景时同样降级', () => {
    const result = reviewContract({
      rawText: `第一条 付款\n甲方于验收合格后 75 日内付款。`,
      contractType: 'manufacturing_procurement',
      partySide: 'buyer',
      rulePack: loadEmploymentRulePack(),
    });
    expect(result.findings.map((f) => f.ruleId)).toEqual(['-']);
    expect(result.findings[0].decision).toBe('needs_review');
  });

  it('合同类型一致但立场不一致时也降级', () => {
    const result = reviewContract({
      rawText: TEXT,
      contractType: 'employment',
      partySide: 'buyer',
      rulePack: loadEmploymentRulePack(),
    });
    expect(result.findings.map((f) => f.ruleId)).toEqual(['-']);
    expect(result.findings[0].reason).toContain('立场');
  });

  it('场景匹配时守卫不越权拦截，启用规则照常各自产出结论', () => {
    const pack = loadEmploymentRulePack();
    const result = reviewContract({
      rawText: TEXT,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    // 守卫只负责拦「包与场景不符」，不能顺带把匹配场景的规则也压掉
    expect(result.findings.map((f) => f.ruleId)).not.toContain('-');
    expect(new Set(result.findings.map((f) => f.ruleId)).size).toBeGreaterThanOrEqual(
      pack.rules.filter((r) => r.enabled).length - 3,
    );
  });

  it('守卫占位仍遵守引用不变量：无位置即无引用', () => {
    const result = reviewContract({
      rawText: TEXT,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: loadDefaultRulePack(),
    });
    const f = result.findings[0];
    expect(f.clauseId).toBeUndefined();
    expect(f.start).toBeUndefined();
    expect(f.end).toBeUndefined();
    expect(f.quote).toBeUndefined();
  });
});

describe('C-P0-03 直调引擎的零规则防护（P0-4 已修复）', () => {
  const TEXT = `虚构劳动合同\n\n第一条 试用期\n试用期 3 个月。`;

  it('规则包为空时给占位复核，而不是可被读成全通过的空 findings', () => {
    const pack = { ...loadEmploymentRulePack(), rules: [] };
    const result = reviewContract({
      rawText: TEXT,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].ruleId).toBe('-');
    expect(result.findings[0].decision).toBe('needs_review');
    expect(result.findings[0].reason).toContain('没有启用任何规则');
    expect(result.findings[0].start).toBeUndefined();
    expect(result.findings[0].quote).toBeUndefined();
  });

  it('全部规则停用时同样给占位复核', () => {
    const pack = loadEmploymentRulePack();
    pack.rules = pack.rules.map((r) => ({ ...r, enabled: false }));
    const result = reviewContract({
      rawText: TEXT,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    expect(result.findings.map((f) => f.ruleId)).toEqual(['-']);
    expect(result.findings[0].decision).toBe('needs_review');
  });

  it('部分停用仍遵守「停用规则不产生结论」，不额外堆占位', () => {
    const pack = loadEmploymentRulePack();
    pack.rules = pack.rules.map((r) => ({ ...r, enabled: r.id === 'R-EMP-006' }));
    const result = reviewContract({
      rawText: TEXT,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    expect(result.findings.map((f) => f.ruleId)).toEqual(['R-EMP-006']);
  });

  it('空文本优先提示文本问题，零规则不重复堆占位', () => {
    const pack = { ...loadEmploymentRulePack(), rules: [] };
    const result = reviewContract({
      rawText: '   ',
      contractType: 'employment',
      partySide: 'employee',
      rulePack: pack,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].reason).toContain('合同文本为空');
  });

  it('未登记的规则类型安全降级为人工复核', () => {
    const pack = loadEmploymentRulePack();
    const fake = { ...pack.rules[0], kind: 'renewal_months_max' as never };
    const result = reviewContract({
      rawText: `虚构劳动合同\n\n第一条 试用期\n试用期 3 个月。`,
      contractType: 'employment',
      partySide: 'employee',
      rulePack: { ...pack, rules: [fake] },
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].decision).toBe('needs_review');
    expect(result.findings[0].reason).toContain('没有对应的执行器');
    expect(result.findings[0].start).toBeUndefined();
  });
});
