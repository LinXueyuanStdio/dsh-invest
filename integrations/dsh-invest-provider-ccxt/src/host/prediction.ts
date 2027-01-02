import type {
  Bar, EgressPort, HistoryFacet, InvestHostCtx, ProviderConfigField, QuoteFacet, QuoteRow,
  QuoteTarget, Resolution, SymbolRow, VenueManifest,
} from 'dsh-invest';
import { cashPaperExecution } from 'dsh-invest-executor-paper';
import { ccxtVelaTimeframes } from '../shared/catalog.ts';
import { VENUE_NAMESPACE } from '../shared/descriptor.ts';
import { resolutionsFrom, tickerRowOf } from '../shared/manifest.ts';
import { hasFlag, normalizedIdsOf } from './discovery.ts';
import type { PredictionTrading } from './prediction-client.ts';
import { predictionExecution } from './prediction-execution.ts';
import type { CredentialStoreFactory } from './exchange.ts';
import { bar, TF_MS } from './lake-types.ts';
import { classifyCcxtError, fetchImplOf, mintickOf, observeCcxtRequests, type CcxtMarket } from './venue.ts';

interface Outcome {
  outcome?: string;
  outcomeId?: string;
  label?: string;
  active?: boolean;
  price?: number;
  precision?: CcxtMarket['precision'];
}

export interface PredictionMarket {
  market?: string;
  id?: string;
  quote?: string;
  executionModel?: string;
  expiry?: number;
  active?: boolean;
  resolved?: boolean;
  precision?: CcxtMarket['precision'];
  limits?: CcxtMarket['limits'];
  outcomes?: Outcome[];
  info?: Record<string, unknown>;
}

export interface PredictionExchange extends PredictionTrading {
  name?: string;
  markets?: Record<string, PredictionMarket>;
  has?: Record<string, unknown>;
  features?: Record<string, unknown>;
  timeframes?: Record<string, unknown>;
  precisionMode?: number;
  loadMarkets(reload?: boolean, params?: object): Promise<Record<string, PredictionMarket>>;
  fetchTicker(outcome: string): Promise<Record<string, unknown>>;
  fetchOHLCV(outcome: string, timeframe: string, since: number, limit: number, params?: object): Promise<unknown[][]>;
}

type Constructor = new (options: Record<string, unknown>) => PredictionExchange;
type Credentials = InvestHostCtx['invest']['credentials'] | undefined;
type ClientOf = (port: EgressPort, refresh?: boolean) => Promise<{
  client: PredictionExchange;
  markets: Record<string, PredictionMarket>;
}>;
type RegisterConfig = (id: string, label: string, fields: ProviderConfigField[]) => void;

// requiredCredentials 描述私有交易。只有这几家读取行情也要认证，不向其余站点发送密钥。
function dataFields(id: string): ProviderConfigField[] {
  if (id !== 'binance' && id !== 'predictfun') return [];
  const prefix = `CCXT_PREDICTION_${id.toUpperCase()}`;
  const fields: ProviderConfigField[] = [
    { key: 'apiKey', label: { zh: 'API Key', en: 'API Key' }, kind: 'secret', env: `${prefix}_API_KEY` },
  ];
  if (id === 'binance') fields.push({
    key: 'apiSecret', label: { zh: 'API Secret', en: 'API Secret' }, kind: 'secret', env: `${prefix}_API_SECRET`,
  });
  return fields;
}

// CCXT 4.5.98 仍访问已返回 410 的 CLOB 路径。只翻译此请求，结果寻址和分桶仍交给 CCXT。
function polymarketFetch(fetchJson: EgressPort['fetchJson']): EgressPort['fetchJson'] {
  return async (url, init) => {
    if (!url.startsWith('https://clob.polymarket.com/prices-history?')) return fetchJson(url, init);
    const params = new URL(url).searchParams;
    const query = new URLSearchParams({
      tokenId: params.get('market')!, start: params.get('startTs')!, end: params.get('endTs')!,
      bucketSeconds: String(Math.min(3600, Number(params.get('fidelity')) * 60)), limit: '5000',
    });
    const response = await fetchJson(`https://data-api.polymarket.com/v2/prices-history?${query}`);
    if (response.status !== 200) return response;
    const body = response.body as { data?: { timestamp: number; price: number }[]; pagination?: { has_more?: boolean } };
    if (!Array.isArray(body?.data) || body.pagination?.has_more) throw new Error('Polymarket 历史数据不完整');
    const history = body.data.map(({ timestamp, price }) => ({ t: timestamp, p: price })).sort((a, b) => a.t - b.t);
    return { status: 200, body: { history } };
  };
}

// 签名请求的 CCXT 异常可能包含 URL、响应体。只把错误分类交给宿主。
async function readData<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const kind = classifyCcxtError(error);
    const auth = error instanceof Error && ['AuthenticationError', 'PermissionDenied'].includes(error.name);
    const code = auth ? 'unauthorized' : kind;
    const name = kind === 'rate-limited' ? 'RateLimitExceeded' : kind === 'not-covered' ? 'BadSymbol' : 'ExchangeError';
    throw Object.assign(new Error(`CCXT 预测市场行情请求失败 (${code})`), { name, code });
  }
}

