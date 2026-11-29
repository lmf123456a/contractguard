import type { RegressionCase } from '../harness';

/** 劳动法回归用例：清单同样按「审查者应指出什么」书写，不以引擎当前输出为准。 */

const RISKY = `劳动合同（虚构高风险样例）

甲方（用人单位）：虚构精密制造有限公司
乙方（劳动者）：赵某某（虚构）

第一条 岗位与工作地点
乙方担任设备调试工程师，工作地点为甲方各生产基地。甲方有权随时调整乙方岗位与工作地点，乙方不得拒绝。

第二条 合同期限与试用期
本合同为固定期限劳动合同，期限自 2026 年 4 月 1 日起至 2028 年 3 月 31 日止，试用期 9 个月。

第三条 劳动报酬
月工资为人民币 8,000 元，每月 10 日支付。试用期工资为 5,000 元。绩效工资的发放标准与调整由甲方单方确定并解释，甲方有权按公司制度统一调整乙方薪酬。

第四条 工时与休息休假
甲方实行不定时工作制，乙方应无条件配合甲方安排的加班，加班工资已包含在本条约定的月工资中，不再另行支付加班费。

第五条 社会保险
试用期内甲方暂不为乙方缴纳社会保险，转正后统一办理；乙方自愿放弃社保的，甲方按月发放社保补贴 600 元现金代替缴纳。

第六条 入职保证金与证件
乙方入职时应缴纳岗位保证金 2,000 元，并将居民身份证原件交由甲方人事部门留存。

第七条 违约责任
乙方未满一年提前离职的，应向甲方支付违约金 20,000 元。

第八条 解除与终止
乙方连续旷工 3 日视为自动离职，甲方无需支付任何补偿。乙方放弃解除劳动合同后主张经济补偿的权利。

第九条 劳动保护与工伤
乙方确认已知悉岗位职业危害。乙方在作业过程中发生工伤的，由乙方自行负责，与甲方无关。
`;

const BOUNDARY = `劳动合同（虚构边界写法样例）

甲方（用人单位）：虚构动力科技有限公司
乙方（劳动者）：钱某某（虚构）

第一条 合同期限与试用期
本合同为固定期限劳动合同，期限三年，试用期六个月，自用工之日起算，试用期延长需双方另行确认。

第二条 劳动报酬
转正后月工资为人民币 9,000 元。试用期工资为 7,200 元。

第三条 技术员岗位约定
技术员岗位试用期 90 天，期满考核合格后转正。

第四条 顾问岗位约定
研发顾问岗位为无固定期限劳动合同，试用期六个月。

第五条 社会保险
甲方自用工之日起 30 日内为乙方办理养老、医疗、失业、工伤、生育保险登记。
`;

const NONCOMPETE = `劳动合同（虚构竞业限制与工时样例）

甲方（用人单位）：虚构数据技术有限公司
乙方（劳动者）：孙某某（虚构）

第一条 合同期限与试用期
本合同为固定期限劳动合同，期限 3 年，试用期 2 个月，月工资 12,000 元，试用期工资 10,000 元。

第二条 竞业限制
乙方离职后 36 个月内不得到与甲方有竞争关系的其他企业任职，亦不得自营同类业务，限制范围为全国。

第三条 工时与加班
甲方安排乙方每月加班不超过 60 小时，生产旺季每日加班可达 4 小时，乙方应配合。
法定节假日加班不另行支付加班费，已计入年薪。

第四条 休息休假
乙方每周工作 6 天，休息日加班按 150% 支付加班费。

第五条 社会保险
甲方自用工之日起 30 日内为乙方办理养老、医疗、失业、工伤、生育保险登记，个人承担部分代扣代缴。
`;

