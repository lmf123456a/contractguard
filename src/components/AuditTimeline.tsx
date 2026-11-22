import type { AuditEvent } from '../types/contract';
import { STAGE_LABEL } from './auditView';

interface Props {
  events: AuditEvent[];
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
export function AuditTimeline({ events }: Props) {
  if (events.length === 0) {
    return <p className="text-sm text-slate-400">本次记录没有可展示的执行事件。</p>;
  }
  return (
    <ol className="cg-timeline space-y-3">
      {events.map((e) => (
        <li key={e.id} className="flex items-start gap-2 text-sm">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_TONE[e.status]}`} aria-hidden />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{STAGE_LABEL[e.stage]}</span>
              <span className="text-xs text-slate-400">{STATUS_LABEL[e.status]}</span>
              <span className="text-xs text-slate-400">{new Date(e.timestamp).toLocaleTimeString()}</span>
            </div>
            <p className="text-slate-600">{e.summary}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
