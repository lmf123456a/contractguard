import { useRef, useState } from 'react';
import type { ContractSample } from '../data/samples/samples';
import { extractDocxText, MAX_DOCX_BYTES } from './docxExtract';

interface Props {
  value: string;
  onChange: (text: string) => void;
  /** 当前模式可用样例；劳动样例须等 C 交付预期结果后再接入，未交付时传空数组。 */
  samples: ContractSample[];
  samplesNote?: string;
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <path d="M12 15V4m0 0L8 8m4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
      <path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 合同文本输入区（B-P1-03 层次）：DOCX 导入 → 粘贴纯文本 → 虚构样例（默认折叠）。样例均为虚构。 */
export function ContractInput({ value, onChange, samples, samplesNote }: Props) {
  const empty = value.trim().length === 0;
  const fileRef = useRef<HTMLInputElement>(null);
  const [importInfo, setImportInfo] = useState<{ name: string; chars: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportInfo(null);
    if (!/\.docx$/i.test(file.name)) {
      setImportError(`「${file.name}」不是 .docx：旧版 .doc、PDF、图片无法在浏览器本地解析。原草稿未被覆盖。`);
      return;
    }
    if (file.size > MAX_DOCX_BYTES) {
      setImportError(`文件超过 ${MAX_DOCX_BYTES / 1024 / 1024}MB 上限，请精简后重试。原草稿未被覆盖。`);
      return;
    }
    setImporting(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const text = await extractDocxText(bytes);
      onChange(text);
      setImportInfo({ name: file.name, chars: text.length });
    } catch (err) {
      setImportError(`${err instanceof Error ? err.message : String(err)}。原草稿未被覆盖。`);
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="rounded-xl border border-dashed border-slate-300 bg-white p-5 sm:p-6">
      <div className="text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-blue-50 text-blue-500">
          <UploadIcon />
        </span>
        <p className="mt-3 text-sm text-slate-700">
          导入 DOCX 或<span className="text-blue-600">粘贴合同文本</span>，也可<span className="text-blue-600">选择虚构样例</span>
        </p>
        <p className="mt-1 text-xs text-slate-500">支持 DOCX 导入与文本粘贴 · 正文只在浏览器本地处理，不上传服务器</p>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-wait"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
          >
            {importing ? '正在本地解析…' : '选择 DOCX 文件'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            aria-label="选择 DOCX 文件，仅在浏览器本地解析"
            onChange={handleFile}
          />
          <span className="text-xs text-slate-500">仅 .docx · 最大 {MAX_DOCX_BYTES / 1024 / 1024}MB · 本地解析不上传，结果为可编辑纯文本</span>
        </div>
        {importInfo && (
          <p role="status" className="mt-2 text-xs text-emerald-700">
            已导入「{importInfo.name}」，提取 {importInfo.chars} 字。表格、文本框、页眉页脚等复杂排版可能丢失或顺序变化，
            请检查提取文本；审查以此纯文本为准，不保留 Word 版式与页码。
          </p>
        )}
        {importError && (
          <p role="alert" className="mt-2 text-xs text-red-700">
            {importError}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-500">粘贴纯文本</span>
        <span className="ml-auto text-xs text-slate-500">{value.length} 字</span>
        <button
          type="button"
          className="rounded border border-slate-300 px-2 py-1 text-xs hover:border-red-400 hover:text-red-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
          disabled={value.length === 0}
          onClick={() => {
            onChange('');
            setImportInfo(null);
            setImportError(null);
          }}
        >
          清空
        </button>
      </div>

      <textarea
        className="mt-2 h-64 w-full rounded-md border border-slate-300 bg-slate-50 p-3 text-sm leading-6 focus:border-blue-500 focus:bg-white focus:outline-none"
        placeholder="在此粘贴合同文本（仅浏览器本地处理）。建议先隐去姓名、证件号码、账户等敏感信息。"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />

      {empty && (
        <p className="mt-2 text-xs text-slate-500">尚未输入合同文本：导入 DOCX、粘贴正文或展开虚构样例后才能开始审查。</p>
      )}

      {samples.length > 0 ? (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <button
            type="button"
            aria-expanded={samplesOpen}
            className="flex w-full items-center gap-1.5 text-left text-sm text-slate-600 hover:text-blue-600"
            onClick={() => setSamplesOpen((o) => !o)}
          >
            <span className="text-slate-500" aria-hidden>
              <ChevronIcon open={samplesOpen} />
            </span>
            体验虚构样例
            <span className="text-xs text-slate-500">（演示用虚构文本，非真实合同）</span>
          </button>
          {samplesOpen && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {samples.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  title={s.purpose}
                  className={`rounded border px-2 py-1 text-xs ${
                    value === s.text ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-300 hover:border-blue-400'
                  }`}
                  onClick={() => onChange(s.text)}
                >
                  {s.title}
                </button>
              ))}
              {samples.filter((s) => value === s.text).map((s) => (
                <span key={s.id} className="text-xs text-blue-600">
                  {s.purpose}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        samplesNote && <p className="mt-3 text-xs text-amber-600">{samplesNote}</p>
      )}
      <p className="mt-2 text-xs text-slate-500">
        隐私提示：正文只在你的浏览器内解析，不调用第三方分析服务；演示请只使用虚构样例。
      </p>
    </section>
  );
}
