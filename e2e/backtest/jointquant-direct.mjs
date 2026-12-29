// Run the real CLI from an arbitrary working directory with no discovery or data environment.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { paperHost } from './host.mjs';

const host = await paperHost();
const executorSessionId = 'es_direct';
const script = join(resolve(process.env.JOINTQUANT_ROOT ?? join(import.meta.dirname, '../../../JointQuantStrategyEvolution')),
  'scripts/dsh_invest_trading.py');
let client;
try {
  await host.create(executorSessionId);
  const key = await host.provision(executorSessionId);
  const strategy = join(host.workspace, 'standalone.py');
  await writeFile(strategy, `def get_config():
    return dict(symbols=["BEATUSDT"], timeframe="1m", data={"ohlcv_fields": ["quote_volume"]},
                paper_trading_lookback_days=0.003, direction="long", leverage=2, size=0.05)

def generate_signals(open_1m, high_1m, low_1m, close_1m, volume_1m, quote_volume_1m):
    assert close_1m.iloc[-1].isna().all() and open_1m.iloc[-1].notna().all()
    return quote_volume_1m > 0, close_1m < 0
`);
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1',
    HOME: host.workspace, USERPROFILE: host.workspace };
  for (const name of Object.keys(env)) {
    if (/^(DSH_|EXECUTOR_|BINANCE|PYTHONPATH)/.test(name)) delete env[name];
  }
  // The only secret input is the key. Keep it out of the process command line.
  env.EXECUTOR_SESSION_API_KEY = key;
  client = spawn(process.env.JOINTQUANT_PYTHON ?? 'python', [script, strategy], {
    cwd: host.workspace, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [client.stdout, client.stderr]) stream.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 105000;
  while (client.exitCode === null && Date.now() < deadline && !output.includes('"intents": 1')) await delay(500);
  assert(!output.includes(key));
  assert(output.includes('"intents": 1'), output.slice(-900));
  assert(!output.includes('Cycle failed:'), output.slice(-900));
  const view = await host.action('executor.read_snapshot', { executorSessionId, detail: 'full' });
  assert.equal(view.strategies.length, 1);
  assert.equal(view.strategies[0].strategyId, 'standalone');
  const decision = view.strategyReports.find(row => row.kind === 'decision');
  assert.equal(decision?.metrics.find(metric => metric.name === '收线通知')?.value, 1);
  const market = await host.action('executor.list_events', { executorSessionId, types: ['plugin:strategy-market'], includeData: true });
  const bars = market.events.filter(event => event.data?.payload);
  assert(bars.length && bars.every(event => event.data.meta.closed && event.data.payload.takerBuyQuoteVolume === 160));
  assert.equal(view.orders.length, 1);
  assert.equal(view.fills.length, 1);
  console.log('Direct JointQuant CLI OK', { strategy: view.strategies[0].strategyId, fills: view.fills.length });
} finally {
  if (client && client.exitCode === null) client.kill();
  await host.close();
}
