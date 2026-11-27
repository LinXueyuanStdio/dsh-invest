/**
 * 图表标的 → executor 的匹配。
 *
 * 图表的 ticker 是“provider 命名空间 + 交易所写法”，executor 的清单是
 * “venue + marketType + kind”。这里只做纯映射，不读网络、不建会话，方便在
 * jsdom 里直接钉住“同一个 BTCUSDT 为什么选 spot 而不是 perp”。
 *
 * @module dsh-invest/client/chart/executor-match
 */

import { marketOfKey } from '../../shared/invest/identity.ts';
import type { TradingAccount } from '../../shared/trading/index.ts';
import type { ExecutorInfo } from '../trading-api.ts';

export interface ExecutorMatch {
  readonly executor: ExecutorInfo;
  /** live/testnet 必须带账户；paper 自己就是账户。 */
  readonly account?: TradingAccount;
}

const QUOTE_ASSETS = ['FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'DAI', 'BTC', 'ETH', 'BNB', 'USD', 'EUR', 'TRY', 'BRL', 'JPY'] as const;

/** 标的里的 provider 段：`BINANCE:BTCUSDT` → `binance`。 */
export function venueOfSymbol(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? '' : symbol.slice(0, at).trim().toLowerCase();
}

/** 交易用的 `BASE/QUOTE`；去掉 provider 与市场键前缀。 */
export function instrumentOfSymbol(symbol: string): string {
  const at = symbol.indexOf(':');
  let raw = (at < 0 ? symbol : symbol.slice(at + 1)).trim().toUpperCase();
  if (raw === '') return '';
  const keyColon = raw.indexOf(':');
  if (keyColon > 0 && marketOfKey(raw.slice(0, keyColon).toLowerCase()) !== undefined) {
    raw = raw.slice(keyColon + 1).trim();
  }
  if (raw === '') return '';
  if (raw.includes('/')) return raw;
  if (raw.includes('-')) return raw.replaceAll('-', '/');
  for (const quote of QUOTE_ASSETS) {
    if (raw.length > quote.length && raw.endsWith(quote)) return `${raw.slice(0, raw.length - quote.length)}/${quote}`;
  }
  return raw;
}

/**
 * 图表 ticker 里的市场键（`BINANCE:inverse-btc:BTC/USD:BTC` → `inverse-btc`）。
 * 没有市场键时 undefined：`BTCUSDT` 这种写法分不出线性还是反向。
 */
export function marketKeyOfSymbol(symbol: string): string | undefined {
  for (const part of symbol.split(':').map((segment) => segment.trim().toLowerCase())) {
    if (part !== '' && marketOfKey(part) !== undefined) return part;
  }
  return undefined;
}

/**
 * 图表 ticker 暗示的市场。市场键前缀（`inverse-btc:`）优先；没有前缀时按现货。
 *
 * 不把 `BTCUSDT` 猜成永续：Binance 的现货与永续 ticker 本来就同名，猜错会把
 * 一张现货单送进合约账户。
 */
export function marketHintOfSymbol(symbol: string): 'spot' | 'perp' {
  // ticker 可能是 `BINANCE:inverse-btc:BTC/USD:BTC`：venue 在前，市场键在第二段。
  for (const part of symbol.split(':').map((segment) => segment.trim().toLowerCase())) {
    if (part === '') continue;
    const market = marketOfKey(part);
    if (market !== undefined && (market.family === 'perp' || market.family === 'future' || market.family === 'option')) return 'perp';
  }
  return /(?:^|[:_-])perp(?:$|[:_-])/i.test(symbol) ? 'perp' : 'spot';
}

/** 执行器属于现货还是衍生品；账户条按它收窄到图表同一类市场。 */
export function executorMarketOf(executor: ExecutorInfo): 'spot' | 'perp' {
  if (executor.market === 'perp' || executor.kind === 'perp') return 'perp';
  if (executor.marketType !== undefined && marketOfKey(executor.marketType)?.family === 'perp') return 'perp';
  return 'spot';
}

function modeRank(mode: string | undefined): number {
  if (mode === 'live') return 0;
  if (mode === 'testnet') return 1;
  return 2;
}

/**
 * 按标的身份找 executor。venue 必须一致；市场类型只做优先排序，不做硬过滤
 * （provider 可能只暴露一个执行器，硬过滤会让面板空着）。
 *
 * 一个 executor 的每个 live/testnet 账户各出一条，账户条才能真正列出账户；
 * paper 没有独立账户，只用执行器本身一条。
 *
 * @param executors - `/executors` 的清单。
 * @param accounts - 交易账户；live/testnet 必须在其中找到同 executor 的账户。
 * @param symbol - 图表 ticker。
 * @returns 按匹配度排序的候选；空表示这张图没有可下单的执行器。
 */
export function matchingExecutors(executors: readonly ExecutorInfo[], accounts: readonly TradingAccount[], symbol: string): readonly ExecutorMatch[] {
  const venue = venueOfSymbol(symbol);
  if (venue === '') return [];
  const hint = marketHintOfSymbol(symbol);
  const rows: Array<{ match: ExecutorMatch; rank: number }> = [];
  for (const executor of executors) {
    const mode = executor.mode ?? executor.modes[0] ?? executor.id.split(':')[0];
    if (mode === 'backtest') continue;
    const executorVenue = (executor.venue ?? executor.id.split(':')[1] ?? '').toLowerCase();
    if (executorVenue !== venue) continue;
    const books: readonly (TradingAccount | undefined)[] = mode === 'paper'
      ? [undefined]
      : accounts.filter((item) => item.executorId === executor.id && item.mode === mode);
    const rank = (modeRank(mode) * 10) + (executorMarketOf(executor) === hint ? 0 : 1);
    for (const account of books) {
      rows.push({ match: { executor, ...(account === undefined ? {} : { account }) }, rank });
    }
  }
  return rows.sort((left, right) => left.rank - right.rank).map((row) => row.match);
}
