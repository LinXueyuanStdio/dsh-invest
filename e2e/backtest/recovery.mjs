import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { participant } from './participant.mjs';

// The disconnected reader and an independent writer share only the executor key.
// Replay exactly once from the reader's durable cursor after a full host restart.
export async function recovery(host, executorSessionId, key, place) {
  const reader = participant(host, executorSessionId, key, 'rest', 'reader');
  const writer = participant(host, executorSessionId, key, 'ws', 'writer');
  try {
    await reader.connect();
    const before = await reader.call('sync');
    await reader.close();
    await writer.connect();
    const clients = ['offline-first', 'offline-second', 'offline-third'];
    for (const client of clients) assert((await writer.call('submit', place(client))).ok);
    for (let attempt = 0; attempt < 80; attempt++) {
      if ((await writer.call('list_inbox', { actionId: clients.at(-1) })).items[0]?.result === 'accepted') break;
      await delay(100);
    }
    await writer.close();
    await host.restart();
    await reader.connect();
    const view = await reader.call('read_snapshot', { detail: 'full' });
    assert.equal(view.strategies.filter(item => item.strategySessionId === 'reader').length, 1);
    const resumed = await reader.call('sync');
    assert(resumed.events.length > 8);
    assert(resumed.events.every((event, index) => event.seq === before.lastSeq + 1 + index));
    assert.equal(resumed.events.at(-1).seq, resumed.lastSeq);
    assert.deepEqual(view.fills.map(fill => fill.clientOrderId), clients);
    const again = await reader.call('sync');
    assert(!again.events.some(event => event.seq <= resumed.lastSeq));
    const accountId = view.accounts[0].accountId;
    const seen = new Map();
    const pages = [];
    for (let read = 0; read < 2; read++) {
      let cursor;
      do {
        const page = await reader.call('list_fills', { accountId, scope: 'account', limit: 1, ...(cursor && { cursor }) });
        pages.push(page);
        for (const fill of page.items) {
          if (seen.has(fill.fillId)) assert.deepEqual(seen.get(fill.fillId), fill);
          seen.set(fill.fillId, fill);
        }
        cursor = page.nextCursor;
      } while (cursor);
      assert.equal(seen.size, clients.length);
    }
    assert.equal(pages.length, 2 * clients.length);
    const quantity = [...seen.values()].reduce((total, fill) => total + Number(fill.qty), 0);
    assert.equal(Number(view.positions[0].qty), quantity);
    const receipt = await reader.call('list_inbox', { actionId: clients[0] });
    assert.equal(receipt.items[0].strategySessionId, 'writer');
    const reconciliation = await reader.call('reconcile');
    assert.equal(reconciliation.checked, 1);
    assert.equal(reconciliation.drift, 0);
    assert.equal(reconciliation.failed, 0);
    // A non-marketable IOC exit must not leave a resting order on the shared book.
    const exits = [];
    for (const [actionId, price, expected] of [['ioc-miss', '2.00', 'rejected'], ['ioc-exit', '1.20', 'accepted']]) {
      const action = place(actionId);
      action.args = { ...action.args, side: 'sell', reduceOnly: true, type: 'limit', price, timeInForce: 'IOC' };
      assert((await reader.call('submit', action)).ok);
      let outcome;
      for (let attempt = 0; attempt < 100; attempt++) {
        [outcome] = (await reader.call('list_inbox', { actionId })).items;
        if (outcome?.status === 'settled') break;
        await delay(100);
      }
      assert.equal(outcome?.result, expected);
      const open = await reader.call('list_orders', { accountId, scope: 'account', openOnly: true });
      assert.deepEqual(open.items, []);
      exits.push({ action, outcome, open });
    }
    const after = await reader.call('read_snapshot', { detail: 'full' });
    assert.equal(after.fills.at(-1).clientOrderId, 'ioc-exit');
    assert.equal(Number(after.positions[0].qty), quantity - Number(after.fills.at(-1).qty));
    return { lastSeq: before.lastSeq, resumed, pages, receipt, reconciliation, positions: view.positions,
      exits, remaining: after.positions, fills: after.fills };
  } finally {
    await Promise.all([reader.close(), writer.close()]);
  }
}
