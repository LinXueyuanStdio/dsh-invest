import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { expect, it, onTestFinished } from 'vitest';
import { actionFaceOf, createInvestHandler } from '../../../packages/dsh-invest/src/index.ts';
import { createActionRegistry } from '../../../packages/dsh-invest/src/shared/actions/registry.ts';
import { DEFAULT_PREFS } from '../../../packages/dsh-invest/src/shared/prefs.ts';
import { instrumentRefKey } from '../../../packages/dsh-invest/src/shared/invest/identity.ts';
import { registerQuoteActions } from '../../../packages/dsh-invest/src/host/quotes/actions.ts';
import { createServer } from '../src/server.ts';
import type { Options } from '../src/host.ts';

const token = 'test-local-credential';
const cwd = process.cwd();

async function session(env: NodeJS.ProcessEnv, config: Partial<Options> = {}) {
  const server = createServer({ cwd, env, allow: new Set(), ...config });
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  onTestFinished(() => client.close());
  return {
    client,
    call: (name: string, args: object = {}, signal?: AbortSignal) =>
      client.callTool({ name: 'invest_action', arguments: { name, args } }, undefined, { signal }),
  };
}

const base = { side: 'host', title: '示例', idempotency: 'pure', args: { type: 'object' } } as const;

async function workbench() {
  const registry = createActionRegistry();
  registerQuoteActions(registry, {
    readRows: async rows => ({
      ok: true,
      quotes: rows.map(row => ({
        key: instrumentRefKey(row), providerId: 'sample', asOf: 10, fetchedAt: 12,
        stale: false, price: 101, prevClose: 100, chg: 1, pct: 1,
      })),
    }),
  });
  const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
    actions: actionFaceOf(registry), cliToken: token,
  });
  const host = httpServer(handler);
  host.listen(0, '127.0.0.1');
  await once(host, 'listening');
  onTestFinished(() => {
    host.closeAllConnections();
    host.close();
  });
  const address = host.address();
  if (!address || typeof address === 'string') throw new Error('缺少端口');
  const origin = 'http://127.0.0.1:' + address.port;
  const env = { DSH_INVEST_URL: origin, DSH_INVEST_TOKEN: token };
  return { registry, env, origin };
}

it('SDK 握手后可以查看真实报价动作定义，参数校验和返回值由宿主决定', async () => {
  const { registry, env } = await workbench();
  const { client, call } = await session(env);
  expect((await client.listTools()).tools).toMatchObject([{
    name: 'invest_action', annotations: { readOnlyHint: true }, inputSchema: { required: ['name'] },
  }]);
  expect((await call('list_actions', { query: 'BARS' })).structuredContent).toMatchObject({
    ok: true, result: { actions: [{ name: 'data.read_bars' }] },
  });
  expect((await call('view_action', { actionName: 'data.read_bars' })).structuredContent).toMatchObject({
    result: { args: { required: ['instrument', 'timeframe'] }, example: { name: 'data.read_bars' } },
  });
  expect(await call('data.read_bars')).toMatchObject({
    isError: true, structuredContent: { ok: false, code: 'bad-args', retryable: false },
  });
  const instrument = { venue: 'sample', market: 'stock', ticker: 'A' };
  expect((await call('data.read_quotes', { instruments: [instrument] })).structuredContent).toMatchObject({
    ok: true, result: { quotes: [{ instrument, price: 101, stale: false }] },
  });
  const off = registry.register({
    ...base, name: 'data.sample', args: { type: 'object', properties: { q: { type: 'string' } } },
    run: async (args, context) => ({ args, cwd: context?.cwd, sessionId: context?.sessionId }),
  });
  const result = await call('data.sample', { q: '测试' });
  expect(result.structuredContent).toMatchObject({
    ok: true, result: { args: { q: '测试' }, cwd, sessionId: expect.stringMatching(/^mcp-/) },
  });
  expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(result.structuredContent) }]);
  off();
  expect(await call('data.sample')).toMatchObject({ isError: true, structuredContent: { code: 'action-unknown' } });
});

it('清单、详情和直接调用遵守相同的授权，拒绝的请求不会派发', async () => {
  const { registry, env } = await workbench();
  let calls = 0;
  const run = async () => { calls++; return { ok: false, code: 'rejected' }; };
  registry.register({ ...base, name: 'settings.list_sources', run: async () => ({ sources: [] }) });
  registry.register({ ...base, name: 'settings.list_providers', run });
  registry.register({ ...base, name: 'executor.list_accounts', run });
  registry.register({ ...base, name: 'data.change', idempotency: 'mutable', run });
  registry.register({ ...base, name: 'data.ui', side: 'client', run });
  registry.register({ ...base, name: 'executor.api_key.create', idempotency: 'mutable', run });
  const { call } = await session(env);
  expect((await call('settings.list_sources')).structuredContent).toMatchObject({ ok: true, result: { sources: [] } });
  for (const name of ['executor.list_accounts', 'settings.list_providers', 'data.change', 'data.ui']) {
    expect((await call('list_actions', { query: name })).structuredContent).toMatchObject({ result: { actions: [] } });
    expect((await call('view_action', { actionName: name })).isError).toBe(true);
    expect((await call(name)).isError).toBe(true);
  }
  expect(calls).toBe(0);
  const granted = await session(env, { allow: new Set(['data.change', 'executor.api_key.create']) });
  expect((await granted.client.listTools()).tools[0]?.annotations?.readOnlyHint).toBe(false);
  expect(await granted.call('data.change')).toMatchObject({
    isError: true, structuredContent: { ok: true, result: { ok: false, code: 'rejected' } },
  });
  expect((await granted.call('executor.api_key.create')).isError).toBe(true);
  expect(calls).toBe(1);
});

