import type { Bar, BarSource, InstrumentFile, LakeFacet, MarketCalendar, VenueManifest } from 'dsh-invest';

const DAY = 86_400_000;

/** 湖用标的作目录名。Windows 设备名和尾点也要可逆转义。 */
function lakeSymbol(ticker: string): string {
  const encoded = encodeURIComponent(ticker).replace(/\.+$/, (dots) => '%2E'.repeat(dots.length));
  if (!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(encoded)) return encoded;
  return '%' + encoded.charCodeAt(0).toString(16) + encoded.slice(1);
}

interface DailyLakeOptions {
  readonly weightPerMinute: number;
  /** 仅当上游能明确区分空窗口与请求失败时启用。 */
  readonly emptyIsVerified?: boolean;
  /** 落盘价格必须跨下载窗口保持同一基准。 */
  readonly adjust?: 'none' | 'hfq';
}

/** 单市场插件显式接入。协议、鉴权、复权和交易日期的解析留在原 history 切面。 */
export function withDailyLake(manifest: VenueManifest, options: DailyLakeOptions): VenueManifest {
  const { id, markets, facets } = manifest;
  const market = markets[0];
  const { catalog, history } = facets;
  if (!market || markets.length !== 1 || facets.lake || !catalog || !history?.caps.timeframes.includes('1d')) {
    throw new TypeError(`${id}: daily lake requires a single market with catalog and daily history`);
  }
  const { family: marketType, symbols, clock } = market;
  const accepts = (ticker: string) => 'matches' in symbols ? symbols.matches(ticker) : symbols.includes(ticker);
  const calendar: MarketCalendar = clock
    ? { timezone: clock.timezone, sessions: clock.sessions, holidays: clock.holidays ?? [], weekdaysOnly: true }
    : { timezone: 'UTC', sessions: [{ open: '00:00', close: '24:00' }], holidays: [] };
  const common = { id, marketTypes: [marketType], kinds: ['trade'] as const, calendar, timeframes: ['1d'] as const };
  const adjust = options.adjust ?? (history.caps.adjust.includes('none') ? 'none' : history.caps.adjust[0]);
  if (!adjust || !history.caps.adjust.includes(adjust)) throw new TypeError(`${id}: unsupported adjustment basis`);
  const pageSize = Math.min(90, history.caps.pageSize);
  const lake: LakeFacet = {
    caps: {
      markets: [marketType], kinds: common.kinds, weightPerMinute: options.weightPerMinute,
      calendars: { [marketType]: calendar },
    },
    map: { venue: id, marketType, ticker: lakeSymbol, canonical: decodeURIComponent },
    create(port) {
      const bars: BarSource = {
        ...common,
        limits: { weightPerMinute: options.weightPerMinute, cost: () => 1, maxWindowMs: pageSize * DAY - 1 },
        emptyIsVerified: options.emptyIsVerified ?? false,
        async listInstruments() {
          const instruments = new Map<string, InstrumentFile>();
          for (const row of await catalog.list(marketType, port)) {
            if (!accepts(row.ticker)) continue;
            const symbol = lakeSymbol(row.ticker);
            instruments.set(symbol, {
              schemaVersion: 1, venue: id, marketType, symbol, status: row.status ?? 'TRADING',
              ...(row.description ? { name: row.description } : {}),
              listings: [{ validFrom: 0 }],
            });
          }
          return [...instruments.values()];
        },
        async fetchBars(request) {
          const symbol = decodeURIComponent(request.symbol);
          if (request.venue !== id || request.marketType !== marketType || request.kind !== 'trade'
            || request.tf !== '1d' || !accepts(symbol)) {
            throw new TypeError(`${id}: unsupported daily series`);
          }
          // 湖的 to 是最后一根的起点；上游可能用盘中时间或排他的结束时间。
          // 按毫秒倒切多页时，左端可能刚过前一天零点；该根属于前一页。
          const from = Math.ceil(request.from / DAY) * DAY;
          if (from > request.to) return { records: [] };
          const to = Math.floor(request.to / DAY) * DAY + DAY - 1;
          const limit = Math.min(pageSize, request.limit, (to - from + 1) / DAY);
          const { bars } = await history.fetch({
            series: { venue: id, family: marketType, symbol, timeframe: '1d', kind: 'trade', adjust },
            from, to, limit,
          }, port);
          const byDate = new Map<number, Bar>();
          for (const bar of bars) {
            if (bar.eventTime >= from && bar.eventTime <= to) byDate.set(bar.eventTime, bar);
          }
          return { records: [...byDate.values()].sort((a, b) => a.eventTime - b.eventTime) };
        },
        classifyError(error) {
          const code = history.classifyError?.(error);
          if (code === 'rate-limited') return { kind: 'rate-limit' };
          if (code === 'not-covered' || error instanceof URIError) return { kind: 'fatal' };
          return { kind: 'transient' };
        },
      };
      return { ...common, bars };
    },
  };
  return { ...manifest, facets: { ...facets, lake } };
}
