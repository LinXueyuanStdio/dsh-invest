import { createHash } from 'node:crypto';
import type { OrderIntent, OrderStatusView, RestingOrder, TradingAccount } from 'dsh-invest';
import { checkOrderProtection, protectionError, validProtection, type Protection } from '../shared/protection.ts';
import { binanceCoinmSymbol, upstreamTickerOf } from '../shared/market.ts';
import { executionError } from './execution-error.ts';
import { quoteRecord, type BinanceCredentials, type BinanceRest, type SymbolFilters } from './binance-rest.ts';

// 大价格不能直接 toFixed(12)，否则二进制尾差会让触发价偏离交易所 tick。
function orderDecimal(value: number) {
  return String(value).includes('e') ? value.toFixed(12).replace(/\.?0+$/, '') : String(value);
}

type Parent = Pick<OrderIntent, 'clientOrderId' | 'executorSessionId' | 'accountId' | 'instrument' | 'side'>;

/** 每次增量成交各自成对，重查同一个累计成交量得到同样的幂等键。先提交止损。 */
export function protectiveOrders(parent: Parent, settings: Protection, cumulative: number, qty: number, at: number) {
  const key = createHash('sha256').update(JSON.stringify([
    parent.executorSessionId, parent.accountId, parent.clientOrderId, cumulative,
  ])).digest('hex').slice(0, 28);
  const pair = settings.takeProfit && settings.stopLoss;
  return (['stopLoss', 'takeProfit'] as const).flatMap(kind => {
    const leg = settings[kind];
    if (!leg) return [];
    const stop = kind === 'stopLoss';
    const order = {
      resting: true, instrument: parent.instrument, accountId: parent.accountId,
      clientOrderId: (stop ? 'sl_' : 'tp_') + key,
      side: parent.side === 'buy' ? 'sell' : 'buy', type: 'market',
      entryType: stop ? 'stop-market' : 'take-profit-market',
      price: leg.price, triggerPrice: leg.price, qty, filledQty: 0, createdAt: at,
      reduceOnly: true,
    } as const satisfies RestingOrder & { reduceOnly: true };
    return [{ order, source: leg.source, sibling: pair ? (stop ? 'tp_' : 'sl_') + key : undefined }];
  });
}

interface Plan extends Parent {
  settings: Protection;
  hedge: boolean;
  qty: number;
  venueOrderId?: string;
  covered: number;
}
interface Peer {
  executorSessionId: string;
  accountId: string;
  id: string;
  sibling: string;
  symbol: string;
}

const keyOf = (account: string, id: string) => JSON.stringify([account, id]);

