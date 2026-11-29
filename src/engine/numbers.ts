/**
 * 金额与数量的可计算抽取：逻辑校验层只认能确定解析的写法，解析不出来就不下结论。
 * 所有偏移都是未经改写的 rawText 索引，供 `Finding.quote === rawText.slice(start, end)` 回查。
 */

export interface Money {
  value: number;
  quote: string;
  start: number;
  end: number;
  /** 万元 / 亿元 之类的量级已在 value 里换算，unit 仅用于展示原始写法。 */
  unit: '元' | '万元' | '亿元';
  /** 同一句里出现的口径限定，缺失为 unknown，绝不臆断。 */
  taxBasis: 'incl_tax' | 'excl_tax' | 'unknown';
}

const CN_DIGIT: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 贰: 2, 两: 2, 三: 3, 叁: 3, 四: 4, 肆: 4,
  五: 5, 伍: 5, 六: 6, 陆: 6, 七: 7, 柒: 7, 八: 8, 捌: 8, 九: 9, 玖: 9,
};
const CN_SMALL: Record<string, number> = { 十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000 };
const CN_BIG: Record<string, number> = { 万: 1e4, 萬: 1e4, 亿: 1e8, 億: 1e8 };

/**
 * 中文数字（含大写）转数值，支持「元／角／分／整」。
 * 解析失败返回 null —— 例如漏字或非法顺序，宁可不判也不猜。
 */
export function parseCnNumber(text: string): number | null {
  let total = 0;
  let section = 0;
  let num: number | null = null;
  let seen = false;

  for (const ch of text) {
    if (ch === '零' || ch === '〇') {
      if (num !== null) section += num;
      num = null;
      seen = true;
      continue;
    }
    if (ch in CN_DIGIT) {
      if (num !== null) return null; // 连续两个数字位（如「伍佰叁」）不是合法写法
      num = CN_DIGIT[ch];
      seen = true;
      continue;
    }
    if (ch in CN_SMALL) {
      const unit = CN_SMALL[ch];
      section += (num ?? 1) * unit;
      num = null;
      seen = true;
      continue;
    }
    if (ch in CN_BIG) {
      const unit = CN_BIG[ch];
      if (unit === 1e8) total = (total + section + (num ?? 0)) * unit;
      else total += (section + (num ?? 0)) * unit;
      section = 0;
      num = null;
      seen = true;
      continue;
    }
    if (ch === '元' || ch === '圆' || ch === '整' || ch === '正' || /\s/.test(ch)) continue;
    if (ch === '角') {
      total += (num ?? 0) / 10;
      num = null;
      continue;
    }
    if (ch === '分') {
      total += (num ?? 0) / 100;
      num = null;
      continue;
    }
    return null; // 含无法识别的字符：整串放弃
  }

  if (!seen) return null;
  const value = total + section + (num ?? 0);
  return value > 0 ? value : null;
}

// 阿拉伯金额两种写法：带单位（元／万元／亿元）或带货币符号（¥1,000,500.00、￥300,150）
const MONEY_RE = /(?:([0-9][0-9,，]*(?:\.[0-9]+)?)\s*(亿元|万元|元|人民币元)|[¥￥]\s*([0-9][0-9,，]*(?:\.[0-9]+)?))/g;
const CN_MONEY_RE = /(人民币)?([零〇一壹二贰两三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万亿萬億]+)\s*(?:元|圆)(?:整|正)?/g;
const CN_NUM = '零〇一壹二贰两三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万萬亿億';
// 「合同总价为人民币壹佰万零伍佰元整」：跳过引导词与大写串之间的引导词，但不能把大写数字本身吃进间隔
const TOTAL_HEAD = '(?:价税合计|合同总价|总金额|总价款|合计|总计|小计|总价)';
const TOTAL_NUM_RE = new RegExp(`${TOTAL_HEAD}[^\\d]{0,12}([0-9][0-9,，]*(?:\\.[0-9]+)?)\\s*(万元|元)`, 'g');
const TOTAL_CN_RE = new RegExp(`${TOTAL_HEAD}[^0-9${CN_NUM}]{0,8}((?:人民币)?[${CN_NUM}]{2,}\\s*(?:元|圆)(?:整|正)?)`, 'g');
const INCL_TAX = /含税|增值税|价税合计|税金|税额/;
const EXCL_TAX = /不含税|未税|净价|税前/;

function taxBasisOf(sentence: string): Money['taxBasis'] {
  if (EXCL_TAX.test(sentence)) return 'excl_tax';
  if (INCL_TAX.test(sentence)) return 'incl_tax';
  return 'unknown';
}

