/**
 * 标的目录:活跃市场 → outcome 行。
 *
 * 目录是**按 24h 成交额排序的前几页**,不是全量。理由写在
 * `descriptor.ts` 的 `CATALOG_PAGES`:Gamma 单页上限 100,再多会让图表的预注册
 * 标的表变成几 MB。不在目录里的市场仍可按 ticker 读历史 —— 历史只按 market id
 * 回查,不依赖目录。
 *
 * 失败语义:任何一页失败都让整次枚举失败。返回「半份目录」看起来像「上游真的
 * 没有这些市场」,而搜索框里少一半标的比一条可重试的失败更难发现。
 *
 * @module dsh-invest-provider-polymarket/host/catalog
 */

import type { CatalogFacet, EgressPort, SymbolRow } from 'dsh-invest';
import {
  CATALOG_MAX_OUTCOMES,
  CATALOG_PAGE_SIZE,
  CATALOG_PAGES,
  GAMMA_BASE,
  MARKET_KEY,
} from '../shared/descriptor.ts';
import { errorOfStatus, messageOfBody, PolymarketError } from './errors.ts';
import { parseGammaMarket, parseGammaMarketList, rowsOfMarket, type OutcomeRow } from './parse.ts';
import type { TokenResolver } from './tokens.ts';
import { fetchPredictionEvents, type PredictionEvent } from './events.ts';
import { marketListUrl } from './urls.ts';

/** 读目录的可注入面。 */
export interface CatalogOptions {
  /** Gamma origin(测试/镜像可换)。 */
  readonly base?: string;
  /** 读几页(缺省 {@link CATALOG_PAGES})。 */
  readonly pages?: number;
  /** 把回查结果记进缓存(历史面复用同一个)。 */
  readonly resolver?: TokenResolver;
  /** 诊断出口;某页返回空时不告警(空页是合法停止条件)。 */
  readonly warn?: (message: string) => void;
}

/**
 * 读目录用到的全部 outcome 行。
 *
 * @param port - 宿主唯一出站面(代理 / 并发闸 / 计量都在里面)。
 * @param options - 页数、origin 与 token 缓存。
 * @returns outcome 行(按上游顺序;ticker 去重)。
 * @throws {@link PolymarketError}:429 / 4xx / 5xx / 形状不符(折成 upstream-error)。
 */
export async function fetchMarketRows(
  port: EgressPort,
  options: CatalogOptions = {},
): Promise<readonly OutcomeRow[]> {
  const base = options.base ?? GAMMA_BASE;
  const pages = Math.max(1, Math.floor(options.pages ?? CATALOG_PAGES));
  const rows: OutcomeRow[] = [];
  const seen = new Set<string>();

  for (let page = 0; page < pages; page += 1) {
    const response = await port.fetchJson(marketListUrl(page, base));
    if (response.status !== 200) {
      const message = messageOfBody(response.body);
      const error = errorOfStatus(response.status, 'gamma /markets');
      throw message === undefined ? error : new PolymarketError(error.code, `${error.message}:${message}`);
    }
    let parsed;
    try {
      parsed = parseGammaMarketList(response.body, CATALOG_MAX_OUTCOMES - rows.length);
    } catch (error) {
      throw new PolymarketError(
        'upstream-error',
        `gamma /markets 第 ${String(page + 1)} 页解析失败:${error instanceof Error ? error.message : String(error)}`,
      );
    }
    options.resolver?.remember(parsed.metadata);
    for (const row of parsed.rows) {
      if (seen.has(row.ticker)) continue;
      seen.add(row.ticker);
      rows.push(row);
    }
    // 短页 = 已经到底;继续请求只会拿到空数组(空页是合法停止条件,不是错误)。
    if (parsed.rawCount < CATALOG_PAGE_SIZE) break;
  }
  return rows;
}

/**
 * 把一行折成宿主的标的一行。
 *
 * `description` 是「问题 · outcome」:图表的图例与自选读它,所以它必须自己就
 * 能认出是哪个市场,不能只写 outcome(满屏的 `Yes` 没有信息量)。
 * @param row - outcome 行。
 * @param event - 从 `/events` 拿到的所属事件(嵌套 market 不带 `events` 时用)。
 * @returns `SymbolRow`。
 */
export function symbolRowOf(row: OutcomeRow, event?: PredictionEvent): SymbolRow {
  const eventId = event?.id ?? row.eventId;
  const eventTitle = event?.title ?? row.eventTitle;
  return {
    ticker: row.ticker,
    description: `${row.question} · ${row.outcome}`,
    type: 'prediction',
    outcomeIndex: row.outcomeIndex,
    ...(row.mintick === undefined ? {} : { mintick: row.mintick }),
    ...(row.price === undefined ? {} : { price: row.price }),
    ...(eventId === undefined ? {} : { eventId }),
    ...(eventTitle === undefined ? {} : { eventTitle }),
  };
}

/**
 * 目录切面。
 * @param options - origin、页数与 token 缓存。
 * @returns `catalog` 切面。
 */
export function createPolymarketCatalog(options: CatalogOptions = {}): CatalogFacet {
  return {
    caps: { markets: [MARKET_KEY] },
    async list(_market, port) {
      const [rows, events] = await Promise.all([
        fetchMarketRows(port, options),
        fetchPredictionEvents(port, {
          ...(options.base === undefined ? {} : { base: options.base }),
          pages: 1,
          ...(options.warn === undefined ? {} : { warn: options.warn }),
        }),
      ]);
      const merged = [...rows];
      const indexOfTicker = new Map(merged.map((row, index) => [row.ticker, index]));
      for (const event of new Set(events.values())) {
        for (const record of event.markets) {
          try {
            const market = parseGammaMarket(record);
            if (market === undefined) continue;
            for (const row of rowsOfMarket(market, CATALOG_MAX_OUTCOMES)) {
              const existing = indexOfTicker.get(row.ticker);
              if (existing === undefined) {
                indexOfTicker.set(row.ticker, merged.length);
                merged.push(row);
              } else {
                // 目录页已有同一个 ticker 时以事件行为准，补上 eventId/outcomeIndex。
                merged[existing] = row;
              }
            }
          } catch {
            // 事件里偶发坏 market 不该让整份目录 500。
          }
        }
      }
      return merged.map((row) => symbolRowOf(row, events.get(String(row.marketId))));
    },
  };
}
