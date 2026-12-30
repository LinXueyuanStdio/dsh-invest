import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { BREADTH, CALENDAR, CONSTITUENTS, DIVIDEND, HEAT, INDEX_METHODS, PLUGIN, PROFIT, VALUATION } from '../shared/dataset.ts';
import { BaoClient, BaoError, type Method, type Row } from './client.ts';
import { DAY, dateOf, dayOf, stockCode } from './market.ts';
import { activeStocks, calendarRows, dailyStocks, today } from './snapshot.ts';

type Params = DatasetReadContext['params'];
const text = (description: string) => ({ type: 'string', description });
const ticker = text('沪深 A 股六位代码，可带交易所');
const date = text('交易日期 YYYY-MM-DD');
const range = { start: text('起始日 YYYY-MM-DD'), end: text('结束日 YYYY-MM-DD（含）') };
const year = { type: 'number', description: '四位年份' };
const quarterly = [
  [PROFIT, '盈利能力', 'Profitability', 'query_profit_data'],
  ['baostock:operation', '营运能力', 'Operating efficiency', 'query_operation_data'],
  ['baostock:growth', '成长能力', 'Growth', 'query_growth_data'],
  ['baostock:dupont', '杜邦分析', 'DuPont analysis', 'query_dupont_data'],
  ['baostock:balance', '偿债能力', 'Solvency', 'query_balance_data'],
  ['baostock:cash-flow', '现金流量', 'Cash flow', 'query_cash_flow_data'],
] as const;

function invalid(reason: string): never { throw new BaoError('bad-args', reason); }

function codeOf(params: Params, optional = false) {
  if (optional && params.ticker === undefined) return '';
  const code = typeof params.ticker === 'string' ? stockCode(params.ticker) : undefined;
  if (!code || (params.market !== undefined && params.market !== 'cn')) invalid('需要沪深 A 股代码');
  return code;
}

function dateArg(value: unknown): string {
  if (typeof value !== 'string') invalid('需要 YYYY-MM-DD 日期');
  try { dayOf(value); } catch { invalid('日期无效'); }
  return value;
}

function dates(params: Params): [string, string] {
  const start = dateArg(params.start);
  const end = dateArg(params.end);
  if (start > end || dayOf(end) - dayOf(start) > 3660 * DAY) invalid('起止日期须升序，范围不超过十年');
  return [start, end];
}

function periods(params: Params, monthly: boolean) {
  const format = monthly ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/;
  const { start, end } = params;
  if (typeof start !== 'string' || typeof end !== 'string' || !format.test(start) || !format.test(end)
      || start > end) invalid('起止年月无效');
  return [start, end];
}

function years(value: unknown, includeCurrent: boolean) {
  if (value !== undefined) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1990 || value > 9999) invalid('年份无效');
    return [String(value)];
  }
  const latest = Number(today().slice(0, 4)) - (includeCurrent ? 0 : 1);
  return Array.from({ length: 5 }, (_, i) => String(latest - i));
}

async function calendar(client: BaoClient, { port, signal, params }: DatasetReadContext) {
  const byMonth = params.start === undefined && params.end === undefined;
  if (!byMonth && params.month !== undefined) invalid('month 与日期范围不能同时使用');
  const month = params.month === undefined ? today().slice(0, 7) : params.month;
  if (typeof month !== 'string') invalid('月份无效');
  const [start, end] = byMonth
    ? [dateArg(month + '-01'), dateOf(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0))] as const
    : dates(params);
  const raw = await client.read(port, 'query_trade_dates', [start, end], signal);
  const rows = calendarRows(raw, start, end);
  if (!byMonth) return { rows };
  if (!rows.length) throw new BaoError('not-covered', '该月日历未发布');
  const days = rows.map(({ date, trading }) => ({ date, isOpen: trading }));
  return { month, days, complete: days.length === (dayOf(end) - dayOf(start)) / DAY + 1 };
}

function byStock(code: string, rows: Row[]) {
  if (rows.some(row => row.code !== code)) throw new BaoError('upstream-error', '证券代码不一致');
  return { ticker: code.slice(3), rows };
}

