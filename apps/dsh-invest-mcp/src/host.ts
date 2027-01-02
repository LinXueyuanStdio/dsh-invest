import { resolve } from 'node:path';
import {
  connect, endpointsDir, HostError, isAlive, readEndpoint, readEndpoints, type HostConnection,
} from 'dsh-invest-host-client';

export interface Options {
  cwd: string;
  endpoint?: string;
  env: NodeJS.ProcessEnv;
  allow: ReadonlySet<string>;
}

function unavailable(message: string): never {
  throw new HostError('unreachable', message);
}

// 每次调用重新读记录，允许工作台晚于 MCP 启动，也不把重启前的 token 用在新动作上。
async function locate({ cwd, endpoint, env }: Options): Promise<HostConnection> {
  if (endpoint !== undefined) {
    const record = await readEndpoint(endpoint);
    if (!record || !isAlive(record.pid)) unavailable('指定的端点记录不可用，请检查 --endpoint 和 DSH 进程。');
    return { origin: record.origin, token: record.token, mode: 'file' };
  }
  if (env.DSH_INVEST_URL) {
    return { origin: env.DSH_INVEST_URL, token: env.DSH_INVEST_TOKEN ?? '', mode: 'env' };
  }
  const live = (await readEndpoints(endpointsDir(env))).filter(record => isAlive(record.pid));
  const matching = live.filter(record => record.workspace && resolve(record.workspace) === cwd);
  const candidates = matching.length ? matching : live;
  if (candidates.length > 1) unavailable('多个 DSH 实例可用，请用 --endpoint 指定宿主记录。');
  const record = candidates[0];
  if (!record) unavailable('未找到工作台，请启动已启用 dsh-invest-workbench 的 DSH，或检查 DSH_HOME。');
  return { origin: record.origin, token: record.token, mode: 'file' };
}

export async function openHost(options: Options, signal: AbortSignal) {
  const connection = await locate(options);
  const url = URL.parse(connection.origin);
  if (!url || !['http:', 'https:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || !['/', '/dsh-invest', '/dsh-invest/'].includes(url.pathname)
    || url.username || url.password || url.search || url.hash) {
    unavailable('只接受本机回环地址，请检查 DSH 端点。');
  }
  if (!connection.token) throw new HostError('auth', '缺少工作台令牌，请检查端点或 DSH_INVEST_TOKEN。');
  signal.throwIfAborted();
  const client = connect({ ...connection, origin: url.origin }, { signal });
  const { actions } = await client.listActions();
  return { client, actions, token: connection.token };
}
