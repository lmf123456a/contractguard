import type { Finding, Severity } from '../types/contract';
import type { IntegratedFinding, LegalKb } from '../types/integration';
import { resolveBasisRefs } from '../app/legalBasis';

const DECISION_LABEL: Record<Finding['decision'], string> = {
  hit: '命中风险',
  pass: '检查通过',
  needs_review: '需人工复核',
};

const SEVERITY_LABEL: Record<Severity, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

const DECISION_TONE: Record<Finding['decision'], string> = {
  hit: 'bg-red-50 text-red-700 border-red-200',
  needs_review: 'bg-amber-50 text-amber-700 border-amber-200',
  pass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

/** 来源层标签：AI 结论必须一眼看出不是规则跑出来的，读者才知道置信度不同。 */
const SOURCE_LABEL: Record<NonNullable<IntegratedFinding['source']>, string> = {
  logic: '确定性计算',
  rule: '规则引擎',
  semantic: '跨条款关联',
  ai: 'AI 辅助判断',
};

const CATEGORY_LABEL: Record<NonNullable<Finding['riskCategory']>, string> = {
  legal_suspect: '涉嫌违规线索',
  commercial_risk: '商业风险',
  missing_info: '信息缺失',
  consistency_error: '一致性问题',
  suggestion: '优化建议',
};

const SOURCE_TONE: Record<NonNullable<IntegratedFinding['source']>, string> = {
  logic: 'bg-slate-50 text-slate-500',
  rule: 'bg-slate-50 text-slate-500',
  semantic: 'bg-slate-50 text-slate-500',
  ai: 'bg-violet-50 text-violet-700',
};

interface Props {
  finding: IntegratedFinding;
  /** 规则名称来自审查时锁定的规则包快照，不在卡片里推断。 */
  ruleName: string;
  selected: boolean;
  /** 只有具备可信偏移时才渲染定位按钮，杜绝点了没反应的假交互。 */
  canLocate: boolean;
  onLocate: (id: string) => void;
  /** 法律知识库；缺省时依据只按「待核对线索」显示，绝不凭记忆给链接。 */
  kb?: LegalKb;
}

/** 风险卡片：只展示引擎给出的字段，不复制任何付款/试用期计算逻辑。 */
export function FindingCard({ finding, ruleName, selected, canLocate, onLocate, kb }: Props) {
  const title = finding.title ?? ruleName;
  const resolved = finding.basisRefs?.length ? resolveBasisRefs(finding.basisRefs, kb) : [];
  return (
    <li
      className={`rounded-lg border bg-white p-3 ${
        selected ? 'border-blue-400 ring-2 ring-blue-300' : 'border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded border px-2 py-0.5 font-medium ${DECISION_TONE[finding.decision]}`}>
          {DECISION_LABEL[finding.decision]}
        </span>
        {finding.decision !== 'pass' && finding.severity && (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-600">风险等级：{SEVERITY_LABEL[finding.severity]}</span>
        )}
        {finding.decision !== 'pass' && finding.riskCategory && (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-600">{CATEGORY_LABEL[finding.riskCategory]}</span>
        )}
        <span className={`rounded px-2 py-0.5 ${SOURCE_TONE[finding.source]}`}>{SOURCE_LABEL[finding.source]}</span>
        <span className="font-mono text-slate-400">{finding.ruleId}</span>
        {canLocate && (
          <button type="button" className="ml-auto text-blue-600 hover:underline" onClick={() => onLocate(finding.id)}>
            {selected ? '已定位' : '定位原文'}
          </button>
        )}
      </div>

      <p className="mt-2 text-sm font-medium">
        {canLocate ? (
          <button
            type="button"
            title="点击定位到合同原文上下文"
            className="cursor-pointer transition-colors hover:text-blue-600"
            onClick={() => onLocate(finding.id)}
          >
            {title}
          </button>
        ) : (
          title
        )}
      </p>
      {finding.quote ? (
        <p className="mt-1 rounded bg-slate-50 px-2 py-1 text-sm text-slate-700">「{finding.quote}」</p>
      ) : (
        finding.decision !== 'pass' && <p className="mt-1 text-xs text-slate-500">未在文中可靠定位对应原文</p>
      )}
      <p className="mt-2 text-sm">{finding.reason}</p>
      <p className="mt-1 text-sm text-slate-500">建议：{finding.suggestion}</p>
      {resolved.length > 0 && (
        <div className="mt-1 text-xs text-slate-500">
          <p>法律依据（仅证明条文存在与效力状态，是否适用于本合同仍需人工判断，不构成违法认定）：</p>
          <ul className="mt-0.5 space-y-0.5">
            {resolved.map((basis, i) => (
              <li key={`${basis.ref}-${i}`}>
                {basis.level === 'verified' && basis.article ? (
                  <>
                    <span className="text-slate-700">
                      {basis.article.lawName}
                      {basis.article.article}
                    </span>
                    <span className="text-slate-400">
                      （{basis.article.status}，施行 {basis.article.effectiveDate}）
                    </span>
                    {basis.url && (
                      <a
                        className="ml-1 text-blue-600 hover:underline"
                        href={basis.url}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        官方来源
                      </a>
                    )}
                  </>
                ) : (
                  <span className={basis.level === 'stale' ? 'text-amber-700' : 'text-slate-500'}>
                    {basis.ref}：{basis.note ?? '未能在法律知识库中核验'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {finding.aiProvenance?.unverifiedClaims && finding.aiProvenance.unverifiedClaims.length > 0 && (
        <p className="mt-1 text-xs text-amber-700">
          模型另称依据「{finding.aiProvenance.unverifiedClaims.join('；')}」，但未能在法律知识库中核验，未计入上方依据。
        </p>
      )}
      {finding.source === 'ai' && (
        <p className="mt-1 text-xs text-slate-400">
          本条由 {finding.aiProvenance?.provider ?? 'AI 增强审查'} 生成，未经规则引擎执行；请人工复核后再采信。
        </p>
      )}
    </li>
  );
}