export function baostockDatasets(client = new BaoClient()): DatasetProvider[] {
  const data = (
    id: string, zh: string, en: string, params: Params, read: DatasetProvider['read'],
    ttl = 3_600_000, readTimeoutMs = 30_000,
  ): DatasetProvider => ({
    id, plugin: PLUGIN, title: { zh, en }, params, read,
    minIntervalMs: ttl, cacheTtlMs: ttl, readTimeoutMs, maxBytes: 4 * 1024 * 1024,
  });
  const raw = (method: Method, args: (p: Params) => string[]): DatasetProvider['read'] =>
    async ({ port, params, signal }) => ({ rows: await client.read(port, method, args(params), signal) });
  const stockRange = (method: Method): DatasetProvider['read'] => async ({ port, params, signal }) => {
    const code = codeOf(params);
    return byStock(code, await client.read(port, method, [code, ...dates(params)], signal));
  };
  // 涨跌家数和热力图在同一屏同时订阅。最新截面走 BaoClient 的同出站端口合并，
  // 最后一位订阅者取消后共享请求才会停止。指定日期的独立查询仍可取消。
  const daily = ({ port, signal, params }: DatasetReadContext) => params.date === undefined
    ? dailyStocks(client, port, signal) : dailyStocks(client, port, signal, dateArg(params.date));
  return [
    data('baostock:stock-basic', '沪深 A 股上市与退市信息', 'A-share listings and delistings',
      { ticker: text('沪深 A 股代码，省略时读取全部（含退市）') }, async ({ params, port, signal }) => {
        const code = codeOf(params, true);
        const all = await client.read(port, 'query_stock_basic', [code, ''], signal);
        const rows = all.filter(row => row.type === '1' && stockCode(row.code ?? '') && (!code || row.code === code))
          .map(row => ({
            code: row.code, name: row.code_name, ipoDate: row.ipoDate || null,
            outDate: row.outDate || null, listed: row.status === '1',
          }));
        return { rows };
      }),
    data(CALENDAR, '沪深交易日历', 'A-share trading calendar',
      { ...range, month: text('整月 YYYY-MM，默认当月，与起止日期二选一') }, ctx => calendar(client, ctx)),
    data('baostock:all-stock', '指定日证券与交易状态', 'Securities and trading status', { date },
      raw('query_all_stock', p => [dateArg(p.date)])),
    data('baostock:stock-industry', '行业分类', 'Industry classification', { ticker, date },
      raw('query_stock_industry', p => [codeOf(p, true), p.date === undefined ? '' : dateArg(p.date)])),
    data(CONSTITUENTS, '沪深 300、上证 50、中证 500 成分', 'CSI 300, SSE 50 and CSI 500 constituents',
      { index: text('000300、000016 或 000905'), date }, async ({ params, port, signal }) => {
        const { index } = params;
        if (typeof index !== 'string' || !Object.hasOwn(INDEX_METHODS, index)) invalid('指数代码不支持');
        const method = INDEX_METHODS[index as keyof typeof INDEX_METHODS];
        const rows = await client.read(port, method, [params.date === undefined ? '' : dateArg(params.date)], signal);
        return { index, rows };
      }),
    data('baostock:daily', 'A 股盘后日行情', 'Daily A-share prices', { date }, daily, 300_000),
    data('baostock:etf-daily', 'ETF 盘后日行情', 'Daily ETF prices', { date },
      raw('query_daily_history_k_ETF', p => [dateArg(p.date)])),
    data('baostock:daily-adjust-factor', '全市场当日复权因子', 'Daily adjustment factors', { date },
      raw('query_daily_adjust_factor', p => [dateArg(p.date)])),
    data(HEAT, '沪深 A 股盘后行业热力图', 'Shanghai and Shenzhen industry heatmap', { date }, async ctx => {
      const page = await daily(ctx);
      ctx.signal.throwIfAborted();
      const quotes = activeStocks(page.rows);
      // 行业表也提供股票简称。以行情交易日取分类，避免把最新分类套到历史截面上。
      const industries = await client.read(ctx.port, 'query_stock_industry', ['', page.date], ctx.signal);
      const byCode = new Map(industries.map(row => [stockCode(row.code ?? ''), row]));
      const rows = [...quotes].flatMap(([code, { price, quoteVolume: amount, changePct }]) => {
        const info = byCode.get(code);
        const name = info?.code_name?.trim();
        if (!name || !amount || amount < 0 || changePct === undefined || !Number.isFinite(changePct)) return [];
        const industry = (info?.industry ?? '').replace(/^[A-Z]\d{2}\s*/u, '');
        return [{ ticker: code.slice(3), name, industry, price, amount, changePct }];
      }).sort((a, b) => b.amount - a.amount);
      if (!rows.length) throw new BaoError('not-covered', '没有可匹配的沪深盘后行情');
      return { tradeDate: page.date, rows, total: quotes.size };
    }, 300_000, 90_000),
    data(BREADTH, '沪深 A 股涨跌家数', 'Shanghai and Shenzhen market breadth', { date }, async ctx => {
      const { rows, date } = await daily(ctx);
      const bounds = [-9, -7, -5, -3, -1, 0, 0, 1, 3, 5, 7, 9, Infinity];
      const buckets = ['down9', 'down7', 'down5', 'down3', 'down1', 'down0', 'flat',
        'up0', 'up1', 'up3', 'up5', 'up7', 'up9'].map(id => ({ id, count: 0 }));
      let rising = 0, falling = 0, flat = 0;
      for (const { changePct } of activeStocks(rows).values()) {
        if (changePct === undefined) continue;
        const index = changePct === 0 ? 6 : bounds.findIndex(bound => changePct <= bound);
        buckets[index]!.count++;
        if (changePct > 0) rising++;
        else if (changePct < 0) falling++;
        else flat++;
      }
      if (!rising && !falling && !flat) throw new BaoError('not-covered', '当日没有有效涨跌幅');
      return { date, rising, falling, flat, total: rising + falling + flat, buckets };
    }, 300_000),
    data(VALUATION, '每日估值与换手', 'Daily valuation and turnover', { ticker, ...range }, async ({ params, port, signal }) => {
      const code = codeOf(params);
      const current = today();
      const window = params.start === undefined && params.end === undefined
        ? [dateOf(dayOf(current) - 30 * DAY), current] : dates(params);
      const fields = 'date,code,close,peTTM,pbMRQ,psTTM,pcfNcfTTM,turn,tradestatus,isST';
      const rows = await client.read(port, 'query_history_k_data_plus', [code, fields, ...window, 'd', '3'], signal);
      return byStock(code, rows.filter(row => row.tradestatus === '1').sort((a, b) => b.date!.localeCompare(a.date!)));
    }, 300_000),
    ...quarterly.map(([id, zh, en, method]) => data(id, zh, en,
      { ticker, year, quarter: { type: 'number', description: '季度 1–4，默认 4' } }, async ({ port, signal, params }) => {
        const code = codeOf(params);
        const q = params.quarter === undefined ? 4 : params.quarter;
        if (typeof q !== 'number' || ![1, 2, 3, 4].includes(q)) invalid('季度无效');
        const requests = years(params.year, false).map(y => [code, y, String(q)]);
        return byStock(code, await client.readMany(port, method, requests, signal));
      })),
    data(DIVIDEND, '分红送转', 'Dividends and bonus shares',
      { ticker, year, yearType: text('operate 按除权除息年，report 按预案公告年') }, async ({ port, signal, params }) => {
        const code = codeOf(params);
        const kind = params.yearType === undefined ? 'operate' : params.yearType;
        if (kind !== 'operate' && kind !== 'report') invalid('年份类别无效');
        const requests = years(params.year, true).map(y => [code, y, kind]);
        return byStock(code, await client.readMany(port, 'query_dividend_data', requests, signal));
      }),
    data('baostock:forecast', '业绩预告', 'Earnings forecasts', { ticker, ...range }, stockRange('query_forecast_report')),
    data('baostock:performance-express', '业绩快报', 'Preliminary earnings', { ticker, ...range }, stockRange('query_performance_express_report')),
    data('baostock:adjust-factor', '个股复权因子', 'Stock adjustment factors', { ticker, ...range }, stockRange('query_adjust_factor')),
    data('baostock:deposit-rate', '存款基准利率', 'Deposit rates', range, raw('query_deposit_rate_data', dates)),
    data('baostock:loan-rate', '贷款基准利率', 'Loan rates', range, raw('query_loan_rate_data', dates)),
    data('baostock:reserve-ratio', '存款准备金率', 'Required reserve ratios',
      { ...range, basis: text('announcement 公告日，effective 生效日') }, raw('query_required_reserve_ratio_data', p => {
        if (p.basis !== undefined && p.basis !== 'announcement' && p.basis !== 'effective') invalid('日期类别无效');
        return [...dates(p), p.basis === 'effective' ? '1' : '0'];
      })),
    data('baostock:money-supply-month', '货币供应量（月）', 'Monthly money supply',
      { start: text('YYYY-MM'), end: text('YYYY-MM') }, raw('query_money_supply_data_month', p => periods(p, true))),
    data('baostock:money-supply-year', '货币供应量（年）', 'Annual money supply',
      { start: text('YYYY'), end: text('YYYY') }, raw('query_money_supply_data_year', p => periods(p, false))),
  ];
}
