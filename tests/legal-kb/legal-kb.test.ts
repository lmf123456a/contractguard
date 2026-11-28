import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const KB = join(REPO, 'legal-kb');
const IMPORT_SCRIPT = join(KB, 'scripts', 'import-legal-kb.mjs');
const VALIDATE_SCRIPT = join(KB, 'scripts', 'validate-legal-kb.mjs');
const RULES_DIR = join(REPO, 'src', 'data', 'rules');

function runNode(script: string, args: string[]) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: REPO });
}

function withKbCopy(fn: (copyRoot: string) => void) {
  const base = mkdtempSync(join(tmpdir(), 'legal-kb-test-'));
  const copyRoot = join(base, 'legal-kb');
  try {
    cpSync(KB, copyRoot, { recursive: true });
    fn(copyRoot);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

function validateCopy(copyRoot: string) {
  return runNode(VALIDATE_SCRIPT, ['--root', copyRoot, '--rules', RULES_DIR]);
}

function output(r: { stdout: string; stderr: string }) {
  return `${r.stdout}\n${r.stderr}`;
}

describe('法律知识库校验', () => {
  it(
    '真实知识库通过全部校验',
    () => {
      const r = runNode(VALIDATE_SCRIPT, []);
      expect(output(r)).toContain('校验通过');
      expect(r.status).toBe(0);
    },
    30000,
  );

  it(
    '导入确定性：重导入结果与库内文件逐字节一致',
    () => {
      const base = mkdtempSync(join(tmpdir(), 'legal-kb-import-'));
      try {
        const outDir = join(base, 'laws');
        const r = runNode(IMPORT_SCRIPT, ['--out', outDir]);
        expect(r.status).toBe(0);
        const files = readdirSync(join(KB, 'laws')).filter((f) => f.endsWith('.json'));
        expect(files.length).toBe(10);
        for (const f of files) {
          expect(readFileSync(join(outDir, f)).equals(readFileSync(join(KB, 'laws', f))), f).toBe(true);
        }
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    },
    30000,
  );

  it(
    '篡改条文正文被重导入比对发现',
    () => {
      withKbCopy((copyRoot) => {
        const file = join(copyRoot, 'laws', 'labor-contract-law.json');
        const law = JSON.parse(readFileSync(file, 'utf8'));
        law.articles[0].text += '（篡改）';
        writeFileSync(file, JSON.stringify(law, null, 2) + '\n', 'utf8');
        const r = validateCopy(copyRoot);
        expect(r.status).toBe(1);
        expect(output(r)).toContain('重导入结果不一致');
      });
    },
    30000,
  );

  it(
    '篡改官方快照被 sha256 校验发现',
    () => {
      withKbCopy((copyRoot) => {
        appendFileSync(join(copyRoot, 'raw', 'labor-contract-law.html'), '\n<!-- tamper -->\n');
        const r = validateCopy(copyRoot);
        expect(r.status).toBe(1);
        expect(output(r)).toContain('sha256');
      });
    },
    30000,
  );

  it(
    '映射引用不存在的条号被拒绝',
    () => {
      withKbCopy((copyRoot) => {
        const file = join(copyRoot, 'mappings', 'risk-map.json');
        const map = JSON.parse(readFileSync(file, 'utf8'));
        map.riskTypes[0].legalBasis[0].articles.push(9999);
        writeFileSync(file, JSON.stringify(map, null, 2) + '\n', 'utf8');
        const r = validateCopy(copyRoot);
        expect(r.status).toBe(1);
        expect(output(r)).toContain('不存在第9999条');
      });
    },
    30000,
  );

  it(
    '伪造证据引句被原文核验拒绝',
    () => {
      withKbCopy((copyRoot) => {
        const file = join(copyRoot, 'metadata.json');
        const metadata = JSON.parse(readFileSync(file, 'utf8'));
        metadata.laws[0].versionEvidence[0].quotes[0] = '这段引句不存在于任何官方快照';
        writeFileSync(file, JSON.stringify(metadata, null, 2) + '\n', 'utf8');
        const r = validateCopy(copyRoot);
        expect(r.status).toBe(1);
        expect(output(r)).toContain('证据引句未逐字出现');
      });
    },
    30000,
  );

  it(
    '非官方域名来源被拒绝',
    () => {
      withKbCopy((copyRoot) => {
        const file = join(copyRoot, 'sources.json');
        const sources = JSON.parse(readFileSync(file, 'utf8'));
        sources.sources[0].url = 'https://example.com/fake-law.html';
        writeFileSync(file, JSON.stringify(sources, null, 2) + '\n', 'utf8');
        const r = validateCopy(copyRoot);
        expect(r.status).toBe(1);
        expect(output(r)).toContain('非官方域名');
      });
    },
    30000,
  );
});