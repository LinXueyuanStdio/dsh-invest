import { ashareExchangeOf } from 'dsh-invest-executor-paper';
import type { Bar, HistoryFacet } from 'dsh-invest';
import { BaoClient, BaoError, type Row } from './client.ts';

export type Exchange = 'sh' | 'sz';
export const DAY = 86_400_000;
const SHANGHAI = 8 * 3_600_000;
const FREQUENCIES = {
  '5m': '5', '15m': '15', '30m': '30', '1h': '60', '1d': 'd', '1w': 'w', '1M': 'm',
} as const;

export function stockCode(raw: string): string | undefined {
  const match = /^(?:(sh|sz)\.?)?(\d{6})(?:\.(sh|sz))?$/.exec(raw.trim().toLowerCase());
  if (!match || (match[1] && match[3])) return undefined;
  const ticker = match[2]!;
  const exchange = ashareExchangeOf(ticker)?.toLowerCase();
  if (exchange !== 'sh' && exchange !== 'sz') return undefined;
  return (match[1] ?? match[3] ?? exchange) === exchange ? exchange + '.' + ticker : undefined;
}

export function dayOf(text: string): number {
  const value = Date.parse(text + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(value) || dateOf(value) !== text) {
    throw new BaoError('upstream-error', '日期无效');
  }
  return value;
}

export function dateOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function eventTime(row: Row, frequency: string): number {
  const date = row.date ?? '';
  const day = dayOf(date);
  if (frequency === 'd') return day;
  if (frequency === 'w') return day - (new Date(day).getUTCDay() + 6) % 7 * DAY;
  if (frequency === 'm') return day - (new Date(day).getUTCDate() - 1) * DAY;

  // 上游按北京时间给出收盘时刻 yyyyMMddHHmmssSSS，Bar 使用开盘时刻。
  const time = row.time ?? '';
  if (!/^\d{12}00000$/.test(time) || !time.startsWith(date.replaceAll('-', ''))) {
    throw new BaoError('upstream-error', '分钟线时间无效');
  }
  const hours = Number(time.slice(8, 10));
  const minutes = Number(time.slice(10, 12));
  const end = hours * 60 + minutes;
  const start = end - Number(frequency);
  const open = start < 780 ? 570 : 780;
  if (minutes >= 60 || start < open || end > open + 120 || (start - open) % Number(frequency) !== 0) {
    throw new BaoError('upstream-error', '分钟线不在交易时段内');
  }
  return day + start * 60_000 - SHANGHAI;
}

function numeric(value?: string): number {
  if (!value || !Number.isFinite(Number(value))) throw new BaoError('upstream-error', 'K 线数值无效');
  return Number(value);
}

export function classifyError(error: unknown) {
  if (!(error instanceof BaoError)) return undefined;
  return error.code === 'bad-args' ? 'not-covered' : error.code;
}

export function historyOf(client: BaoClient, exchange: Exchange): HistoryFacet {
  return {
    caps: {
      timeframes: Object.keys(FREQUENCIES) as (keyof typeof FREQUENCIES)[],
      pageSize: 2000, adjust: ['none', 'qfq', 'hfq'], planes: { stock: 'stock:cn' },
    },
    classifyError,
    async fetch({ series, from, to = Date.now(), limit = 500 }, port) {
      const code = stockCode(series.symbol);
      const frequency = FREQUENCIES[series.timeframe as keyof typeof FREQUENCIES];
      const adjust = { none: '3', qfq: '2', hfq: '1' }[series.adjust ?? 'none'];
      if (!code?.startsWith(exchange + '.') || typeof frequency !== 'string' || typeof adjust !== 'string') {
        throw new BaoError('not-covered', '不支持该交易所、标的、周期或复权方式');
      }
      if (!Number.isFinite(to) || (from !== undefined && (!Number.isFinite(from) || from > to))
          || !Number.isInteger(limit) || limit < 1) throw new BaoError('bad-args', '行情窗口无效');

      // 分钟线的查询边界只能精确到交易日。给长假留出余量，按 eventTime 再裁剪。
      const count = Math.min(limit, 2000);
      const intraday = Number.isFinite(Number(frequency));
      const days = intraday ? Math.ceil(count * Number(frequency) / 240) * 2
        : count * (frequency === 'm' ? 32 : frequency === 'w' ? 8 : 2);
      const start = Math.max(Date.UTC(1990, 0, 1), from ?? to - (days + 14) * DAY);
      if (to < start) return { bars: [] };
      const fields = (intraday ? 'date,time' : 'date') + ',code,open,high,low,close,volume,amount'
        + (frequency === 'd' ? ',tradestatus' : '');
      const offset = intraday ? SHANGHAI : 0;
      const rows = await client.market(port, 'query_history_k_data_plus', [
        code, fields, dateOf(start + offset), dateOf(to + offset), frequency, adjust,
      ]);
      const bars = new Map<number, Bar>();
      for (const row of rows) {
        if (row.code !== code) throw new BaoError('upstream-error', '行情代码不一致');
        if (row.tradestatus === '0') continue;
        const at = eventTime(row, frequency);
        if (at < start || at > to) continue;
        bars.set(at, {
          eventTime: at as Bar['eventTime'],
          open: numeric(row.open), high: numeric(row.high), low: numeric(row.low), close: numeric(row.close),
          // 与 A 股历史行情一致，量按手、额按元。
          volume: numeric(row.volume) / 100, amount: numeric(row.amount),
        });
      }
      return { bars: [...bars.values()].sort((a, b) => a.eventTime - b.eventTime).slice(-count) };
    },
  };
}
