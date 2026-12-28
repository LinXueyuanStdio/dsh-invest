import { fork } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';

export function participant(host, executorSessionId, key, transport, strategySessionId) {
  const checkpoint = join(host.workspace, strategySessionId + '.json');
  let child;
  async function close() {
    if (!child || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.disconnect();
    const [code, signal] = await exited;
    if (code !== 0) throw Error(transport + ' process failed ' + (signal ?? code));
  }
  async function call(method, args = {}) {
    const reply = once(child, 'message', { signal: AbortSignal.timeout(15000) });
    child.send({ method, args });
    const [{ result, error }] = await reply;
    if (error) throw Error(transport + ' ' + method + ' ' + error);
    return result;
  }
  async function connect() {
    await close();
    child = fork(new URL('./external.mjs', import.meta.url), [executorSessionId, transport, checkpoint], {
      env: { ...process.env, DSH_INVEST_URL: host.origin, DSH_STRATEGY_SESSION_ID: strategySessionId,
        EXECUTOR_SESSION_API_KEY: key },
    });
    const linked = await call('connect');
    if (!linked.ok || linked.strategySessionId !== strategySessionId) throw Error('link failed');
  }
  return { call, connect, close, strategySessionId, checkpoint };
}
