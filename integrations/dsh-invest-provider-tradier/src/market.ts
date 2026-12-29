import { US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';
import { cashPaperExecution } from 'dsh-invest-executor-paper';
import type { EgressPort, InvestBarPage, InvestHostCtx, ProviderConfigBackend, QuoteRow } from 'dsh-invest';
import { identifier, list, number, record, type BrokerMarket } from 'dsh-invest-broker';
import { ticker } from './driver.ts';

const ENV = 'TRADIER_MARKET_TOKEN';
const DAY = 86400000;
const date = (time: number) => new Date(time).toISOString().slice(0, 10);

function rows(raw: unknown) {
  return Array.isArray(raw) ? list(raw) : [record(raw)];
}

function bars(raw: unknown): InvestBarPage['bars'] {
  if (raw === null || raw === 'null') return [];
  const seen = new Set<number>();
  return rows(record(raw).day)
    .map((row) => {
      const day = identifier(row.date);
      const time = Date.parse(day + 'T00:00:00Z');
      const open = number(row.open),
        high = number(row.high),
        low = number(row.low),
        close = number(row.close);
      const volume = number(row.volume);
      if (
        !Number.isFinite(time) ||
        date(time) !== day ||
        seen.has(time) ||
        low <= 0 ||
        low > Math.min(open, close) ||
        high < Math.max(open, close) ||
        volume < 0
      )
        throw Error('Invalid Tradier daily bar');
      seen.add(time);
      return { eventTime: time as InvestBarPage['bars'][number]['eventTime'], open, high, low, close, volume };
    })
    .sort((a, b) => a.eventTime - b.eventTime);
}

export function marketData(ctx: InvestHostCtx): BrokerMarket {
  // 行情使用独立的生产令牌，不读取或猜测交易账户，也不把沙箱延迟数据混进生产缓存。
  const seam = ctx.invest.credentials;
  const read = async (root?: string) => ({ token: (await seam?.resolve(ENV, root))?.value ?? '' });
  const config: ProviderConfigBackend = {
    id: 'tradier',
    plugin: 'dsh-invest-provider-tradier',
    label: { zh: 'Tradier 美股行情', en: 'Tradier US market data' },
    fields: [
      {
        key: 'token',
        env: ENV,
        kind: 'secret',
        required: true,
        label: { zh: '生产环境行情令牌', en: 'Production market token' },
      },
    ],
    read,
    async write(values, root) {
      if (!seam) throw Error('Credential service unavailable');
      if (typeof values.token === 'string' && values.token.trim()) await seam.set(ENV, values.token.trim());
      return read(root);
    },
  };

  async function get(port: EgressPort, path: 'quotes' | 'history', query: Record<string, string>) {
    const { token } = await read();
    if (!token) throw Error('Missing Tradier market token');
    const response = await port.fetchJson(
      'https://api.tradier.com/v1/markets/' + path + '?' + new URLSearchParams(query),
      {
        redirect: 'manual',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      },
    );
    if (response.status !== 200)
      throw Object.assign(Error('Tradier market request failed'), { status: response.status });
    return record(response.body);
  }

  const simulation = cashPaperExecution('tradier', {
    market: 'stock',
    currency: 'USD',
    daily: true,
    tickerOf(symbol) {
      try {
        return ticker(symbol);
      } catch {
        return undefined;
      }
    },
  });
  return {
    config,
    paper: (scope) => simulation.createIn!('paper', 'stock', scope),
    defaultInstrument: { ticker: 'AAPL', market: 'stock', region: 'us' },
    clock: { timezone: 'America/New_York', holidays: US_MARKET_HOLIDAYS, sessions: [{ open: '09:30', close: '16:00' }] },
    facets: {
      quote: {
        caps: { markets: ['stock'], batch: 100, fields: ['volume'] },
        async quote(targets, port) {
          const byTicker = new Map<string, QuoteRow>();
          const symbols = new Set<string>();
          for (const target of targets) {
            if (target.venue !== 'tradier' || (target.market ?? 'stock') !== 'stock') continue;
            try {
              symbols.add(ticker(target.ticker));
            } catch {
              continue;
            }
          }
          const all = [...symbols];
          for (let i = 0; i < all.length; i += 100) {
            const batch = all.slice(i, i + 100);
            const raw = record((await get(port, 'quotes', { symbols: batch.join(',') })).quotes);
            if (raw.quote == null && raw.unmatched_symbols) continue;
            for (const item of rows(raw.quote)) {
              const symbol = identifier(item.symbol);
              if (!batch.includes(symbol) || byTicker.has(symbol)) throw Error('Unexpected Tradier quote');
              if (item.last == null || item.trade_date == null) continue;
              const price = number(item.last),
                timestamp = number(item.trade_date);
              if (price <= 0 || timestamp <= 0) continue;
              byTicker.set(symbol, {
                venue: 'tradier',
                ticker: symbol,
                price,
                timestamp,
                ...(item.prevclose == null ? {} : { prevClose: number(item.prevclose) }),
                ...(item.volume == null ? {} : { volume: number(item.volume) }),
              });
            }
          }
          const result: QuoteRow[] = [],
            missing = [];
          for (const target of targets) {
            const row = byTicker.get(target.ticker);
            if (row && target.venue === 'tradier' && (target.market ?? 'stock') === 'stock')
              result.push({ ...row, ...target });
            else missing.push(target);
          }
          return { rows: result, missing, asOf: Date.now() };
        },
      },
      history: {
        caps: { timeframes: ['1d'], pageSize: 5000, adjust: ['qfq'], planes: { stock: 'stock:us' } },
        async fetch(q, port) {
          if (q.series.timeframe !== '1d' || (q.series.adjust ?? 'qfq') !== 'qfq' || q.session === 'extended')
            throw Error('Tradier requires split-adjusted daily bars');
          const limit = Math.min(5000, q.limit ?? 300);
          const to = q.to ?? Date.now(),
            from = q.from ?? to - (limit * 2 + 7) * DAY;
          if (limit <= 0 || from > to) return { bars: [] };
          const page = await get(port, 'history', {
            symbol: ticker(q.series.symbol),
            interval: 'daily',
            start: date(from),
            end: date(to),
          });
          return {
            bars: bars(page.history)
              .filter((b) => b.eventTime >= from && b.eventTime <= to)
              .slice(-limit),
          };
        },
        classifyError(error) {
          if (error instanceof Error && 'status' in error) {
            if (error.status === 429) return 'rate-limited';
            if (error.status === 401 || error.status === 403) return 'not-covered';
          }
          return undefined;
        },
      },
    },
  };
}
