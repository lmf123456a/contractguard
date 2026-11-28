import { describe, expect, it } from 'vitest';
import {
  articlesForRisk,
  articlesForScenario,
  formatArticleCitation,
  getArticleById,
  legalArticles,
  legalLaws,
  legalRiskMapping,
  legalRiskTypes,
  searchLegal,
} from '../../src/legal/query';

const OFFICIAL_HOSTS = ['flk.npc.gov.cn', 'gov.cn', 'court.gov.cn', 'npc.gov.cn'];

describe('法律知识库数据核验', () => {
  it('收录 10 部法律法规与司法解释，元信息完整', () => {
    expect(Object.keys(legalLaws)).toHaveLength(10);
    for (const law of Object.values(legalLaws)) {
      expect(law.name).toBeTruthy();
      expect(law.issuer).toBeTruthy();
      expect(law.sxrq).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(law.status).toContain('现行有效');
      expect(law.src).toMatch(/^https:\/\//);
    }
  });

  it('每条条文：原文非空、来源为官方域名、含核验日期与效力状态', () => {
    expect(legalArticles.length).toBeGreaterThanOrEqual(90);
    for (const a of legalArticles) {
      expect(a.text.length, a.id).toBeGreaterThan(10);
      const url = new URL(a.sourceUrl);
      expect(OFFICIAL_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h)), a.id).toBe(true);
      expect(a.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(a.status).toContain('现行有效');
      expect(legalLaws[a.lawId], `law ${a.lawId}`).toBeDefined();
      expect(a.lawName).toBe(legalLaws[a.lawId].name);
    }
  });

  it('19 类风险全部有映射且引用条文均存在', () => {
    const procurement = legalRiskTypes.filter((rt) => legalRiskMapping[rt].scenario === 'manufacturing_procurement');
    const employment = legalRiskTypes.filter((rt) => legalRiskMapping[rt].scenario === 'employment');
    expect(procurement).toHaveLength(8);
    expect(employment).toHaveLength(11);
    for (const rt of legalRiskTypes) {
      const entry = legalRiskMapping[rt];
      expect(entry.articleIds.length, rt).toBeGreaterThan(0);
      for (const id of entry.articleIds) {
        expect(getArticleById(id), `${rt} -> ${id}`).toBeDefined();
      }
    }
  });

  it('关键实体规则抽查：试用期上限、违约金限制、60日付款、仲裁排除劳动争议', () => {
    const probation = getArticleById('lct:十九');
    expect(probation?.text).toContain('试用期不得超过六个月');
    const penalty = getArticleById('lct:二十五');
    expect(penalty?.text).toContain('除本法第二十二条和第二十三条规定的情形外');
    const pay60 = getArticleById('smep:九');
    expect(pay60?.text).toContain('不得超过60日');
    const arbExcl = getArticleById('arb:九十三');
    expect(arbExcl?.text).toContain('劳动争议仲裁');
    const nc = getArticleById('lct:二十四');
    expect(nc?.text).toContain('不得超过二年');
  });
});

describe('法律知识库查询模块', () => {
  it('按场景检索：劳动场景只出劳动类法源，采购场景只出采购类法源', () => {
    const emp = articlesForScenario('employment');
    const pro = articlesForScenario('manufacturing_procurement');
    expect(emp.length).toBeGreaterThan(20);
    expect(pro.length).toBeGreaterThan(20);
    expect(emp.some((a) => a.lawId === 'smep')).toBe(false);
    expect(pro.some((a) => a.lawId === 'lct')).toBe(false);
    expect(emp.some((a) => a.lawId === 'wir')).toBe(true);
  });

  it('按风险类型检索：竞业限制命中劳动合同法与解释二条文', () => {
    const ids = articlesForRisk('non_compete').map((a) => a.id);
    expect(ids).toContain('lct:二十三');
    expect(ids).toContain('lct:二十四');
    expect(ids).toContain('jd2:十三');
  });

  it('组合检索 AND：法律名 + 条文编号', () => {
    const hits = searchLegal({ lawName: '社会保险法', article: '第八十六条' });
    expect(hits).toHaveLength(1);
    expect(hits[0].text).toContain('滞纳金');
    expect(searchLegal({ scenario: 'employment', lawName: '工伤保险条例' }).length).toBeGreaterThan(0);
    expect(searchLegal({ scenario: 'manufacturing_procurement', lawName: '工伤保险条例' })).toHaveLength(0);
  });

  it('引用拼装只含条文事实，不添加推断性结论', () => {
    const a = getArticleById('mfd:五百七十七')!;
    const citation = formatArticleCitation(a);
    expect(citation).toContain('《中华人民共和国民法典》第五百七十七');
    expect(citation).toContain('现行有效');
    expect(citation).not.toMatch(/违法|风险等级/);
  });
});
