/**
 * 从 venue 声明的市场键推导市场身份（family + 合约条款）。
 *
 * 为什么单独一层：wire 上的 `/sources` 只给 `markets` / `defaultMarket`，而 Hub
 * 的 subscribe 帧与身份解析要的是 `family`（合约家族还带 contract）。这段推导若
 * 散在 `host-provider`、`market-stream` 与页面里，同一个市场键迟早会被解释成两种
 * 身份 —— 所以只在 {@link marketIdentityOfKey} 里读一次键。
 *
 * 语法与 `shared/invest/identity.ts` 的 `marketKey()` 对称；`marketType` **不**参与
 * 推导（它是发现阶段的粗声明，多市场 venue 上会让 perp 与 spot 撞成同一个 family）。
 *
 * @module dsh-invest/client/chart/venue-market
 */

import { marketOfKey, type ContractSpec, type MarketFamily } from '../../shared/invest/identity.ts';
import type { ProviderVenueInfo } from '../../shared/sources.ts';

/** 市场身份：Hub 订阅与身份解析共用。 */
export interface VenueMarketIdentity {
  readonly family: MarketFamily;
  readonly contract?: ContractSpec;
}

/**
 * 规范市场键 → 市场身份。
 *
 * 语法只在 `shared/invest/identity.ts` 的 {@link marketOfKey} 里读一次：客户端与
 * 宿主各写一份反解析，迟早会对同一个键给出两种身份。这里只做委托。
 * @param key - 规范市场键。
 * @returns 市场身份；语法不认识时 undefined。
 */
export function marketIdentityOfKey(key: string): VenueMarketIdentity | undefined {
  return marketOfKey(key);
}

/**
 * venue 声明的市场键（去空、去重、保序）。
 * @param info - `/sources` 的 venue 投影。
 * @returns 市场键列表。
 */
export function marketKeysOf(info: Pick<ProviderVenueInfo, 'markets'>): readonly string[] {
  const seen = new Set<string>();
  for (const raw of info.markets ?? []) {
    const key = raw.trim();
    if (key !== '') seen.add(key);
  }
  return [...seen];
}

/**
 * 这一行该用哪个市场键：显式选择 → `defaultMarket` → 声明的第一个。
 *
 * 「所选行」在前端只有一个身份（Vela 的 provider 是 venue 级），所以调用方通常
 * 不传 `market`；留这个参数是为了多市场选择器落地后不必再改这里。
 * @param info - `/sources` 的 venue 投影。
 * @param market - 显式选中的市场键。
 * @returns 市场键；venue 没声明市场时 undefined。
 */
export function selectedMarketOf(
  info: Pick<ProviderVenueInfo, 'markets' | 'defaultMarket'>,
  market?: string,
): string | undefined {
  const keys = marketKeysOf(info);
  const wanted = market?.trim();
  if (wanted !== undefined && wanted !== '' && keys.includes(wanted)) return wanted;
  const fallback = info.defaultMarket?.trim();
  if (fallback !== undefined && fallback !== '') return fallback;
  return keys[0];
}

/**
 * venue（+ 可选的市场）→ Hub 订阅用的市场身份。
 * @param info - `/sources` 的 venue 投影。
 * @param market - 显式选中的市场键。
 * @returns 市场身份；没有可用市场声明时 undefined（由协议用缺省）。
 */
export function venueMarketOf(
  info: Pick<ProviderVenueInfo, 'markets' | 'defaultMarket'>,
  market?: string,
): VenueMarketIdentity | undefined {
  const key = selectedMarketOf(info, market);
  return key === undefined ? undefined : marketIdentityOfKey(key);
}


/**
 * 行情面 ticker 自带的市场键（`inverse-btc:BTC/USD:BTC`）→ 市场身份。
 *
 * 迁移后的 ticker 把市场写在最前面，订阅不再需要猜「venue 的默认市场」。
 * 冒号前不是已知市场键时 undefined（`BTC/USD:BTC` 的前缀是交易对）。
 * @param ticker - 行情面 ticker（可带市场键）。
 * @returns 市场身份；没有市场键或认不出时 undefined。
 */
export function marketIdentityOfTicker(ticker: string): VenueMarketIdentity | undefined {
  const colon = ticker.indexOf(':');
  if (colon <= 0) return undefined;
  return marketIdentityOfKey(ticker.slice(0, colon).trim().toLowerCase());
}

/**
 * 行情面 ticker 去掉最前面的市场键（`stock:000002` → `000002`）。
 *
 * 宿主的 `/data/:venue/*` 路由要的是 venue 自己的 ticker，不带市场段；而 Vela 交给
 * provider 的 ticker 是从文档标的里**冒号后**整段（`stock:000002`）。市场段只在它
 * 真是市场键时剥掉：ccxt 的 `BTC/USDT:USDT` 前缀是交易对，必须原样保留。
 * @param ticker - 行情面 ticker（可带市场键）。
 * @returns 不带市场段的 ticker。
 */
export function tickerWithoutMarket(ticker: string): string {
  const colon = ticker.indexOf(':');
  if (colon <= 0) return ticker;
  return marketIdentityOfTicker(ticker) === undefined ? ticker : ticker.slice(colon + 1);
}

/**
 * 文档里的标的（`VENUE[:MARKET]:TICKER`）→ 显示/查名用的裸 ticker。
 *
 * 市场段只在它真是市场键时剥掉：图表文档保存规范写法
 * （`BINANCE:spot:BTC/USDT`、`tencent:stock:000002`），顶栏与详情源只认 ticker。
 * ccxt 的 `BTC/USDT:USDT` 自带冒号，前缀不是市场键，所以原样保留。
 * @param symbol - 文档里的标的。
 * @returns 去掉 venue 与市场段的 ticker。
 */
export function bareTickerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? symbol : tickerWithoutMarket(symbol.slice(at + 1));
}
