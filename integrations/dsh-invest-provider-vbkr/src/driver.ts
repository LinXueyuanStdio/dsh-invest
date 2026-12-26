import { identifier, json, list, number, record } from 'dsh-invest-broker';
import type { BrokerContext, OpenOrder, ReadOnlyBrokerDriver, Progress } from 'dsh-invest-broker';

function ticker(raw: string) {
  const value = raw.replace(/\.HK$/, '');
  if (!/^\d{5}$/.test(value) || value === '00000') throw new Error('Expected HK stock code');
  return value;
}

// 官方 HTTP 服务只使用网关当前会话。资金和持仓查询均未返回可供核对的资金账号。
async function query(ctx: BrokerContext, method: 'MarginFundInfo' | 'HoldsList' | 'RealEntrustList', params = {}) {
  if (ctx.mode !== 'live' || ctx.credentials.market !== 'HK') throw new Error('Expected a dedicated HK gateway');
  const response = record(
    await json(ctx, 'http://127.0.0.1:11111/trade/TradeQuery' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeout_sec: 10, params: { exchangeType: 'K', ...params } }),
    }),
  );
  if (response.ok !== true || response.err) throw new Error('Gateway query failed');
  return response.data;
}

function entries(value: unknown) {
  if (Array.isArray(value)) return list(value);
  const row = record(value);
  if ('data' in row) return Array.isArray(row.data) ? list(row.data) : [record(row.data)];
  return [row];
}

function check(row: Record<string, unknown>) {
  if (row.exchangeType !== 'K') throw new Error('Unexpected gateway market');
  return ticker(identifier(row.stockCode));
}

const states: Record<string, Progress['status']> = {
  '0': 'open',
  '1': 'open',
  '2': 'open',
  '3': 'open',
  '4': 'open',
  '5': 'canceled',
  '6': 'canceled',
  '7': 'open',
  '8': 'filled',
  '9': 'rejected',
  A: 'open',
  E: 'open',
  F: 'rejected',
  G: 'canceled',
  H: 'open',
  J: 'rejected',
  W: 'open',
};

function describeOrder(row: Record<string, unknown>) {
  const status = identifier(row.status);
  const filledQty = number(row.businessAmount),
    qty = number(row.entrustAmount);
  if (qty <= 0 || filledQty < 0 || filledQty > qty || (status === '8' && qty !== filledQty))
    throw new Error('Invalid fills');
  return {
    status: Object.hasOwn(states, status) ? states[status]! : ('unknown' as const),
    qty,
    filledQty,
    amount: filledQty ? number(row.businessBalance) : 0,
  };
}

export const driver = {
  id: 'vbkr',
  identityFields: ['market'],
  label: '华盛 OpenAPI Gateway (HK · read only)',
  modes: ['live'],
  currency: 'HKD',
  readOnly: true,
  fields: [{ key: 'market', label: '单账户网关市场 / Dedicated gateway market (HK)', required: true, secret: false }],
  ticker,
  async snapshot(ctx) {
    const funds = record(await query(ctx, 'MarginFundInfo'));
    const cash = number(funds.enableBalance);
    const holdings = entries(await query(ctx, 'HoldsList'));
    return {
      readOnly: true,
      cash,
      availableCash: cash,
      frozenCash: funds.frozenBalance == null ? undefined : number(funds.frozenBalance),
      equity: number(funds.assetBalance),
      positions: holdings.map((row) => ({
        ticker: check(row),
        qty: number(row.currentAmount),
        avgPrice: number(row.costPrice),
        availableQty: number(row.enableAmount),
      })),
    };
  },
  async openOrders(ctx) {
    const active: OpenOrder[] = [];
    const cursors = new Set<string>();
    const queryCount = 20;
    let queryParamStr = '0';
    for (let page = 0; page < 50; page++) {
      if (cursors.has(queryParamStr)) throw new Error('Repeated gateway cursor');
      const rows = entries(await query(ctx, 'RealEntrustList', { queryCount, queryParamStr }));
      if (rows.length > queryCount) throw new Error('Invalid gateway page');
      cursors.add(queryParamStr);
      for (const row of rows) {
        const stock = check(row);
        const { status, qty, filledQty, amount } = describeOrder(row);
        if (status === 'unknown') throw new Error('Unknown gateway order state');
        if (status !== 'open') continue;
        const venueOrderId = identifier(row.entrustId);
        if (
          !/^\d+$/.test(venueOrderId) ||
          (row.entrustBs !== '1' && row.entrustBs !== '2') ||
          !['0', '2', '3', '4'].includes(identifier(row.entrustTypeNum))
        )
          throw new Error('Unsupported gateway order');
        active.push({
          venueOrderId,
          ticker: stock,
          side: row.entrustBs === '1' ? 'buy' : 'sell',
          type: 'limit',
          price: number(row.entrustPrice),
          qty,
          filledQty,
          filledNotional: amount,
        });
      }
      if (rows.length < queryCount) return active;
      queryParamStr = identifier(rows.at(-1)!.queryParamStr);
    }
    throw new Error('Incomplete gateway order list');
  },
  async status(ctx, ref) {
    const id = identifier(ref.venueOrderId);
    if (!/^\d+$/.test(id)) throw new Error('Invalid gateway order ID');
    const rows = entries(await query(ctx, 'RealEntrustList', { entrustId: [id] }));
    if (!rows.length) return { status: 'unknown', filledQty: 0 };
    const row = rows[0]!;
    if (rows.length !== 1 || identifier(row.entrustId) !== id) throw new Error('Ambiguous gateway order');
    check(row);
    const { status, filledQty, amount } = describeOrder(row);
    return { status, filledQty, avgPrice: filledQty ? amount / filledQty : undefined };
  },
} satisfies ReadOnlyBrokerDriver;
