import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { SymbolRow, VenueManifest } from 'dsh-invest';
import { BaoClient, BaoError } from '../host/client.ts';
import { classifyError, historyOf, stockCode } from '../host/market.ts';
import { detailOf } from '../host/detail.ts';
import { lakeOf } from '../host/lake.ts';
import { quotesOf, snapshotOf } from '../host/snapshot.ts';
import holidays from './holidays.json' with { type: 'json' };
import { PLUGIN } from './dataset.ts';

const MARKETS = [
  { exchange: 'sh', zh: '沪市', en: 'Shanghai', ticker: '600519', order: 44 },
  { exchange: 'sz', zh: '深市', en: 'Shenzhen', ticker: '000001', order: 45 },
] as const;

export function baostockManifests(client = new BaoClient()): VenueManifest[] {
  return MARKETS.map(({ exchange, zh, en, ticker, order }) => {
    const id = 'baostock.' + exchange + '.stock';
    function tickerOf(raw: string) {
      const code = stockCode(raw);
      return code?.startsWith(exchange + '.') ? code.slice(3) : undefined;
    }
    const history = historyOf(client, exchange);
    return {
      id, order, plugin: PLUGIN,
      display: { zh: 'BaoStock·' + zh + '股票', en: 'BaoStock · ' + en + ' stocks' },
      description: { zh: '沪深 A 股盘后报价、历史行情和日线回填', en: 'A-share closing quotes, history and daily backfill' },
      links: [{ rel: 'docs', url: 'https://www.baostock.com/mainContent?file=stockKData.md', label: { zh: '行情文档', en: 'Historical bars' } }],
      defaultInstrument: { ticker, region: 'cn', market: 'stock' },
      defaultMarket: 'stock', marketType: 'stock', assetClass: 'equity',
      markets: [{
        family: 'stock',
        display: { zh: zh + ' A 股', en: en + ' A-shares' },
        symbols: { matches: (raw) => tickerOf(raw) !== undefined },
        clock: {
          timezone: 'Asia/Shanghai', holidays,
          sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
        },
      }],
      facets: {
        execution: cashPaperExecution(id, { tickerOf, currency: 'CNY', market: 'stock' }),
        history,
        snapshot: snapshotOf(client, exchange),
        quote: quotesOf(client, id, exchange),
        detail: detailOf(client, id, exchange),
        lake: lakeOf(client, id, tickerOf, history),
        catalog: {
          caps: { names: true, markets: ['stock'] },
          classifyError,
          async list(market, port) {
            if (market !== 'stock') throw new BaoError('not-covered', '仅支持沪深 A 股');
            const byTicker = new Map<string, SymbolRow>();
            for (const row of await client.market(port, 'query_stock_basic', ['', ''])) {
              if (row.type !== '1' || row.status !== '1') continue;
              const symbol = tickerOf(row.code ?? '');
              if (!symbol || !row.code_name) continue;
              byTicker.set(symbol, { ticker: symbol, type: 'stock', description: row.code_name, mintick: 0.01 });
            }
            if (!byTicker.size) throw new BaoError('upstream-error', '未收到在市 A 股目录');
            return [...byTicker.values()];
          },
        },
      },
    };
  });
}
