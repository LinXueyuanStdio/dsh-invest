import type { Bar, EgressPort } from 'dsh-invest';
import { barsOf, chartResult, QUOTE_HEADERS, readYahoo, record, YahooError } from './parse.ts';
import { chartUrl } from './url.ts';

export const TASI = '^TASI.SR';
const DAY = 86_400_000;

// Yahoo 的 TASI 日线常常只有最新一笔。小时线保留两年，按利雅得当地日期收拢，
// 历史日末最后一笔未必包含收盘集合竞价。没有交易的日期不填值。
export async function tasiDays(port: EgressPort, base?: string): Promise<Bar[]> {
  const url = chartUrl({ symbol: TASI, range: '2y', timeframe: '1h', base });
  const body = await readYahoo(port, url, QUOTE_HEADERS);
  const meta = chartResult(body)?.meta;
  if (!record(meta) || meta.symbol !== TASI || meta.gmtoffset !== 10800 || meta.dataGranularity !== '1h') {
    throw new YahooError('Unexpected TASI hourly series', 'upstream-error');
  }
  const days = new Map<number, Bar>();
  for (const bar of barsOf(body, '1h')) {
    if (Math.min(bar.low, bar.high, bar.open, bar.close) <= 0) continue;
    const eventTime = (Math.floor((bar.eventTime + 10800000) / DAY) * DAY) as Bar['eventTime'];
    const prior = days.get(eventTime);
    days.set(eventTime, {
      eventTime, open: prior?.open ?? bar.open, close: bar.close,
      high: Math.max(prior?.high ?? bar.high, bar.high), low: Math.min(prior?.low ?? bar.low, bar.low),
    });
  }
  return [...days.values()];
}