it('快照先脱敏，续读限同一连接，不重放动作', async () => {
  const { registry, env } = await workbench();
  let calls = 0;
  registry.register({ ...base, name: 'data.large', run: async () => {
    calls++;
    return { apiKey: 'fake-secret', info: token, rows: '行'.repeat(17_000) };
  } });
  const { call } = await session(env);
  const first = await call('data.large');
  expect(JSON.stringify(first)).not.toMatch(/fake-secret|test-local-credential/);
  expect(first.structuredContent).toMatchObject({ result: { format: 'json-parts', page: 1 } });
  const { next } = CallToolResultSchema.parse(first).structuredContent!.result as { next: { name: string; args: object } };
  expect((await call(next.name, next.args)).structuredContent).toMatchObject({ result: { page: 2 } });
  const other = await session(env);
  expect((await other.call(next.name, next.args)).isError).toBe(true);
  expect(calls).toBe(1);
});

it('工作台可晚于 MCP 就绪，令牌更换后按记录恢复，拒绝非回环地址', async () => {
  const { origin } = await workbench();
  const dir = await mkdtemp(join(tmpdir(), 'invest-mcp-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const endpoint = join(dir, 'host.json');
  const { call } = await session({}, { endpoint });
  const save = (url: string, key: string) => writeFile(endpoint, JSON.stringify({ origin: url, token: key, pid: process.pid }));
  expect((await call('list_actions')).isError).toBe(true);
  await save('http://example.invalid', token);
  expect((await call('list_actions')).structuredContent).toMatchObject({ code: 'unreachable' });
  await save(origin, 'invalid-token');
  const rejected = await call('list_actions');
  expect(rejected.structuredContent).toMatchObject({ code: 'auth' });
  expect(JSON.stringify(rejected)).not.toContain('invalid-token');
  await save(origin, token);
  expect((await call('list_actions')).isError).toBe(false);
});

it('取消 MCP 请求会断开 HTTP 派发并中止宿主动作', async () => {
  const { registry, env } = await workbench();
  let started!: () => void;
  const running = new Promise<void>(resolve => { started = resolve; });
  let cancelled!: () => void;
  const stopped = new Promise<void>(resolve => { cancelled = resolve; });
  registry.register({ ...base, name: 'data.wait', run: async (_, context) => {
    context!.signal!.addEventListener('abort', cancelled, { once: true });
    started();
    await stopped;
  } });
  const { call } = await session(env);
  const controller = new AbortController();
  const response = call('data.wait', {}, controller.signal);
  await running;
  controller.abort();
  await expect(response).rejects.toThrow();
  await stopped;
});

it('自动发现优先使用同一工作区，多个候选无法区分时拒绝猜测', async () => {
  const { origin } = await workbench();
  const home = await mkdtemp(join(tmpdir(), 'invest-mcp-'));
  onTestFinished(() => rm(home, { recursive: true, force: true }));
  const dir = join(home, 'invest', 'hosts');
  await mkdir(dir, { recursive: true });
  const record = { origin, token, pid: process.pid, workspace: cwd };
  await writeFile(join(dir, 'one.json'), JSON.stringify(record));
  await writeFile(join(dir, 'two.json'), JSON.stringify({ ...record, workspace: home, token: 'wrong' }));
  const { call } = await session({ DSH_HOME: home });
  expect((await call('list_actions')).isError).toBe(false);
  await writeFile(join(dir, 'three.json'), JSON.stringify(record));
  expect((await call('list_actions')).structuredContent).toMatchObject({ ok: false, code: 'unreachable' });
});

it('拒绝携带令牌跟随 HTTP 重定向', async () => {
  const { origin } = await workbench();
  const redirect = httpServer((_req, res) => {
    res.writeHead(302, { location: origin + '/dsh-invest/actions' }).end();
  });
  redirect.listen(0, '127.0.0.1');
  await once(redirect, 'listening');
  onTestFinished(() => { redirect.close(); });
  const address = redirect.address();
  if (!address || typeof address === 'string') throw new Error('缺少端口');
  const { call } = await session({ DSH_INVEST_URL: 'http://127.0.0.1:' + address.port, DSH_INVEST_TOKEN: token });
  expect((await call('list_actions')).structuredContent).toMatchObject({ ok: false, code: 'unreachable' });
});
