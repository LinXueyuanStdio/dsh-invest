import type {
  EgressFetch, ExchangeAdapter, ExchangeCredentialField, ExecutionFacet, ExecutorScope,
  HoldingView, ProviderCredentials, TradingAccount, TradingExecutor,
} from 'dsh-invest';
import { executorIdOf } from 'dsh-invest/identity';
import { hasFlag } from './discovery.ts';
import { ccxtCredentialStore, ccxtFetchOf, credentialFieldsOf, type CredentialStoreFactory } from './exchange.ts';
import { executionError } from './execution-error.ts';
import { numberOf, recordOf, stringOf } from './executors.ts';
import type { PredictionExchange, PredictionMarket } from './prediction.ts';
import { denied, loadPredictionMarkets, privateRead } from './prediction-client.ts';
import { predictionOrders } from './prediction-orders.ts';
import { predictionOrderTypes } from './prediction-order-types.ts';
import { observeCcxtRequests } from './venue.ts';

type Row = Record<string, unknown>;

interface Source {
  id: string;
  exchangeId: string;
  label: string;
  Exchange: new (config: Row) => PredictionExchange;
  metadata: PredictionExchange;
  matches: (ticker: string) => boolean;
  credentialStore?: CredentialStoreFactory;
  paper?: ExecutionFacet;
}

export interface LiveMarket {
  orders: ReturnType<typeof predictionOrderTypes>;
  venue: string;
  exchangeId: string;
  currency: string;
  matches: Source['matches'];
  has: (method: string) => boolean;
  client: (account: TradingAccount) => Promise<PredictionExchange>;
  now: () => number;
}

const METHODS = ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions', 'fetchOrders', 'fetchMyTrades'] as const;
const CURRENCY: Record<string, string> = { kalshi: 'USD', binance: 'USDT', opinion: 'USDT', predictfun: 'USDT', myriad: 'USD1' };

// CCXT 的 requiredCredentials 只覆盖通用鉴权。签单和查询钱包另有必填字段。
// Polymarket 显式提供已有的 L2 凭据，连接探针不能隐式创建 API Key。
function liveFields(source: Source) {
  const keys = new Set(Object.entries(source.metadata.requiredCredentials ?? {}).filter(([, v]) => v === true).map(([k]) => k));
  // Binance 未指定钱包时会自动选择第一个，实盘必须让用户明确资金来源。
  if (source.exchangeId === 'binance') keys.add('walletAddress');
  if (source.exchangeId === 'polymarket' || source.exchangeId === 'predictfun') {
    keys.add('privateKey');
    keys.add('walletAddress');
  }
  if (source.exchangeId === 'polymarket') for (const key of ['apiKey', 'secret', 'password']) keys.add(key);
  const info = { id: `${source.id}.live`, requiredCredentials: [...keys] };
  const fields = credentialFieldsOf(info).map((field): ExchangeCredentialField => {
    const prefix = info.id.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    if (field.key === 'privateKey') return {
      ...field, label: source.exchangeId === 'kalshi' ? 'Private Key (PEM)' : 'Private Key', secret: true, env: `${prefix}_PRIVATE_KEY`,
    };
    if (field.key === 'walletAddress') return { ...field, label: 'Wallet Address', secret: false, env: `${prefix}_WALLET_ADDRESS` };
    return { ...field, secret: true };
  });
  return { info, fields };
}

function authOf(fields: ExchangeCredentialField[], values: Readonly<Record<string, string>>): Record<string, string> {
  const auth: Record<string, string> = {};
  for (const field of fields) {
    const value = values[field.key]?.trim();
    if (!value) throw executionError('unauthorized', 'ccxt-prediction-credentials-missing');
    auth[field.key] = value;
  }
  return auth;
}

function connect(source: Source, auth: Record<string, string>, fetch: EgressFetch): PredictionExchange {
  const options = {
    builderFee: false, enableAmmOrders: false, maxMarketsPages: 4, fetchMarketsLimit: 100,
    ...(source.exchangeId === 'polymarket' ? {
      l2ApiKey: auth.apiKey, l2Secret: auth.secret, l2Passphrase: auth.password,
    } : {}),
  };
  return observeCcxtRequests(new source.Exchange({
    // CCXT 4.5.98 只有传空串才会使用账户资料返回的普通钱包或智能钱包。
    ...(source.exchangeId === 'limitless' ? { walletAddress: '' } : {}),
    ...auth, options, enableRateLimit: true, fetchImplementation: ccxtFetchOf(fetch),
  }));
}

