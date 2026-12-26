import { expect, it, vi } from 'vitest';
import { driver } from '../src/driver.ts';

function setup(issue = '') {
  const funds = { id: 'A', ledger: { cash: '9', free: 7, held: 2 }, buying_power: '88', equity: '25', currency: 'USD' };
  const positions = {
    id: issue === 'account' ? 'B' : 'A',
    positions: [{ symbol: 'ABC', qty: 2, price: 8, spot: 10, free: 1 }],
    count: issue === 'partial' ? 2 : 1,
  };
  const calls: string[] = [];
  const fetch = vi.fn(async (url: string, options?: { body?: string; headers?: Record<string, string> }) => {
    expect(url).toBe('https://agent.robinhood.com/mcp/trading');
    if (!options?.body) return new Response(null, { status: 204 });
    const { id, method, params } = JSON.parse(options.body);
    if (method !== 'initialize') expect(options.headers?.['MCP-Session-Id']).toBe('session');
    if (!id) return new Response(null, { status: 202 });
    let result: unknown;
    if (method === 'initialize') result = { protocolVersion: '2025-11-25', capabilities: { tools: {} } };
    else if (method === 'tools/list')
      result = {
        tools: ['get_portfolio', 'get_equity_positions', 'place_equity_order'].map((name) => ({
          name,
          inputSchema: {
            type: 'object',
            properties: { account_id: { type: 'string' } },
            required: issue === 'schema' ? ['other'] : ['account_id'],
          },
        })),
      };
    else {
      calls.push(params.name);
      expect(params.arguments).toEqual({ account_id: 'A' });
      result =
        params.name === 'get_portfolio'
          ? { structuredContent: funds }
          : { content: [{ type: 'text', text: JSON.stringify(positions) }] };
    }
    const json = JSON.stringify({ jsonrpc: '2.0', id, result });
    return new Response(method === 'tools/call' ? 'data: ' + json + '\n\n' : json, {
      headers: {
        'Mcp-Session-Id': 'session',
        'Content-Type': method === 'tools/call' ? 'text/event-stream' : 'application/json',
      },
    });
  });
  const mapping = JSON.stringify({
    portfolioAccount: 'id',
    positionsAccount: 'id',
    cash: 'ledger.cash',
    currency: 'currency',
    equity: 'equity',
    positions: 'positions',
    totalCount: 'count',
    ticker: 'symbol',
    quantity: 'qty',
    averagePrice: 'price',
  });
  return {
    calls,
    ctx: {
      fetch,
      credentials: { accountId: 'A', accessToken: 'token', mapping },
      now: Date.now,
      mode: 'live' as const,
    },
  };
}
it('discovers both read tools, binds the account, accepts JSON and SSE, and closes the session', async () => {
  const { ctx, calls } = setup();
  await expect(driver.snapshot(ctx)).resolves.toEqual({
    cash: 9,
    equity: 25,
    readOnly: true,
    positions: [{ ticker: 'ABC', qty: 2, avgPrice: 8 }],
  });
  expect(calls).toEqual(['get_portfolio', 'get_equity_positions']);
  expect(ctx.fetch.mock.calls.at(-1)?.[1]).toMatchObject({ method: 'DELETE' });
});
it.each(['schema', 'partial', 'account'])('rejects unsupported %s', async (issue) => {
  const { ctx, calls } = setup(issue);
  await expect(driver.snapshot(ctx)).rejects.toThrow();
  if (issue === 'schema') expect(calls).toHaveLength(0);
});
it.each([401, 403])('reports HTTP %i as an authorization failure without reading the response', async (status) => {
  const { ctx } = setup();
  const text = vi.fn();
  await expect(driver.snapshot({ ...ctx, fetch: async () => ({ status, text }) })).rejects.toMatchObject({
    code: 'unauthorized',
  });
  expect(text).not.toHaveBeenCalled();
});

it('uses only explicitly mapped marks and available balances, rejecting missing paths', async () => {
  const { ctx } = setup();
  const mapping = {
    ...JSON.parse(ctx.credentials.mapping),
    markPrice: 'spot',
    availableQty: 'free',
    availableCash: 'ledger.free',
    frozenCash: 'ledger.held',
  };
  ctx.credentials.mapping = JSON.stringify(mapping);
  expect(await driver.snapshot(ctx)).toMatchObject({
    availableCash: 7,
    frozenCash: 2,
    positions: [{ availableQty: 1, markPrice: 10 }],
  });
  ctx.credentials.mapping = JSON.stringify({ ...mapping, markPrice: 'missing' });
  await expect(driver.snapshot(ctx)).rejects.toThrow();
});
