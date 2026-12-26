import type { DatasetProvider, InvestHostCtx } from 'dsh-invest';
import { BaoClient, BaoError } from './host/client.ts';
import { dayOf, stockCode } from './host/market.ts';
import { baostockManifests, PLUGIN } from './shared/manifest.ts';

export const name = PLUGIN;
export const inject = ['invest'];
export { baostockManifests };

export function baostockDatasets(client = new BaoClient()): DatasetProvider[] {
  const shared = { plugin: name, minIntervalMs: 3_600_000, cacheTtlMs: 3_600_000, readTimeoutMs: 30_000 };
  return [{
    ...shared,
    id: 'baostock:stock-basic',
    title: { zh: '沪深 A 股上市与退市信息', en: 'A-share listings and delistings' },
    params: { ticker: { type: 'string', description: '沪深 A 股代码，省略时读取全部（含退市）' } },
    maxBytes: 2 * 1024 * 1024,
    async read({ port, signal, params }) {
      const code = params.ticker === undefined ? '' : typeof params.ticker === 'string' ? stockCode(params.ticker) : undefined;
      if (code === undefined) throw new BaoError('bad-args', '需要沪深 A 股代码');
      const all = await client.read(port, 'query_stock_basic', [code, ''], signal);
      const rows = all.filter(row => row.type === '1' && stockCode(row.code ?? '') && (!code || row.code === code))
        .map(row => ({
          code: row.code, name: row.code_name, ipoDate: row.ipoDate || null,
          outDate: row.outDate || null, listed: row.status === '1',
        }));
      return { rows };
    },
  }, {
    ...shared,
    id: 'baostock:trade-dates',
    title: { zh: '沪深交易日历', en: 'A-share trading calendar' },
    params: {
      start: { type: 'string', description: '起始日 YYYY-MM-DD' },
      end: { type: 'string', description: '结束日 YYYY-MM-DD（含）' },
    },
    async read({ port, signal, params }) {
      const { start, end } = params;
      if (typeof start !== 'string' || typeof end !== 'string') throw new BaoError('bad-args', '需要 start 和 end');
      try {
        const span = dayOf(end) - dayOf(start);
        if (span < 0 || span > 3660 * 86_400_000) throw new Error();
      } catch {
        throw new BaoError('bad-args', '需要有效的起止日期，范围不超过十年');
      }
      const days = await client.read(port, 'query_trade_dates', [start, end], signal);
      const rows = days.map(row => {
        const date = row.calendar_date ?? '';
        dayOf(date);
        if (date < start || date > end || !['0', '1'].includes(row.is_trading_day ?? '')) {
          throw new BaoError('upstream-error', '交易日历记录无效');
        }
        return { date, trading: row.is_trading_day === '1' };
      });
      return { rows };
    },
  }];
}

export function apply(ctx: InvestHostCtx): void {
  const client = new BaoClient();
  ctx.effect(() => ctx.invest.provideVenues(baostockManifests(client)), 'baostock:venues');
  ctx.effect(() => ctx.invest.provideDatasets(baostockDatasets(client)), 'baostock:datasets');
}
