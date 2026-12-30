import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { ApiError, invalid, items, malformed, object, type Row } from './api-client.ts';
import { onlyKeys, validateQuery } from './params.ts';
import { shanghaiDate, text } from './research.ts';

// 每个状态都要读。场景选源只会选中一家，不能把同一市场的不同状态当作候选源。
async function collect(
  source: DatasetProvider, ctx: DatasetReadContext, queries: Row[], key: string,
) {
  const records = new Map<string, Row>();
  let failure: ApiError | undefined;
  let completed = 0;
  for (const params of queries) {
    ctx.signal.throwIfAborted();
    try {
      const rows = items(await source.read({ ...ctx, params }));
      // 先校验整批，避免失败批次的前几行泄漏到其他状态的部分结果中。
      const entries = rows.map(row => {
        const id = text(row[key]);
        if (!id) malformed();
        return { id, row };
      });
      for (const { id, row } of entries) {
        // 切换状态时两张表可能短暂重叠，保留先前已披露的日期和价格。
        const record = records.get(id) ?? {};
        for (const [field, value] of Object.entries(row)) {
          if (value != null && value !== '') record[field] = value;
        }
        records.set(id, record);
      }
      completed++;
    } catch (error) {
      ctx.signal.throwIfAborted();
      if (!(error instanceof ApiError) || error.code === 'bad-args' || error.code === 'unconfigured') throw error;
      failure = error;
      if (error.code === 'rate-limited') break;
    }
  }
  if (!completed && failure) throw failure;
  return { records: [...records.values()], partial: !!failure };
}

export function calendarDatasets(raw: DatasetProvider[]): DatasetProvider[] {
  const lookup = (id: string) => raw.find(source => source.id === 'ths:api-' + id)!;
  const ipo = lookup('ipo');
  const hk = lookup('hk-ipo');
  const fund = lookup('fund-offerings');
  const common = { minIntervalMs: 600_000, cacheTtlMs: 60_000, classifyError: ipo.classifyError };
  return [
    {
      ...common, id: 'ths:api-ipo-calendar',
      title: { zh: '同花顺 · 沪深京新股日历', en: 'HiThink · Mainland IPO calendar' },
      params: { from: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 100 } },
      async read(ctx) {
        onlyKeys(ctx.params, ['from', 'limit']);
        const { from = shanghaiDate(Date.now())!, limit = 100 } = ctx.params;
        if (typeof from !== 'string' || typeof limit !== 'number' || !Number.isInteger(limit)
          || limit < 1 || limit > 100) invalid('Invalid IPO window');
        validateQuery('', { from });
        const queries = ['upcoming', 'subscribable', 'awaiting_listing']
          .flatMap(status => ['sh_sz', 'bj'].map(market => ({ market, status })));
        const { records, partial } = await collect(ipo, ctx, queries, 'ticker');
        const rows = records.map(r => ({
          name: r.name, ticker: r.ticker, subscriptionCode: text(r.subscription_code),
          applyDate: text(r.subscription_date), listingDate: text(r.listing_date),
          issuePrice: r.issue_price,
        })).filter(r => (r.applyDate ?? '') >= from || (r.listingDate ?? '') >= from)
          .sort((a, b) => (a.applyDate ?? a.listingDate!).localeCompare(b.applyDate ?? b.listingDate!));
        return { from, rows: rows.slice(0, limit), count: rows.length, partial };
      },
    },
    {
      ...common, id: 'ths:api-hk-ipo-calendar',
      title: { zh: '同花顺 · 港股新股日历', en: 'HiThink · HK IPO calendar' },
      async read(ctx) {
        onlyKeys(ctx.params, []);
        const { records, partial } = await collect(hk, ctx,
          [{ status: 'subscribable' }, { status: 'awaiting_listing' }], 'issue_code');
        const rows = records.filter(r => r.subscription_end_date || r.listing_date).map(r => ({
          issueCode: r.issue_code, name: r.name, closeDate: r.subscription_end_date,
          listingDate: r.listing_date, price: text(r.issue_price_text) ?? r.issue_price, entryFee: r.entry_fee,
        }));
        return { rows, partial };
      },
    },
    {
      ...common, id: 'ths:api-fund-calendar',
      title: { zh: '同花顺 · 基金募集日历', en: 'HiThink · Fund offering calendar' },
      async read(ctx) {
        onlyKeys(ctx.params, []);
        const { records, partial } = await collect(fund, ctx,
          [{ subscribe: 'active' }, { subscribe: 'upcoming' }], 'thscode');
        const rows = records.map(r => ({
          code: r.thscode, startDate: shanghaiDate(r.subscription_start_ms), endDate: shanghaiDate(r.subscription_end_ms),
        }));
        return { rows, partial };
      },
    },
  ];
}

// 发现卡按申购日展示，不能把已申购的待上市记录排在今日申购之前。
export function subscriptions(value: unknown) {
  if (!object(value) || typeof value.from !== 'string') malformed();
  const from = value.from;
  const rows = items(value, 'rows').filter(r => typeof r.applyDate === 'string' && r.applyDate >= from);
  return { ...value, rows, count: rows.length };
}
