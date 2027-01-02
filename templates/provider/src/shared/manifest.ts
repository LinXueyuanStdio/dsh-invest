import type { Bar, QuoteTarget, VenueManifest } from 'dsh-invest';

// Vela 的 PROVIDER:TICKER 语法接受下划线，脚手架已替换包名中的连字符。
const venue = '__venue__';
const ticker = 'SAMPLE';
const dayMs = 86_400_000;
const pageSize = 365;
const listingDay = Date.UTC(2000, 0, 1) / dayMs;

// 按 UTC 日序号生成虚构价格，翻页和重复查询同一天得到相同的值。
function closeOf(day: number): number {
  return Math.round((100 + 8 * Math.sin(day / 8) + 2 * Math.cos(day)) * 100) / 100;
}

function dailyBar(day: number): Bar {
  const open = closeOf(day - 1);
  const close = closeOf(day);
  return {
    eventTime: (day * dayMs) as Bar['eventTime'],
    open, close,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    volume: 1000 + day % 100,
  };
}

function covers(target: QuoteTarget): boolean {
  return target.venue === venue && target.ticker === ticker
    && (target.market === undefined || target.market === 'stock');
}

export const manifest: VenueManifest = {
  id: venue,
  display: { zh: '__slug__ 离线示例', en: '__slug__ offline sample' },
  assetClass: 'equity',
  marketType: 'stock',
  markets: [{
    family: 'stock',
    display: { zh: '模拟股票', en: 'Synthetic stocks' },
    symbols: [ticker],
  }],
  facets: {
    catalog: {
      caps: { names: true, static: true, staticRevision: '1' },
      async list(market) {
        return market === 'stock' ? [{ ticker, description: '虚构标的 · Synthetic sample' }] : [];
      },
    },
    history: {
      // 禁止自动选源把教学数据当作真实行情，图表用显式的场所与代码读取。
      caps: { timeframes: ['1d'], adjust: ['none'], pageSize, synthetic: true },
      async fetch({ series, from, to, limit }) {
        if (series.venue !== venue || series.family !== 'stock' || series.symbol !== ticker
          || series.timeframe !== '1d' || (series.adjust ?? 'none') !== 'none') {
          throw new RangeError('Only unadjusted daily SAMPLE bars are available');
        }
        // 截取闭区间内最新的一页，按时间升序返回。上市前和未来窗口都是合法空页。
        const now = Date.now();
        const last = Math.floor(Math.min(to ?? now, now) / dayMs);
        const count = Math.min(limit ?? pageSize, pageSize);
        const first = Math.max(listingDay, Math.ceil((from ?? 0) / dayMs), last - count + 1);
        const bars: Bar[] = [];
        for (let day = first; day <= last; day++) bars.push(dailyBar(day));
        return { bars };
      },
      classifyError(error) {
        return error instanceof RangeError ? 'not-covered' : 'upstream-error';
      },
    },
    quote: {
      caps: {},
      async quote(targets) {
        const asOf = Date.now();
        const bar = dailyBar(Math.floor(asOf / dayMs));
        const rows = targets.filter(covers).map(target => ({
          ...target, price: bar.close, prevClose: bar.open, volume: bar.volume, timestamp: bar.eventTime,
        }));
        return { rows, missing: targets.filter(target => !covers(target)), asOf };
      },
    },
  },
};