function clientsFor(id: string, Exchange: Constructor, fields: ProviderConfigField[], credentials: Credentials): ClientOf {
  const clients = new WeakMap<EgressPort['fetchJson'], { client: PredictionExchange; auth: Record<string, string> }>();
  return async ({ fetchJson }, refresh = false) => {
    const auth: Record<string, string> = {};
    for (const field of fields) {
      const value = (await credentials?.resolve(field.env!))?.value;
      if (!value) throw Object.assign(new Error(`请配置 ${field.env}`), { code: 'unconfigured' });
      auth[field.key === 'apiSecret' ? 'secret' : field.key] = value;
    }
    const cached = clients.get(fetchJson);
    let client = cached?.client;
    if (!client || Object.keys(auth).some((key) => cached?.auth[key] !== auth[key])) {
      client = observeCcxtRequests(new Exchange({
        enableRateLimit: true, fetchImplementation: fetchImplOf(id === 'polymarket' ? polymarketFetch(fetchJson) : fetchJson), ...auth,
        // 无条件全量扫描会让 SX Bet、Opinion 和 Limitless 一次刷新连发数十页。
        options: { maxMarketsPages: 4, fetchMarketsLimit: 100 },
      }));
      clients.set(fetchJson, { client, auth });
    }
    // 组合合约会占满 Kalshi 首屏，且没有独立的成交历史。冷启动与刷新必须读同一张目录。
    const params = id === 'kalshi' ? { mve_filter: 'exclude' } : {};
    const markets = await readData(() => client.loadMarkets(refresh, params));
    return { client, markets };
  };
}

// CCXT 的 outcome 形如 EVENT_MARKET:YES。保留完整句柄，冒号后面也参与报价和撮合身份。
function matches(ticker: string): boolean {
  return ticker.length <= 128 && /^[\w.-]+:[\w.-]+$/.test(ticker);
}

function probability(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1;
}

function catalog({ client, markets }: Awaited<ReturnType<ClientOf>>): SymbolRow[] {
  const rows = new Map<string, SymbolRow>();
  // loadMarkets 会为重名结果分配消歧后缀，并建立 fetchTicker / fetchOHLCV 查找用的索引。
  for (const market of Object.values(markets)) {
    if (market.active === false || market.resolved || !Array.isArray(market.outcomes)) continue;
    const info = market.info;
    const title = [info?.['question'], info?.['title'], info?.['marketTitle'], market.market, info?.['name']]
      .find((value): value is string => typeof value === 'string' && value.trim() !== '');
    for (const [outcomeIndex, outcome] of market.outcomes.entries()) {
      const ticker = outcome?.outcome;
      if (!ticker || !matches(ticker) || outcome.active === false || rows.has(ticker)) continue;
      const label = outcome.label || ticker.split(':')[1];
      rows.set(ticker, {
        ticker, type: 'prediction', description: `${title ?? ticker.split(':')[0]} · ${label}`,
        eventId: market.id ?? market.market, eventTitle: title, outcomeIndex,
        quote: market.quote, price: probability(outcome.price) ? outcome.price : undefined,
        mintick: mintickOf({ symbol: ticker, precision: outcome.precision ?? market.precision }, client.precisionMode),
      });
    }
  }
  return [...rows.values()];
}

function quotes(clientOf: ClientOf): QuoteFacet {
  return {
    caps: { markets: ['prediction'], batch: 1 },
    async quote(targets, port, options) {
      if (!targets.length) return { rows: [], asOf: Date.now() };
      const { client } = await clientOf(port);
      const rows: QuoteRow[] = [];
      const missing: QuoteTarget[] = [];
      const fields = new Set(options?.fields ?? []);
      for (const target of targets) {
        if (matches(target.ticker)) {
          try {
            const ticker = await readData(() => client.fetchTicker(target.ticker));
            const row = tickerRowOf(target, ticker, fields);
            if (row && probability(row.price)) {
              rows.push(row);
              continue;
            }
          } catch (error) {
            if (classifyCcxtError(error) !== 'not-covered') throw error;
          }
        }
        missing.push(target);
      }
      return { rows, missing, asOf: Date.now() };
    },
  };
}

