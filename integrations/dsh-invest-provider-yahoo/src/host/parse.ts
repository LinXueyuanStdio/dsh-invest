/**
 * 图表响应 → `Bar[]`。
 *
 * 上游的 `indicators.quote[0]` 是**按槽位对齐的四条数组**，非交易时段给 `null`。
 * 四个价里缺一个就丢整行（不补 0：0 是真实价格，补进去会在图上画出一根到底的针）。
 *
 * @module dsh-invest-provider-yahoo/host/parse
 */

import type { Bar, EgressPort } from 'dsh-invest';

const DAY = 86_400_000;

/** 上游明确拒绝时的错误；`kind` 直接喂给 `classifyError`。 */
export class YahooError extends Error {
  constructor(message: string, readonly kind: 'not-covered' | 'upstream-error') {
    super(message);
    this.name = 'YahooError';
  }
}

/** 读一个数，非有限值算缺失。 */
export function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function classifyYahooError(error: unknown) {
  if (error instanceof YahooError) return error.kind;
  if (error instanceof Error && /HTTP 429|rate.?limit/i.test(error.message)) return 'rate-limited' as const;
  return undefined;
}

// 行情和历史使用相同的真实客户端标识，避免宿主运行时的默认标识被当成匿名流量。
export const QUOTE_HEADERS = { 'User-Agent': 'dsh-invest-provider-yahoo/1.0', Accept: 'application/json' };

export async function readYahoo(port: EgressPort, url: string, headers?: Record<string, string>) {
  const response = await port.fetchJson(url, headers ? { headers } : undefined);
  if (response.status === 404) throw new YahooError('Yahoo 不认识这个标的', 'not-covered');
  if (response.status === 429) throw new Error('Yahoo HTTP 429');
  if (response.status !== 200) throw new YahooError(`Yahoo HTTP ${response.status}`, 'upstream-error');
  return response.body;
}

export function chartResult(body: unknown) {
  if (!record(body) || !record(body.chart)) throw new YahooError('Invalid Yahoo chart', 'upstream-error');
  const chart = body.chart;
  const result = chart['result'];
  if (!Array.isArray(result) || result.length === 0) {
    const error = chart['error'];
    if (error !== undefined && error !== null) {
      const details = error as Record<string, unknown>;
      const code = typeof details['code'] === 'string' ? details['code'] : '';
      const description = typeof details['description'] === 'string' ? details['description'] : code;
      throw new YahooError(
        `Yahoo ${code === '' ? '错误' : code}: ${description}`,
        code === 'Not Found' ? 'not-covered' : 'upstream-error',
      );
    }
    if (!Array.isArray(result)) throw new YahooError('Missing chart result', 'upstream-error');
    return undefined;
  }
  if (!record(result[0])) throw new YahooError('Invalid chart result', 'upstream-error');
  return result[0];
}

/** 交易所当地日历日，按契约表示为 UTC 零点。逐根按时区换算以处理夏令时。 */
export function dayOf(meta: unknown): (ms: number) => number {
  const zone = record(meta) && meta.exchangeTimezoneName;
  if (typeof zone !== 'string') return (ms) => Math.floor(ms / DAY) * DAY;
  const date = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: zone,
  });
  return (ms) => Date.parse(date.format(ms) + 'T00:00:00Z');
}

export function barsOf(body: unknown, timeframe: string): Bar[] {
  const first = chartResult(body);
  const timestamps = first?.['timestamp'];
  if (!Array.isArray(timestamps) || timestamps.length === 0) return [];
  const quote = ((first?.['indicators'] as Record<string, unknown> | undefined)?.['quote'] as unknown[] | undefined)?.[0];
  if (quote === undefined || quote === null) return [];
  const series = quote as Record<string, unknown>;
  const column = (name: string): unknown[] => {
    const value = series[name];
    return Array.isArray(value) ? value : [];
  };
  const opens = column('open');
  const highs = column('high');
  const lows = column('low');
  const closes = column('close');
  const volumes = column('volume');

  const calendar = timeframe === '1d' || timeframe === '1w' || timeframe === '1M';
  const localDay = calendar ? dayOf(first?.meta) : undefined;
  const byTime = new Map<number, Bar>();
  for (let index = 0; index < timestamps.length; index += 1) {
    const seconds = numberOf(timestamps[index]);
    const open = numberOf(opens[index]);
    const high = numberOf(highs[index]);
    const low = numberOf(lows[index]);
    const close = numberOf(closes[index]);
    if (seconds === undefined || open === undefined || high === undefined || low === undefined || close === undefined) {
      continue;
    }
    const volume = numberOf(volumes[index]);
    const millis = seconds * 1000;
    if (Math.abs(seconds) >= 1e11) continue;
    let eventTime = localDay ? localDay(millis) : millis;
    if (timeframe === '1w') eventTime -= ((new Date(eventTime).getUTCDay() + 6) % 7) * DAY;
    if (timeframe === '1M') eventTime = new Date(eventTime).setUTCDate(1);
    // Yahoo 会在完整周期柱后附上最新交易日快照，不能覆盖整周或整月的 OHLC。
    if ((timeframe === '1w' || timeframe === '1M') && byTime.has(eventTime)) continue;
    // 上游偶发同一时刻两条（除权/补数），留后出现的那条。
    byTime.set(eventTime, {
      eventTime: eventTime as unknown as Bar['eventTime'],
      open,
      high,
      low,
      close,
      ...(volume === undefined ? {} : { volume }),
    });
  }

  return [...byTime.values()].sort((left, right) => left.eventTime - right.eventTime);
}
