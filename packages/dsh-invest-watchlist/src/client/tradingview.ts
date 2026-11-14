/**
 * TradingView 自选列表(纯文本导出)的解析。
 *
 * ## 只映射宿主真能报价的交易所
 *
 * 解析优先读**调用方给的 `/sources` 投影**:源的 `id` 与 `aliases` 就是
 * TradingView 前缀（大小写不敏感）。所以插件新装的 provider（例如 `NASDAQ`、
 * `FMP`）不必改这张表，只要它在 `/sources` 里声明了对应的 id/alias。
 *
 * `VENUES` 只是**缺省**：内核不内置交易所，导入面板也可能在 `/sources` 回来
 * 之前被使用。缺省表里的 BINANCE / COINBASE / HYPERLIQUID / FX 与 A 股的
 * SSE / SZSE / BSE（都映射到 `tencent`，代码本身已经带了 sh/sz/bj 的语义）
 * 在没有任何动态源时仍然可用。
 *
 * 两边都不认的前缀（如 `UNKNOWN:AAPL`）仍按跳过处理：那是一个宿主根本没有的
 * venue，放进去只会在表里留一行永远空白的价格。由界面把数量报给用户。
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
 * `/sources` 里解析前缀需要的字段。
 *
 * 故意只声明最小形状:解析器不该依赖 watchlist 的 `WatchlistSourceInfo`，
 * 这样测试可以直接给字面量，调用方也能传任意来源。
 */
export interface TradingViewVenue {
  /** 宿主 venue / 源 id。 */
  readonly id: string;
  /** 旧 provider 段或交易所前缀；与 `id` 一起参与前缀匹配。 */
  readonly aliases?: readonly string[];
}

/**
 * TradingView 的交易所前缀 → 宿主 venue id（缺省表）。
 *
 * 只在动态 `/sources` 投影里找不到前缀时使用。键大写:比较前把前缀统一大写,
 * 于是 `binance:` / `Binance:` 都命中。新增的交易所优先靠 `/sources` 的
 * id/aliases 解析,不要再往这张表里加。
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
 * 把 `/sources` 投影折成「大写前缀 → venue id」。
 *
 * 分两遍：先登记所有 `id`，再登记 `aliases`。同一条源里 id 是规范名；跨源时
 * 精确 id 也比别人的旧别名更有资格认领这个前缀。空串一律跳过。
 * @param venues - 当前源的 id/aliases；缺省时返回空表。
 * @returns 前缀映射。
 */
function venueMapOf(venues: readonly TradingViewVenue[] | undefined): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  const add = (prefix: string, id: string): void => {
    const key = prefix.trim().toUpperCase();
    if (key !== '' && !map.has(key)) map.set(key, id);
  };
  for (const venue of venues ?? []) {
    const id = venue.id.trim();
    if (id !== '') add(id, id);
  }
  for (const venue of venues ?? []) {
    const id = venue.id.trim();
    if (id === '') continue;
    for (const alias of venue.aliases ?? []) add(alias, id);
  }
  return map;
}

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
 * @param venues - 当前 `/sources` 的 id/aliases；匹配前缀时优先于缺省表。
 * @returns 去重后的 instrumentId 与跳过的行数。
 */
export function parseTradingViewList(text: string, venues?: readonly TradingViewVenue[]): TradingViewParse {
  const instrumentIds: string[] = [];
  const seen = new Set<string>();
  const dynamicVenues = venueMapOf(venues);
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
    const prefix = symbol.slice(0, colon).trim().toUpperCase();
    const venue = dynamicVenues.get(prefix) ?? VENUES[prefix];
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
