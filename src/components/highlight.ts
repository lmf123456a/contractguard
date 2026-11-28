import type { Finding } from '../types/contract';

/**
 * 原文高亮计划（纯函数，便于在 node 环境单测）：
 * 1. 只接受 decision !== 'pass' 且 quote === rawText.slice(start, end) 的可信偏移；
 * 2. 用所有可信区间的边界把原文切成原子分段，重叠区间不丢任何一条风险——
 *    同一段文字可携带多个 findingId，每条风险都能独立定位；
 * 3. 分段文本按序拼接必然还原 rawText，不重复、不丢字。
 */
export interface HighlightSegment {
  text: string;
  findingIds: string[];
}

export interface LocateFailure {
  findingId: string;
  reason: string;
}

export interface HighlightPlan {
  segments: HighlightSegment[];
  failures: LocateFailure[];
  /** 具备可信偏移、可以提供「定位原文」按钮的 finding id */
  locatableIds: Set<string>;
}

interface ValidRange {
  id: string;
  start: number;
  end: number;
}

/**
 * 高亮只用到 id/decision/quote/start/end 五个字段，因此按结构化类型收参：
 * 集成后的 `IntegratedFinding` 把 `source` 放宽到含 `'ai'`，若这里写死 `Finding` 就接不进来。
 */
export interface LocatableFinding {
  id: string;
  decision: Finding['decision'];
  quote?: string;
  start?: number;
  end?: number;
}

export function buildHighlightPlan(rawText: string, findings: readonly LocatableFinding[]): HighlightPlan {
  const failures: LocateFailure[] = [];
  const ranges: ValidRange[] = [];

  for (const f of findings) {
    if (f.decision === 'pass') continue;
    const { start, end, quote, id } = f;
    if (start === undefined || end === undefined || typeof quote !== 'string') {
      failures.push({ findingId: id, reason: '缺少可信偏移或原文引用' });
      continue;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > rawText.length || start >= end) {
      failures.push({ findingId: id, reason: '偏移量非法' });
      continue;
    }
    if (rawText.slice(start, end) !== quote) {
      failures.push({ findingId: id, reason: '原文切片与引用不一致' });
      continue;
    }
    ranges.push({ id, start, end });
  }

  const locatableIds = new Set(ranges.map((r) => r.id));
  if (ranges.length === 0) {
    return { segments: [{ text: rawText, findingIds: [] }], failures, locatableIds };
  }

  // 原子切分：收集全部边界点，相邻边界之间为一段，段内覆盖关系恒定
  const points = [...new Set([0, rawText.length, ...ranges.flatMap((r) => [r.start, r.end])])].sort((a, b) => a - b);
  const segments: HighlightSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i];
    const to = points[i + 1];
    const ids = ranges.filter((r) => r.start <= from && r.end >= to).map((r) => r.id);
    segments.push({ text: rawText.slice(from, to), findingIds: ids });
  }
  return { segments, failures, locatableIds };
}

/** 页面判断哪些卡片可以显示定位按钮：与渲染共用同一份计划，避免逻辑漂移。 */
export function getLocatableIds(rawText: string, findings: readonly LocatableFinding[]): Set<string> {
  return buildHighlightPlan(rawText, findings).locatableIds;
}

export type MarkTone = 'hit' | 'review' | 'selected';

/** 分段标记的视觉优先级：选中 > 命中 > 需复核。pass 不参与高亮。 */
export function markTone(findingIds: string[], findings: readonly LocatableFinding[], selectedId: string | null): MarkTone {
  if (selectedId && findingIds.includes(selectedId)) return 'selected';
  const covering = findings.filter((f) => findingIds.includes(f.id));
  return covering.some((f) => f.decision === 'hit') ? 'hit' : 'review';
}