function clientsFor(source: Source, fields: ExchangeCredentialField[], credentials: ProviderCredentials | undefined, scope: ExecutorScope) {
  const clients = new Map<string, { connection?: string; values: Record<string, string>; client: PredictionExchange }>();
  return async (account: TradingAccount) => {
    if (account.mode !== 'live' || account.executorId !== executorIdOf('live', source.id, 'prediction') || !credentials) {
      throw executionError('unauthorized', 'ccxt-prediction-account-mismatch');
    }
    const connection = account.connectionId;
    const read = await credentials.read({ id: account.id, mode: 'live', connectionId: connection })
      .catch(() => { throw executionError('unauthorized', 'ccxt-prediction-credentials-unavailable'); });
    const values = authOf(fields, read ?? {});
    const cached = clients.get(account.id);
    if (cached && cached.connection === connection && fields.every(({ key }) => cached.values[key] === values[key])) {
      return cached.client;
    }
    const late: EgressFetch = async (url, init) => (await scope.egress(connection))(url, init);
    try {
      const client = connect(source, values, late);
      clients.set(account.id, { connection, values, client });
      return client;
    } catch {
      throw executionError('unauthorized', 'ccxt-prediction-client-unavailable');
    }
  };
}

async function probeAccount(client: PredictionExchange, has: LiveMarket['has']) {
  if (has('fetchBalance')) {
    const balance = await client.fetchBalance();
    if (balance && typeof balance === 'object' && !Array.isArray(balance)) return;
  } else if (has('fetchPositions')) {
    if (Array.isArray(await client.fetchPositions())) return;
  } else if (has('fetchOpenOrders') && Array.isArray(await client.fetchOpenOrders())) return;
  throw executionError('venue-error', 'ccxt-prediction-account-unavailable');
}

function holdingOf(row: Row, market: LiveMarket, markets: Record<string, PredictionMarket>): HoldingView[] {
  const raw = recordOf(row.info);
  const kalshi = market.exchangeId === 'kalshi';
  const signed = kalshi ? numberOf(raw, 'position_fp') ?? numberOf(raw, 'position') : undefined;
  let qty = signed === undefined ? numberOf(row, 'contracts') : Math.abs(signed);
  if (market.exchangeId === 'binance') qty ??= numberOf(row, 'contractSize');
  if (qty === 0) return [];
  if (!qty || qty < 0) throw executionError('venue-error', 'ccxt-prediction-position-size-missing');
  const no = signed !== undefined ? signed < 0 : row.side === 'short';
  const outcomeId = kalshi ? stringOf(raw, 'ticker') : stringOf(row, 'outcomeId');
  let ticker = stringOf(row, 'outcome');
  if (kalshi || !ticker || !market.matches(ticker)) {
    const token = outcomeId && kalshi && no ? outcomeId + '-NO' : outcomeId;
    ticker = token ? Object.values(markets).flatMap((one) => one.outcomes ?? []).find((one) => one.outcomeId === token)?.outcome : undefined;
  }
  if (!ticker || !market.matches(ticker)) throw executionError('venue-error', 'ccxt-prediction-position-outcome-missing');
  const exposure = numberOf(raw, 'market_exposure_dollars') ?? numberOf(row, 'collateral');
  const value = numberOf(row, 'notional');
  const pnl = numberOf(row, 'unrealizedPnl');
  const cost = exposure ?? (value !== undefined && pnl !== undefined ? value - pnl : undefined);
  const avgPrice = numberOf(row, 'entryPrice') ?? (cost === undefined ? undefined : Math.abs(cost) / qty);
  if (avgPrice === undefined || avgPrice < 0 || avgPrice > 1) throw executionError('venue-error', 'ccxt-prediction-basis-missing');
  if (market.exchangeId === 'sxbet' && avgPrice > 0) qty /= avgPrice;
  const markPrice = numberOf(row, 'markPrice') ?? (value === undefined ? avgPrice : value / qty);
  if (markPrice < 0 || markPrice > 1) throw executionError('venue-error', 'ccxt-prediction-mark-invalid');
  return [{ instrument: { venue: market.venue, market: 'prediction', ticker }, qty, avgPrice, markPrice, notional: qty * markPrice }];
}

