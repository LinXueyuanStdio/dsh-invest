import { invalid, items, malformed, object, type Row } from './api-client.ts';
import { DAY } from './prices.ts';
import { fact, shanghaiDate, text } from './research.ts';
import { etfCode, indexCode, stockCode } from './symbols.ts';

const fullCodes = { index: indexCode, etf: etfCode, stock: stockCode };

export function batchCodes(params: Row, asset: keyof typeof fullCodes) {
  const { tickers } = params;
  if (Object.keys(params).length !== 1 || !Array.isArray(tickers) || !tickers.length || tickers.length > 10) return undefined;
  const fullCode = fullCodes[asset];
  const codes = new Set<string>();
  for (const ticker of tickers) {
    const code = typeof ticker === 'string' && /^\d{6}$/u.test(ticker) && fullCode(ticker);
    if (!code) return undefined;
    codes.add(code);
  }
  return [...codes].join(',');
}

export function batchQuery(params: Row, asset: keyof typeof fullCodes) {
  const thscodes = batchCodes(params, asset);
  if (!thscodes) invalid('Expected 1–10 local tickers');
  if (asset === 'stock') return { thscodes, period: 'annual', limit: 1 };
  const end = Date.now();
  // Allow for weekends and exchange holidays. The board needs 61 closing prices.
  return { thscodes, interval: '1d', start: end - 120 * DAY, end };
}

export function closingPrices(data: unknown, asset: 'index' | 'etf') {
  if (!object(data) || data.interval !== '1d' || data.adjust != null) malformed();
  const fullCode = fullCodes[asset];
  const series = items(data).map(group => {
    if (typeof group.thscode !== 'string') malformed();
    const ticker = group.thscode.slice(0, 6);
    if (fullCode(ticker) !== group.thscode) malformed();
    const values = new Map<string, number>();
    for (const row of items(group)) {
      const date = shanghaiDate(row.date_ms);
      if (!date) malformed();
      if (row.close_price === null) continue;
      if (typeof row.close_price !== 'number' || !Number.isFinite(row.close_price) || row.close_price <= 0) malformed();
      values.set(date, row.close_price);
    }
    const points = [...values].sort(([a], [b]) => a.localeCompare(b)).slice(-61).map(([date, close]) => ({ date, close }));
    return { ticker, points };
  });
  return { series };
}

const reportFacts = {
  income: (r: Row) => [
    fact('营业收入', 'Revenue', r.operating_income, 'amount'),
    fact('营业利润', 'Operating profit', r.operating_profit, 'amount'),
    fact('归母净利润', 'Parent net profit', r.parent_holder_net_profit, 'amount'),
  ],
  balance: (r: Row) => [
    fact('总资产', 'Assets', r.assets_total, 'amount'),
    fact('总负债', 'Liabilities', r.total_debt, 'amount'),
    fact('所有者权益', 'Equity', r.holder_equity_total, 'amount'),
  ],
  cashFlow: (r: Row) => [
    fact('经营净额', 'Operating', r.act_cash_flow_net, 'amount'),
    fact('投资净额', 'Investing', r.invest_cash_flow_net, 'amount'),
    fact('筹资净额', 'Financing', r.financing_cash_flow_net, 'amount'),
  ],
};

export function annualReports(data: unknown, kind: keyof typeof reportFacts) {
  const rows = items(data).flatMap(group => {
    const code = text(group.thscode);
    if (!code || stockCode(code) !== code) malformed();
    const reports = items(group);
    if (!reports.length) return [];
    const r = reports[0]!;
    const date = shanghaiDate(r.period_end_ms);
    if (reports.length !== 1 || r.thscode !== code || r.period !== 'annual' || !date) malformed();
    return [{ name: code.slice(0, 6), date, code: text(r.currency), facts: reportFacts[kind](r) }];
  });
  return { rows };
}
