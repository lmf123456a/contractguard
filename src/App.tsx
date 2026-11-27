import { useState } from 'react';
import type { ContractType, RulePack } from './types/contract';
import { runReview, type RunReviewOutcome } from './app/reviewFlow';
import { loadSampleIntoChannel } from './app/sampleIntake';
import { loadDefaultRulePack, loadEmploymentRulePack } from './data/rules/rules';
import {
  contractSamples,
  contractTypeLabel,
  sampleGroupLabel,
  type SampleGroup,
} from './data/samples/samples';
import { listReviewRecords, isLegacyRecord } from './audit/history';
import { sortBySavedAtDesc } from './components/auditView';
import { WorkbenchPage } from './pages/WorkbenchPage';
import { ResultPage } from './pages/ResultPage';
import { RuleCenterPage } from './pages/RuleCenterPage';
import { AuditHistoryPage } from './pages/AuditHistoryPage';
import { modeInfo, sampleGroupsForMode } from './components/modes';

// B 正式入口外壳：顶栏 + 全局左侧栏 + 主内容区；页面实现在 src/pages/。
type View = 'workbench' | 'result' | 'rules' | 'audit';

const NAV_ITEMS: { view: View; label: string; short: string }[] = [
  { view: 'workbench', label: '审查工作台', short: '工作台' },
  { view: 'rules', label: '规则中心', short: '规则' },
  { view: 'audit', label: '审计历史', short: '审计' },
];

function DocIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="h-4 w-4 shrink-0" aria-hidden>
      <path d="M4 1.8h5.2L12.6 5v9.2H4z" strokeLinejoin="round" />
      <path d="M9.2 1.8V5h3.4M6 8h4M6 10.5h4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="h-4 w-4 shrink-0" aria-hidden>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 4.6V8l2.4 1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
      aria-hidden
    >
      <path d="M6 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function App() {
  const [view, setView] = useState<View>('workbench');
  const [mode, setMode] = useState<ContractType>('manufacturing_procurement');
  // 每个模式各存一份输入草稿：切换通道不丢字，且采购文本不会串入劳动模式
  const [drafts, setDrafts] = useState<Record<ContractType, string>>({
    manufacturing_procurement: contractSamples[0].text,
    employment: '',
  });
  const rawText = drafts[mode];
  // 通道各自的规则编辑副本（内存态）：采购与劳动分仓保存，劳动绝不共用采购副本
  const [packs, setPacks] = useState<Record<ContractType, RulePack>>(() => ({
    manufacturing_procurement: loadDefaultRulePack(),
    employment: loadEmploymentRulePack(),
  }));
  // 通道各自的规则包版本历史（含初始 v1）：会话内存态，供规则中心回看与另存新版本
  const [packHistory, setPackHistory] = useState<Record<ContractType, RulePack[]>>(() => ({
    manufacturing_procurement: [loadDefaultRulePack()],
    employment: [loadEmploymentRulePack()],
  }));
  const [outcome, setOutcome] = useState<RunReviewOutcome | null>(null);
  // 审查时的文本快照：结果页偏移相对它计算，工作台后续编辑不破坏定位
  const [reviewedText, setReviewedText] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  // 侧栏「最近记录」点入审计页时自动展开的目标记录
  const [auditFocusId, setAuditFocusId] = useState<string | null>(null);
  // 合同样例二级目录的折叠状态（默认全部展开）
  const [collapsedGroups, setCollapsedGroups] = useState<SampleGroup[]>([]);
  const [recentRecords, setRecentRecords] = useState(() => {
    try {
      return sortBySavedAtDesc(listReviewRecords()).slice(0, 5);
    } catch {
      return [];
    }
  });

  // 保存/删除审计记录后刷新侧栏「最近记录」，避免列表停留在旧快照
  function refreshRecentRecords() {
    try {
      setRecentRecords(sortBySavedAtDesc(listReviewRecords()).slice(0, 5));
    } catch {
      setRecentRecords([]);
    }
  }

  function openRecord(recordId: string) {
    setAuditFocusId(recordId);
    setView('audit');
  }

  function savePack(key: ContractType, next: RulePack) {
    setPacks((p) => ({ ...p, [key]: next }));
    setPackHistory((h) => ({ ...h, [key]: [...h[key].filter((p) => p.version !== next.version), next] }));
  }

  // 规则在审查之后被保存过新版本：提示重新审查，不自动改动已完成的结果
  const rulesChangedSinceReview =
    outcome !== null &&
    outcome.rulePack.id === packs[mode].id &&
    outcome.rulePack.version !== packs[mode].version;

  function setRawText(text: string) {
    setDrafts((d) => ({ ...d, [mode]: text }));
  }

  function switchMode(next: ContractType) {
    if (next === mode) return;
    setMode(next);
    // 模式切换隔离：清空旧结果、旧事件与错误；输入草稿按模式各自保留，不互相串用
    setOutcome(null);
    setReviewedText('');
    setReviewError(null);
    setView('workbench');
  }

  function loadSample(id: string) {
    const sample = contractSamples.find((s) => s.id === id);
    if (!sample) return;
    // 落点通道由样例分组决定：劳动样例进劳动模式，另一通道的草稿原样保留
    const next = loadSampleIntoChannel(drafts, sample);
    setMode(next.mode);
    setDrafts(next.drafts);
    setOutcome(null);
    setReviewedText('');
    setReviewError(null);
    setView('workbench');
  }

  function startReview(text: string = rawText) {
    setReviewError(null);
    try {
      const info = modeInfo(mode);
      const next = runReview({
        rawText: text,
        contractType: mode,
        partySide: info.partySide,
        rulePack: packs[mode],
      });
      setOutcome(next);
      setReviewedText(text);
      setView('result');
    } catch (error) {
      setOutcome(null);
      setReviewError(error instanceof Error ? error.message : String(error));
      setView('workbench');
    }
  }

  const page =
    view === 'rules' ? (
      <RuleCenterPage
        mode={mode}
        pack={packs[mode]}
        history={packHistory[mode]}
        onSaved={(next) => savePack(mode, next)}
      />
    ) : view === 'audit' ? (
      <AuditHistoryPage onRecordsChanged={refreshRecentRecords} focusRecordId={auditFocusId} />
    ) : (
      <WorkbenchPage
        mode={mode}
        onModeChange={switchMode}
        rawText={rawText}
        onRawTextChange={setRawText}
        rulePack={packs[mode]}
        onStartReview={() => startReview()}
        reviewError={reviewError}
        onOpenRules={() => setView('rules')}
      />
    );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="flex items-center gap-2 px-4 py-2.5 sm:gap-4 sm:px-6">
          <span className="flex items-center gap-2 text-base font-semibold text-slate-800">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-blue-600 text-xs font-bold text-white">
              CG
            </span>
            ContractGuard
          </span>
          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="主导航">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.view}
                type="button"
                className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors ${
                  view === item.view || (view === 'result' && item.view === 'workbench')
                    ? 'bg-blue-50 font-medium text-blue-600'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                }`}
                onClick={() => setView(item.view)}
              >
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.short}</span>
              </button>
            ))}
            {outcome !== null && view !== 'result' && (
              <button
                type="button"
                className="shrink-0 whitespace-nowrap rounded-md border border-blue-200 px-3 py-1.5 text-sm text-blue-600 transition-colors hover:bg-blue-50"
                title="返回上一次审查结果；若规则已变化会提示重新审查"
                onClick={() => setView('result')}
              >
                <span className="hidden sm:inline">查看上次审查结果</span>
                <span className="sm:hidden">上次结果</span>
              </button>
            )}
          </nav>
          <span className="ml-auto hidden shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500 sm:inline-flex">
            浏览器本地处理 · 不上传
          </span>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white p-3 md:block" aria-label="样例与最近记录">
          <p className="px-2 pb-1 pt-2 text-xs font-medium text-slate-500">合同样例</p>
          {sampleGroupsForMode(mode).map((group) => {
            const items = contractSamples.filter((s) => s.group === group);
            const isCollapsed = collapsedGroups.includes(group);
            return (
              <div key={group} className="mb-1">
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-slate-600 transition-colors hover:bg-slate-100"
                  onClick={() =>
                    setCollapsedGroups((c) => (c.includes(group) ? c.filter((g) => g !== group) : [...c, group]))
                  }
                >
                  <span className="text-slate-400">
                    <ChevronIcon open={!isCollapsed} />
                  </span>
                  <span className="font-medium">{sampleGroupLabel[group]}</span>
                  <span className="ml-auto text-xs text-slate-500">{items.length}</span>
                </button>
                {!isCollapsed &&
                  (items.length > 0 ? (
                    <ul className="mt-0.5 space-y-1 pl-3">
                      {items.map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            title={s.purpose}
                            className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-600"
                            onClick={() => loadSample(s.id)}
                          >
                            <span className="mt-0.5 text-slate-400">
                              <DocIcon />
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate">{s.title}</span>
                              <span className="block truncate text-xs text-slate-500">{s.purpose}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-2 py-1 pl-6 text-xs text-slate-500">暂无样例：虚构样例将随该场景规则包交付后提供。</p>
                  ))}
              </div>
            );
          })}

          <p className="px-2 pb-1 pt-4 text-xs font-medium text-slate-500">最近记录</p>
          {recentRecords.length === 0 ? (
            <p className="px-2 text-xs text-slate-500">暂无记录：完成审查并保存后显示。</p>
          ) : (
            <ul className="space-y-1">
              {recentRecords.map((r) => (
                <li key={r.recordId}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-600"
                    onClick={() => openRecord(r.recordId)}
                  >
                    <span className="mt-0.5 text-slate-400">
                      <ClockIcon />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate">
                        {isLegacyRecord(r) ? '旧版本数据' : contractTypeLabel[r.result.contractType]}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {new Date(r.savedAt).toLocaleString()}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="min-w-0 flex-1">
          {view === 'result' && outcome ? (
            <ResultPage
              outcome={outcome}
              reviewedText={reviewedText}
              rulesChanged={rulesChangedSinceReview}
              onRerun={() => startReview(reviewedText)}
              onBack={() => setView('workbench')}
              onRecordSaved={refreshRecentRecords}
            />
          ) : (
            page
          )}
        </main>
      </div>
    </div>
  );
}
