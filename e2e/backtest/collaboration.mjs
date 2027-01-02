import assert from 'node:assert/strict';
import { join } from 'node:path';
import { participant } from './participant.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { agentDriver, eventually } from './agents.mjs';
import { paperHost, paperOptions } from './host.mjs';

const driver = await agentDriver();
const workers = [];
let host;
try {
  host = await paperHost(process.argv[2] ? { cert: process.argv[2], key: process.argv[3] } : undefined, driver.model);
  const executorSessionId = 'es_collaboration';
  const otherSessionId = 'es_other';
  const first = await driver.create(host, 'a1');
  const second = await driver.create(host, 'a2');
  const target = { executorSessionId };
  const snapshot = () => host.action('executor.read_snapshot', { ...target, detail: 'full' });
  await first.invoke('executor.create', paperOptions(executorSessionId));
  await second.invoke('executor.link', target);
  await first.invoke('executor.link', target);
  const initial = await snapshot();
  assert.deepEqual(initial.link.sessionIds, [first.sessionId, second.sessionId]);
  const smallAccount = paperOptions(otherSessionId);
  smallAccount.accounts[0].initialCash = 35;
  await host.action('executor.create', smallAccount);
  await first.invoke('executor.link', { executorSessionId: otherSessionId }, true);
  await first.invoke('executor.unlink', { ...target, agentSessionId: first.sessionId });
  assert.deepEqual((await snapshot()).link.sessionIds, [second.sessionId]);
  await first.invoke('executor.link', { executorSessionId: otherSessionId });
  await first.invoke('executor.unlink', { executorSessionId: otherSessionId, agentSessionId: first.sessionId });
  await first.invoke('executor.link', target);
  console.log('Agent sessions linked');
  await first.invoke('executor.api_key.create', { executorSessionId: otherSessionId, name: 'outside' }, true);
  const receipt = await first.invoke('executor.api_key.create', { ...target, name: 'shared clients' });
  const issued = JSON.parse(receipt.slice(receipt.indexOf('{'), receipt.lastIndexOf('}') + 1));
  const key = issued.apiKey;
  assert(issued.apiKeyId && typeof key === 'string' && key.startsWith('dsh_es_'));
  const listed = await second.invoke('executor.api_key.list', target);
  assert(listed.includes(issued.apiKeyId) && !listed.includes(key));
  const bindings = [];
  const conversations = [];
  async function facts() {
    const view = await snapshot();
    bindings.push({ agents: view.link.sessionIds ?? [], strategies: view.strategies.map(row => row.strategySessionId), asOfSeq: view.asOfSeq });
    return view;
  }
  for (const transport of ['ws', 'rest', 'cli']) {
    const worker = participant(host, executorSessionId, key, transport, transport + '-instance');
    workers.push(worker);
    await worker.connect();
    const view = await worker.call('read_snapshot', { detail: 'full' });
    assert.equal(view.accounts[0].mode, 'paper');
    assert(view.actions.some(action => action.actionName === 'message.send'));
  }
  const [ws, rest, cli] = workers;
  assert.equal((await facts()).strategies.length, 3);
  const message = (actionId, args) => ({ actionId, target: { kind: 'compose' }, name: 'message.send', args: { text: actionId, ...args } });
  const submitArgs = ({ name, args, ...call }) => ({ ...call, actionName: name, actionArgs: args });
  const ask = (actionId, worker) => first.invoke('executor.submit', { ...target, ...submitArgs(message(actionId,
    { to: { kind: 'strategy', strategySessionId: worker.strategySessionId } })) });
  async function settle(actionId, result) {
    const receipt = await eventually(async () => (await snapshot()).inbox.find(item =>
      item.actionId === actionId && item.status === 'settled'), 'settlement ' + actionId);
    assert.equal(receipt.result, result, JSON.stringify(receipt));
    return receipt;
  }
  async function send(worker, actionId, args, expected) {
    const submitted = await worker.call('submit', message(actionId, args));
    assert(submitted.ok, JSON.stringify(submitted));
    await settle(actionId, expected.length ? 'accepted' : 'rejected');
    const read = () => driver.deliveries.filter(row => row.actionId === actionId).map(row => row.agent).sort();
    await eventually(() => read().length >= expected.length, 'agent delivery ' + actionId);
    assert.deepEqual(read(), expected);
    conversations.push({ actionId, expected });
  }
  await ask('question', ws);
  await settle('question', 'accepted');
  const page = await ws.call('sync');
  assert.equal(page.events.find(event => event.type === 'plugin:executor-message')?.data.text, 'question');
  await send(ws, 'reply', { replyTo: 'question' }, ['a1']);
  await send(rest, 'direct', { to: { kind: 'agent', agentSessionId: second.sessionId } }, ['a2']);
  await send(cli, 'broadcast', { to: { kind: 'agent', broadcast: true } }, ['a1', 'a2']);
  await send(ws, 'ambiguous', { to: { kind: 'agent' } }, []);
  await send(rest, 'wrong-strategy', { replyTo: 'question' }, []);
  console.log('Agent delivery verified');
  const accountId = 'paper-a';
  const instrument = { venue: 'binance', market: 'linear-usdt', ticker: 'BEAT/USDT:USDT' };
  const orderTarget = initial.actions.find(row => row.actionName === 'order.place').target;
  const place = (actionId, price) => ({ name: 'order.place', target: orderTarget, actionId,
    args: { clientOrderId: actionId, instrument, qty: '20', leverage: 1, side: 'buy',
      ...(price ? { type: 'limit', price } : { type: 'market', referencePrice: '1.25' }) } });
  const cancel = (actionId, clientOrderId) => ({ actionId, target: orderTarget, name: 'order.cancel', args: { clientOrderId } });
  const submit = async (worker, action) => {
    const receipt = await worker.call('submit', action);
    assert(receipt.ok, JSON.stringify(receipt));
  };
  await submit(ws, place('ws-entry'));
  await first.invoke('executor.submit', { ...target, ...submitArgs(place('first-entry')) });
  await second.invoke('executor.submit', { ...target, ...submitArgs(place('second-entry')) });
  await submit(rest, place('rest-entry'));
  await submit(cli, place('cli-entry'));
  await settle('cli-entry', 'accepted');
  const traded = await facts();
  const owners = [ws.strategySessionId, first.sessionId, second.sessionId, rest.strategySessionId, cli.strategySessionId];
  const trades = ['ws-entry', 'first-entry', 'second-entry', 'rest-entry', 'cli-entry'];
  assert.deepEqual(traded.fills.map(fill => fill.clientOrderId), trades);
  assert.deepEqual(trades.map(actionId => {
    const receipt = traded.inbox.find(row => row.actionId === actionId);
    return receipt.agentSessionId ?? receipt.strategySessionId;
  }), owners);
  assert.equal(Number(traded.positions[0].qty), 100);
  for (const [worker, actionId] of [[ws, 'ws-entry'], [rest, 'rest-entry'], [cli, 'cli-entry']]) {
    await worker.connect();
    const orders = await worker.call('list_orders', { accountId, clientOrderId: actionId });
    assert.equal(orders.items[0].status, 'filled');
    assert.equal(orders.items[0].qty, orders.items[0].filledQty);
    assert.equal(Number(orders.items[0].avgPrice), 1.25);
    const inbox = await worker.call('list_inbox', { status: 'settled', detail: 'full' });
    assert(inbox.items.some(row => row.actionId === actionId && row.result === 'accepted'));
    const fills = await worker.call('list_fills', { accountId, clientOrderId: actionId });
    assert.equal(fills.items.length, 1);
    assert.equal(fills.items[0].feeCurrency, 'USDT');
    const checkpoint = JSON.parse(await readFile(worker.checkpoint, 'utf8'));
    const next = await worker.call('sync');
    assert.equal(next.events[0].seq, checkpoint.lastSeq + 1);
    assert.equal(next.lastSeq, next.events.at(-1).seq);
    if (worker !== ws) assert(!next.events.some(row => row.data?.text === 'question'));
    assert(!checkpoint.pending);
  }
  console.log('Shared FIFO and recovery verified');
  // Two strategies cancel the same resting order. Trust the book after the race.
  await submit(ws, place('resting', '1.0'));
  await settle('resting', 'accepted');
  assert((await rest.call('list_orders', { accountId, openOnly: true })).items.some(row => row.clientOrderId === 'resting'));
  await Promise.all([submit(ws, cancel('cancel-ws', 'resting')), submit(rest, cancel('cancel-rest', 'resting'))]);
  await eventually(async () => (await snapshot()).inbox.filter(row => row.actionId.startsWith('cancel-') && row.status === 'settled').length === 2, 'cancel race');
  assert.equal((await rest.call('list_orders', { accountId, openOnly: true })).items.length, 0);
  const canceled = (await ws.call('list_orders', { accountId, clientOrderId: 'resting' })).items;
  assert.equal(canceled[0].status, 'canceled');
  await submit(ws, place('crossed', '1.26'));
  await submit(rest, cancel('late-cancel', 'crossed'));
  await eventually(async () => (await snapshot()).inbox.some(row => row.actionId === 'late-cancel' && row.status === 'settled'), 'late cancellation');
  assert.equal((await ws.call('list_orders', { accountId, clientOrderId: 'crossed' })).items[0].status, 'filled');
  await ask('later', ws);
  await settle('later', 'accepted');
  await first.invoke('executor.unlink', { ...target, agentSessionId: first.sessionId });
  await first.invoke('executor.link', { executorSessionId: otherSessionId });
  await send(ws, 'late-reply', { replyTo: 'later' }, []);
  await send(ws, 'cross-session', { to: { kind: 'agent', agentSessionId: first.sessionId } }, []);
  await send(ws, 'one-recipient', { to: { kind: 'agent' } }, ['a2']);
  await first.invoke('executor.unlink', { executorSessionId: otherSessionId, agentSessionId: first.sessionId });
  await first.invoke('executor.link', target);
  assert((await rest.call('unlink')).ok);
  assert.equal((await rest.call('read_snapshot')).ok, false);
  const revoked = await facts();
  assert.equal(revoked.link.sessionIds.length, 2);
  assert.equal(revoked.strategies.length, 2);
  await first.invoke('executor.submit', { ...target, ...submitArgs(place('after-first')) });
  await second.invoke('executor.submit', { ...target, ...submitArgs(place('after-second')) });
  await second.invoke('executor.unlink', target);
  assert.equal((await facts()).link.sessionIds?.length ?? 0, 0);
  await send(ws, 'no-recipient', {}, []);
  await submit(ws, place('after-unlink'));
  await settle('after-unlink', 'accepted');
  const final = await facts();
  assert.equal(final.fills.length, 9);
  assert.equal(Number(final.positions[0].qty), 180);
  const events = [];
  for (let fromSeq = 1; fromSeq <= final.asOfSeq; fromSeq += 50) {
    const range = await ws.call('list_events', { fromSeq, toSeq: Math.min(final.asOfSeq, fromSeq + 49), limit: 50, includeData: true });
    events.push(...range.events);
  }
  assert.equal(events.length, final.asOfSeq);
  assert.equal(events.filter(event => event.type === 'link/agent-opened' && event.data.agentSessionId === first.sessionId).length, 2); // the founding Agent is in the header
  for (const { actionId, expected } of conversations) {
    const actual = driver.deliveries.filter(row => row.actionId === actionId).map(row => row.agent).sort();
    assert.deepEqual(actual, expected);
  }
  // The second account can afford one of two otherwise identical orders.
  const otherKey = await host.provision(otherSessionId);
  driver.secrets.add(otherKey);
  const small = participant(host, otherSessionId, otherKey, 'rest', 'small-account');
  workers.push(small);
  await small.connect();
  await submit(small, place('affordable'));
  await submit(small, place('insufficient'));
  const limited = await eventually(async () => {
    const view = await small.call('read_snapshot', { detail: 'full' });
    return view.inbox.some(row => row.actionId === 'insufficient' && row.status === 'settled') && view;
  }, 'insufficient funds');
  assert.equal(limited.fills.length, 1);
  assert.equal(limited.fills[0].clientOrderId, 'affordable');
  assert.equal(limited.inbox.find(row => row.actionId === 'insufficient').result, 'rejected');
  assert(Number(limited.accounts[0].availableCash) < 25);
  await first.invoke('executor.link', target);
  const deletion = await first.invoke('executor.api_key.delete', { ...target, apiKeyId: issued.apiKeyId });
  assert(!deletion.includes(key));
  assert.equal((await host.action('executor.api_key.list', target)).items.length, 0);
  driver.verify();
  const report = join(host.dshHome, 'collaboration-report.json');
  const evidence = JSON.stringify({ bindings, actions: driver.receipts, conversations, deliveries: driver.deliveries, initial: initial.accounts, limited: limited.inbox,
    final: final.accounts, events, orders: final.orders, fills: final.fills, inbox: final.inbox }, null, 2);
  for (const secret of [key, ...driver.secrets]) assert(!evidence.includes(secret));
  await writeFile(report, evidence);
  console.log('Collaboration OK', { agents: 2, strategies: workers.length, fills: final.fills.length, report });
} finally {
  await Promise.all(workers.map(worker => worker.close()));
  await host?.close();
  await driver.model.close();
}
