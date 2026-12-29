import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import baostock from '../../../../../integrations/dsh-invest-provider-baostock/src/shared/holidays.json' with { type: 'json' };
import { A_SHARE_HOLIDAYS as eastmoney } from '../../../../../integrations/dsh-invest-provider-eastmoney/src/host/facets.ts';
import { futuManifests } from '../../../../../integrations/dsh-invest-provider-futu/src/shared/manifest.ts';
import { A_SHARE_HOLIDAYS as infoway } from '../../../../../integrations/dsh-invest-provider-infoway/src/shared/calendars.ts';
import { A_SHARE_HOLIDAYS as klineshare } from '../../../../../integrations/dsh-invest-provider-klineshare/src/host/holidays.ts';
import { SINA_STOCK_CLOCK } from '../../../../../integrations/dsh-invest-provider-sina/src/shared/stock.ts';
import { sseMarkets } from '../../../../../integrations/dsh-invest-provider-sse/src/host/facets.ts';
import { createSseEtfDriver } from '../../../../../integrations/dsh-invest-provider-sse/src/host/lake.ts';
import { szseMarkets } from '../../../../../integrations/dsh-invest-provider-szse/src/host/facets.ts';
import { createSzseEtfDriver } from '../../../../../integrations/dsh-invest-provider-szse/src/host/lake.ts';
import { FEED_CLOCK } from '../../../../../integrations/dsh-invest-provider-tdx/src/shared/venue.ts';
import { tencentMarkets } from '../../../../../integrations/dsh-invest-provider-tencent-finance/src/host/facets.ts';
import { createTencentStockDriver } from '../../../../../integrations/dsh-invest-provider-tencent-finance/src/host/lake.ts';
import ths from '../../../../../integrations/dsh-invest-provider-ths/src/shared/holidays.json' with { type: 'json' };
import { A_SHARE_HOLIDAYS as tickdb } from '../../../../../integrations/dsh-invest-provider-tickdb/src/host/holidays.ts';
import { A_SHARE_HOLIDAYS as tushare } from '../../../../../integrations/dsh-invest-provider-tushare/src/shared/descriptor.ts';
import { CN_MARKET_HOLIDAYS as yahoo } from '../../../../../integrations/dsh-invest-provider-yahoo/src/shared/calendar.ts';
import { calendarGaps } from '../../../src/host/feed/gaps.ts';
import { openLakeCache } from '../../../src/host/lake/cache.ts';
import { readCalendar } from '../../../src/host/lake/calendar.ts';
import { resolveCoverage } from '../../../src/host/lake/coverage.ts';
import { lastClosedBar, marketOfDriver } from '../../../src/host/lake/market.ts';
import { seriesDir, tailPath } from '../../../src/host/lake/paths.ts';
import { appendTail } from '../../../src/host/lake/tail.ts';
import { openWindows } from '../../../src/shared/venue-session.ts';
import { cleanupTempLakes, tempLake } from './helpers.ts';

// https://www.sse.com.cn/disclosure/dealinstruc/closed/c/c_20261224_10842072.shtml
// https://www.szse.cn/English/services/trading/calendar/
const closed = [
  '01-01', '02-05', '02-08', '02-09', '02-10', '02-11', '02-12', '04-05',
  '05-03', '05-04', '05-05', '06-09', '09-15', '10-01', '10-04', '10-05', '10-06', '10-07',
].map(day => '2027-' + day);

const futu = futuManifests();
function futuHolidays(id: string) {
  return futu.find(venue => venue.id === id)!.markets[0]!.clock?.holidays;
}
const snapshots = {
  baostock, eastmoney, infoway, klineshare, ths, tickdb, tushare, yahoo,
  sina: SINA_STOCK_CLOCK.holidays,
  tdx: FEED_CLOCK.holidays,
  tencent: tencentMarkets()[0]!.clock?.holidays,
  sse: sseMarkets()[0]!.clock?.holidays,
  szse: szseMarkets()[0]!.clock?.holidays,
  'futu.sh': futuHolidays('futu.sh'),
  'futu.sz': futuHolidays('futu.sz'),
};