/** 条件单由交易所托管。仅对已确认成交的增量挂保护，不能把子单失败当成入场失败重发。 */
export function liveProtection(rest: BinanceRest, now: () => number, api: '/fapi/v1' | '/dapi/v1') {
  const algoPath = api + '/algoOrder';
  const stateKind = api === '/dapi/v1' ? 'coinm-protection' : 'usdm-protection';
  const symbolOf = (instrument: Parent['instrument']) =>
    api === '/dapi/v1' ? binanceCoinmSymbol(instrument.ticker) : upstreamTickerOf(instrument);
  const plans = new Map<string, Plan>();
  const peers = new Map<string, Peer>();
  const pending = new Map<string, Promise<void>>();
  return {
    async issue(intent: OrderIntent, account: TradingAccount, filters: SymbolFilters) {
      let mark: number | undefined;
      if (intent.protection?.slippage?.unit === 'amount' && filters.marketTakeBound) {
        const premium = await rest.request(account, 'GET', api + '/premiumIndex', { symbol: symbolOf(intent.instrument) })
          .catch(() => undefined);
        mark = rest.numberField(quoteRecord(premium, symbolOf(intent.instrument)) ?? {}, 'markPrice');
      }
      return checkOrderProtection(intent, Number(filters.tickSize), filters.marketTakeBound, mark);
    },
    async checkPosition(intent: OrderIntent, account: TradingAccount, credentials: BinanceCredentials, symbol: string) {
      if ((intent.protection?.takeProfit || intent.protection?.stopLoss) && account.positionMode !== 'hedge') {
        // 单向模式的反向委托会先平旧仓，不能按全部成交量附加新仓保护。
        const state = await rest.request(account, 'GET', api === '/dapi/v1' ? '/dapi/v1/account' : '/fapi/v2/account', {}, credentials);
        if (!state || typeof state !== 'object' || !('positions' in state) || !Array.isArray(state.positions)) {
          throw executionError('rejected', 'protection-position-unavailable');
        }
        for (const row of rest.rowsOf(state, 'positions')) {
          if (row['symbol'] !== symbol) continue;
          const held = rest.numberField(row, 'positionAmt');
          if (held === undefined || (intent.side === 'buy' ? held < 0 : held > 0)) {
            throw executionError('rejected', 'protection-requires-open');
          }
        }
      }
    },
    watch(intent: OrderIntent, account: TradingAccount) {
      const settings = intent.protection;
      if (!settings?.takeProfit && !settings?.stopLoss) return;
      const { clientOrderId, executorSessionId, instrument, side } = intent;
      const key = keyOf(account.id, clientOrderId);
      if (plans.has(key) || peers.has(key) || pending.has(key)) throw executionError('rejected', 'duplicate-protected-order');
      plans.set(key, {
        accountId: account.id, clientOrderId, executorSessionId, instrument, side,
        settings, qty: intent.qty, hedge: account.positionMode === 'hedge', covered: 0,
      });
    },
    prepareAmendment(account: TradingAccount, id: string, price: number, qty: number) {
      const plan = plans.get(keyOf(account.id, id));
      if (!plan) return;
      const issue = protectionError(plan.settings, plan.side, price);
      if (issue) throw executionError('rejected', issue);
      if (qty < plan.covered) throw executionError('rejected', 'binance-modify-qty-below-filled');
      // 仅在交易所确认改单后调整允许保护的总量，已保护的累计成交量保持不变。
      return () => { plan.qty = qty; };
    },
    forget(account: TradingAccount, id: string) {
      plans.delete(keyOf(account.id, id));
    },
    async sync(account: TradingAccount, credentials: BinanceCredentials, id: string, cumulative: number,
      status: OrderStatusView['status'], symbol: string, report: Record<string, unknown>): Promise<Pick<OrderStatusView, 'legs' | 'protectionIssue'>> {
      const key = keyOf(account.id, id);
      while (pending.has(key)) await pending.get(key);
      const peer = peers.get(key);
      const plan = plans.get(key);
      const terminal = ['filled', 'canceled', 'rejected', 'expired'].includes(status);
      if (peer && peer.symbol !== symbol) return {};
      if (plan) {
        if (symbolOf(plan.instrument) !== symbol) return {};
        const venueId = report['orderId'] == null ? undefined : String(report['orderId']);
        if ((report['symbol'] && report['symbol'] !== symbol) ||
          (report['clientOrderId'] && report['clientOrderId'] !== id) ||
          (report['side'] && report['side'] !== plan.side.toUpperCase()) ||
          (plan.venueOrderId && plan.venueOrderId !== venueId) ||
          cumulative > plan.qty || cumulative < plan.covered || !Number.isFinite(cumulative)) {
          return { protectionIssue: '成交回报与入场委托不符，未增挂保护单，请立即核对。' };
        }
        if (venueId) plan.venueOrderId = venueId;
      }
      if (peer && terminal) {
        peers.delete(key);
        peers.delete(keyOf(account.id, peer.sibling));
        if (cumulative > 0) {
          try {
            await rest.request(account, 'DELETE', algoPath, { clientAlgoId: peer.sibling }, credentials);
          } catch {
            return { protectionIssue: '保护单已成交，另一张保护单撤销未确认，请立即核对挂单。' };
          }
        }
      }
      if (!plan) return {};
      if (terminal) plans.delete(key);
      const delta = Number((cumulative - plan.covered).toPrecision(14));
      if (!(delta > 0)) return {};
      plan.covered = cumulative;
      const legs: RestingOrder[] = [];
      const failed: string[] = [];
      const send = async () => {
        for (const { order, source } of protectiveOrders(plan, plan.settings, cumulative, delta, now())) {
          const stop = order.entryType === 'stop-market';
          try {
            const accepted = await rest.request(account, 'POST', algoPath, {
              algoType: 'CONDITIONAL', symbol,
              type: stop ? 'STOP_MARKET' : 'TAKE_PROFIT_MARKET', side: order.side.toUpperCase(),
              quantity: orderDecimal(delta), triggerPrice: orderDecimal(order.price), clientAlgoId: order.clientOrderId,
              workingType: source === 'mark' ? 'MARK_PRICE' : 'CONTRACT_PRICE',
              ...(plan.hedge ? { positionSide: plan.side === 'buy' ? 'LONG' : 'SHORT' } : { reduceOnly: 'true' }),
            }, credentials) as Record<string, unknown>;
            if (!accepted?.['algoId'] || ['REJECTED', 'EXPIRED', 'CANCELED'].includes(String(accepted['algoStatus']))) {
              throw new Error('algo-order-not-confirmed');
            }
            legs.push({ ...order, venueOrderId: String(accepted['algoId']) });
          } catch {
            failed.push(stop ? '止损' : '止盈');
          }
        }
      };
      const task = send();
      pending.set(key, task);
      try { await task; } finally { pending.delete(key); }
      if (legs.length === 2) {
        for (const [id, sibling] of [[legs[0]!.clientOrderId, legs[1]!.clientOrderId], [legs[1]!.clientOrderId, legs[0]!.clientOrderId]] as const) {
          peers.set(keyOf(account.id, id), { executorSessionId: plan.executorSessionId, accountId: account.id, id, sibling, symbol });
        }
      }
      return { legs, ...(failed.length ? { protectionIssue: '入场已成交，' + failed.join('、') + '单未确认，请立即核对仓位和保护单。' } : {}) };
    },
    readState(session: string) {
      return {
        kind: stateKind,
        plans: [...plans.values()].filter(p => p.executorSessionId === session).map(p => ({ ...p })),
        peers: [...peers.values()].filter(p => p.executorSessionId === session),
      };
    },
    restoreState(session: string, raw: unknown) {
      const data = raw as { kind: string; plans: Plan[]; peers: Peer[] };
      if (data?.kind !== stateKind || !Array.isArray(data.plans) || !Array.isArray(data.peers)
        || data.plans.some(p => !p || p.executorSessionId !== session || !p.accountId || !p.clientOrderId ||
          !p.instrument?.ticker || !Number.isFinite(p.qty) || p.qty <= 0 || p.covered > p.qty ||
          !['buy', 'sell'].includes(p.side) || !Number.isFinite(p.covered) || p.covered < 0 ||
          typeof p.hedge !== 'boolean' || !validProtection(p.settings))
        || data.peers.some(p => !p || p.executorSessionId !== session || !p.accountId || !p.symbol || !/^(sl|tp)_[a-f0-9]{28}$/.test(p.id)
          || p.sibling !== (p.id.startsWith('sl_') ? 'tp_' : 'sl_') + p.id.slice(3))) {
        throw new Error('invalid-' + stateKind + '-state');
      }
      for (const p of data.plans) plans.set(keyOf(p.accountId, p.clientOrderId), { ...p });
      for (const p of data.peers) peers.set(keyOf(p.accountId, p.id), p);
    },
  };
}
