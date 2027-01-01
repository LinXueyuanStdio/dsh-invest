import type { DatasetProvider, EgressPort } from 'dsh-invest';
import { CHART_BASE, PLUGIN_NAME } from '../shared/descriptor.ts';
import { classifyYahooError, QUOTE_HEADERS, readYahoo, record, YahooError } from './parse.ts';
import { TASI, tasiDays } from './tasi.ts';

const symbols = {
  hsi: '^HSI', hscei: '^HSCE', nikkei: '^N225', shanghai: '000001.SS',
  kospi: '^KS11', taiex: '^TWII', nifty: '^NSEI', asx: '^AXJO', sti: '^STI',
  ftse: '^FTSE', dax: '^GDAXI', cac: '^FCHI', stoxx: '^STOXX50E', mib: 'FTSEMIB.MI',
  ibex: '^IBEX', smi: '^SSMI', tasi: TASI, dji: '^DJI', nasdaq: '^IXIC', sp500: '^GSPC',
  ndx: '^NDX', rut: '^RUT', tsx: '^GSPTSE', ibov: '^BVSP',
  treasury: 'IEF', gold: 'GC=F', oil: 'CL=F', dollar: 'DX-Y.NYB', btc: 'BTC-USD', vix: '^VIX', silver: 'SI=F', copper: 'HG=F',
};

async function batch(port: EgressPort, entries: [string, string][]) {
  const url = CHART_BASE + '/v7/finance/spark?range=2y&interval=1d&symbols='
    + entries.map(([, code]) => encodeURIComponent(code)).join(',');
  const data = await readYahoo(port, url, QUOTE_HEADERS);
  if (!record(data) || !record(data.spark) || !Array.isArray(data.spark.result)) throw new YahooError('Invalid spark', 'upstream-error');
  const results = data.spark.result;
  return entries.flatMap(([id, symbol]) => {
    const item = results.find(row => record(row) && row.symbol === symbol);
    const series = item?.response?.[0];
    const offset = series?.meta?.gmtoffset;
    const prices = series?.indicators?.quote?.[0]?.close;
    if (series?.meta?.symbol !== symbol || !Number.isInteger(offset) || Math.abs(offset) > 50400
        || !Array.isArray(prices) || !Array.isArray(series.timestamp)) return [];
    const dates = new Map<string, number>();
    for (const [i, seconds] of series.timestamp.entries()) {
      const price = prices[i];
      if (Number.isFinite(price) && price > 0 && Number.isInteger(seconds) && seconds > 0 && seconds < 1e11) {
        dates.set(new Date((seconds + offset) * 1000).toISOString().slice(0, 10), price);
      }
    }
    if (dates.size < 2) return [];
    const closes = [...dates].sort(([a], [b]) => a.localeCompare(b)).slice(-380);
    return [{ id, closes }];
  });
}

export const worldCloses: DatasetProvider = {
  id: 'yahoo:world-closes', plugin: PLUGIN_NAME,
  title: { zh: '全球日收盘价', en: 'Global closing prices' },
  description: { zh: '交易地日期和日线收盘价，最多 380 个交易日', en: 'Up to 380 local daily closes per instrument' },
  maxBytes: 512 * 1024,
  minIntervalMs: 300000, cacheTtlMs: 300000, classifyError: classifyYahooError,
  async read({ port }) {
    const entries = Object.entries(symbols);
    const rows: { id: string; closes: [string, number][]; hourly?: boolean }[] = [];
    for (let i = 0; i < entries.length; i += 16) {
      try {
        rows.push(...await batch(port, entries.slice(i, i + 16)));
      } catch (error) {
        if (classifyYahooError(error) === 'rate-limited') throw error;
        if (i + 16 >= entries.length && !rows.length) throw error;
      }
    }
    if (!rows.length) throw new YahooError('Missing daily history', 'upstream-error');
    if (!rows.some(row => row.id === 'tasi')) {
      try {
        const days = await tasiDays(port);
        if (days.length > 1) rows.push({ id: 'tasi', hourly: true, closes: days.slice(-380).map(bar =>
          [new Date(bar.eventTime).toISOString().slice(0, 10), bar.close] as [string, number]) });
      } catch (error) {
        if (classifyYahooError(error) === 'rate-limited') throw error;
        // 只缺这一条历史时仍返回其他市场。
      }
    }
    return { rows };
  },
};
