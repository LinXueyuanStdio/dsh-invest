import {
  checkHttpStatus,
  identifier,
  list,
  number,
  parseJson,
  record,
  type BrokerContext,
  type ReadOnlyBrokerDriver,
} from 'dsh-invest-broker';

const url = 'https://agent.robinhood.com/mcp/trading';
const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const names = ['get_portfolio', 'get_equity_positions'] as const;
function requireValue(condition: unknown): asserts condition {
  if (!condition) throw new Error('Unsupported Robinhood MCP response');
}

function reply(body: string, stream: boolean, id: number) {
  const messages = stream
    ? body
        .replaceAll('\r\n', '\n')
        .split('\n\n')
        .map((event) =>
          event
            .split('\n')
            .filter((s) => s.startsWith('data:'))
            .map((s) => s.slice(5).trimStart())
            .join('\n'),
        )
        .filter(Boolean)
    : [body];
  const results = messages.map((item) => record(parseJson(item))).filter((msg) => msg.id === id);
  const result = results[0];
  requireValue(results.length === 1 && result?.jsonrpc === '2.0' && !result.error);
  return record(result.result);
}

// 仅解释运营者核实过的字段路径。无脚本表达式，也不接收自定义工具名或服务器地址。
function field(root: unknown, path: unknown): unknown {
  let value = root;
  for (const key of identifier(path).split('.')) {
    requireValue(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key) && Object.hasOwn(record(value), key));
    value = record(value)[key];
  }
  return value;
}

function ticker(value: string) {
  requireValue(/^[A-Z][A-Z0-9.-]{0,13}$/.test(value));
  return value;
}

async function snapshot(ctx: BrokerContext) {
  requireValue(ctx.mode === 'live');
  const account = identifier(ctx.credentials.accountId);
  const mapping = record(parseJson(identifier(ctx.credentials.mapping)));
  const headers: Record<string, string> = {
    Authorization: 'Bearer ' + identifier(ctx.credentials.accessToken),
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  let serial = 0;
  async function rpc(method: string, params: object, notify = false) {
    const id = ++serial;
    const res = await ctx.fetch(url, {
      method: 'POST',
      headers: { ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notify ? {} : { id }) }),
    });
    checkHttpStatus(res.status, notify ? 202 : 200);
    if (notify) return {};
    const kind = res.headers?.get('content-type')?.split(';')[0]?.trim();
    requireValue(kind === 'application/json' || kind === 'text/event-stream');
    const body = reply(await res.text(), kind === 'text/event-stream', id);
    if (method === 'initialize') {
      const session = res.headers?.get('mcp-session-id');
      if (session) {
        requireValue(/^[!-~]+$/.test(session));
        headers['MCP-Session-Id'] = session;
      }
    }
    return body;
  }
  try {
    const init = await rpc('initialize', {
      protocolVersion: versions[0],
      capabilities: {},
      clientInfo: { name: 'dsh-invest-provider-robinhood', version: '0.1.0' },
    });
    const version = identifier(init.protocolVersion);
    requireValue(versions.includes(version) && record(init.capabilities).tools);
    headers['MCP-Protocol-Version'] = version;
    await rpc('notifications/initialized', {}, true);
    const discovered = new Map<string, string>();
    let cursor: string | undefined;
    for (let page = 0; page < 12; page++) {
      const result = await rpc('tools/list', cursor ? { cursor } : {});
      for (const tool of list(result.tools)) {
        for (const name of names) {
          if (tool.name !== name) continue;
          const schema = record(tool.inputSchema);
          const props = record(schema.properties);
          const keys = ['account_id', 'account_number', 'accountId'].filter((k) => Object.hasOwn(props, k));
          const key = keys[0];
          requireValue(!discovered.has(name) && schema.type === 'object' && keys.length === 1 && key);
          requireValue(
            record(props[key]).type === 'string' &&
              (!schema.required || (Array.isArray(schema.required) && schema.required.every((k) => k === key))),
          );
          requireValue(!tool.annotations || record(tool.annotations).readOnlyHint !== false);
          discovered.set(name, key);
        }
      }
      if (!result.nextCursor || discovered.size === names.length) break;
      cursor = identifier(result.nextCursor);
    }
    requireValue(discovered.size === names.length);
    async function read(name: (typeof names)[number]) {
      const result = await rpc('tools/call', { name, arguments: { [discovered.get(name)!]: account } });
      requireValue(!result.isError);
      if (result.structuredContent !== undefined) return record(result.structuredContent);
      const content = list(result.content);
      requireValue(content.length === 1 && content[0]?.type === 'text');
      return record(parseJson(identifier(content[0].text)));
    }
    const funds = await read('get_portfolio');
    const holdings = await read('get_equity_positions');
    requireValue(
      field(funds, mapping.portfolioAccount) === account && field(holdings, mapping.positionsAccount) === account,
    );
    requireValue(field(funds, mapping.currency) === 'USD');
    for (const data of [funds, holdings]) {
      requireValue(!data.next && !data.nextCursor && !data.next_cursor && !data.has_more && !data.hasMore);
    }
    const rows = list(field(holdings, mapping.positions));
    requireValue(rows.length === number(field(holdings, mapping.totalCount)));
    return {
      readOnly: true,
      cash: number(field(funds, mapping.cash)),
      equity: number(field(funds, mapping.equity)),
      availableCash: mapping.availableCash === undefined ? undefined : number(field(funds, mapping.availableCash)),
      frozenCash: mapping.frozenCash === undefined ? undefined : number(field(funds, mapping.frozenCash)),
      positions: rows.map((row) => ({
        ticker: ticker(identifier(field(row, mapping.ticker))),
        qty: number(field(row, mapping.quantity)),
        avgPrice: number(field(row, mapping.averagePrice)),
        markPrice: mapping.markPrice === undefined ? undefined : number(field(row, mapping.markPrice)),
        availableQty: mapping.availableQty === undefined ? undefined : number(field(row, mapping.availableQty)),
      })),
    };
  } finally {
    if (headers['MCP-Session-Id']) await ctx.fetch(url, { method: 'DELETE', headers }).catch(() => undefined);
  }
}

export const driver = {
  id: 'robinhood',
  readOnly: true,
  label: 'Robinhood Trading MCP (read only)',
  modes: ['live'],
  currency: 'USD',
  fields: [
    { key: 'accountId', label: 'Agent account ID / number', secret: true, required: true },
    { key: 'accessToken', label: 'Trading MCP OAuth access token', secret: true, required: true },
    { key: 'mapping', label: 'Verified response paths (JSON)', secret: false, required: true, multiline: true },
  ],
  ticker,
  snapshot,
} satisfies ReadOnlyBrokerDriver;
