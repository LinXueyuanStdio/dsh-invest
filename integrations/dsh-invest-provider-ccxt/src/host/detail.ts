/**
 * CCXT 盘口 provider:给「标的详情」的 `depth` tab 供长尾加密交易所的五档。
 *
 * 一个 provider 服务全部 ccxt 交易所,交易所 id 就是图表 venue。`accepts` 只认
 * **发现到的**交易所(`apply` 把发现结果灌进一个活集合),所以长尾在发现完成前
 * 保持 not-covered —— 拿一个未注册的 venue 去猜交易所会得到上游错误,比空态更糟。
 *
 * 出站仍走 `ports.fetchJson`:`loadCcxtExchange` 把核心出站面换成 ccxt 的
 * `fetchImplementation`,再调 unified `fetchOrderBook`。ccxt 是可选动态依赖,
 * 本包不新增任何网络依赖。
 *
 * 只实现 `depth`。加密没有公司 F10 / 交易所公告的统一形状,不伪造 `news` /
 * `profile` —— 面板对这两个 tab 显示空态,这是正确答案。
 *
 * @module dsh-invest-provider-ccxt/host/detail
 */

import type {
  DepthLevel,
  DepthSnapshot,
  DetailLive,
  DetailPorts,
  DetailProvider,
  DetailQuery,
  DetailResult,
} from 'dsh-invest';
import { CURATED_IDS } from '../shared/catalog.ts';
import { exchangeIdOfVenue } from '../shared/descriptor.ts';
import { coinbaseTicker, hyperliquidTicker } from './ticker.ts';
import {
  ccxtProxyConfig,
  createClientCache,
  isNotCoveredError,
  isRateLimitedError,
  loadCcxtExchange,
  loadCcxtProExchange,
  type CcxtExchangeLike,
  type CcxtLoader,
} from './venue.ts';

/** 面板默认画五档;交易所给得更多也不展开。 */
const DEPTH_LEVELS = 5;

