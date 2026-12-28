import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { paperHost } from './host.mjs';

const jointQuant = resolve(process.env.JOINTQUANT_ROOT ?? join(import.meta.dirname, '../../../JointQuantStrategyEvolution'));
const executorSessionId = 'es_jointquant';
const strategySessionId = 'jq-paper';
const host = await paperHost();
try {
  const initial = await host.create(executorSessionId);
  const apiKey = await host.provision(executorSessionId);
  const state = join(host.workspace, 'client.json');
  const run = async () => {
    const { stdout } = await promisify(execFile)('python', [
      join(jointQuant, 'scripts/dsh_invest_trading.py'), '-s', join(jointQuant, 'version/347_deep_ext_gate'),
      '--executor-session', executorSessionId, '--account', 'paper-a', '--state', state,
      '--start', '2026-01-01 08:30', '--end', '2026-01-01 10:00',
    ], {
      env: { ...process.env, PYTHONUTF8: '1', DSH_INVEST_URL: host.origin,
        EXECUTOR_SESSION_API_KEY: apiKey, DSH_STRATEGY_SESSION_ID: strategySessionId },
      cwd: resolve(import.meta.dirname, '../../.tmp/backtest'), timeout: 180_000, maxBuffer: 8_000_000,
    });
    assert(!stdout.includes(apiKey));
    return stdout.split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  };
  const result = await run();
  const rounds = result.filter(row => row.bar);
  const orders = result.filter(row => row.intentId);
  assert.equal(rounds.length, 7);
  assert(rounds[0].positions.length > 0);
  assert(orders.length >= 2);
  assert(orders.some(row => row.order.reduceOnly));
  const snapshot = () => host.action('executor.snapshot', { executorSessionId, detail: 'full' });
  const final = await snapshot();
  const checkpoint = JSON.parse(await readFile(state, 'utf8'));
  assert.equal(final.orders.length, orders.length);
  assert.deepEqual(final.positions, rounds.at(-1).positions);
  assert.equal(final.accounts[0].cash, rounds.at(-1).account.cash);
  assert.notEqual(initial.accounts[0].cash, final.accounts[0].cash);
  for (const { actionId, clientOrderId, order, fills } of orders) {
    assert.equal(order.status, 'filled');
    assert.equal(final.inbox.find(row => row.actionId === actionId)?.strategySessionId, strategySessionId);
    assert.equal(final.orders.find(row => row.clientOrderId === clientOrderId)?.filledQty, order.filledQty);
    assert(fills.length && fills.every(fill => fill.feeCurrency === 'USDT' &&
      final.fills.some(row => row.fillId === fill.fillId && row.qty === fill.qty && row.fee === fill.fee)));
    assert.equal(checkpoint.orders[clientOrderId].actionId, actionId);
  }
  assert.equal(final.accounts[0].effectivePositionMode, 'one-way');
  assert(final.accounts[0].reads.ledger);
  const ledger = [];
  let cursor;
  do {
    const page = await host.action('executor.ledger', { executorSessionId, accountId: 'paper-a', limit: 1, cursor });
    ledger.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  assert.equal(new Set(ledger.map(row => row.ledgerEntryId)).size, ledger.length);
  assert.equal(ledger.filter(row => row.type === 'commission').length, final.fills.length);
  assert(ledger.some(row => row.type === 'realized-pnl'));
  const cash = ledger.reduce((balance, row) => balance + Number(row.amount), Number(initial.accounts[0].cash));
  assert(Math.abs(cash - Number(final.accounts[0].cash)) < 1e-8);
  // Simulate losing the final response after the executor has already filled the order.
  const last = checkpoint.orders[orders.at(-1).clientOrderId];
  delete last.order;
  delete last.fills;
  await writeFile(state, JSON.stringify(checkpoint));
  await host.restart();
  const resumed = await run();
  assert.deepEqual(resumed, [orders.at(-1)]);
  const recovered = await snapshot();
  assert.equal(recovered.strategies.length, 1);
  assert.deepEqual(recovered.fills, final.fills);
  const report = join(host.dshHome, 'paper-report.json');
  const evidence = JSON.stringify({ initial: initial.accounts, ledger, orders, rounds, inbox: final.inbox,
    positions: final.positions, accounts: final.accounts, fills: final.fills }, null, 2);
  assert(!evidence.includes(apiKey));
  await writeFile(report, evidence);
  console.log('JointQuant Paper OK', { rounds: rounds.length, orders: orders.length, fills: final.fills.length, report });
} finally {
  await host.close();
}
