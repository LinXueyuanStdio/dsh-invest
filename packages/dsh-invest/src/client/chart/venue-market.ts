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

import type { ContractSpec, MarketFamily } from '../../shared/invest/identity.ts';
import type { ProviderVenueInfo } from '../../shared/sources.ts';

/** 市场身份：Hub 订阅与身份解析共用。 */
export interface VenueMarketIdentity {
  readonly family: MarketFamily;
  readonly contract?: ContractSpec;
}

/** 没有合约条款的家族；其余家族必须能从键里读回合约。 */
const NON_CONTRACT_FAMILIES: ReadonlySet<string> = new Set([
  'spot', 'margin', 'stock', 'etf', 'fund', 'fx',
]);

/** `YYYYMMDD` → epoch ms（UTC）；不是八位日期时 undefined。 */
function expiryOf(day: string | undefined): number | undefined {
  if (day === undefined || !/^\d{8}$/.test(day)) return undefined;
  const at = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)));
  return Number.isFinite(at) ? at : undefined;
}

/** 合约的 `margin` 轴只认这两个值。 */
function marginOf(value: string | undefined): 'linear' | 'inverse' | undefined {
  return value === 'linear' || value === 'inverse' ? value : undefined;
}

/**
 * 规范市场键 → 市场身份。
 *
 * 只认 `marketKey()` 写出来的语法：
 *  - 非合约家族直接映射（`spot` / `stock` / `etf` …）；
 *  - `linear-<settle>` / `inverse-<settle>` → `perp` + contract；
 *  - `future-<margin>-<settle>-<YYYYMMDD>` → `future` + contract；
 *  - `option-<margin>-<settle>-<YYYYMMDD>-<strike>-<C|P>` → `option` + contract。
 * 读不回时 undefined：宁可让协议用缺省，也不猜一个家族。
 * @param key - 规范市场键。
 * @returns 市场身份；语法不认识时 undefined。
 */
export function marketIdentityOfKey(key: string): VenueMarketIdentity | undefined {
  const value = key.trim();
  if (value === '') return undefined;
  if (NON_CONTRACT_FAMILIES.has(value)) return { family: value as MarketFamily };
  const parts = value.split('-');
  if (parts[0] === 'future') {
    const margin = marginOf(parts[1]);
    const settle = parts[2];
    const expiry = expiryOf(parts[3]);
    if (parts.length !== 4 || margin === undefined || settle === undefined || settle === '' || expiry === undefined) {
      return undefined;
    }
    return { family: 'future', contract: { margin, settle, expiry } };
  }
  if (parts[0] === 'option') {
    const margin = marginOf(parts[1]);
    const settle = parts[2];
    const expiry = expiryOf(parts[3]);
    const strike = Number(parts[4]);
    const right = parts[5] === 'C' ? 'call' : parts[5] === 'P' ? 'put' : undefined;
    if (parts.length !== 6 || margin === undefined || settle === undefined || settle === ''
      || expiry === undefined || !Number.isFinite(strike) || strike <= 0 || right === undefined) {
      return undefined;
    }
    return { family: 'option', contract: { margin, settle, expiry, strike, right } };
  }
  const margin = marginOf(parts[0]);
  const settle = parts[1];
  if (parts.length !== 2 || margin === undefined || settle === undefined || settle === '') return undefined;
  return { family: 'perp', contract: { margin, settle } };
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
