import type { RegressionCase } from '../harness';
import { employmentCases } from './employment';
import { procurementCases } from './procurement';
import { unstructuredCases } from './shell';

/** 八类回归场景：采购 3 + 劳动 4 + 非结构化 1。 */
export const regressionCases: RegressionCase[] = [...procurementCases, ...employmentCases, ...unstructuredCases];
