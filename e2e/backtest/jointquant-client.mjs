import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';

const jointQuant = resolve(process.env.JOINTQUANT_ROOT ?? join(import.meta.dirname, '../../../JointQuantStrategyEvolution'));

export function jointQuantClient(host, executorSessionId, strategySessionId, apiKey) {
  const state = join(host.workspace, 'client.json');
  const client = join(jointQuant, 'scripts/dsh_invest_trading.py');
  const probe = join(import.meta.dirname, 'jointquant_contracts.py');
  const run = async (mode = 'normal') => {
    const command = mode === 'normal' || mode === 'report' ? [client] : [probe, client, mode];
    const processResult = promisify(execFile)(process.env.JOINTQUANT_PYTHON ?? 'python', [
      ...command, '-s', join(jointQuant, 'version/347_deep_ext_gate'),
      '--executor-session', executorSessionId, '--account', 'paper-a', '--state', state,
      '--start', '2026-01-01 08:30', '--end', '2026-01-01 10:00',
    ], {
      env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', DSH_INVEST_URL: host.origin,
        EXECUTOR_SESSION_API_KEY: apiKey, DSH_STRATEGY_SESSION_ID: strategySessionId },
      cwd: resolve(import.meta.dirname, '../../.tmp/backtest'), timeout: 180_000, maxBuffer: 8_000_000,
    });
    const reporting = mode === 'report' ? reportRounds(processResult.child.stdout, host.origin,
      executorSessionId, strategySessionId, apiKey) : undefined;
    const [{ stdout, stderr }] = await Promise.all([processResult, reporting]);
    assert(!(stdout + stderr).includes(apiKey));
    return stdout.split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  };
  return { run, state };
}

// A client-side adapter for a process which emits JSON lines. Only this client
// knows how the trading script represents a completed bar.
async function reportRounds(output, origin, executorSessionId, strategySessionId, apiKey) {
  for await (const line of createInterface({ input: output, crlfDelay: Infinity })) {
    if (!line.startsWith('{')) continue;
    const round = JSON.parse(line);
    if (!round.bar) continue;
    const report = {
      kind: 'decision', cycleId: round.bar,
      summary: round.intents ? '本轮生成交易指令' : '本轮无需交易',
      metrics: [
        { name: '交易指令', value: round.intents },
        { name: '账户持仓数', value: round.positions.length },
        { name: '账户权益', value: Number(round.account.equity), unit: 'USDT' },
      ],
    };
    const response = await fetch(origin + '/dsh-invest/executor-sessions/' + executorSessionId + '/report', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { authorization: 'Bearer ' + apiKey, 'x-strategy-session-id': strategySessionId, 'content-type': 'application/json' },
      body: JSON.stringify({ report }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).strategySessionId, strategySessionId);
  }
}
