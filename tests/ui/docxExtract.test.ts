import { describe, expect, it } from 'vitest';
import { extractDocxText, xmlToPlainText } from '../../src/components/docxExtract';

const enc = (s: string) => new TextEncoder().encode(s);

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 最小 ZIP 构造器：仅测试用，CRC 置零（被测解析器不依赖 CRC 定位数据）。declaredSize 可造假以测炸弹防护。 */
function buildZip(files: { name: string; data: Uint8Array; method: 0 | 8; declaredSize?: number }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = enc(f.name);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(10, f.method, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    parts.push(local, f.data);
    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, f.method, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.declaredSize ?? f.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    centrals.push(cd);
    offset += local.length + f.data.length;
  }
  const cdStart = offset;
  let cdSize = 0;
  for (const c of centrals) cdSize += c.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  const out = new Uint8Array(cdStart + cdSize + 22);
  let p = 0;
  for (const c of [...parts, ...centrals, eocd]) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

const DOC_XML =
  '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
  '<w:p><w:r><w:t>虚构设备采购合同</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t>甲方应向乙方支付</w:t></w:r><w:r><w:tab/><w:t>人民币 1,032,000 元 &amp; 含税</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t>第一行</w:t></w:r><w:r><w:br/><w:t>第二行</w:t></w:r></w:p>' +
  '<w:p><w:r><w:lastRenderedPageBreak/><w:t>第三条 验收</w:t></w:r></w:p>' +
  '</w:body></w:document>';

const EXPECTED = '虚构设备采购合同\n甲方应向乙方支付\t人民币 1,032,000 元 & 含税\n第一行\n第二行\n第三条 验收';

describe('B-P0-02 DOCX 本地提取', () => {
  it('store（未压缩）ZIP 中读取 word/document.xml 并提取纯文本', async () => {
    const zip = buildZip([{ name: 'word/document.xml', data: enc(DOC_XML), method: 0 }]);
    expect(await extractDocxText(zip)).toBe(EXPECTED);
  });

  it('deflate-raw 压缩的 document.xml 同样解压提取', async () => {
    const raw = enc(DOC_XML);
    const zip = buildZip([{ name: 'word/document.xml', data: await deflateRaw(raw), method: 8 }]);
    expect(await extractDocxText(zip)).toBe(EXPECTED);
  });

  it('忽略无关条目（如 [Content_Types].xml），只取正文', async () => {
    const zip = buildZip([
      { name: '[Content_Types].xml', data: enc('<Types/>'), method: 0 },
      { name: 'word/document.xml', data: enc(DOC_XML), method: 0 },
    ]);
    expect(await extractDocxText(zip)).toBe(EXPECTED);
  });

  it('缺少 word/document.xml 时给出明确错误', async () => {
    const zip = buildZip([{ name: 'word/settings.xml', data: enc('<w:settings/>'), method: 0 }]);
    await expect(extractDocxText(zip)).rejects.toThrow(/word\/document\.xml/);
  });

  it('非 ZIP 字节直接拒绝', async () => {
    await expect(extractDocxText(enc('this is not a zip file at all......'))).rejects.toThrow(/DOCX|ZIP/);
  });

  it('空正文文档不返回空串而是报错', async () => {
    const zip = buildZip([
      { name: 'word/document.xml', data: enc('<w:document><w:body><w:p/><w:p/></w:body></w:document>'), method: 0 },
    ]);
    await expect(extractDocxText(zip)).rejects.toThrow(/没有可提取的正文/);
  });

  it('ZIP 炸弹防护①：中央目录声明解压后 30MB 直接拒绝', async () => {
    const zip = buildZip([
      { name: 'word/document.xml', data: enc(DOC_XML), method: 8, declaredSize: 30 * 1024 * 1024 },
    ]);
    await expect(extractDocxText(zip)).rejects.toThrow(/超过 20MB 上限/);
  });

  it('ZIP 炸弹防护②：声明造假、实际解压超 20MB 时流式截断中止', async () => {
    const huge = enc('x'.repeat(21 * 1024 * 1024));
    const compressed = await deflateRaw(huge);
    const zip = buildZip([
      { name: 'word/document.xml', data: compressed, method: 8, declaredSize: 1000 },
    ]);
    await expect(extractDocxText(zip)).rejects.toThrow(/超过 20MB 上限/);
  });
});

describe('WordprocessingML 文本抽取纯函数', () => {
  it('解码命名与数字实体', () => {
    const xml = '<w:p><w:r><w:t>A &lt;B&gt; &#x9996;&#39046;&#37038; &#x7B2C;&#x4E00;条 &unknown;</w:t></w:r></w:p>';
    expect(xmlToPlainText(xml)).toBe('A <B> 首领邮 第一条 &unknown;');
  });

  it('跳过域代码与修订标记文本，只取正文 run', () => {
    const xml =
      '<w:p><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:delText>删除内容</w:delText></w:r><w:r><w:t>正文</w:t></w:r></w:p>';
    expect(xmlToPlainText(xml)).toBe('正文');
  });

  it('连续空段落压缩为一个空行', () => {
    const xml = '<w:p/><w:p/><w:p/><w:p><w:r><w:t>标题</w:t></w:r></w:p><w:p/><w:p/><w:p><w:r><w:t>正文</w:t></w:r></w:p>';
    expect(xmlToPlainText(xml)).toBe('标题\n\n正文');
  });
});
