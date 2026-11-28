# 法律知识库（legal-kb）

独立的结构化法律法规参考库，服务于采购合同与劳动合同场景的风险审查。本目录是**独立数据层**：不修改规则引擎、共享类型、AI 接口与主程序；现有规则 finding 的依据仍为 `internal_policy`，法条引用供人工复核与后续 RAG 检索使用，**不得作为自动断言的法律结论**。

## 1. 目录结构

```
legal-kb/
├── raw/                  # 18 份官方原文快照（curl 逐字节保存，未经 AI 改写）
├── sources.json          # 快照清单：URL、发布机关、抓取日期、字节数、sha256
├── metadata.json         # 10 部法律的元数据 + versionEvidence 原文证据引句
├── laws/                 # 导入产物：每部法律一个结构化 JSON（共 740 条条文）
├── mappings/
│   └── risk-map.json     # 40 个风险类型 ↔ 法条映射（12 覆盖 / 28 缺口）
├── scripts/
│   ├── import-legal-kb.mjs    # 确定性导入脚本（零依赖）
│   └── validate-legal-kb.mjs  # 独立校验脚本（零依赖）
├── coverage-report.md    # 规则覆盖统计与缺口清单
└── README.md
```

## 2. 收录范围

| 法律/法规/司法解释 | 效力状态 | 生效日期 | 导入条文 |
|---|---|---|---|
| 民法典（第 463—647 条：合同编通则 + 买卖合同章） | 现行有效 | 2021-01-01 | 185 |
| 劳动合同法（2012 修正） | 现行有效 | 2008-01-01 | 98 |
| 劳动法（2018 修正） | 现行有效 | 1995-01-01 | 107 |
| 社会保险法（2018 修正） | 现行有效 | 2011-07-01 | 98 |
| 劳动合同法实施条例 | 现行有效 | 2008-09-18 | 38 |
| 保障中小企业款项支付条例（2025 修订） | 现行有效 | 2025-06-01 | 37 |
| 劳动争议司法解释（一） | **部分失效**（见 §6） | 2021-01-01 | 54 |
| 劳动争议司法解释（二） | 现行有效 | 2025-09-01 | 21 |
| 买卖合同司法解释（2020 修正） | 现行有效 | 2012-07-01 | 33 |
| 民法典合同编通则司法解释 | 现行有效 | 2023-12-05 | 69 |

来源全部为官方域名（`*.gov.cn`：中国政府网、人社部、最高人民法院、中国人大网及政府转载页），逐份固化 sha256。条文文本只做去 HTML 标签、实体解码与行整理，**不使用 AI 生成或改写法律条文**。

## 3. 数据字段说明

### 3.1 `laws/<id>.json`

| 字段 | 说明 |
|---|---|
| `id` / `name` / `category` | 标识、名称、类别（`law` / `administrative-regulation` / `judicial-interpretation`） |
| `enactingBody` / `documentNumber` | 制定机关、文号；原始文号未见于官方快照时为 `null` 并以 `documentNumberNote` 说明 |
| `status` / `statusNote` | 效力状态（`现行有效` / `部分失效` / `已废止` / `尚未生效`）及说明 |
| `passedDate` / `promulgatedDate` / `effectiveDate` | 通过 / 公布 / 施行日期；`null` 表示官方页面未载明，不做推断 |
| `amendments` | 修正记录（决定名称、公布文号、施行日期） |
| `scope` | 导入范围（民法典仅 `articleRange: [463, 647]`） |
| `articleNotes` | 逐条效力警示（如解释一第 32 条第一款已废止），键为条号 |
| `source` | 官方来源（URL、发布机关、抓取日期、sha256） |
| `versionEvidence` | 支撑日期/文号/效力声明的原文引句，逐字存在于 raw 快照 |
| `articleCount` / `articles` | 条数与条文数组 |

每条条文：`{ no, number, chapter, text }` —— 条号数值、条号文本（如「第六百二十条」）、章节路径（如「第三编合同 / 第一分编通则 / 第九章买卖合同」）、**完整原文**（保留原换行与全角字符）。

### 3.2 `mappings/risk-map.json`

每个风险类型：`{ id, name, scenario, covered, existingRuleIds, coverageNote, legalBasis[], suggestedSeverity? }`。

