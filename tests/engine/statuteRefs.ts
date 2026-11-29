/**
 * 引擎允许引用的全部条文线索，取自仓库里的静态声明（风险模式表、执行器常量、规则包 JSON）。
 * 用途是卡住「运行时拼法条」：结论里出现的任何《××法》第 N 条都必须能在源码里逐字找到，
 * 这样每条依据都能人工回溯核对，也不会出现凭算术拼出来的假条文编号。
 *
 * 用 Vite 的原文模块导入而不是文件系统，测试就不依赖运行目录，也不需要 Node 类型。
 */
const SOURCE_MODULES = import.meta.glob('../../src/{engine,data}/**/*.{ts,json}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const LITERAL = /['"`]([^'"`\n]*《[^'"`\n]*》[^'"`\n]*)['"`]/g;

let cached: Set<string> | undefined;

export function declaredStatuteRefs(): Set<string> {
  if (cached) return cached;
  const sources = Object.values(SOURCE_MODULES);
  // 扫不到源码时集合为空，断言会「全都不在声明表里」或误判为无依据，必须显式失败
  if (sources.length === 0) throw new Error('未载入引擎与规则包源码，无法核对法律依据的静态声明');
  const refs = new Set<string>();
  for (const code of sources) {
    for (const m of code.matchAll(LITERAL)) refs.add(m[1]);
  }
  cached = refs;
  return refs;
}

/** 引用形状：《法律名》第N条（可跟顿号列举的其他条号），不允许「相关规定」这类无法核对的写法。 */
export const REF_SHAPE = /^《[^》\n]{2,40}》第[0-9一二三四五六七八九十百]{1,12}条(?:、第?[0-9一二三四五六七八九十百]{1,12}条)*(?:（[^）\n]*）)?$/;
