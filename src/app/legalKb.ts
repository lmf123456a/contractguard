import { articlesForRisk, getArticleById, searchLegal } from '../legal/query';
import type { LegalKb } from '../types/integration';

/**
 * B 的法律知识库接入 A 的集成接缝（全项目唯一一处把 `src/legal/query.ts` 交给 `LegalKb` 的地方）。
 *
 * 为什么需要这一步：`src/types/integration.ts` 只声明结构化类型 `LegalKb`，不 import B 的模块，
 * 这样 B 的分支未合入时 A 侧照样编译。合入后由本文件完成注入，页面和引擎都不直接依赖知识库实现，
 * 日后换库（例如并入 C 的 740 条库）只改这里一处。
 *
 * 注意：`searchLegal` 的 lawName/article 是**包含匹配**（「劳动合同法」会命中「……劳动争议调解仲裁法」之类），
 * 所以条文是否存在必须由 `legalBasis.resolveBasisRef` 做全等复核，不能直接用它的命中数下结论。
 */
export const legalKb: LegalKb = { searchLegal, articlesForRisk, getArticleById };
