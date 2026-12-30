import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { recentSessions } from '../../../../packages/dsh-invest/src/shared/venue-session.ts';
import { SINA_STOCK_CLOCK } from '../../../../integrations/dsh-invest-provider-sina/src/shared/stock.ts';

export const SLUG = 'intraday-five-day';
const SYMBOL = 'sina.cn:sh600519';

interface FakeBar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
  readonly quoteVolume: number;
}

function fakeHistory(now: number) {
  // 多喂一场：5 日深度请求会带一小时缓冲，真实历史里同样会多出前一日的尾巴。
  const sessions = recentSessions(SINA_STOCK_CLOCK, now, 6);
  const minute: FakeBar[] = [];
  const daily: FakeBar[] = [];
  let price = 1500;
  for (const session of sessions) {
    const dayStart = minute.length;
    const offsets: number[] = [];
    for (let index = 0; index < 120; index += 1) offsets.push(index);
    // 09:30–11:30 之后午休 90 分钟，再到 13:00–15:00。
    for (let index = 0; index < 120; index += 1) offsets.push(210 + index);
    for (const offset of offsets) {
      const open = price;
      const close = price + 0.02 + (offset % 5) * 0.01;
      const high = Math.max(open, close) + 0.03;
      const low = Math.min(open, close) - 0.03;
      minute.push({
        time: session.start + offset * 60_000,
        open,
        high,
        low,
        close,
        volume: 100 + offset,
        quoteVolume: (100 + offset) * close,
      });
      price = close;
    }
    const dayBars = minute.slice(dayStart);
    daily.push({
      time: session.start,
      open: dayBars[0]!.open,
      high: Math.max(...dayBars.map((bar) => bar.high)),
      low: Math.min(...dayBars.map((bar) => bar.low)),
      close: dayBars[dayBars.length - 1]!.close,
      volume: dayBars.reduce((sum, bar) => sum + bar.volume, 0),
      quoteVolume: 0,
    });
  }
  function aggregate(size: number): FakeBar[] {
    const bars: FakeBar[] = [];
    for (let index = 0; index < minute.length; index += size) {
      const group = minute.slice(index, index + size);
      const first = group[0]!;
      const last = group[group.length - 1]!;
      const volume = group.reduce((sum, bar) => sum + bar.volume, 0);
      bars.push({
        time: first.time,
        open: first.open,
        high: Math.max(...group.map((bar) => bar.high)),
        low: Math.min(...group.map((bar) => bar.low)),
        close: last.close,
        volume,
        quoteVolume: group.reduce((sum, bar) => sum + bar.quoteVolume, 0),
      });
    }
    return bars;
  }
  // 开市时段内当前场的 end 是 15:00（未来），图表请求的 to 只会到 now。
  return {
    byTimeframe: new Map([['1m', minute], ['5m', aggregate(5)], ['15m', aggregate(15)], ['1h', aggregate(60)]]),
    daily,
    span: {
      from: sessions[Math.max(0, sessions.length - 5)]!.start,
      to: Math.min(sessions[sessions.length - 1]!.end, now),
    },
  };
}

export async function seed(mode: 'kline' | 'fiveDay' = 'kline', slug = SLUG): Promise<void> {
  const fiveDay = mode === 'fiveDay';
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'sina.cn', ticker: 'sh600519' },
    symbol: SYMBOL,
    timeframe: fiveDay ? '5' : '60',
    ...(fiveDay ? {
      priceStyle: 'dsh-intraday-5d',
      intradayPrevious: { priceStyle: 'line', timeframe: '15' },
    } : {}),
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday Five Day',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'sina.cn',
        timeframe: fiveDay ? '5' : '60',
        priceStyle: fiveDay ? 'dsh-intraday-5d' : 'candles',
        bars: 300,
        watermark: true,
        replayWatermark: true,
        indicatorTitles: true,
        indicatorValues: true,
        statuslineParts: { logo: true, name: true, market: true, ohlc: true, change: true },
        drawings: { version: 1, drawings: [] },
        indicators: { manifest: [], natives: [] },
      }],
      activeCellId: 'c1',
      timeframeFavorites: ['1', '15', '60', '240', 'D', 'W'],
      panels: { open: '' },
    },
  };
  await mkdir(join(charts, slug), { recursive: true });
  await writeFile(join(charts, slug, 'chart.json'), JSON.stringify(document, null, 2));
}

export async function mockHistory(page: Page, delay?: (timeframe: string) => Promise<void | 'empty'>, targetTicker = 'sh600519'): Promise<{ limits: number[]; urls: string[]; span: { from: number; to: number } }> {
  const { byTimeframe, daily, span } = fakeHistory(Date.now());
  const limits: number[] = [];
  const urls: string[] = [];
  await page.route('**/dsh-invest/router/history*', async (route) => {
    const url = new URL(route.request().url());
    const timeframe = url.searchParams.get('timeframe') ?? '1m';
    const result = url.searchParams.get('ticker') === targetTicker ? await delay?.(timeframe) : undefined;
    if (timeframe === '1d') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, asOf: Date.now(), data: { bars: daily } }),
      });
    }
    const limit = Number(url.searchParams.get('limit') ?? '300');
    limits.push(limit);
    urls.push(url.toString());
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    let bars = result === 'empty' ? [] : byTimeframe.get(timeframe) ?? [];
    if (from !== null) bars = bars.filter((bar) => bar.time >= Number(from));
    if (to !== null) bars = bars.filter((bar) => bar.time <= Number(to));
    if (bars.length > limit) bars = bars.slice(-limit);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, asOf: Date.now(), data: { bars } }),
    });
  });
  await page.route('**/dsh-invest/data/sina.cn/symbol*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      ...(new URL(route.request().url()).searchParams.get('ticker') === 'sh600036'
        ? { ticker: 'sh600036', description: '招商银行' }
        : { ticker: 'sh600519', description: '贵州茅台' }),
      type: 'equity',
      market: 'stock',
      clock: SINA_STOCK_CLOCK,
    }),
  }));
  return { limits, urls, span };
}