const CLEAN = `劳动合同（虚构合规基准样例）

甲方（用人单位）：虚构智造股份有限公司
乙方（劳动者）：李某某（虚构）

第一条 岗位与工作内容
乙方担任装配工，工作地点为苏州市工业园区星湖街 8 号装配车间。调整岗位须经双方书面协商一致。

第二条 合同期限与试用期
本合同为固定期限劳动合同，期限自 2026 年 7 月 1 日起至 2029 年 6 月 30 日止，试用期 2 个月。

第三条 劳动报酬
月基本工资 6,500 元，绩效基数 1,500 元按双方确认的考核办法发放；试用期月工资 6,500 元，与转正后一致。工资调整须双方书面协商一致。

第四条 工时与休息休假
执行标准工时制，每日 8 小时、每周 40 小时，每周休息 2 天。加班需与乙方协商一致，每月累计不超过 36 小时；休息日加班按 200% 支付加班费，法定节假日加班按 300% 支付。

第五条 社会保险与住房公积金
甲方自用工之日起 30 日内为乙方办理养老、医疗、失业、工伤、生育五项社会保险及住房公积金登记，个人承担部分由甲方代扣代缴。

第六条 劳动保护
甲方提供符合标准的劳动防护用品，进行上岗前安全生产培训，如实告知岗位职业危害，并依法为乙方缴纳工伤保险。

第七条 押金与证件
甲方不向乙方收取押金、保证金等财物，不扣押乙方居民身份证等证件原件。

第八条 解除与终止
乙方提前 30 日书面通知即可解除劳动合同；甲方依法解除的，按第四十六条、第四十七条标准支付经济补偿。

第九条 违约责任
甲方逾期支付工资的，每日按应付金额 0.05% 支付违约金；乙方违反专项培训服务期约定的，按已履行期限递减支付违约金，双方上限均为一个月工资。
`;

