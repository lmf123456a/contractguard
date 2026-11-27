/** 浏览器本地 DOCX 纯文本提取：ZIP 解析 + WordprocessingML 段落抽取，零第三方依赖。
 *  复杂排版（表格、文本框、页眉页脚）可能丢失或顺序变化，调用方必须提示人工检查。 */

export const MAX_DOCX_BYTES = 5 * 1024 * 1024;
/** 解压体积上限：防 ZIP 炸弹——压缩后 ≤5MB 不代表解压后安全。 */
export const MAX_DOCX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;

interface ZipEntry {
  name: string;
  method: number;
  uncompressedSize: number;
  data: Uint8Array;
}

/** 从 DOCX（ZIP）字节中提取正文纯文本；失败抛出面向用户的中文错误信息。 */
export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const entry = readZipEntries(bytes).find((e) => e.name === 'word/document.xml');
  if (!entry) throw new Error('未找到 word/document.xml：这不是有效的 DOCX 文档（旧版 .doc 不支持）');
  if (entry.uncompressedSize > MAX_DOCX_UNCOMPRESSED_BYTES) throw decompressTooLarge();
  const xml = entry.method === 0 ? decodeUtf8(entry.data) : decodeUtf8(await inflateRaw(entry.data));
  const text = xmlToPlainText(xml);
  if (!text) throw new Error('文档中没有可提取的正文文本');
  return text;
}

function decompressTooLarge(): Error {
  return new Error(`解压后正文超过 ${MAX_DOCX_UNCOMPRESSED_BYTES / 1024 / 1024}MB 上限：文件可能异常，已中止解析`);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;

function readZipEntries(buf: Uint8Array): ZipEntry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  const minScan = Math.max(0, buf.length - 66_560);
  for (let i = buf.length - 22; i >= minScan; i--) {
    if (dv.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('无法解析文件：不是有效的 DOCX（ZIP）格式');
  const count = dv.getUint16(eocd + 10, true);
  let pos = dv.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buf.length || dv.getUint32(pos, true) !== CENTRAL_HEADER) {
      throw new Error('文件结构异常：中央目录已损坏');
    }
    const method = dv.getUint16(pos + 10, true);
    const compSize = dv.getUint32(pos + 20, true);
    const uncompressedSize = dv.getUint32(pos + 24, true);
    const nameLen = dv.getUint16(pos + 28, true);
    const extraLen = dv.getUint16(pos + 30, true);
    const commentLen = dv.getUint16(pos + 32, true);
    const localOffset = dv.getUint32(pos + 42, true);
    const name = decodeUtf8(buf.subarray(pos + 46, pos + 46 + nameLen));
    // 本地头部的文件名/扩展字段长度可能与中央目录不同，必须就地读取
    if (localOffset + 30 > buf.length || dv.getUint32(localOffset, true) !== LOCAL_HEADER) {
      throw new Error('文件结构异常：本地文件头已损坏');
    }
    const dataStart = localOffset + 30 + dv.getUint16(localOffset + 26, true) + dv.getUint16(localOffset + 28, true);
    if (dataStart + compSize > buf.length) throw new Error('文件结构异常：数据超出文件边界');
    if (name === 'word/document.xml') entries.push({ name, method, uncompressedSize, data: buf.subarray(dataStart, dataStart + compSize) });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  if (!entries.length) throw new Error('未找到 word/document.xml：这不是有效的 DOCX 文档（旧版 .doc 不支持）');
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  // 声明的解压大小可以造假，流式读取时按实际上限硬截断
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_DOCX_UNCOMPRESSED_BYTES) {
      reader.cancel().catch(() => undefined);
      throw decompressTooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.byteLength;
  }
  return out;
}

const TOKEN_RE = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab(?:\s[^>]*?)?\/?>|<w:br(?:\s[^>]*?)?\/?>|<w:noBreakHyphen\s*\/?>/g;

/** WordprocessingML → 纯文本：段落间换行；tab/br 转义；XML 实体解码。 */
export function xmlToPlainText(xml: string): string {
  const lines: string[] = [];
  // 自闭合空段落（<w:p/>）归一化为成对标签，保证空行不丢失
  const normalized = xml.replace(/<w:p((?:\s[^>]*?)?)\/>/g, '<w:p$1></w:p>');
  for (const para of normalized.split('</w:p>')) {
    let line = '';
    for (const match of para.matchAll(TOKEN_RE)) {
      if (match[1] !== undefined) line += decodeXmlEntities(match[1]);
      else if (match[0].startsWith('<w:tab')) line += '\t';
      else if (match[0].startsWith('<w:noBreakHyphen')) line += '-';
      else line += '\n';
    }
    lines.push(line);
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (raw, entity: string) => {
    if (NAMED_ENTITIES[entity]) return NAMED_ENTITIES[entity];
    const code = entity.startsWith('#')
      ? entity.length > 2 && (entity[1] === 'x' || entity[1] === 'X')
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10)
      : Number.NaN;
    try {
      return Number.isNaN(code) ? raw : String.fromCodePoint(code);
    } catch {
      return raw;
    }
  });
}