describe('沪深股票与 ETF 默认日历', () => {
  it('2026 年国庆节后 10 月 8 日恢复交易', () => {
    for (const [id, holidays] of Object.entries(snapshots)) {
      expect(holidays, id).toContain('2026-10-07');
      expect(holidays, id).not.toContain('2026-10-08');
    }
  });

  it('各源的 2027 年工作日休市表与交易所公告逐日一致', () => {
    for (const [id, holidays] of Object.entries(snapshots)) {
      expect(holidays?.filter(day => day.startsWith('2027-')), id).toEqual(closed);
    }
  });

  it('沪深春节假期不套用到港美股', () => {
    for (const id of ['futu.hk', 'futu.us']) {
      expect(futuHolidays(id) ?? []).not.toContain('2027-02-12');
    }
  });

  afterEach(cleanupTempLakes);
  it.each([
    {
      create: createTencentStockDriver, clock: tencentMarkets()[0]!.clock, marketType: 'stock', symbol: '600519',
      body: { code: 0, data: { sh600519: { qfqday: [['2027-01-04', '10', '11', '12', '9', '100']] } } },
    },
    {
      create: createSseEtfDriver, clock: sseMarkets()[0]!.clock, marketType: 'etf', symbol: '510050',
      body: { code: '510050', kline: [[20270104, 10, 12, 9, 11, 100]] },
    },
    {
      create: createSzseEtfDriver, clock: szseMarkets()[0]!.clock, marketType: 'etf', symbol: '159915',
      body: { code: '0', data: { code: '159915', picupdata: [['2027-01-04', '10', '11', '9', '12', '1', '10', 100, 1000]] } },
    },
  ])('$symbol 元旦及周末无缺口，1 月 4 日收盘后应有日线', async ({ create, clock, marketType, symbol, body }) => {
    const from = Date.UTC(2027, 0, 1);
    const monday = Date.UTC(2027, 0, 4);
    const close = Date.parse('2027-01-04T15:00:00+08:00');
    const range = { from, to: close };
    const windows = openWindows(clock, range, 'regular');
    expect(calendarGaps(range, windows, [monday], 86_400_000)).toEqual([]);
    expect(calendarGaps(range, windows, [], 86_400_000)).toHaveLength(1);

    let now = close - 1;
    const driver = create(async () => ({ status: 200, body }), () => now);
    const market = marketOfDriver(driver, marketType);
    const key = { venue: driver.id, marketType, symbol, kind: 'trade', tf: '1d' } as const;
    const request = { ...key, from, to: monday, limit: 4 };
    expect(lastClosedBar(market, '1d', now)).toBe(Date.UTC(2026, 11, 31));
    expect((await driver.fetchBars(request)).records).toEqual([]);
    now = close;
    expect(lastClosedBar(market, '1d', now)).toBe(monday);
    const { records } = await driver.fetchBars(request);
    expect(records.map(bar => bar.eventTime)).toEqual([monday]);

    const root = await tempLake();
    const calendar = await readCalendar(root, key, market.calendar);
    const warn = () => {};
    const cache = openLakeCache({ path: join(root, 'lake.sqlite'), lakeRoot: root, now: () => close, warn });
    try {
      expect(await resolveCoverage({ root, cache, calendar, warn }, key, range)).toMatchObject([
        { from, to: monday - 1, status: 'closed' },
        { from: monday, to: close, status: 'missing' },
      ]);
      await mkdir(seriesDir(root, key), { recursive: true });
      await appendTail(tailPath(root, key), records);
      expect(await resolveCoverage({ root, cache, calendar, warn }, key, range)).toMatchObject([
        { from, to: monday - 1, status: 'closed' },
        { from: monday, to: close, status: 'covered' },
      ]);
    } finally {
      cache.close();
    }
  });
});
