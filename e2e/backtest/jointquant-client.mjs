import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';

const jointQuant = resolve(process.env.JOINTQUANT_ROOT ?? join(import.meta.dirname, '../../../JointQuantStrategyEvolution'));

export function jointQuantClient(host, executorSessionId, strategySessionId, apiKey) {
  const state = join(host.workspace, 'client.json');
  const client = join(jointQuant, 'scripts/dsh_invest_trading.py');
  const probe = join(import.meta.dirname, 'jointquant_contracts.py');
  const run = async (mode = 'normal') => {
    const command = mode === 'normal' ? [client] : [probe, client, mode];
    const { stdout, stderr } = await promisify(execFile)(process.env.JOINTQUANT_PYTHON ?? 'python', [
      ...command, '-s', join(jointQuant, 'version/347_deep_ext_gate'),
      '--executor-session', executorSessionId, '--account', 'paper-a', '--state', state,
      '--start', '2026-01-01 08:30', '--end', '2026-01-01 10:00',
    ], {
      env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', DSH_INVEST_URL: host.origin,
        EXECUTOR_SESSION_API_KEY: apiKey, DSH_STRATEGY_SESSION_ID: strategySessionId },
      cwd: resolve(import.meta.dirname, '../../.tmp/backtest'), timeout: 180_000, maxBuffer: 8_000_000,
    });
    assert(!(stdout + stderr).includes(apiKey));
    return stdout.split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  };
  return { run, state };
}
