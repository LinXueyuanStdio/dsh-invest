/**
 * 东财代码归一化（venue 先行）。
 *
 * 每个市场一个 venue（`eastmoney.sh` / `.sz` / `.bj`），所以市场由 venue 决定；
 * 裸 6 位代码只校验它是否属于该市场的代码段，**不再跨市场猜**。显式 `sh`/`sz`
 * 前缀仍必须与 venue 的市场一致，否则会打出不存在的 secid。
 *
 * @module dsh-invest-provider-eastmoney/host/symbol
 */

import type { EastmoneyVenueId } from '../shared/descriptor.ts';

/** 东财的市场号：1 = 沪市，0 = 深市（北交所也走 0）。 */
export type EastmoneyMarket = 0 | 1;

/** 归一化结果。 */
export interface EastmoneySymbol {
  /** 裸 6 位代码。 */
  readonly code: string;
  /** 市场号。 */
  readonly market: EastmoneyMarket;
}

/** 显式前缀（大小写不敏感）。 */
const EXPLICIT = /^(sh|sz)(\d{6})$/;

/** 裸 6 位代码。 */
const BARE = /^\d{6}$/;

/** 沪市：基金 5、股票 6、B 股 9、债券 11/12。 */
const SH_SEGMENTS = ['5', '6', '9', '11', '12'] as const;

/** 深市：0/2/3 与 13/15/16/18 段（4/8 归北交所）。 */
const SZ_SEGMENTS = ['0', '2', '3', '13', '15', '16', '18'] as const;

/** 北交所：4/8 段。 */
const BJ_SEGMENTS = ['4', '8'] as const;

/**
 * venue → 市场号。
 * @param venue - `eastmoney.sh` / `.sz` / `.bj`。
 * @returns 市场号；不认识的 venue 为 undefined。
 */
export function marketOfVenue(venue: string): EastmoneyMarket | undefined {
  if (venue === 'eastmoney.sh') return 1;
  if (venue === 'eastmoney.sz' || venue === 'eastmoney.bj') return 0;
  return undefined;
}

/**
 * venue 允许的代码段。
 * @param venue - 已知 venue。
 * @returns 前缀白名单。
 */
function segmentsOf(venue: EastmoneyVenueId): readonly string[] {
  if (venue === 'eastmoney.sh') return SH_SEGMENTS;
  if (venue === 'eastmoney.bj') return BJ_SEGMENTS;
  return SZ_SEGMENTS;
}

/**
 * 把用户写法折成东财的 `(market, code)`。
 *
 * 前缀不能绕过代码段：它只用来核对写法，市场永远由 venue 决定。
 * @param venue - `eastmoney.sh` / `.sz` / `.bj`。
 * @param raw - `600519` / `SH600519` / `sh600519` / `sz159915`。
 * @returns 归一化结果；venue 不认识、代码段不属于该市场、或前缀与市场冲突时为 undefined。
 */
export function eastmoneySymbolOf(venue: string, raw: string): EastmoneySymbol | undefined {
  const market = marketOfVenue(venue);
  if (market === undefined) return undefined;
  const text = raw.trim().toLowerCase();
  const explicit = EXPLICIT.exec(text);
  const code = explicit !== null ? explicit[2]! : text;
  if (!BARE.test(code)) return undefined;
  if (explicit !== null) {
    const prefix = explicit[1]!;
    if ((prefix === 'sh' ? 1 : 0) !== market) return undefined;
  }
  if (!segmentsOf(venue as EastmoneyVenueId).some((segment) => code.startsWith(segment))) return undefined;
  return { code, market };
}

/**
 * 跨 venue 的详情路径用：从裸代码推断市场（不指定 venue）。
 *
 * detail 切面认的是「目标标的」而非本 venue 自己的市场（tencent/sse/szse 上的
 * A 股/场内基金），所以它拿不到东财的 market venue，只能按代码段推断；显式
 * `sh`/`sz` 前缀仍必须与推断出的市场一致。
 * @param raw - `510050` / `SH510050` / `sh510050` / `sz159915`。
 * @returns 归一化结果；代码段不认识或前缀冲突时为 undefined。
 */
export function eastmoneySymbolOfAny(raw: string): EastmoneySymbol | undefined {
  const text = raw.trim().toLowerCase();
  const explicit = EXPLICIT.exec(text);
  const code = explicit !== null ? explicit[2]! : text;
  if (!BARE.test(code)) return undefined;
  const market = segmentsOf('eastmoney.sh').some((segment) => code.startsWith(segment))
    ? 1
    : segmentsOf('eastmoney.sz').some((segment) => code.startsWith(segment)) || segmentsOf('eastmoney.bj').some((segment) => code.startsWith(segment))
      ? 0
      : undefined;
  if (market === undefined) return undefined;
  if (explicit !== null) {
    const prefix = explicit[1]!;
    if ((prefix === 'sh' ? 1 : 0) !== market) return undefined;
  }
  return { code, market };
}

/**
 * 目录里的 `f13`(市场号)→ 是否我们能用的那一半。
 * @param raw - 上游字段。
 * @returns 市场号，或 undefined。
 */
export function marketOfField(raw: unknown): EastmoneyMarket | undefined {
  if (raw === 1 || raw === '1') return 1;
  if (raw === 0 || raw === '0') return 0;
  return undefined;
}
