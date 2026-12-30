import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { CHART_BASE, PLUGIN_NAME } from '../shared/descriptor.ts';
import { classifyYahooError, numberOf, readYahoo, record, YahooError } from './parse.ts';
import { datasetSymbol } from './symbol.ts';

const income = [
  'TotalRevenue', 'OperatingRevenue', 'CostOfRevenue', 'GrossProfit', 'OperatingExpense', 'TotalExpenses',
  'OperatingIncome', 'InterestExpense', 'EBIT', 'EBITDA', 'NormalizedEBITDA', 'PretaxIncome', 'TaxProvision',
  'NetIncome', 'NetIncomeCommonStockholders', 'BasicEPS', 'DilutedEPS',
];
const balance = [
  'TotalAssets', 'CurrentAssets', 'CashAndCashEquivalents', 'Inventory', 'NetPPE',
  'TotalLiabilitiesNetMinorityInterest', 'CurrentLiabilities', 'StockholdersEquity', 'TotalDebt', 'NetDebt',
];
const cashflow = [
  'OperatingCashFlow', 'InvestingCashFlow', 'FinancingCashFlow', 'CapitalExpenditure',
  'FreeCashFlow', 'CashDividendsPaid', 'RepurchaseOfCapitalStock',
];
const periods = { annual: '12M', quarterly: '3M', trailing: 'TTM' };
const common = { plugin: PLUGIN_NAME, classifyError: classifyYahooError };

function invalid(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

async function results(ctx: DatasetReadContext, path: string, key: 'timeseries' | 'finance') {
  ctx.signal.throwIfAborted();
  const body = await readYahoo(ctx.port, CHART_BASE + path, {
    'User-Agent': 'dsh-invest-provider-yahoo/1.0', Accept: 'application/json',
  });
  ctx.signal.throwIfAborted();
  const data = record(body) ? body[key] : undefined;
  if (!record(data) || data.error || !Array.isArray(data.result)) throw new Error('Invalid Yahoo ' + key);
  const rows: unknown[] = data.result;
  const objects = rows.filter(record);
  if (rows.length && !objects.length) throw new YahooError('Invalid Yahoo ' + key + ' rows', 'upstream-error');
  return objects;
}

interface Report {
  readonly asOfDate: string;
  readonly periodType: string;
  readonly currency: string;
  readonly values: Record<string, number>;
}

export const financials: DatasetProvider = {
  ...common, id: 'yahoo:financials',
  title: { zh: '公司财报主要科目', en: 'Financial statement highlights' },
  description: {
    zh: '按报告期和币种汇总利润、资产负债及现金流科目。报告期末不代表公告日。',
    en: 'Income, balance sheet and cash flow by period and currency. Period ends are not publication dates.',
  },
  minIntervalMs: 3600_000, cacheTtlMs: 3600_000,
  params: {
    symbol: { type: 'string', description: 'Yahoo equity symbol, e.g. AAPL or 0700.HK' },
    period: { type: 'string', enum: Object.keys(periods), default: 'annual' },
    statement: { type: 'string', enum: ['all', 'income', 'balance', 'cashflow'], default: 'all' },
  },
  async read(ctx) {
    const { period = 'annual', statement = 'all' } = ctx.params;
    const symbol = datasetSymbol(ctx.params.symbol);
    if (!symbol || symbol.startsWith('^') || symbol.includes('=')) invalid('Expected a Yahoo equity symbol');
    if (period !== 'annual' && period !== 'quarterly' && period !== 'trailing') invalid('Invalid fiscal period');
    if (statement !== 'all' && statement !== 'income' && statement !== 'balance' && statement !== 'cashflow')
      invalid('Invalid statement');
    if (period === 'trailing' && statement === 'balance') invalid('Balance sheets are point-in-time snapshots');
    const groups = { income, balance: period === 'trailing' ? [] : balance, cashflow };
    const fields = statement === 'all' ? Object.values(groups).flat() : groups[statement];
    const requested = new Map(fields.map((field) => [period + field, field]));
    const now = Math.floor(Date.now() / 1000);
    const query = new URLSearchParams({
      symbol, type: [...requested.keys()].join(','), period1: String(now - 6 * 366 * 86400), period2: String(now),
    });
    const series = await results(ctx,
      '/ws/fundamentals-timeseries/v1/finance/timeseries/' + encodeURIComponent(symbol) + '?' + query, 'timeseries');
    const reports = new Map<string, Report>();
    const available = new Set<string>();
    for (const row of series) {
      const meta = row.meta;
      if (!record(meta) || !Array.isArray(meta.symbol) || meta.symbol[0] !== symbol || !Array.isArray(meta.type)) continue;
      const key: unknown = meta.type[0];
      if (typeof key !== 'string') continue;
      const field = requested.get(key);
      const points = row[key];
      if (!field || !Array.isArray(points)) continue;
      for (const point of points) {
        if (!record(point) || point.periodType !== periods[period] || !record(point.reportedValue)) continue;
        const { asOfDate, currencyCode: currency } = point;
        const value = numberOf(point.reportedValue.raw);
        if (value === undefined || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)
          || typeof asOfDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)
          || !Number.isFinite(Date.parse(asOfDate)) || new Date(asOfDate).toISOString().slice(0, 10) !== asOfDate) continue;
        const id = asOfDate + '/' + currency;
        const report: Report = reports.get(id) ?? { asOfDate, currency, periodType: periods[period], values: {} };
        report.values[field] = value;
        reports.set(id, report);
        available.add(field);
      }
    }
    if (!reports.size) throw new YahooError('No matching Yahoo financials', 'not-covered');
    return {
      symbol, period, statement, unavailable: fields.filter((field) => !available.has(field)),
      reports: [...reports.values()].sort((a, b) => b.asOfDate.localeCompare(a.asOfDate) || a.currency.localeCompare(b.currency)),
    };
  },
};

export const trending: DatasetProvider = {
  ...common, id: 'yahoo:trending',
  title: { zh: 'Yahoo 地区热门标的', en: 'Yahoo trending symbols by region' },
  description: {
    zh: '按 Yahoo 返回顺序列出热门标的，未提供搜索次数。生成时间可能缺失。',
    en: 'Yahoo ranking without search counts. Generation time may be unavailable.',
  },
  minIntervalMs: 300_000, cacheTtlMs: 300_000,
  params: {
    region: { type: 'string', description: 'Two-letter Yahoo region, e.g. US or TW', default: 'US' },
    count: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
  },
  async read(ctx) {
    const { region = 'US', count = 20 } = ctx.params;
    if (typeof region !== 'string' || !/^[a-z]{2}$/i.test(region)) invalid('Invalid Yahoo region');
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 50) invalid('Expected count 1-50');
    const [list] = await results(ctx, '/v1/finance/trending/' + region.toUpperCase() + '?count=' + count, 'finance');
    if (!list) throw new YahooError('No Yahoo ranking', 'not-covered');
    if (!Array.isArray(list.quotes)) throw new Error('Invalid Yahoo ranking');
    const seen = new Set<string>();
    const items = [];
    for (const [index, row] of list.quotes.slice(0, count).entries()) {
      const symbol = record(row) && datasetSymbol(row.symbol);
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      items.push({ rank: index + 1, symbol });
    }
    if (!items.length) throw new YahooError('No Yahoo trending symbols', list.quotes.length ? 'upstream-error' : 'not-covered');
    const timestamp = numberOf(list.jobTimestamp);
    const generatedAt = timestamp && timestamp >= 1e12 && timestamp < 1e13 ? timestamp : null;
    return { region: region.toUpperCase(), generatedAt, items };
  },
};
