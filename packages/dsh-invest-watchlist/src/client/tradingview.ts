/**
 * TradingView 自选列表(纯文本导出)的解析。
 *
 * ## 只映射宿主真能报价的交易所
 *
 * 映射是**精确**的:BINANCE / COINBASE / HYPERLIQUID / FX 四个前缀换成宿主的
 * venue id,ticker 统一大写;A 股的 SSE / SZSE / BSE 都映射到 `tencent`(它们的
 * 代码本身已经带了 sh/sz/bj 的语义)。别的交易所(如 `NASDAQ:AAPL`)不是一个
 * 「暂时取不到行情」的标的,而是一个宿主根本没有的 venue —— 放进去只会在表里留
 * 一行永远空白的价格。所以它按跳过处理,由界面把数量报给用户。
 *
 * ## skipped 的语义
 *
 * 空行与 `#` 注释、表头不计数:它们不携带标的,把分节标题算进「跳过」会让一个
 * 五处分节的正常文件报告「跳过 5」。其余每种「这一行没变成新标的」都计一次 ——
 * 未知交易所、坏行、重复行。重复行也计:标的确实已经在结果里,但用户少看到的是
 * 一行文件内容,静默吞掉它就违反「导入不能悄悄少一行」。
 *
 * ## 纯字符串
 *
 * 不碰 `document`、不发请求:选文件与写文档属于界面层,解析可以单独钉住每一种
 * 坏输入。导出可能是逐行 ticker、CSV 或 TSV,所以只读每行的**第一个单元格**。
 *
 * @module dsh-invest-watchlist/client/tradingview
 */

/** 一次解析的结果。 */
export interface TradingViewParse {
  /** 去重后的 instrumentId,保持文件里的先后顺序。 */
  readonly instrumentIds: string[];
  /** 没有变成新标的的行数(不含空行、注释与表头)。 */
  readonly skipped: number;
}

/**
 * TradingView 的交易所前缀 → 宿主 venue id。
 *
 * 键大写:比较前把前缀统一大写,于是 `binance:` / `Binance:` 都命中,而表本身
 * 只有四个键 —— 新增一个交易所必须同时确认宿主能报价它,不是加一行字符串。
 */
const VENUES: Readonly<Record<string, string>> = Object.freeze({
  BINANCE: 'binance',
  COINBASE: 'coinbase',
  HYPERLIQUID: 'hyperliquid',
  FX: 'fx',
  // TradingView 的 A 股交易所前缀;腾讯的 symbol 由 ticker 前缀/首位数字决定。
  SSE: 'tencent',
  SZSE: 'tencent',
  BSE: 'tencent',
});

/**
 * 表头行的首列(小写比较)。
 *
 * `#` 开头的分节标题已经由注释规则吃掉;这里挡的是导出成 CSV 时那行列名,
 * 它长得像标的但没有交易所前缀,不该被报成「跳过 1」。
 */
const HEADER_CELLS: ReadonlySet<string> = new Set([
  'symbol',
  'symbols',
  'ticker',
  'tickers',
  'instrument',
  'name',
  'watchlist',
]);

/**
 * ticker 的合法字符。
 *
 * 只排除明显不是 ticker 的东西(空格、第二个冒号、`$` 等):写太严会拒掉交易所
 * 的合法后缀(`.P`、`-USD`),而写太松会把 CSV 的第二列当成 ticker。首字符不能是
 * 分隔符,避免 `,BTCUSDT` 这种空交易所的行靠 trim 混过去。
 */
const TICKER = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** 一行里的单元格分隔符:导出可能是 CSV 或 TSV。 */
const CELL_SEPARATOR = /[,\t;]/;

/**
 * 取一行的第一个单元格。
 *
 * 整行被引号包住(`"BINANCE:BTCUSDT"`)与带名字的 CSV 行(`"BINANCE:BTCUSDT",BTC`)
 * 都从这里过。引号没闭合时返回 undefined(坏行),而不是把剩下的引号当 ticker。
 * @param line - 已 trim 的非空行。
 * @returns 单元格文本;引号坏掉时 undefined。
 */
function firstCell(line: string): string | undefined {
  const quote = line[0];
  if (quote === '"' || quote === "'") {
    const end = line.indexOf(quote, 1);
    if (end < 0) return undefined;
    return line.slice(1, end);
  }
  const end = line.search(CELL_SEPARATOR);
  return end < 0 ? line : line.slice(0, end);
}

/**
 * 解析一份 TradingView 自选导出。
 *
 * 解析永不抛错:一份全是坏行的文件返回空数组加一个等于行数的 `skipped`,界面
 * 据此提示,而不是让导入按钮炸掉。
 * @param text - 导出文件的全文(可带 BOM、CRLF、引号与注释)。
 * @returns 去重后的 instrumentId 与跳过的行数。
 */
export function parseTradingViewList(text: string): TradingViewParse {
  const instrumentIds: string[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const raw of text.split(/\r\n|\r|\n/)) {
    // BOM 只该出现在文件头,但按行剥掉是无害的:它不可能出现在合法 ticker 里。
    const line = raw.replace(/^\uFEFF/, '').trim();
    if (line === '') continue;
    if (line.startsWith('#') || line.startsWith('//')) continue;

    const cell = firstCell(line);
    if (cell === undefined) {
      skipped += 1;
      continue;
    }
    const symbol = cell.trim();
    if (HEADER_CELLS.has(symbol.toLowerCase())) continue;

    const colon = symbol.indexOf(':');
    if (colon < 0) {
      skipped += 1;
      continue;
    }
    const venue = VENUES[symbol.slice(0, colon).trim().toUpperCase()];
    const ticker = symbol.slice(colon + 1).trim().toUpperCase();
    if (venue === undefined || !TICKER.test(ticker)) {
      skipped += 1;
      continue;
    }

    const id = `${venue}:${ticker}`;
    if (seen.has(id)) {
      skipped += 1;
      continue;
    }
    seen.add(id);
    instrumentIds.push(id);
  }

  return { instrumentIds, skipped };
}