/** 造 provider 的可注入面。 */
export interface CcxtDetailOptions {
  /**
   * 已发现的交易所 id(每次 `accepts` 重新采样)。
   *
   * 传函数而不是 `Set`:发现是异步的,调用方要能在这之后把长尾补进来。
   * 缺省只认 curated 源 —— 没接发现链的手工构造不会去猜长尾交易所。
   */
  readonly exchanges?: () => Iterable<string>;
  /** 交易所加载器;缺省动态加载 ccxt。测试注入假客户端。 */
  readonly load?: CcxtLoader;
  /** Pro 加载器;`live` 的 watch 方法在 `ccxt.pro`，不是 REST 基类。 */
  readonly loadPro?: CcxtLoader;
  /** 与别的详情 provider 抢同一个 section 时的排序;缺省 200(让位专家源)。 */
  readonly priority?: number;
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 有限数(收 ccxt 的数字与数字字符串);其余 undefined。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/**
 * 一档:价格与数量都必须为正。
 *
 * ccxt 的 amount 是**基础币数量**(不是张/手),与 `DepthLevel.volume` 的定义一致。
 * 零/负/坏档直接丢掉,不补 0 —— 补出来的档位会被读成真实挂单。
 */
function levelsOf(value: readonly unknown[]): DepthLevel[] {
  const levels: DepthLevel[] = [];
  for (const raw of value) {
    if (!Array.isArray(raw) || raw.length < 2) continue;
    const price = numberOf(raw[0]);
    const volume = numberOf(raw[1]);
    if (price === undefined || volume === undefined || price <= 0 || volume <= 0) continue;
    levels.push({ price, volume });
  }
  return levels;
}

/** 计价货币:unified symbol 的 quote 段(`BTC/USDT` / `BTC/USDC:USDC`)。 */
function currencyOf(symbol: string): string | undefined {
  const at = symbol.indexOf('/');
  if (at < 0) return undefined;
  const quote = symbol.slice(at + 1).split(':')[0] ?? '';
  return /^[A-Za-z0-9]{2,10}$/.test(quote) ? quote.toUpperCase() : undefined;
}

/** 解析结果:`snapshot` 与数据点时间分开,后者要进 `DetailResult.asOf`。 */
export interface ParsedCcxtOrderBook {
  readonly snapshot: DepthSnapshot;
  readonly asOf: number;
}

/**
 * 把 ccxt unified `fetchOrderBook` 的响应折成 `DepthSnapshot`。
 *
 * `timestamp` 是交易所给的盘口时间;缺失时退回 `now`(取数时间)并明确不编。
 * 形状不认识(不是对象 / bids/asks 不是数组)返回 undefined,由调用方折成
 * `upstream-error` —— 空数组是合法的「没有档位」,不能和坏响应混为一谈。
 *
 * @param body - `fetchOrderBook` 的返回值。
 * @param now - `timestamp` 缺失时的回退时间。
 * @param symbol - 请求用的 unified symbol(用来给 currency)。
 * @returns 解析结果;形状不认识时 undefined。
 */
export function parseCcxtOrderBook(
  body: unknown,
  now: number,
  symbol?: string,
): ParsedCcxtOrderBook | undefined {
  const record = recordOf(body);
  if (record === undefined) return undefined;
  const bids = record['bids'];
  const asks = record['asks'];
  if (!Array.isArray(bids) || !Array.isArray(asks)) return undefined;
  const stamp = numberOf(record['timestamp']);
  const asOf = stamp !== undefined && stamp > 0 ? stamp : now;
  const currency = symbol === undefined ? undefined : currencyOf(symbol);
  return {
    asOf,
    snapshot: {
      timezone: 'UTC',
      bids: levelsOf(bids),
      asks: levelsOf(asks),
      ...(currency === undefined ? {} : { currency }),
    },
  };
}

/** 失败文案。 */
function messageOf(locale: 'zh' | 'en', zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

/** 上游异常 → 详情错误码。 */
function failureOf(error: unknown, exchange: string, locale: 'zh' | 'en'): DetailResult<never> {
  if (isRateLimitedError(error)) {
    return {
      ok: false,
      code: 'rate-limited',
      message: messageOf(locale, `${exchange} 上游限速，请稍后重试。`, `${exchange} is rate limiting; retry later.`),
      retryable: true,
    };
  }
  if (isNotCoveredError(error)) {
    return {
      ok: false,
      code: 'not-covered',
      message: messageOf(locale, `${exchange} 没有这只标的的盘口。`, `${exchange} has no order book for this symbol.`),
    };
  }
  const detail = error instanceof Error ? error.message : String(error);
  return {
    ok: false,
    code: 'upstream-error',
    message: messageOf(
      locale,
      `${exchange} 盘口读取失败：${detail}`,
      `${exchange} order book failed: ${detail}`,
    ),
    retryable: true,
  };
}

/**
 * ticker → ccxt unified symbol。
 *
 * 只有 Coinbase / Hyperliquid 的旧写法要映射(它们原是核心自带 venue);其余长尾
 * 交易所的 ticker 本来就从 ccxt `symbols()` 来,已是 unified 写法。没有 `/` 的
 * ticker 不认:那多半是另一个市场的代码,不能拿交易所接口去试探。
 */
function symbolOf(exchange: string, raw: string): string | undefined {
  const ticker = raw.trim();
  if (ticker === '' || ticker.length > 128 || /\s/.test(ticker)) return undefined;
  const symbol = exchange === 'coinbase'
    ? coinbaseTicker(ticker)
    : exchange === 'hyperliquid' ? hyperliquidTicker(ticker) : ticker;
  return symbol.includes('/') ? symbol : undefined;
}

/** 已发现交易所的判定;采样函数抛错时按「不知道」处理,`accepts` 不能抛。 */
function knownPredicate(exchanges: CcxtDetailOptions['exchanges']): (id: string) => boolean {
  if (exchanges === undefined) {
    const curated = new Set(CURATED_IDS);
    return (id) => curated.has(id);
  }
  return (id) => {
    try {
      for (const one of exchanges()) {
        if (one.trim().toLowerCase() === id) return true;
      }
    } catch {
      return false;
    }
    return false;
  };
}

/**
 * 造 CCXT 盘口 provider。
 * @param options - 已发现交易所、加载器与优先级。
 * @returns 内部 provider(`id: 'ccxt:depth'`);注册后由 manifest 投影成 `<venue>:detail`。
 */
export function ccxtDetailProvider(options: CcxtDetailOptions = {}): DetailProvider {
  const isKnown = knownPredicate(options.exchanges);
  const load = options.load ?? loadCcxtExchange;
  /**
   * 每个 (出站面, 交易所) 一份客户端:markets 缓存与 ccxt 自己的节流器复用才有意义。
   * provider 实例是跨工作区共享的,所以 key 里**必须**带端口,否则 A 工作区的代理
   * 会被 B 工作区的盘口请求继承。
   */
  const clients = createClientCache(load);
  const proClients = createClientCache(options.loadPro ?? loadCcxtProExchange);
  const clientOf = (exchange: string, ports: DetailPorts): Promise<CcxtExchangeLike> =>
    clients(ports.fetchJson, exchange, ccxtProxyConfig(ports.proxyUrl));
  const proClientOf = (exchange: string, ports: DetailPorts): Promise<CcxtExchangeLike> =>
    proClients(ports.fetchJson, exchange, ccxtProxyConfig(ports.proxyUrl));

  return {
    id: 'ccxt:depth',
    label: { zh: 'CCXT 交易所', en: 'CCXT exchange' },
    priority: options.priority ?? 200,
    accepts: ({ venue, ticker }) => {
      const known = venue.trim().toLowerCase();
      if (known === '' || !isKnown(known)) return false;
      // 判定用 venue id(命名空间里的公共身份),取数用反解析出的交易所 id。
      return symbolOf(exchangeIdOfVenue(known) ?? known, ticker) !== undefined;
    },
    async depth(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<DepthSnapshot>> {
      const venue = query.venue.trim().toLowerCase();
      if (venue === '' || !isKnown(venue)) {
        return {
          ok: false,
          code: 'not-covered',
          message: messageOf(
            query.locale,
            `CCXT 没有发现交易所 ${venue || '(空)'}。`,
            `CCXT has not discovered exchange ${venue || '(empty)'}.`,
          ),
        };
      }
      const exchangeId = exchangeIdOfVenue(venue) ?? venue;
      const symbol = symbolOf(exchangeId, query.ticker);
      if (symbol === undefined) {
        return {
          ok: false,
          code: 'bad-args',
          message: messageOf(
            query.locale,
            `${query.ticker} 不是 ${exchangeId} 的 ccxt 统一标的写法。`,
            `${query.ticker} is not a ccxt unified symbol on ${exchangeId}.`,
          ),
        };
      }

      let exchange: CcxtExchangeLike;
      try {
        exchange = await clientOf(exchangeId, ports);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return {
          ok: false,
          code: 'unavailable',
          message: messageOf(
            query.locale,
            `${exchangeId} 暂时不可用：${detail}`,
            `${exchangeId} is unavailable: ${detail}`,
          ),
          retryable: true,
        };
      }

      if (typeof exchange.fetchOrderBook !== 'function' || exchange.has?.['fetchOrderBook'] === false) {
        return {
          ok: false,
          code: 'not-covered',
          message: messageOf(
            query.locale,
            `${exchangeId} 不提供盘口（fetchOrderBook）。`,
            `${exchangeId} does not provide an order book (fetchOrderBook).`,
          ),
        };
      }

      let body: unknown;
      try {
        body = await exchange.fetchOrderBook(symbol, DEPTH_LEVELS);
      } catch (error) {
        return failureOf(error, exchangeId, query.locale);
      }

      const parsed = parseCcxtOrderBook(body, ports.now(), symbol);
      if (parsed === undefined) {
        return {
          ok: false,
          code: 'upstream-error',
          message: messageOf(
            query.locale,
            `${exchangeId} 的盘口响应不认识。`,
            `${exchangeId} returned an unrecognized order book.`,
          ),
          retryable: true,
        };
      }

      const empty = parsed.snapshot.bids.length === 0 && parsed.snapshot.asks.length === 0;
      return {
        ok: true,
        asOf: parsed.asOf,
        data: {
          ...parsed.snapshot,
          // 两侧都空是「有标的、没挂单」;面板据此画空梯子,而不是当上游故障。
          ...(empty
            ? {
              note: messageOf(
                query.locale,
                '上游盘口两侧都没有档位。',
                'The order book has no levels on either side.',
              ),
            }
            : {}),
        },
      };
    },

    /**
     * CCXT Pro 的原生盘口推送（`watchOrderBook`）。ccxt 自己维护 WS、重连与
     * checksum；这里只把每次 resolve 的完整快照折成 `DepthSnapshot`。
     *
     * 第一次 `watchOrderBook` 失败时返回 undefined，让 `DetailService` 回退到
     * `depth()` 的 REST 轮询 —— 不是每家交易所都有 WS，也不是每只标的都被支持。
     */
    async live(section, query, ports, onResult): Promise<DetailLive | undefined> {
      if (section !== 'depth') return undefined;
      const venue = query.venue.trim().toLowerCase();
      if (venue === '' || !isKnown(venue)) return undefined;
      const exchangeId = exchangeIdOfVenue(venue) ?? venue;
      const symbol = symbolOf(exchangeId, query.ticker);
      if (symbol === undefined) return undefined;

      let exchange: CcxtExchangeLike;
      try {
        exchange = await proClientOf(exchangeId, ports);
      } catch {
        return undefined;
      }
      if (typeof exchange.watchOrderBook !== 'function' || exchange.has?.['watchOrderBook'] !== true) {
        return undefined;
      }

      let closed = false;
      const emit = (body: unknown): void => {
        const parsed = parseCcxtOrderBook(body, ports.now(), symbol);
        if (parsed === undefined) {
          onResult({
            ok: false,
            code: 'upstream-error',
            message: messageOf(
              query.locale,
              `${exchangeId} 的盘口推送形状不认识。`,
              `${exchangeId} pushed an unrecognized order book.`,
            ),
            retryable: true,
          });
          return;
        }
        onResult({ ok: true, asOf: parsed.asOf, data: parsed.snapshot });
      };

      /*
       * 先等第一帧再决定是否交出 handle：首帧就失败（不支持 WS / 标的不存在）时
       * 返回 undefined，让调用方走轮询；交出一个永不产出帧的 handle 会更难诊断。
       */
      let first: unknown;
      try {
        first = await exchange.watchOrderBook(symbol, DEPTH_LEVELS);
      } catch {
        return undefined;
      }
      if (closed) return undefined;
      emit(first);

      void (async () => {
        while (!closed) {
          let body: unknown;
          try {
            body = await exchange.watchOrderBook!(symbol, DEPTH_LEVELS);
          } catch (error) {
            if (!closed) onResult(failureOf(error, exchangeId, query.locale));
            return;
          }
          if (closed) return;
          emit(body);
        }
      })();

      return {
        close() {
          closed = true;
          try {
            const result = exchange.unwatchOrderBook?.(symbol);
            // ccxt 可能返回 rejected promise；关闭路径不能留下未处理的拒绝。
            if (result !== undefined) void Promise.resolve(result).catch(() => {});
          } catch {
            // 已经断开/没订上时 ccxt 可能抛；关闭路径不能反过来打断释放。
          }
        },
      };
    },
  };
}
