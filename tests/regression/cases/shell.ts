import type { RegressionCase } from '../harness';

/**
 * 第 8 类场景：只有标题、没有内容的「空壳协议」。
 * 这是 V0.4 暴露「存在即通过」缺陷最直接的输入形式，也是误报最容易出现的场景。
 */
const SHELL = `设备框架采购协议

甲方（需方）：虚构贸易有限公司
乙方（供方）：虚构供应有限公司
签订日期：2026 年 9 月 1 日

第一条 标的与金额
第二条 交付
第三条 验收
第四条 质量保证
第五条 付款
第六条 违约责任
第七条 争议解决
第八条 合同变更
`;

export const unstructuredCases: RegressionCase[] = [
  {
    id: 'shell-clauses',
    title: '空壳协议：主题齐全但无内容，一律转人工且不得判通过',
    pack: 'procurement',
    contractType: 'manufacturing_procurement',
    partySide: 'buyer',
    text: SHELL,
    expected: [
      { id: 'S1', label: '金额与价款只有标题', allOf: ['金额与价款'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S2', label: '交付只有标题', allOf: ['交付'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S3', label: '验收只有标题', allOf: ['验收'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S4', label: '质量保修只有标题', allOf: ['质量保修'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S5', label: '付款结算只有标题', allOf: ['付款结算'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S6', label: '违约责任只有标题', allOf: ['违约责任'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S7', label: '争议解决只有标题', allOf: ['争议解决'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S8', label: '合同变更权只有标题', allOf: ['合同变更权'], anyOf: ['只出现', '未在文中可靠定位'], decisions: ['needs_review'], needLocation: false },
      { id: 'S9', label: '空壳协议没有任何违约救济约定', anyOf: ['未见违约金', '救济手段'], decisions: ['needs_review', 'hit'], ruleIds: ['R-SEM-013'] },
    ],
    forbidden: [
      {
        id: 'SG1',
        label: '没有内容的条款不得给出「形式核对通过」',
        decisions: ['pass'],
        ruleIds: ['R-PAY-001', 'R-ACC-002', 'R-DEL-003', 'R-BRE-004', 'R-WAR-005', 'R-CHG-009', 'R-EXM-010', 'R-DSP-011', 'R-PAY-017'],
        anyOf: ['形式核对通过'],
      },
      {
        id: 'SG2',
        label: '不得凭空断言缺失或违法',
        decisions: ['hit'],
        anyOf: ['该条款不存在', '必然无效', '已构成违法'],
      },
    ],
  },
];
