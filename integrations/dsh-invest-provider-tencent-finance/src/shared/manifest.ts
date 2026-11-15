/**
 * 腾讯的 manifest：一个身份 + 两个切面。
 *
 * 腾讯还有行情湖驱动与详情 provider 两个面；它们不在 M1 的 manifest 里，
 * 已随 manifest 注册；lake 不再单独注入。
 *
 * @module dsh-invest-provider-tencent-finance/shared/manifest
 */

import type { DataKind, DetailFacet, LakeFacet, Timeframe, VenueManifest } from 'dsh-invest';
import { tencentCatalogFacet, tencentHistoryFacet, tencentMarkets } from '../host/facets.ts';
import { tencentDetailProvider } from '../host/detail.ts';
import { createTencentStockDriver, LAKE_CALENDAR } from '../host/lake.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

/** 盘口 detail 切面：复用旧 provider 的解析。 */
function detailOf(): DetailFacet {
  const provider = tencentDetailProvider();
  return {
    caps: { sections: ['depth'] },
    priority: provider.priority ?? 100,
    accepts: (ref) => provider.accepts({ venue: ref.venue, ticker: ref.symbol }),
    depth: (q, port) => provider.depth!(q, {
      fetchJson: port.fetchJson,
      now: Date.now,
      warn: (message: string) => console.warn(`[dsh-invest-provider-tencent-finance] ${message}`),
    }),
  };
}

/** 湖切面：A 股交易时段日历 + 1 请求/秒的保守权重。 */
function tencentLakeFacet(): LakeFacet {
  return {
    caps: { markets: ['stock'], kinds: ['trade'], weightPerMinute: 60, calendars: { stock: LAKE_CALENDAR } },
    map: { venue: SOURCE_ID, marketType: 'stock' },
    create(port) {
      const bars = createTencentStockDriver(port.fetchJson as never);
      // `create()` 的对象是核心读市场元数据的那一层；只把 bars 放进去会丢掉
      // `timeframes`，UI 就会按核心的 11 档默认值显示。
      const driver: {
        readonly id: string;
        readonly marketTypes: readonly string[];
        readonly kinds: readonly DataKind[];
        readonly timeframes: readonly Timeframe[];
        readonly bars: typeof bars;
      } = {
        id: bars.id,
        marketTypes: bars.marketTypes,
        kinds: bars.kinds,
        timeframes: bars.timeframes,
        bars,
      };
      return driver;
    },
  };
}

/**
 * 腾讯的注册项。
 * @returns 单元素数组（一个 venue 一份 manifest）。
 */
export function tencentManifests(): readonly VenueManifest[] {
  return [{
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'equity',
    marketType: 'stock',
    order: 10,
    // 自选/TradingView 导入的交易所前缀（`SSE:600519` / `SZSE:000001` / `BSE:430047`）
    // 只认源声明过的 id/aliases；缺了这段，删掉客户端静态表后这些导入会解析不出来。
    aliases: ['SSE', 'SZSE', 'BSE'],
    markets: tencentMarkets(),
    facets: {
      catalog: tencentCatalogFacet(),
      history: tencentHistoryFacet(),
      lake: tencentLakeFacet(),
      detail: detailOf(),
    },
  }];
}