- `covered: true`：已有规则做确定性检查，`existingRuleIds` 指向 `src/data/rules/*.json`（只读交叉核对）；`coverageNote` 说明检查边界。
- `covered: false`：当前规则库缺口，`suggestedSeverity` 为后续规则设计建议。
- `legalBasis`：`{ lawId, articles[], note }`，全部条号经校验脚本核对存在于库内。

## 4. 脚本用法

零依赖，直接用 Node 运行（无需安装任何包，不改动 `package.json`）：

```bash
# 导入：从 raw/ 快照 + metadata.json 确定性生成 laws/*.json
node legal-kb/scripts/import-legal-kb.mjs [--out <目录>] [--root <知识库目录>]

# 校验：快照哈希/官方域名、元数据枚举与日期、证据引句逐字核验、
#       条号连续性、映射引用、确定性重导入逐字节比对
node legal-kb/scripts/validate-legal-kb.mjs [--root <知识库目录>] [--rules <规则包目录>]
```

- 导入是纯函数式的：相同输入必产生逐字节相同的输出（测试强制验证）。
- 校验失败退出码为 1 并逐项列出错误；校验只读，不修改库内文件。
- 相关测试：`tests/legal-kb/legal-kb.test.ts`（随 `npm run test` 自动运行），覆盖校验通过、导入确定性、篡改正文/快照/引句/域名/条号引用的负例。

### 新增/更新法律的流程

1. 用 curl 从官方页面保存原始 HTML 到 `raw/`（必要时做无损编码转换并在 `sources.json` 记录 `encodingNote`）；
2. 在 `sources.json` 登记 URL、发布机关、字节数、sha256；
3. 在 `metadata.json` 填写元数据，并为每个日期/文号/效力声明附上能在快照中逐字找到的 `versionEvidence` 引句；
4. 运行导入脚本生成 `laws/<id>.json`；
5. 在 `mappings/risk-map.json` 补充映射（条号必须真实存在）；
6. 运行校验脚本与 `npm run test` 确认全部通过。

## 5. 后续接入准备

### 5.1 规则引擎接入（需 A 的修改窗口）

- 本库不改变现有规则的 `basisType`（仍为 `internal_policy`）。若未来引入「法条参考」展示，应作为 finding 的**附加参考信息**而非判定依据，且需经 A 批准修改共享类型。
- `risk-map.json` 的 `existingRuleIds` / `coverageNote` 已标明每条规则的检查边界与未覆盖实体风险，可直接作为规则迭代的输入（缺口清单见 `coverage-report.md` §4）。
- 读取方式：`laws/*.json` 为纯 JSON，可用 `resolveJsonModule` 直接 import，或运行时 fetch；条号检索用 `articles[].no`。

### 5.2 RAG 检索接入

- 天然 chunk 单位 = 单条条文：`{ lawId, name, no, number, chapter, text, status, effectiveDate, source.url }`。
- 建议索引字段：`chapter`（层级过滤）、`status` + `articleNotes`（效力过滤，**部分失效条文必须携带警示**）、`scenario`（经 risk-map 关联）。
- 检索结果引用时必须回链 `source.url` 与 `sha256`，保证可溯源；不得对 `text` 做 AI 改写后作为原文引用。
- 本阶段未引入向量库/后端（AGENTS.md 禁止项），以上仅为数据层面的接入约定。

## 6. 使用注意事项

1. **劳动争议解释（一）部分失效**：第 32 条第一款自 2025-09-01 废止（解释二第 21 条明文），引用时必须读取 `articleNotes["32"]`。
2. **民法典仅含第 463—647 条**：总则编、物权编等未导入，超出范围的条号引用会被校验脚本拒绝。
3. **买卖解释为 2020 修正版（33 条）**：2012 原始版（46 条）快照仅作版本证据（`superseded: true`），不得用于现行引用。
4. **支付条例为 2025 修订版**：背靠背禁止（第 9 条）、非现金支付（第 11 条）等为修订内容，适用主体见条例原文。
5. `null` 字段表示官方页面未载明，**不做推断、不编造**；所有声明以 `versionEvidence` 原文为准。
6. 本库不构成法律意见；自动审查结论仍以规则引擎的 `internal_policy` 基线与 `needs_review` 人工复核机制为准。