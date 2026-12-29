// Run the real CLI from an arbitrary working directory with no discovery or data environment.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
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
    return dict(symbols=["BEATUSDT", "TRUTHUSDT"], timeframe="1m", data={"ohlcv_fields": ["quote_volume"]},
                paper_trading_lookback_days=0.003, direction="long", leverage=2, size=0.05)

def generate_signals(open_1m, high_1m, low_1m, close_1m, volume_1m, quote_volume_1m, *, resolve_open=None):
    assert close_1m.iloc[-1].isna().all()
    if resolve_open is not None:
        assert open_1m.iloc[-1].isna()["TRUTHUSDT"]
        assert resolve_open("BEATUSDT") == 1.25
    assert list(open_1m.columns) == ["BEATUSDT", "TRUTHUSDT"]
    entries = quote_volume_1m == 601
    entries["TRUTHUSDT"] = False
    return entries, close_1m < 0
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
  while (client.exitCode === null && Date.now() < deadline && !output.includes('"profile":')) await delay(500);
  assert(!output.includes(key));
  assert(output.includes('"intents": 1'), output.slice(-900));
  assert(!output.includes('Cycle failed:'), output.slice(-900));
  const { profile } = JSON.parse(output.split(/\r?\n/).find(line => line.includes('"profile":')));
  assert.equal(profile.source_ms + profile.transport_ms + profile.mux_ms + profile.dispatch_ms, profile.close_event_ms);
  assert(Number.isFinite(profile.consume_ms));
  const view = await host.action('executor.read_snapshot', { executorSessionId, detail: 'full' });
  assert.equal(view.strategies.length, 1);
  assert.equal(view.strategies[0].strategyId, 'standalone');
  const decision = view.strategyReports.find(row => row.kind === 'decision');
  assert.equal(decision?.metrics.find(metric => metric.name === '收线通知')?.value, 1);
  assert.equal(decision.metrics.find(metric => metric.name === '末帧毫秒')?.value, profile.close_event_ms);
  for (const [name, expected] of [['收线数', 2], ['开盘数', 1], ['补缺数', 0]]) {
    assert.equal(decision.metrics.find(metric => metric.name === name)?.value, expected, name);
  }
  const market = await host.action('executor.list_events', { executorSessionId, types: ['plugin:strategy-market'], includeData: true });
  const bars = market.events.flatMap(event => event.data?.frames ?? []).filter(frame => frame.payload);
  const newest = Math.max(...bars.map(frame => frame.payload.time));
  for (const symbol of ['BEATUSDT', 'TRUTHUSDT']) {
    const frames = bars.filter(frame => frame.symbol === symbol);
    assert.equal(frames.filter(frame => frame.meta.first && frame.payload.time === newest).length, symbol === 'BEATUSDT' ? 1 : 0);
    const closed = frames.filter(frame => frame.meta.closed && frame.payload.time === newest - 60000);
    assert.equal(closed.length, 1);
    assert.equal(closed[0].payload.takerBuyQuoteVolume, 160);
    const { sourceAt, receivedAt, routedAt } = closed[0].meta;
    assert(sourceAt > 0 && sourceAt <= receivedAt && receivedAt <= routedAt);
  }
  const database = new DatabaseSync(join(host.workspace, '.dsh/invest/executor-sessions', executorSessionId, 'session.sqlite'),
    { readOnly: true });
  try {
    const { subscriptions, reads } = database.prepare(`
      WITH calls AS (SELECT json_extract(body, '$.action') AS action, json_extract(body, '$.at') AS at FROM action_call)
      SELECT count(*) FILTER (WHERE action = 'executor.subscribe') AS subscriptions,
             count(*) FILTER (WHERE action = 'executor.read_market' AND at >= (
                SELECT min(at) FROM calls WHERE action = 'executor.subscribe')) AS reads
      FROM calls
    `).get();
    assert.equal(subscriptions, 1);
    assert.equal(reads, 0, 'no market reads on a complete subscribed round');
  } finally {
    database.close();
  }
  assert.equal(view.orders.length, 1);
  assert.equal(view.fills.length, 1);
  console.log('Direct JointQuant CLI OK', { strategy: view.strategies[0].strategyId, fills: view.fills.length });
} finally {
  if (client && client.exitCode === null) client.kill();
  await host.close();
}
