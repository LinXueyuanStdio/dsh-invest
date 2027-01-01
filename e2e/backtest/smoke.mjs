import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { get as plainGet } from 'node:http';
import { get as secureGet } from 'node:https';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { recovery } from './recovery.mjs';
import { paperHost } from './host.mjs';

const WebSocket = createRequire(new URL('../../packages/dsh-invest/package.json', import.meta.url))('ws');
const tls = process.argv[2] && process.argv[3] ? { cert: process.argv[2], key: process.argv[3] } : undefined;
const host = await paperHost(tls);
const executorSessionId = 'es_protocol';
const other = 'es_other';
const strategy = strategySessionId => ({ kind: 'strategy', strategySessionId, strategyId: 'simple', version: 'dev', expectedMode: 'paper' });
let socket;
async function until(check, stage) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  throw Error('timeout: ' + stage);
}
try {
  if (tls) {
    assert(host.origin.startsWith('https://'));
    const handshake = options => new Promise((resolve, reject) => {
      secureGet(host.origin, { agent: false, ...options }, response => {
        response.resume();
        resolve();
      }).on('error', reject);
    });
    await assert.rejects(handshake({ ca: [] }), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
    await assert.rejects(handshake({ servername: 'invalid.example' }), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
    const untrusted = new WebSocket(host.origin.replace(/^http/, 'ws') + '/dsh-invest/mux', { ca: [] });
    await assert.rejects(once(untrusted, 'open'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
  }
  await host.create(executorSessionId);
  await host.create(other);
  const key = await host.provision(executorSessionId);
  const otherKey = await host.provision(other);
  assert(!existsSync(join(host.dshHome, 'invest', 'executor-keys.sqlite')));
  for (const sessionId of [executorSessionId, other]) {
    const db = new DatabaseSync(join(host.workspace, '.dsh/invest/executor-sessions', sessionId, 'session.sqlite'), { readOnly: true });
    try {
      const rows = db.prepare('SELECT executorSessionId, digest FROM executor_api_keys').all();
      assert.deepEqual(rows.map(row => row.executorSessionId), [sessionId]);
      assert.match(rows[0].digest, /^[a-f0-9]{64}$/);
    } finally { db.close(); }
  }
  // Use a separate source address without opening any public listener. Only the
  // canonical loopback address is eligible for plaintext executor access.
  const remoteStatus = await new Promise((resolve, reject) => {
    (tls ? secureGet : plainGet)(host.origin + '/dsh-invest/executor-sessions/' + executorSessionId, {
      localAddress: '127.0.0.2', agent: false, headers: { authorization: 'Bearer ' + key },
    }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(remoteStatus, tls ? 403 : 401);
  const exchanges = [];
  async function request(path, body, { token = key, expected = 200, instance = 's1', session = executorSessionId } = {}) {
    const response = await fetch(host.origin + '/dsh-invest/executor-sessions/' + session + path, {
      headers: { ...(token && { authorization: 'Bearer ' + token }), 'x-strategy-session-id': instance, 'content-type': 'application/json' },
      method: body ? 'POST' : 'GET', body: JSON.stringify(body),
    });
    const data = await response.text();
    assert(!data.includes(key));
    assert.equal(response.status, expected, path + ' ' + data.slice(0, 120));
    if (response.ok) {
      const result = JSON.parse(data);
      if (path !== '?detail=full') exchanges.push({ session, instance, path, body, result });
      return result;
    }
    exchanges.push({ path, status: response.status });
  }
  async function cli(name, args = {}) {
    const { stdout, stderr } = await promisify(execFile)(process.execPath,
      ['apps/dsh-invest-cli/bin/dsh-invest.js', 'call', 'executor.' + name, '--json', '--args', JSON.stringify({ executorSessionId, ...args })],
      { env: { ...process.env, DSH_INVEST_URL: host.origin, DSH_STRATEGY_SESSION_ID: 's2', EXECUTOR_SESSION_API_KEY: key } });
    assert(!(stdout + stderr).includes(key));
    return JSON.parse(stdout);
  }
  const declaration = { strategy: strategy('s1') };
  await request('/link', declaration, { token: '', expected: 401 });
  await request('/link', declaration, { token: key + 'bad', expected: 401 });
  await request('/link', declaration, { token: otherKey, expected: 403 });
  await request('/actions', {}, { expected: 403 });
  await request('/link', { strategy: { ...strategy('s1'), expectedMode: 'live' } }, { expected: 409 });
  await request('/link', declaration);
  await request('/link', declaration, { session: other, token: otherKey, expected: 409 });
  await request('/actions', { actor: 'agent' }, { expected: 403 });
  await request('/actions', { cwd: host.workspace }, { expected: 403 });
  assert((await cli('link', { strategy: strategy('s2') })).ok);
  assert.equal((await cli('read_snapshot', { detail: 'full' })).strategies.length, 2);
  const frames = [];
  socket = new WebSocket(host.origin.replace(/^http/, 'ws') + '/dsh-invest/mux', { ...(tls && { localAddress: '127.0.0.2' }), headers: { authorization: 'Bearer ' + key } });
  socket.on('message', raw => frames.push(JSON.parse(String(raw))));
  await once(socket, 'open');
  const send = frame => socket.send(JSON.stringify(frame));
  send({ ch: 'hello', protocol: 2, revision: 'external' });
  await until(() => frames.some(frame => frame.ch === 'ready'), 'ready');
  let sequence = 0;
  async function call(name, args = {}) {
    const requestId = String(++sequence);
    send({ ch: 'call', id: requestId, name: 'executor.' + name, args: { executorSessionId, ...args } });
    return until(() => frames.find(frame => frame.ch === 'result' && frame.id === requestId)?.result, name);
  }
  assert((await call('link', declaration)).ok);
  const marketPath = (query, accountId = 'paper-a') =>
    '/market?' + new URLSearchParams({ accountId, query: JSON.stringify(query) });
  const bars = { kind: 'bars', ticker: 'BTC/USDT:USDT', timeframe: '15m', limit: 2 };
  await request(marketPath(bars), undefined, { instance: 'not-linked', expected: 403 });
  await request(marketPath(bars, 'other-account'), undefined, { expected: 400 });
  await request(marketPath({ ...bars, limit: 1001 }), undefined, { expected: 400 });
  await request(marketPath({ ...bars, url: 'invalid' }), undefined, { expected: 400 });
  const page = await request(marketPath(bars));
  assert.equal(page.items[0].close, 60000);
  assert.equal(page.items[0].quoteVolume, 600);
  assert.equal(page.items[0].takerBuyQuoteVolume, 0);
  const accountId = 'paper-a';
  assert.equal((await cli('read_market', { accountId, kind: 'instruments' })).items[0].minNotional, 5);
  assert.equal((await call('read_market', { accountId, kind: 'marks' })).items[0].price, 60000);
  assert.equal((await request(marketPath({ kind: 'fundingIntervals' }))).items[0].intervalMs, 28800000);
  assert.equal((await request(marketPath({ kind: 'funding', ticker: 'BTCUSDT' }))).items[0].rate, -0.0001);
  assert((await request(marketPath({ kind: 'time' }))).time > 0);
  const decision = { kind: 'decision', summary: 'hold', observedAt: 1700000000000, cycleId: 'bar-12' };
  await request('/report', { report: decision }, { instance: 'not-linked', expected: 403 });
  await request('/report', { report: { ...decision, strategySessionId: 's2' } }, { expected: 400 });
  await request('/report', { report: { ...decision, summary: 'x'.repeat(401) } }, { expected: 400 });
  await request('/report', { report: decision });
  assert((await cli('report', { report: { kind: 'status', summary: 'ready' } })).ok);
  assert((await call('report', { report: { kind: 'metric', summary: 'latency', metrics: [{ name: 'delay', value: 7, unit: 'ms' }] } })).ok);
  send({ ch: 'sub', id: 'exec-view:1', kind: 'exec-view', key: { sessionId: executorSessionId } });
  const view = await call('read_snapshot', { detail: 'full' });
  assert.equal(view.strategies.length, 2);
  assert.deepEqual(view.strategyReports.map(row => [row.strategySessionId, row.kind]), [
    ['s1', 'metric'], ['s2', 'status'], ['s1', 'decision'],
  ]);
  assert.equal(view.strategyReports[0].metrics[0].value, 7);
  assert.equal(view.strategyReports[2].observedAt, decision.observedAt);
  assert(!view.inbox.some(row => row.actionName === 'report'));
  assert(!view.actions.some(row => row.target.kind === 'compose' &&
    !['message.send', 'subscribe', 'unsubscribe'].includes(row.actionName)));
  const { target } = view.actions.find(action => action.actionName === 'order.place');
  const instrument = { venue: 'binance', market: 'linear-usdt', ticker: 'BEAT/USDT:USDT' };
  const place = (clientOrderId, qty = '20') => ({ actionId: clientOrderId, target, name: 'order.place',
    args: { instrument, clientOrderId, side: 'buy', type: 'market', qty, referencePrice: '1.25', leverage: 20 } });
  await request('/actions', { ...place('invalid-mode'), target: { ...target, mode: '' } }, { expected: 403 });
  for (const name of ['account.setPositionMode', 'account.setMarginMode', 'account.setLeverage', 'account.transfer']) {
    assert(!view.actions.some(row => row.actionName === name));
    await request('/actions', { name, target, args: {} }, { expected: 403 });
  }
  await call('submit', place('ws-1'));
  await cli('submit', place('cli-1'));
  await request('/actions', place('rest-1'));
  await request('/actions', place('too-large', '1000000'));
  const final = await until(async () => {
    const snapshot = await request('?detail=full');
    return snapshot.fills.length === 3 && snapshot.inbox.some(row => row.actionId === 'too-large' && row.result === 'rejected') && snapshot;
  }, 'three fills and rejection');
  assert.equal(final.inbox.find(row => row.actionId === 'cli-1').strategySessionId, 's2');
  assert.equal((await call('list_orders', { accountId: 'paper-a', clientOrderId: 'ws-1' })).items.length, 1);
  assert.equal((await cli('list_fills', { accountId: 'paper-a' })).items.length, 3);
  assert(frames.some(frame => frame.ch === 'frame'), JSON.stringify(frames.map(frame => frame.ch)));
  const agentSessionId = 'agent-one';
  await host.action('executor.link', { executorSessionId, agentSessionId });
  await host.action('executor.link', { executorSessionId, agentSessionId: 'agent-two' });
  await host.action('executor.submit', { executorSessionId, actionId: 'ask-7', actionName: 'message.send',
    target: { kind: 'compose' }, actionArgs: { to: { kind: 'strategy', strategySessionId: 's1' }, text: 'why?' } }, agentSessionId);
  const messages = '/events?includeData=true&types=' + encodeURIComponent(JSON.stringify(['plugin:executor-message']));
  await until(async () => (await request(messages)).events.some(event => event.data?.text === 'why?'), 'strategy message');
  assert(!(await request(messages, undefined, { instance: 's2' })).events.some(event => event.data?.text));
  await request('/actions', { target: { kind: 'compose' }, actionId: 'ambiguous', name: 'message.send', args: { text: 'no default' } });
  await until(async () => (await request('?detail=full')).inbox.some(row => row.actionId === 'ambiguous' && row.result === 'rejected'), 'ambiguous');
  await host.action('executor.unlink', { executorSessionId });
  await request('/subscribe', { actionId: 'prices', kind: 'trades', key: { venue: 'binance', symbol: 'BEATUSDT', family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, timeframe: '1m' } });
  const market = '/events?includeData=true&types=' + encodeURIComponent(JSON.stringify(['plugin:strategy-market']));
  const observation = await until(async () => (await request(market)).events.find(event => event.data?.payload), 'market data');
  await request('/unsubscribe', { actionId: 'stop-prices', subscriptionId: observation.data.subscriptionId });
  const eventLog = [];
  for (let fromSeq = 1; fromSeq <= final.asOfSeq;) {
    const page = await request('/events?fromSeq=' + fromSeq + '&toSeq=' + Math.min(fromSeq + 7, final.asOfSeq) + '&limit=8&includeData=true');
    assert.equal(page.firstSeq, fromSeq);
    assert(page.lastSeq >= fromSeq);
    eventLog.push(...page.events);
    fromSeq = page.lastSeq + 1;
  }
  assert.equal(eventLog.length, final.asOfSeq);
  assert.deepEqual(eventLog.filter(event => event.type === 'action/call').map(event => event.data.actionId),
    ['ws-1', 'cli-1', 'rest-1', 'too-large']);
  const receipt = await request('/inbox?actionId=ws-1');
  assert.equal(receipt.items[0].strategySessionId, 's1');
  assert.equal(receipt.items[0].result, 'accepted');
  await until(async () => (await request('/inbox?status=settled&limit=1')).items[0]?.actionId === 'stop-prices', 'latest receipt');
  await request('/unlink', declaration);
  await request('/report', { report: decision }, { expected: 403 });
  assert.deepEqual((await cli('read_snapshot', { detail: 'full' })).strategyReports.map(row => row.strategySessionId), ['s2']);
  await request('/link', declaration, { expected: 409 });
  await request('', undefined, { expected: 403 });
  assert.equal((await cli('read_snapshot', { detail: 'full' })).strategies.length, 1);
  await until(() => socket.readyState === WebSocket.CLOSED, 'unlink');
  socket = new WebSocket(host.origin.replace(/^http/, 'ws') + '/dsh-invest/mux', { ...(tls && { localAddress: '127.0.0.2' }), headers: { authorization: 'Bearer ' + key } });
  frames.length = 0;
  socket.on('message', raw => frames.push(JSON.parse(String(raw))));
  await once(socket, 'open');
  send({ ch: 'hello', protocol: 2, revision: 'rotation' });
  assert((await call('link', { strategy: strategy('s2') })).ok);
  const rotated = await host.provision(executorSessionId);
  const keys = await host.action('executor.api_key.list', { executorSessionId });
  assert.equal(keys.items.length, 2);
  assert(!JSON.stringify(keys).includes(key) && !JSON.stringify(keys).includes(rotated));
  await request('/api-keys', undefined, { expected: 403 });
  await host.revoke(key);
  await until(() => socket.readyState === WebSocket.CLOSED, 'key rotation');
  await request('/link', declaration, { expected: 401 });
  await request('/link', { strategy: strategy('s2') }, { instance: 's2', token: rotated });
  await request('/link', { strategy: strategy('s3') }, { instance: 's3', token: otherKey, session: other });
  await request('/link', declaration, { token: rotated, expected: 409 });
  const restart = await recovery(host, other, otherKey, place);
  const report = join(host.dshHome, 'protocol-report.json');
  const evidence = JSON.stringify({ remoteStatus, restart, exchanges, initial: view.accounts, final: final.accounts, orders: final.orders,
    fills: final.fills, inbox: final.inbox, events: eventLog }, null, 2);
  for (const secret of [key, rotated, otherKey]) assert(!evidence.includes(secret));
  await writeFile(report, evidence);
  console.log('Paper protocol OK', { tls: !!tls, report });
} finally {
  socket?.terminate();
  await host.close();
}
