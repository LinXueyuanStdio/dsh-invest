import type { DatasetProvider, SceneBinding } from 'dsh-invest';
import { CHART_BASE, PLUGIN_NAME } from '../shared/descriptor.ts';
import { classifyYahooError, numberOf, readYahoo, record, YahooError } from './parse.ts';
import { spark } from './quotes.ts';

// 只请求当前卡片对应的 Yahoo 符号。未覆盖的国内主连、伦敦现货等保留缺格。
const contracts = { gc: 'GC=F', si: 'SI=F' };
const boards = {
  futures: { ym: 'YM=F', ...contracts, cl: 'CL=F', oil: 'BZ=F' },
  metals: { ...contracts, '518880': '518880.SS', '161226': '161226.SZ' },
};
const missing = {
  futures: ['a50', 'hsiF', 'nkF', 'if', 'ic', 'ih', 'im', 't', 'tf', 'ts', 'tl', 'au', 'ag', 'cu', 'rb', 'i', 'sc', 'ru', 'm'],
  metals: ['xau', 'xag', 'au', 'ag'],
};
const assets = {
  vix: '^VIX', dxy: 'DX-Y.NYB', us10y: '^TNX', wti: 'CL=F', brent: 'BZ=F', gold: 'GC=F',
};

function snapshot(id: string, symbols: Record<string, string>, zh: string, en: string,
  unavailable?: readonly string[]): DatasetProvider {
  return {
    id: 'yahoo:' + id,
    plugin: PLUGIN_NAME,
    title: { zh, en },
    description: {
      zh: 'Yahoo Finance 转引，当地市场时间，可能延迟。' + Object.values(symbols).join(' / '),
      en: 'Via Yahoo Finance, local market time, possibly delayed. ' + Object.values(symbols).join(' / '),
    },
    minIntervalMs: 60_000,
    cacheTtlMs: 60_000,
    classifyError: classifyYahooError,
    async read({ port }) {
      const bySymbol = await spark(port, Object.values(symbols), true);
      const absent = [...(unavailable ?? [])];
      const quotes = Object.entries(symbols).flatMap(([key, symbol]) => {
        const row = bySymbol.get(symbol);
        if (!row?.prevClose) {
          absent.push(key);
          return [];
        }
        const change = row.price - row.prevClose;
        return [{ id: key, price: row.price, previousClose: row.prevClose, change,
          changePct: change / row.prevClose * 100, high: row.high ?? null, low: row.low ?? null,
          open: null, marketTime: row.marketTime }];
      });
      if (!quotes.length) throw new YahooError('No quotes with previous close', 'upstream-error');
      return unavailable ? { quotes, unavailable: absent } : quotes[0]!;
    },
  };
}

const usMovers: DatasetProvider = {
  id: 'yahoo:us-movers', plugin: PLUGIN_NAME,
  title: { zh: '美股涨跌榜', en: 'US movers' },
  description: { zh: 'Yahoo Finance 美股当日涨跌榜，可能延迟', en: 'Yahoo Finance US day gainers and losers, possibly delayed' },
  params: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
  minIntervalMs: 60_000, cacheTtlMs: 60_000,
  classifyError: classifyYahooError,
  async read({ port, params }) {
    const limit = params.limit ?? 10;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw Object.assign(new Error('Expected a limit of 1–100'), { code: 'bad-args' });
    }
    async function side(group: 'gainers' | 'losers') {
      const url = CHART_BASE + '/v1/finance/screener/predefined/saved?scrIds=day_' + group + '&count=' + limit + '&start=0';
      const body = await readYahoo(port, url, { 'User-Agent': 'dsh-invest-provider-yahoo/1.0', Accept: 'application/json' });
      const result = record(body) && record(body.finance) && body.finance.result;
      const quotes = Array.isArray(result) && result[0]?.quotes;
      if (!Array.isArray(quotes)) throw new YahooError('Invalid Yahoo screener', 'upstream-error');
      const rows = quotes.flatMap(row => {
        if (!record(row) || typeof row.symbol !== 'string' || !row.symbol || row.region !== 'US') return [];
        const name = row.shortName ?? row.longName;
        const price = numberOf(row.regularMarketPrice);
        const changePct = numberOf(row.regularMarketChangePercent);
        if (typeof name !== 'string' || !name || !price || price < 0 || changePct === undefined
          || (group === 'gainers' ? changePct <= 0 : changePct >= 0)) return [];
        return [{ code: row.symbol, name, price, changePct }];
      }).slice(0, Number(limit));
      if (!rows.length) throw new YahooError('No US movers', 'upstream-error');
      return rows;
    }
    const [up, down] = await Promise.allSettled([side('gainers'), side('losers')]);
    if (up.status === 'rejected' && down.status === 'rejected') {
      throw classifyYahooError(down.reason) === 'rate-limited' ? down.reason : up.reason;
    }
    return {
      gainers: up.status === 'fulfilled' ? up.value : [],
      losers: down.status === 'fulfilled' ? down.value : [],
      unavailable: up.status === 'rejected' ? ['gainers'] : down.status === 'rejected' ? ['losers'] : [],
    };
  },
};

export const marketDatasets = [
  usMovers,
  snapshot('futures', boards.futures, '外盘期货', 'Overseas futures', missing.futures),
  snapshot('metals', boards.metals, '纽约金银与场内基金', 'NY metals and listed funds', missing.metals),
  ...Object.entries(assets).map(([id, symbol]) => snapshot('cross-asset-' + id, { [id]: symbol },
    '跨资产 · ' + symbol, 'Cross-asset · ' + symbol)),
];

export const marketBindings: SceneBinding[] = marketDatasets.map(({ id }) => ({
  scene: id.replace('yahoo:', 'market:').replace('cross-asset-', 'cross-asset:'),
  source: id, plugin: PLUGIN_NAME, sceneVersion: 1,
}));