function accountMethods(market: LiveMarket): Partial<TradingExecutor> {
  const { client, has, currency } = market;
  return {
    async probe(account) {
      try {
        await probeAccount(await client(account), has);
        return { state: 'connected' };
      } catch (error) {
        return { state: denied(error) ? 'unauthorized' : 'unreachable', message: 'ccxt-prediction-probe-failed' };
      }
    },
    async reconcile(account) {
      try {
        const exchange = await client(account);
        await probeAccount(exchange, has);
        if (has('fetchOpenOrders') && market.exchangeId !== 'limitless') await exchange.fetchOpenOrders();
        return { ok: true };
      } catch {
        return { ok: false, message: 'ccxt-prediction-account-unavailable' };
      }
    },
    // 账户快照的 cash 是必填值。只支持持仓的交易所不能伪造零现金。
    ...(has('fetchBalance') && has('fetchPositions') ? {
      async snapshot(account: TradingAccount) {
        const exchange = await client(account);
        const markets = await loadPredictionMarkets(exchange, market.exchangeId);
        const balance = await privateRead(() => exchange.fetchBalance());
        const coin = recordOf(balance[currency]);
        const availableCash = numberOf(coin, 'free') ?? numberOf(recordOf(balance.free), currency);
        // Binance 预测账户只暴露 SPOT 可用于支付的金额，不包含钱包的其他资产。
        const cash = numberOf(coin, 'total') ?? numberOf(recordOf(balance.total), currency) ??
          (market.exchangeId === 'binance' ? availableCash : undefined);
        if (cash === undefined) throw executionError('venue-error', 'ccxt-prediction-balance-missing');
        const rows = await privateRead(() => exchange.fetchPositions());
        return { cash, availableCash, positions: rows.flatMap((row) => holdingOf(row, market, markets)) };
      },
    } : {}),
  };
}

export function predictionExecution(source: Source): ExecutionFacet | undefined {
  const { id, exchangeId, paper, label } = source;
  const has = (key: string) => hasFlag(source.metadata.has ?? {}, key);
  if (!has('createOrder')) return paper;
  const orders = predictionOrderTypes(exchangeId, source.metadata);
  if (!orders.entries.length) return paper;
  const { info, fields } = liveFields(source);
  if (!fields.length) return paper;
  const store = (factory: CredentialStoreFactory) => ccxtCredentialStore(info.id, fields, factory);
  const credentials = source.credentialStore && store(source.credentialStore);
  const liveId = executorIdOf('live', id, 'prediction');
  const modes = paper ? ['paper', 'live'] as const : ['live'] as const;
  const capability = 'prediction-account';
  const adapter: ExchangeAdapter = {
    id: id.replaceAll('.', '-'), label: `CCXT · ${label} Prediction`, modes: ['live'],
    executorIds: modes.map((mode) => executorIdOf(mode, id, 'prediction')),
    credentialFields: fields, credentials,
    capabilities: [{ id: capability, market: 'prediction', kind: 'account', label: 'Prediction account' }],
    async probe(input) {
      try {
        if (input.mode !== 'live') throw executionError('unauthorized', 'ccxt-prediction-live-only');
        const client = connect(source, authOf(fields, input.credentials), input.fetch);
        await probeAccount(client, has);
        return { capabilities: [{ id: capability, available: true, state: 'connected' }] };
      } catch (error) {
        return { capabilities: [{ id: capability, available: false, state: denied(error) ? 'unauthorized' : 'unreachable',
          message: 'ccxt-prediction-probe-failed' }] };
      }
    },
    cards(input) {
      const connected = input.mode === 'live' && input.capabilities.some((item) => item.id === capability && item.available);
      return { accounts: connected ? [{
        market: 'prediction', label: `${input.label} · ${label}`, executorId: liveId, state: 'connected' as const,
      }] : [], sources: [] };
    },
    venue: () => undefined,
  };
  return {
    caps: { modes, markets: ['prediction'], methods: METHODS.filter(has) },
    credential: fields, adapter, perMarket: true,
    createIn(mode, market, scope) {
      if (market !== 'prediction') throw executionError('not-covered', 'ccxt-prediction-market-mismatch');
      if (mode === 'paper' && paper?.createIn) return paper.createIn(mode, market, scope);
      if (mode !== 'live') throw executionError('not-covered', 'ccxt-prediction-live-only');
      const secrets = credentials ?? (scope.credentialStore ? store((options) => scope.credentialStore(options)) : undefined);
      const live: LiveMarket = {
        venue: id, exchangeId, currency: CURRENCY[exchangeId] ?? 'USDC', has, matches: source.matches, orders,
        client: clientsFor(source, fields, secrets, scope), now: scope.now,
      };
      return {
        id: liveId, venue: id, mode, modes: [mode], marketType: market, market: 'spot',
        credentialFields: fields, credentials: secrets, accountKind: 'cash', settleCurrency: live.currency,
        supportsLeverage: false, supportsShort: exchangeId === 'kalshi', settlementDays: 0,
        ...orders.caps,
        description: { zh: `${label} 预测市场实盘`, en: `${label} live prediction markets` },
        ...accountMethods(live), ...predictionOrders(live),
      };
    },
  };
}