/** 句界：金额口径只在同句内判断，跨句的「不含税」不能污染本句。 */
export function sentenceSpan(text: string, from: number, to: number): [number, number] {
  const edge = /[。；;\r\n]/;
  let s = from;
  while (s > 0 && !edge.test(text[s - 1])) s--;
  let e = to;
  while (e < text.length && !edge.test(text[e])) e++;
  return [s, e];
}

export function sentenceAt(text: string, from: number, to: number): string {
  const [s, e] = sentenceSpan(text, from, to);
  return text.slice(s, e);
}

/** 抽取一段文字里的阿拉伯金额（绝对偏移）。 */
export function extractMoney(rawText: string, from: number, to: number): Money[] {
  const scope = rawText.slice(from, to);
  const out: Money[] = [];
  for (const m of [...scope.matchAll(MONEY_RE)]) {
    // m[1]/m[2] 为「数字 + 单位」写法，m[3] 为「¥/￥ + 数字」写法
    const digits = (m[1] ?? m[3] ?? '').replace(/[,，]/g, '');
    const value = Number(digits);
    if (!Number.isFinite(value) || value <= 0) continue;
    const unit = m[2] === '亿元' ? '亿元' : m[2] === '万元' ? '万元' : '元';
    const multiplier = unit === '亿元' ? 1e8 : unit === '万元' ? 1e4 : 1;
    const start = from + (m.index ?? 0);
    out.push({
      value: value * multiplier,
      quote: m[0],
      start,
      end: start + m[0].length,
      unit,
      taxBasis: taxBasisOf(sentenceAt(rawText, start, start + m[0].length)),
    });
  }
  return out;
}

/** 抽取中文大写金额（仅当写法足够明确时）。 */
export function extractCnMoney(rawText: string, from: number, to: number): Money[] {
  const scope = rawText.slice(from, to);
  const out: Money[] = [];
  for (const m of [...scope.matchAll(CN_MONEY_RE)]) {
    const value = parseCnNumber(m[2]);
    if (value === null) continue;
    const start = from + (m.index ?? 0);
    out.push({
      value,
      quote: m[0],
      start,
      end: start + m[0].length,
      unit: '元',
      taxBasis: taxBasisOf(sentenceAt(rawText, start, start + m[0].length)),
    });
  }
  return out;
}

/** 「N 台，单价 X 元」式条目：数量与单价成对出现才可用于乘法校验。 */
export interface LineItem {
  qty: number;
  unit: string;
  price: Money;
  amount?: Money;
  start: number;
  end: number;
  quote: string;
}

const LINE_RE =
  /([0-9][0-9,，]*)\s*(台|套|件|个|批|组|支|部|箱|吨|米|千克|kg|KW|kW|项)\s*(?:，|,|、)?\s*(?:单价|价格|售价|报价)?\s*(?:为)?\s*(?:人民币|RMB¥|¥)?\s*([0-9][0-9,，]*(?:\.[0-9]+)?)\s*(万元|元)/g;
const AMOUNT_TAIL_RE = /^\s*(?:，|,|、)?\s*(?:行金额|金额|价款|合计|小计|总价)?\s*(?:为)?\s*(?:人民币|RMB¥|¥)?\s*([0-9][0-9,，]*(?:\.[0-9]+)?)\s*(万元|元)/;

/**
 * 从整段匹配里截取「数字 + 分隔空白 + 单位」的原文区间。
 * 直接拼接 `digits + unit` 会丢掉中间的空格，使 `quote !== rawText.slice(start, end)`，
 * 前端按偏移回查时该结论会被当成不可信定位丢弃，所以一律从原文切片。
 */
function unitSpan(
  match: string,
  digits: string,
  unit: string,
  absMatchStart: number,
  searchFrom = 0,
): { quote: string; start: number; end: number } {
  const digitIdx = match.indexOf(digits, searchFrom);
  const endIdx = match.lastIndexOf(unit) + unit.length;
  const quote = match.slice(digitIdx, endIdx);
  const start = absMatchStart + digitIdx;
  return { quote, start, end: start + quote.length };
}

