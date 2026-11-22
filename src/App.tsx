import { useState } from 'react';
import type { ContractType, RulePack } from './types/contract';
import { runReview, type RunReviewOutcome } from './app/reviewFlow';
import { loadDefaultRulePack } from './data/rules/rules';
import { contractSamples } from './data/samples/samples';
import { WorkbenchPage } from './pages/WorkbenchPage';
import { ResultPage } from './pages/ResultPage';
import { RuleCenterPage } from './pages/RuleCenterPage';
import { AuditHistoryPage } from './pages/AuditHistoryPage';
import { modeInfo } from './components/modes';

// B 正式入口外壳：页面实现在 src/pages/，本文件只做视图切换与共享状态。
type View = 'workbench' | 'result' | 'rules' | 'audit';

const NAV_ITEMS: { view: View; label: string }[] = [
  { view: 'workbench', label: '审查工作台' },
  { view: 'rules', label: '规则中心' },
  { view: 'audit', label: '审计历史' },
];

export default function App() {
  const [view, setView] = useState<View>('workbench');
  const [mode, setMode] = useState<ContractType>('manufacturing_procurement');
  const [rawText, setRawText] = useState(contractSamples[0].text);
  // 采购模式的规则编辑副本（内存态）；劳动模式规则包未交付，不得共用此副本
  const [procurementPack, setProcurementPack] = useState<RulePack>(() => loadDefaultRulePack());
  const [outcome, setOutcome] = useState<RunReviewOutcome | null>(null);
  // 审查时的文本快照：结果页偏移相对它计算，工作台后续编辑不破坏定位
  const [reviewedText, setReviewedText] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  // 规则在审查之后被保存过新版本：提示重新审查，不自动改动已完成的结果
  const rulesChangedSinceReview =
    outcome !== null &&
    outcome.rulePack.id === procurementPack.id &&
    outcome.rulePack.version !== procurementPack.version;

  function switchMode(next: ContractType) {
    if (next === mode) return;
    setMode(next);
    // 模式切换隔离：清空旧结果、旧事件、错误与输入，避免采购数据串入劳动模式
    setOutcome(null);
    setReviewedText('');
    setReviewError(null);
    setRawText('');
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
        rulePack: mode === 'manufacturing_procurement' ? procurementPack : undefined,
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

  if (view === 'result' && outcome) {
    return (
      <ResultPage
        outcome={outcome}
        reviewedText={reviewedText}
        rulesChanged={rulesChangedSinceReview}
        onRerun={() => startReview(reviewedText)}
        onBack={() => setView('workbench')}
      />
    );
  }

  return (
    <div>
      <nav className="border-b border-slate-800 bg-[#122232]">
        <div className="mx-auto flex max-w-4xl items-center gap-1 overflow-x-auto px-4 py-2.5 sm:px-6">
          <span className="cg-logo mr-4 shrink-0 text-base font-semibold text-[#f5f2ea]">ContractGuard</span>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.view}
              type="button"
              className={`shrink-0 whitespace-nowrap rounded px-3 py-1 text-sm transition-colors ${
                view === item.view
                  ? 'bg-white/15 font-medium text-white'
                  : 'text-[#cfc7b2] hover:bg-white/10 hover:text-white'
              }`}
              onClick={() => setView(item.view)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      {view === 'rules' ? (
        <RuleCenterPage
          mode={mode}
          pack={mode === 'manufacturing_procurement' ? procurementPack : null}
          onSaved={setProcurementPack}
        />
      ) : view === 'audit' ? (
        <AuditHistoryPage />
      ) : (
        <WorkbenchPage
          mode={mode}
          onModeChange={switchMode}
          rawText={rawText}
          onRawTextChange={setRawText}
          rulePack={mode === 'manufacturing_procurement' ? procurementPack : null}
          onStartReview={() => startReview()}
          reviewError={reviewError}
        />
      )}
    </div>
  );
}
