import { useEffect, useMemo, useRef } from 'react';
import type { Finding } from '../types/contract';
import { buildHighlightPlan, markTone } from './highlight';

interface Props {
  /** 审查时的原始合同文本，不得改写，偏移全部相对它计算。 */
  rawText: string;
  findings: Finding[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const TONE_CLASS = {
  hit: 'contract-hit',
  review: 'contract-review',
  selected: 'contract-selected',
} as const;

/**
 * 合同原文查看器：React 文本节点渲染（无 dangerouslySetInnerHTML）。
 * 重叠区间按原子分段渲染，一段文字可携带多条风险；点击标记选中其第一条风险。
 */
export function SourceHighlighter({ rawText, findings, selectedId, onSelect }: Props) {
  const plan = useMemo(() => buildHighlightPlan(rawText, findings), [rawText, findings]);
  const markRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    if (!selectedId) return;
    markRefs.current.get(selectedId)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [selectedId]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-2 font-semibold">合同原文</h2>
      <div className="cg-doc max-h-[32rem] overflow-auto whitespace-pre-wrap text-sm">
        {plan.segments.map((seg, i) => {
          if (seg.findingIds.length === 0) return <span key={i}>{seg.text}</span>;
          const tone = markTone(seg.findingIds, findings, selectedId);
          const primary = seg.findingIds[0];
          return (
            <mark
              key={i}
              ref={(el) => {
                // 每条风险记住自己出现的第一个标记；卸载时清理，避免计划变化后引用失效
                for (const id of seg.findingIds) {
                  if (el) {
                    if (!markRefs.current.has(id)) markRefs.current.set(id, el);
                  } else {
                    markRefs.current.delete(id);
                  }
                }
              }}
              className={`${TONE_CLASS[tone]} cursor-pointer`}
              title={seg.findingIds.length > 1 ? `此处涉及 ${seg.findingIds.length} 条风险` : undefined}
              onClick={() => onSelect(primary)}
            >
              {seg.text}
            </mark>
          );
        })}
      </div>
      {plan.failures.length > 0 && (
        <p className="mt-3 text-xs text-amber-600">
          {plan.failures.length} 项结果没有可信原文位置，未高亮（不猜测位置，请在右侧卡片查看说明）。
        </p>
      )}
    </section>
  );
}