export function extractLineItems(rawText: string, from: number, to: number): LineItem[] {
  const scope = rawText.slice(from, to);
  const out: LineItem[] = [];
  for (const m of [...scope.matchAll(LINE_RE)]) {
    const qty = Number(m[1].replace(/[,，]/g, ''));
    const priceValue = Number(m[3].replace(/[,，]/g, ''));
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(priceValue) || priceValue <= 0) continue;
    const matchStart = from + (m.index ?? 0);
    const price = unitSpan(m[0], m[3], m[4], matchStart, m[0].indexOf(m[2]) + m[2].length);
    const start = matchStart;
    const tail = AMOUNT_TAIL_RE.exec(rawText.slice(start + m[0].length, to));
    let amount: Money | undefined;
    let end = start + m[0].length;
    if (tail && tail[1]) {
      const value = Number(tail[1].replace(/[,，]/g, '')) * (tail[2] === '万元' ? 1e4 : 1);
      const span = unitSpan(tail[0], tail[1], tail[2], start + m[0].length + (tail.index ?? 0));
      amount = { value, ...span, unit: tail[2] as Money['unit'], taxBasis: 'unknown' };
      end = span.end;
    }
    out.push({
      qty,
      unit: m[2],
      price: { value: priceValue * (m[4] === '万元' ? 1e4 : 1), ...price, unit: m[4] as Money['unit'], taxBasis: 'unknown' },
      amount,
      start,
      end,
      quote: rawText.slice(start, end),
    });
  }
  return out;
}

/**
 * 「合计 / 总价 / 价税合计 X 元」形式的汇总金额。
 * 合同总价常写成中文大写（「合同总价为人民币壹佰万零伍佰元整」），
 * 只认阿拉伯数字会让比例核对失去正确基数，所以大写汇总同样抽取。
 */
export function extractTotals(rawText: string, from: number, to: number): Money[] {
  const scope = rawText.slice(from, to);
  const out: Money[] = [];
  const push = (value: number, quote: string, absStart: number, unit: Money['unit']) => {
    out.push({
      value,
      quote,
      start: absStart,
      end: absStart + quote.length,
      unit,
      taxBasis: taxBasisOf(sentenceAt(rawText, absStart, absStart + quote.length)),
    });
  };
  TOTAL_NUM_RE.lastIndex = 0;
  for (const m of [...scope.matchAll(TOTAL_NUM_RE)]) {
    const span = unitSpan(m[0], m[1], m[2], from + (m.index ?? 0));
    push(Number(m[1].replace(/[,，]/g, '')) * (m[2] === '万元' ? 1e4 : 1), span.quote, span.start, m[2] as Money['unit']);
  }
  TOTAL_CN_RE.lastIndex = 0;
  for (const m of [...scope.matchAll(TOTAL_CN_RE)]) {
    const value = parseCnNumber(m[1]);
    if (value === null) continue;
    const absStart = from + (m.index ?? 0) + m[0].indexOf(m[1]);
    if (out.some((t) => absStart < t.end && t.start < absStart + m[1].length)) continue;
    push(value, m[1], absStart, '元');
  }
  return out;
}

/** 「合同总价的 30%，即人民币 X 元」式比例节点。 */
export interface RatioNode {
  ratio: number;
  base?: Money;
  amount?: Money;
  quote: string;
  start: number;
  end: number;
}

const RATIO_RE = /(?:为|是)?\s*(?:合同总价|总价|总金额|价款|金额)?\s*(?:的)?\s*([0-9]{1,3}(?:\.[0-9]+)?)\s*[%％]/g;
const RATIO_AMOUNT_RE = /^\s*(?:[，,、；;]?\s*(?:即|计)?\s*(?:人民币)?\s*)?([0-9][0-9,，]*(?:\.[0-9]+)?)\s*(万元|元)/;

export function extractRatioNodes(rawText: string, from: number, to: number): RatioNode[] {
  const scope = rawText.slice(from, to);
  const out: RatioNode[] = [];
  for (const m of [...scope.matchAll(RATIO_RE)]) {
    const ratio = Number(m[1]) / 100;
    if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 1) continue;
    const start = from + (m.index ?? 0);
    const tail = RATIO_AMOUNT_RE.exec(rawText.slice(start + m[0].length, to));
    let amount: Money | undefined;
    let end = start + m[0].length;
    if (tail && tail[1]) {
      const span = unitSpan(tail[0], tail[1], tail[2], start + m[0].length + (tail.index ?? 0));
      amount = {
        value: Number(tail[1].replace(/[,，]/g, '')) * (tail[2] === '万元' ? 1e4 : 1),
        ...span,
        unit: tail[2] as Money['unit'],
        taxBasis: 'unknown',
      };
      end = span.end;
    }
    out.push({ ratio, amount, quote: rawText.slice(start, end), start, end });
  }
  return out;
}

/** 比较两个金额是否等价：允许 1 元以内的四舍五入误差。 */
export function moneyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1, Math.min(a, b) * 0.0005);
}
