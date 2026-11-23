import type { AuditEvent } from '../types/contract';
import { STAGE_LABEL } from './auditView';

interface Props {
  events: AuditEvent[];
  /** horizontal：详情区底部的横向事件流；vertical（默认）：竖向时间轴。 */
  layout?: 'vertical' | 'horizontal';
}

const STATUS_TONE: Record<AuditEvent['status'], string> = {
  success: 'bg-emerald-400',
  warning: 'bg-amber-400',
  error: 'bg-red-400',
};

const STATUS_LABEL: Record<AuditEvent['status'], string> = {
  success: '成功',
  warning: '警告',
  error: '错误',
};

/** 审计时间轴：只展示真实发生的事件节点，不虚构检索或人工审批阶段。 */
export function AuditTimeline({ events, layout = 'vertical' }: Props) {
  if (events.length === 0) {
    return <p className="text-sm text-slate-500">本次记录没有可展示的执行事件。</p>;
  }
  if (layout === 'horizontal') {
    // 直线流程图：连接线从首个节点中心到末个节点中心，摘要小字挂在阶段名下方
    const half = 50 / events.length;
    return (
      <ol className="relative flex items-start">
        <span
          aria-hidden
          className="absolute top-[5px] h-0.5 bg-slate-200"
          style={{ left: `${half}%`, right: `${half}%` }}
        />
        {events.map((e) => (
          <li key={e.id} className="relative min-w-0 flex-1 px-1 text-center">
            <span
              className={`relative z-10 mx-auto block h-3 w-3 rounded-full ring-2 ring-white ${STATUS_TONE[e.status]}`}
              aria-hidden
            />
            <p className="mt-2 text-xs font-medium text-slate-700">{STAGE_LABEL[e.stage]}</p>
            <p className="mt-0.5 break-words text-[11px] leading-4 text-slate-500">{e.summary}</p>
            <p className="mt-0.5 text-[11px] text-slate-500">{new Date(e.timestamp).toLocaleTimeString()}</p>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className="cg-timeline space-y-3">
      {events.map((e) => (
        <li key={e.id} className="flex items-start gap-2 text-sm">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_TONE[e.status]}`} aria-hidden />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{STAGE_LABEL[e.stage]}</span>
              <span className="text-xs text-slate-500">{STATUS_LABEL[e.status]}</span>
              <span className="text-xs text-slate-500">{new Date(e.timestamp).toLocaleTimeString()}</span>
            </div>
            <p className="text-slate-600">{e.summary}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