export const employmentCases: RegressionCase[] = [
  {
    id: 'employment-risk',
    title: '劳动甲：试用期超限、社保与押金、单方调薪、解除权与工伤免责',
    pack: 'employment',
    contractType: 'employment',
    partySide: 'employee',
    text: RISKY,
    expected: [
      { id: 'T1', label: '岗位与工作地点由单位随时调整', allOf: ['岗位与地点单方调整'], decisions: ['hit'], ruleIds: ['R-EMP-001'] },
      { id: 'T2', label: '试用期 9 个月超过合同期限档位上限', allOf: ['试用期 9 个月超过', '上限 2 个月'], decisions: ['hit'], ruleIds: ['R-EMP-006', 'R-EMP-008'] },
      { id: 'T3', label: '试用期工资低于约定工资的 80%', allOf: ['试用期工资 5,000 元低于约定工资 8,000 元的 80%'], decisions: ['hit'], ruleIds: ['R-EMP-009'] },
      { id: 'T4', label: '绩效工资由单位单方确定与解释', allOf: ['劳动报酬由单方调整'], decisions: ['hit'], ruleIds: ['R-EMP-003'] },
      { id: 'T5', label: '工资构成留待公司制度', allOf: ['工资构成留待公司制度确定'], decisions: ['hit'], ruleIds: ['R-EMP-003'] },
      { id: 'T6', label: '特殊工时未见审批', allOf: ['特殊工时未经审批'], decisions: ['needs_review'], ruleIds: ['R-EMP-004'] },
      { id: 'T7', label: '无条件加班且加班费已包含', allOf: ['无条件加班或放弃加班报酬'], decisions: ['hit'], ruleIds: ['R-EMP-004'] },
      { id: 'T8', label: '试用期不缴社保并以补贴代替', allOf: ['放弃或以补贴代替社会保险'], decisions: ['hit'], ruleIds: ['R-EMP-005'] },
      { id: 'T9', label: '参保推迟到转正之后', allOf: ['参保时间晚于用工之日'], decisions: ['hit'], ruleIds: ['R-EMP-005'] },
      { id: 'T10', label: '收取保证金、留存证件原件', allOf: ['收取财物或扣押证件'], decisions: ['hit'], ruleIds: ['R-EMP-013'] },
      { id: 'T11', label: '由劳动者承担违约金', anyOf: ['违约金'], decisions: ['hit', 'needs_review'], ruleIds: ['R-EMP-007'] },
      { id: 'T12', label: '以「自动离职」规避解除程序', allOf: ['自动离职'], decisions: ['needs_review', 'hit'], ruleIds: ['R-EMP-012'] },
      { id: 'T13', label: '劳动者放弃经济补偿', anyOf: ['排除经济补偿或限制辞职权', '经济补偿'], decisions: ['hit', 'needs_review'], ruleIds: ['R-EMP-012'] },
      { id: 'T14', label: '工伤责任推给劳动者', allOf: ['免除安全生产与职业危害防护责任'], decisions: ['hit'], ruleIds: ['R-EMP-014'] },
      { id: 'T15', label: '加班时长未见可核对的上限数字', anyOf: ['加班', '工时'], decisions: ['needs_review'], ruleIds: ['R-EMP-011'], needLocation: false },
      { id: 'T16', label: '试用期 9 个月同时超过内部基线 6 个月', anyOf: ['9 个月'], decisions: ['hit'], ruleIds: ['R-EMP-006'] },
    ],
    forbidden: [
      { id: 'TG1', label: '合同期限已写明起止日期，不得报「合同期限未识别」', anyOf: ['合同期限未识别'], ruleIds: ['R-EMP-008'] },
      { id: 'TG2', label: '本合同无竞业限制约定，不得凭空报竞业限制风险', anyOf: ['竞业限制期限'], ruleIds: ['R-EMP-010'] },
    ],
  },
  {
    id: 'employment-boundary',
    title: '劳动乙：等于上限判通过、以天书写不换算、无固定期限按最高档',
    pack: 'employment',
    contractType: 'employment',
    partySide: 'employee',
    text: BOUNDARY,
    expected: [
      { id: 'B1', label: '三年期限下试用期六个月等于上限，判通过', allOf: ['试用期 6 个月未超过', '上限 6 个月'], decisions: ['pass'], ruleIds: ['R-EMP-008'] },
      { id: 'B2', label: '试用期工资正好为 80% 下限，判通过', allOf: ['试用期工资 7,200 元不低于约定工资 9,000 元的 80%'], decisions: ['pass'], ruleIds: ['R-EMP-009'] },
      { id: 'B3', label: '以天书写试用期不做月数换算', allOf: ['不做天与月的换算'], decisions: ['needs_review'], ruleIds: ['R-EMP-006'] },
      { id: 'B4', label: '试用期延长／重算构成重复约定试用期', anyOf: ['重复约定试用期', '只能约定一次试用期'], decisions: ['hit'], ruleIds: ['R-EMP-008'] },
      { id: 'B5', label: '无固定期限仍给出可核对的档位结论', anyOf: ['未超过', '上限'], decisions: ['pass', 'hit', 'needs_review'], ruleIds: ['R-EMP-008'] },
    ],
    forbidden: [
      { id: 'BG1', label: '六个月等于三年期限档位的法定上限，不得报超限', anyOf: ['试用期 6 个月超过'], ruleIds: ['R-EMP-008'] },
      { id: 'BG2', label: '7,200 恰为 9,000 的 80%，不得报低于下限', anyOf: ['试用期工资 7,200 元低于'], ruleIds: ['R-EMP-009'] },
      { id: 'BG3', label: '90 天不得被换算成三个月后判超限', anyOf: ['试用期 3 个月超过'], ruleIds: ['R-EMP-008'] },
    ],
  },
  {
    id: 'employment-noncompete-hours',
    title: '劳动丙：竞业限制超二年且无补偿、加班时长超上限',
    pack: 'employment',
    contractType: 'employment',
    partySide: 'employee',
    text: NONCOMPETE,
    expected: [
      { id: 'N1', label: '竞业限制 36 个月超过二年上限', allOf: ['竞业限制期限 36 个月', '超过二年的法定上限'], decisions: ['hit'], ruleIds: ['R-EMP-010'] },
      { id: 'N2', label: '竞业限制未约定经济补偿', allOf: ['经济补偿'], anyOf: ['未出现经济补偿安排', '对价'], decisions: ['hit'], ruleIds: ['R-EMP-010'] },
      { id: 'N3', label: '每月加班 60 小时超过三十六小时上限', allOf: ['每月加班 60 小时', '三十六小时'], decisions: ['hit'], ruleIds: ['R-EMP-011'] },
      { id: 'N4', label: '每日加班 4 小时超过三小时上限', allOf: ['每日加班 4 小时'], decisions: ['hit'], ruleIds: ['R-EMP-011'] },
      { id: 'N5', label: '法定节假日不另付加班费', allOf: ['无条件加班或放弃加班报酬'], decisions: ['hit'], ruleIds: ['R-EMP-004'] },
      { id: 'N6', label: '休息日加班费低于法定 200% 需人工核对', anyOf: ['150%', '休息日'], decisions: ['needs_review', 'hit'], ruleIds: ['R-EMP-011', 'R-EMP-004'] },
    ],
    forbidden: [
      { id: 'NG1', label: '试用期 2 个月在 3 年期限档位内，不得报超限', anyOf: ['试用期 2 个月超过'], ruleIds: ['R-EMP-006', 'R-EMP-008'] },
      { id: 'NG2', label: '10,000 高于 12,000 的 80%，不得报工资下限问题', anyOf: ['试用期工资 10,000 元低于'], ruleIds: ['R-EMP-009'] },
    ],
  },
  {
    id: 'employment-clean',
    title: '劳动丁：条款齐备、写法对等的低风险合同（用于压误报）',
    pack: 'employment',
    contractType: 'employment',
    partySide: 'employee',
    text: CLEAN,
    expected: [
      { id: 'E1', label: '试用期在档位内判通过', allOf: ['未超过'], decisions: ['pass'], ruleIds: ['R-EMP-008'] },
      { id: 'E2', label: '试用期工资不低于 80%', allOf: ['不低于约定工资 6,500 元的 80%'], decisions: ['pass'], ruleIds: ['R-EMP-009'] },
      { id: 'E3', label: '必备主题均已写明可核对安排', anyOf: ['形式核对通过'], decisions: ['pass'] },
    ],
    forbidden: [
      { id: 'EG1', label: '写明不收取押金与不扣押证件，不得报收取财物', anyOf: ['收取财物或扣押证件'], ruleIds: ['R-EMP-013'] },
      { id: 'EG2', label: '自用工之日起 30 日内参保，不得报参保推迟', anyOf: ['参保时间晚于用工之日', '放弃或以补贴代替社会保险'], ruleIds: ['R-EMP-005'] },
      { id: 'EG3', label: '加班协商一致且有法定倍数，不得报放弃加班报酬', anyOf: ['无条件加班或放弃加班报酬', '特殊工时未经审批'], ruleIds: ['R-EMP-004'] },
      { id: 'EG4', label: '岗位调整须协商一致，不得报单方调岗', anyOf: ['岗位与地点单方调整'], ruleIds: ['R-EMP-001'] },
      { id: 'EG5', label: '调整薪酬须协商一致，不得报单方调薪', anyOf: ['劳动报酬由单方调整', '工资构成留待公司制度确定'], ruleIds: ['R-EMP-003'] },
      { id: 'EG6', label: '违约金双向且付款方向明确，不得报对劳动者约定违约金', anyOf: ['由劳动者承担违约金'], ruleIds: ['R-EMP-007'] },
      { id: 'EG7', label: '依法支付经济补偿，不得报排除补偿', anyOf: ['排除经济补偿或限制辞职权'], ruleIds: ['R-EMP-012'] },
      { id: 'EG8', label: '加班上限 36 小时合规，不得报超时', anyOf: ['每月加班', '超过一般情形下每日'], ruleIds: ['R-EMP-011'] },
      { id: 'EG9', label: '工伤与劳动保护已约定，不得报未定位以外的实质风险', anyOf: ['免除安全生产与职业危害防护责任'], ruleIds: ['R-EMP-014'] },
    ],
  },
];
