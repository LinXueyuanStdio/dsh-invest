import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { paperHost } from './host.mjs';

const python = process.env.NAUTILUS_PYTHON ?? resolve('.tmp/backtest/nautilus-env',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const host = await paperHost();
try {
  const executorSessionId = 'es_nautilus';
  await host.create(executorSessionId);
  const key = await host.provision(executorSessionId);
  const report = join(host.dshHome, 'nautilus-report.json');
  const redact = text => (text ?? '').replaceAll(key, '[redacted]');
  try {
    await promisify(execFile)(python, [join(import.meta.dirname, 'nautilus_client.py'), report], {
      env: { ...process.env, DSH_INVEST_URL: host.origin, EXECUTOR_SESSION_API_KEY: key }, timeout: 32000,
    });
  } catch (error) {
    console.error(report);
    console.error(redact(error.stdout).split('\n').filter(line => /WARN|ERROR|Error:/.test(line)).slice(-6), redact(error.stderr).slice(0, 880));
    throw Error('NautilusTrader sandbox failed ' + error.code);
  }
  const raw = await readFile(report, 'utf8');
  assert(!raw.includes(key));
  const { canceled, fill } = JSON.parse(raw);
  const view = await host.action('executor.read_snapshot', { executorSessionId, detail: 'full' });
  assert.equal(view.orders.length, 2);
  assert.equal(view.orders.find(row => row.clientOrderId === canceled).status, 'canceled');
  assert.equal(view.fills.length, 1);
  const [trade] = view.fills;
  for (const field of ['fillId', 'clientOrderId', 'qty', 'price']) assert.equal(fill[field], trade[field]);
  assert.equal(Number(fill.fee.split(' ')[0]), Number(trade.fee));
  assert.equal(view.positions[0].qty, trade.qty);
  assert.equal(fill.price, '1.25'); // Nautilus' independent ask is 1.26.
  console.log('Nautilus LiveNode sandbox OK', { report });
} finally {
  await host.close();
}