function history(id: string, timeframes: Resolution[], clientOf: ClientOf): HistoryFacet {
  const pageSize = 500;
  return {
    caps: { markets: ['prediction'], planes: { prediction: 'prediction' }, timeframes, pageSize, adjust: ['none'] },
    classifyError: classifyCcxtError,
    async fetch(q, port) {
      const { symbol, timeframe } = q.series;
      if (!matches(symbol) || !timeframes.includes(timeframe)) {
        throw Object.assign(new Error('不支持的预测标的或周期'), { name: 'BadSymbol' });
      }
      const limit = Math.max(1, Math.min(pageSize, Math.floor(q.limit ?? pageSize)));
      const to = Math.min(q.to ?? Date.now(), Date.now());
      const day = TF_MS['1d']!;
      const step = TF_MS[timeframe] ?? (timeframe === '1w' ? 7 : 31) * day;
      // Polymarket 超过 15 天会被截成最早的一段，先按窗口右端裁剪。
      const span = id === 'polymarket' ? Math.min(15 * day, step * limit) : step * limit;
      const since = Math.max(0, q.from ?? 0, to - span);
      if (since > to) return { bars: [] };
      const { client } = await clientOf(port);
      const params = id === 'hyperliquid' ? { until: to } : {};
      const data = await readData(() => client.fetchOHLCV(symbol, timeframe, since, limit + 1, params));
      const bars = new Map<number, Bar>();
      for (const [time, open, high, low, close, volume] of data) {
        if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0
          || !probability(open) || !probability(high) || !probability(low) || !probability(close)) continue;
        const at = timeframe === '1d' ? Math.floor(time / day) * day : time;
        if (at <= 0 || at < (q.from ?? 0) || at > to) continue;
        const size = typeof volume === 'number' && Number.isFinite(volume) && volume >= 0 ? volume : undefined;
        // Kalshi candlesticks 只给 YES 价格，CCXT 4.5.98 对 NO 也原样返回。互补后高低价互换。
        bars.set(at, id === 'kalshi' && /:NO(?:_|$)/.test(symbol)
          ? bar(at, 1 - open, 1 - low, 1 - high, 1 - close, size)
          : bar(at, open, high, low, close, size));
      }
      return { bars: [...bars.values()].sort((a, b) => a.eventTime - b.eventTime).slice(-limit) };
    },
  };
}

function predictionManifest(
  exchangeId: string, Exchange: Constructor, credentials: Credentials, registerConfig: RegisterConfig,
  credentialStore?: CredentialStoreFactory,
): VenueManifest {
  const id = `${VENUE_NAMESPACE}.prediction.${exchangeId}`;
  const metadata = new Exchange({ enableRateLimit: true });
  const label = metadata.name ?? exchangeId;
  const has = metadata.has ?? {};
  const fields = dataFields(exchangeId);
  if (fields.length) registerConfig(`prediction-${exchangeId}`, `${label} Prediction`, fields);
  const clientOf = clientsFor(exchangeId, Exchange, fields, credentials);
  const timeframes = hasFlag(has, 'fetchOHLCV')
    ? resolutionsFrom(ccxtVelaTimeframes(Object.keys(metadata.timeframes ?? {})) ?? []) : [];
  const paper = timeframes.length ? cashPaperExecution(id, {
    market: 'prediction', currency: 'USD', maxPrice: 1,
    tickerOf: (raw) => matches(raw) ? raw : undefined,
  }) : undefined;
  const execution = predictionExecution({ exchangeId, id, Exchange, metadata, label, paper, credentialStore, matches });
  return {
    id, display: { zh: `${label} 预测市场 (CCXT)`, en: `${label} Prediction (CCXT)` },
    // 与独立预测源一致，展示枚举没有 prediction，实际身份由 family 和 defaultMarket 决定。
    assetClass: 'prediction', marketType: 'spot', defaultMarket: 'prediction', order: 300,
    markets: [{ family: 'prediction', display: { zh: '预测市场', en: 'Prediction' }, symbols: { matches } }],
    facets: {
      catalog: {
        caps: { markets: ['prediction'], names: true },
        async list(_market, port) { return catalog(await clientOf(port, true)); },
      },
      ...(hasFlag(has, 'fetchTicker') ? { quote: quotes(clientOf) } : {}),
      ...(timeframes.length ? { history: history(exchangeId, timeframes, clientOf) } : {}),
      ...(execution ? { execution } : {}),
    },
  };
}

export function predictionManifests(
  namespace: Record<string, unknown>, credentials: Credentials, registerConfig: RegisterConfig,
  warn: (message: string) => void, credentialStore?: CredentialStoreFactory,
): VenueManifest[] {
  const manifests: VenueManifest[] = [];
  let table: Record<string, unknown>;
  let ids: readonly string[];
  try {
    table = namespace['prediction'] as Record<string, unknown>;
    if (!table || !Array.isArray(table['exchanges']) || !table['exchanges'].length) return manifests;
    ids = normalizedIdsOf(table['exchanges']);
  } catch {
    warn('ccxt.prediction 交易所清单不可用');
    return manifests;
  }
  for (const id of ids) {
    try {
      const Exchange = table[id];
      if (typeof Exchange !== 'function') throw new TypeError('缺少预测市场构造器');
      manifests.push(predictionManifest(id, Exchange as Constructor, credentials, registerConfig, credentialStore));
    } catch {
      warn(`ccxt.prediction.${id} 预测市场元数据不可用`);
    }
  }
  return manifests;
}
