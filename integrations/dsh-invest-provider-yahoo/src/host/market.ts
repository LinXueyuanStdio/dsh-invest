import type { DatasetProvider, SceneBinding } from 'dsh-invest';
import { PLUGIN_NAME } from '../shared/descriptor.ts';
import { classifyYahooError, YahooError } from './parse.ts';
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

export const marketDatasets = [
  snapshot('futures', boards.futures, '外盘期货', 'Overseas futures', missing.futures),
  snapshot('metals', boards.metals, '纽约金银与场内基金', 'NY metals and listed funds', missing.metals),
  ...Object.entries(assets).map(([id, symbol]) => snapshot('cross-asset-' + id, { [id]: symbol },
    '跨资产 · ' + symbol, 'Cross-asset · ' + symbol)),
];

export const marketBindings: SceneBinding[] = marketDatasets.map(({ id }) => ({
  scene: id.replace('yahoo:', 'market:').replace('cross-asset-', 'cross-asset:'),
  source: id, plugin: PLUGIN_NAME, sceneVersion: 1,
}));
