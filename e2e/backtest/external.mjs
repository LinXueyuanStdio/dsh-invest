// A strategy process with no dsh-invest imports. Each worker owns its cursor and unresolved action.
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';

const { DSH_INVEST_URL: origin, DSH_STRATEGY_SESSION_ID: strategySessionId, EXECUTOR_SESSION_API_KEY: key } = process.env;
const [executorSessionId, transport, checkpoint] = process.argv.slice(2);
const strategy = { kind: 'strategy', strategySessionId, strategyId: 'external', version: '1', expectedMode: 'paper' };
const state = await readFile(checkpoint, 'utf8').then(JSON.parse, error => {
  if (error.code !== 'ENOENT') throw error;
  return { executorSessionId, strategySessionId, lastSeq: 0 };
});
if (state.executorSessionId !== executorSessionId || state.strategySessionId !== strategySessionId) throw Error('wrong checkpoint');
async function save() {
  await writeFile(checkpoint + '.next', JSON.stringify(state));
  await rename(checkpoint + '.next', checkpoint);
}

const headers = { authorization: 'Bearer ' + key, 'x-strategy-session-id': strategySessionId };
const readPaths = { read_snapshot: '', list_actions: '/actions', list_orders: '/orders', list_fills: '/fills', list_inbox: '/inbox', list_events: '/events' };
let socket;
async function request(method, args = {}) {
  const name = 'executor.' + method;
  const input = { executorSessionId, ...args };
  if (transport === 'cli') {
    const { stdout, stderr } = await promisify(execFile)(process.execPath,
      ['apps/dsh-invest-cli/bin/dsh-invest.js', 'call', name, '--json', '--args', JSON.stringify(input)]);
    if ((stdout + stderr).includes(key)) throw Error('secret in CLI response');
    return JSON.parse(stdout);
  }
  if (transport === 'ws') {
    if (!socket) {
      const WebSocket = createRequire(new URL('../../packages/dsh-invest/package.json', import.meta.url))('ws');
      socket = new WebSocket(origin.replace(/^http/, 'ws') + '/dsh-invest/mux', { headers: { authorization: headers.authorization } });
      await once(socket, 'open');
      socket.send(JSON.stringify({ ch: 'hello', protocol: 2, revision: 'external' }));
      const [raw] = await once(socket, 'message');
      if (JSON.parse(raw).ch !== 'ready') throw Error('expected ready');
    }
    const requestId = crypto.randomUUID();
    socket.send(JSON.stringify({ ch: 'call', id: requestId, name, args: input }));
    const [raw] = await once(socket, 'message');
    const frame = JSON.parse(raw);
    if (frame.id !== requestId || frame.ch !== 'result') throw Error('unexpected response');
    return frame.result;
  }
  const read = Object.hasOwn(readPaths, method);
  const path = read ? readPaths[method] : '/' + (method === 'submit' ? 'actions' : method);
  const url = new URL('/dsh-invest/executor-sessions/' + executorSessionId + path, origin);
  if (read) for (const [field, value] of Object.entries(args)) url.searchParams.set(field, String(value));
  const response = await fetch(url, {
    method: read ? 'GET' : 'POST', redirect: 'error',
    headers: { ...headers, 'content-type': 'application/json' },
    body: read ? undefined : JSON.stringify(args),
  });
  if (response.status === 403) return { ok: false, code: 'forbidden' };
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.json();
}

async function command(method, args) {
  if (method === 'connect') return request('link', { strategy });
  if (method === 'unlink') return request('unlink', { strategy });
  if (method === 'sync') {
    const { asOfSeq } = await request('read_snapshot');
    const events = [];
    while (state.lastSeq < asOfSeq) {
      const fromSeq = state.lastSeq + 1;
      const toSeq = Math.min(fromSeq + 7, asOfSeq);
      const page = await request('list_events', { fromSeq, toSeq, limit: 8, includeData: true });
      if (page.events.length !== toSeq - fromSeq + 1 || page.events.some((event, index) => event.seq !== fromSeq + index)) {
        throw Error('event gap');
      }
      events.push(...page.events);
      state.lastSeq = toSeq;
      await save();
    }
    return { events, lastSeq: state.lastSeq };
  }
  if (method === 'submit') {
    state.pending = { actionId: args.actionId, clientOrderId: args.args.clientOrderId };
    await save();
  }
  const result = await request(method, args);
  if (method === 'list_inbox' && state.pending && result.items.some(item =>
    item.actionId === state.pending.actionId && item.status === 'settled')) {
    delete state.pending;
    await save();
  }
  return result;
}

process.on('message', async ({ method, args }) => {
  try {
    const result = await command(method, args);
    if (JSON.stringify(result).includes(key)) throw Error('credential exposed');
    process.send({ result });
  } catch (error) {
    process.send({ error: error.message.includes(key) ? 'credential exposed' : error.message.slice(0, 160) });
  }
});
process.on('disconnect', () => socket?.terminate());
