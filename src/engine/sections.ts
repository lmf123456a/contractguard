import type { Clause } from '../types/contract';

/**
 * 条款段：一个「第X条」级标题连同其后的点分子条款（3.1、3.2 …）合并成一个检查单元。
 *
 * 解析器按行首编号切分，父标题常单独成为一个只有 6 个字符的空条款（如「第三条 交付」），
 * 子条款被切成独立条目。旧版规则只取「第一个提到该主题的 clause」，于是出现两类漏检：
 * 父标题条款没有正文线索 → 判成「只出现字样」；正文线索落在别的条款（付款条款里的
 * 「验收合格后」）→ 判成实质通过。按段检查才能同时解决定位与覆盖。
 */
export interface Section {
  /** 段落起始条款 id（父标题优先，无父标题时取首个子条款）。 */
  id: string;
  clauseIds: string[];
  /** 段内首个条款与末个条款的偏移，用于把整段引用为原文位置。 */
  start: number;
  end: number;
  heading: string;
  /** 从首个成员 start 到末个成员 end 的原文切片，保证 `text === rawText.slice(start, end)`。 */
  text: string;
}

const ARTICLE_RE = /^[^\S\r\n]*第[^\S\r\n]*[0-9０-９零〇一二三四五六七八九十百千两]+[^\S\r\n]*条/;

export function buildSections(clauses: Clause[], rawText: string): Section[] {
  const groups: Clause[][] = [];
  for (const clause of clauses) {
    const isArticle = ARTICLE_RE.test(clause.heading);
    // 结构区（A00，合同抬头）与顶层点编号自成一段；只有跟在父标题后的子条款并入父段。
    if (isArticle || groups.length === 0 || clause.id === 'A00') groups.push([clause]);
    else groups[groups.length - 1].push(clause);
  }

  return groups.map((members) => {
    const first = members[0];
    const last = members[members.length - 1];
    return {
      id: first.id,
      clauseIds: members.map((m) => m.id),
      start: first.start,
      end: last.end,
      heading: first.heading,
      text: rawText.slice(first.start, last.end),
    };
  });
}

/**
 * 主题锚定打分：标题命中主题词是最强信号（说明该段就是讲这个的），
 * 正文里的主题词只算线索。打分而非 `find` 首个匹配，付款条款里的「验收合格后」
 * 才不会被当成验收条款。
 */
export function scoreSection(section: Section, titleHint: RegExp, bodyHint: RegExp): number {
  const titleHits = countMatches(section.heading, titleHint);
  const bodyHits = countMatches(section.text, bodyHint);
  if (titleHits > 0) return 100 + titleHits * 20 + Math.min(bodyHits, 5);
  if (bodyHits === 0) return 0;
  // 正文顺带提及：低于任何标题命中的分段，避免主题串位
  return Math.min(bodyHits, 5);
}

function countMatches(text: string, re: RegExp): number {
  const withFlag = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let n = 0;
  while (withFlag.exec(text) !== null) n++;
  return n;
}

export interface LocatedSection {
  section: Section;
  score: number;
}

/**
 * 返回与主题相关的段：标题命中的段全部保留，正文顺带提及的段只在没有标题命中时兜底取一段，
 * 且必须带上主题线索本身。这样既不会漏掉分散在多段的同一主题，也不会把「付款条款里的验收」当验收条款。
 */
export function locateSections(sections: Section[], titleHint: RegExp, bodyHint: RegExp): LocatedSection[] {
  const scored = sections
    .map((section) => ({ section, score: scoreSection(section, titleHint, bodyHint) }))
    .filter((s) => s.score > 0);
  const titled = scored.filter((s) => s.score >= 100);
  if (titled.length > 0) return titled.sort((a, b) => a.section.start - b.section.start);
  return scored.sort((a, b) => b.score - a.score).slice(0, 1);
}
