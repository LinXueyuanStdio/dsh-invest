import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { InvestActionInfo } from 'dsh-invest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { SpawnHost } from '../src/discover.ts';
import { isAlive } from 'dsh-invest-host-client';
import { main, type IO } from '../src/main.ts';
import { SpawnError, spawnHost as spawnRealHost } from '../src/spawn.ts';

/**
 * `main` 的用法错误、参数映射与自起宿主的一生。发现层用注入的 fetch 替身，
 * 因为这里要证明的是「在发请求之前就该拒绝的东西真的拒绝了」，HTTP 本身不在判据内。
 *
 * 工作区与 `DSH_HOME` 都是临时的：哨兵会读真实 `~/.dsh` 下的湖写锁，
 * 用固定路径的用例会随这台机器上开着的宿主时红时绿。
 */

const SESSION = 'session-1';

interface Post {
  readonly path: string;
  readonly body: { args?: Record<string, unknown>; cwd?: string; sessionId?: string };
}

const ACTIONS: readonly InvestActionInfo[] = [
  {
    name: 'executor.list_accounts',
    side: 'host',
    title: '列出账户',
    args: { type: 'object', properties: {} },
    idempotency: 'pure',
  },
  {
    name: 'chart.run_script',
    side: 'host',
    title: '跑图表脚本',
    // `json` 与全局开关同名：只能走 --args。
    args: { type: 'object', properties: { json: { type: 'boolean' } } },
    idempotency: 'pure',
  },
  {
    name: 'data.read_quotes',
    side: 'host',
    title: '批量读行情',
    args: {
      type: 'object',
      required: ['instruments'],
      properties: { instruments: { type: 'array' }, fields: { type: 'array' } },
    },
    idempotency: 'pure',
  },
  {
    name: 'strategy.attach',
    side: 'host',
    title: '绑定会话',
    // `sessionId` 也是保留名，但它不是「与全局开关撞车」的错误 —— 由 flags 层拒绝。
    args: {
      type: 'object',
      properties: { strategyId: { type: 'string' }, sessionId: { type: 'string' } },
    },
    idempotency: 'mutable',
  },
];

let home = '';
let workspace = '';
let posts: Post[] = [];
let getCalls = 0;
const tempDirs: string[] = [];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-cli-main-home-'));
  workspace = await mkdtemp(join(tmpdir(), 'dsh-cli-main-workspace-'));
  tempDirs.push(home, workspace);

  const hosts = join(home, 'invest', 'hosts');
  await mkdir(hosts, { recursive: true });
  await writeFile(
    join(hosts, `${process.pid}.json`),
    JSON.stringify({
      apiVersion: 1,
      origin: 'http://127.0.0.1:43120',
      pid: process.pid,
      token: 'a'.repeat(32),
      workspace,
      startedAt: Date.now(),
      version: '0.2.0',
      build: 'test',
    }),
  );
  posts = [];
  getCalls = 0;
});

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const fetchImpl: typeof fetch = async (url, init) => {
  const path = new URL(String(url)).pathname;
  if (path.endsWith('/actions') && (init?.method ?? 'GET') === 'GET') {
    getCalls += 1;
    return new Response(
      JSON.stringify({ apiVersion: 1, host: { version: '0.2.0', build: 'test' }, actions: ACTIONS }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }
  if (init?.method === 'POST') {
    posts.push({ path, body: JSON.parse(String(init.body)) as Post['body'] });
    return new Response(JSON.stringify({ ok: true, result: { scope: 'workspace', items: [{ executorSessionId: 'es_1', accountId: 'a1', label: '主账户' }] } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  return new Response('', { status: 404 });
};

/** 一个「起不来」的 spawn：没有宿主时用它把发现停在 5，而不是真去 PATH 里找 dsh。 */
const cannotSpawn = async (): Promise<never> => {
  throw new Error('测试里没有注入真宿主');
};

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('waitFor 超时');
}

function fakeIO(overrides: Partial<IO> = {}): IO {
  return {
    stdout: () => {},
    stderr: () => {},
    env: { DSH_HOME: home, DSH_SESSION_ID: SESSION },
    cwd: workspace,
    fetchImpl,
    spawnHost: cannotSpawn,
    ...overrides,
  };
}

function capture(overrides: Partial<IO> = {}): { io: IO; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: fakeIO({ stdout: (s) => out.push(s), stderr: (s) => err.push(s), ...overrides }),
  };
}

it('Ruling 16：--args 里的 sessionId 与 DSH_SESSION_ID 不一致 → 用法错误 2，不发请求', async () => {
  const { io, err, out } = capture();

  const code = await main(
    ['call', 'strategy.attach', '--args', `{"sessionId":"someone-else","strategyId":"s1"}`],
    io,
  );

  expect(code).toBe(2);
  expect(out).toEqual([]);
  expect(err.join('')).toContain('sessionId');
  expect(posts).toEqual([]);
});

it('Ruling 16：--args 的 sessionId 与 DSH_SESSION_ID 一致 → 放行', async () => {
  const { io } = capture();

  const code = await main(
    ['call', 'strategy.attach', '--args', `{"sessionId":"${SESSION}","strategyId":"s1"}`],
    io,
  );

  expect(code).toBe(0);
  expect(posts).toHaveLength(1);
  expect(posts[0]?.body).toMatchObject({ sessionId: SESSION, args: { sessionId: SESSION } });
});

it('Ruling 16：环境里没有 DSH_SESSION_ID 时，--args 也不许指定会话', async () => {
  const { io } = capture({ env: { DSH_HOME: home } });

  const code = await main(['call', 'strategy.attach', '--args', '{"sessionId":"any"}'], io);

  expect(code).toBe(2);
  expect(posts).toEqual([]);
});

it('显式传了与动作同名的全局开关且没给 --args → 2，并点名那个开关', async () => {
  const { io, err, out } = capture();

  const code = await main(['chart', 'run_script', '--json=false'], io);

  expect(code).toBe(2);
  expect(out).toEqual([]);
  const message = err.join('');
  expect(message).toContain('--json');
  expect(message).toContain('请用 --args 传');
  // 动作已经解析出来了（发现时的探活 + 拉清单两次 GET），但没有任何派发。
  expect(getCalls).toBe(2);
  expect(posts).toEqual([]);
});

it('T8 缺口：同名参数走 --args 就不拦', async () => {
  const { io } = capture();

  const code = await main(['chart', 'run_script', '--args', '{"json":true}'], io);

  expect(code).toBe(0);
  expect(posts[0]?.body.args).toEqual({ json: true });
});

it('sessionId 参数不在「与全局开关同名」的拒绝里（它由 flags 层单独拒绝）', async () => {
  const { io, err } = capture();

  const code = await main(['strategy', 'attach', '--strategy-id', 's1'], io);

  expect(code).toBe(0);
  expect(err).toEqual([]);
  expect(posts[0]?.body).toMatchObject({ args: { strategyId: 's1' }, sessionId: SESSION });
});

it('T8 缺口：3 段以上的命令是用法错误，不猜前两段去派发', async () => {
  const { io, err, out } = capture();

  const code = await main(['executor', 'list_accounts', 'typo'], io);

  expect(code).toBe(2);
  expect(out).toEqual([]);
  expect(err.join('')).toContain('executor list_accounts typo');
  // 连发现都不该发生：拼错子命令不该顺手起一个宿主。
  expect(getCalls).toBe(0);
  expect(posts).toEqual([]);
});

it('--fields 只留指定字段（两种输出模式之外，默认文本）', async () => {
  const { io, out } = capture();

  const code = await main(['executor', 'list_accounts', '--fields', 'items'], io);

  expect(code).toBe(0);
  expect(out.join('')).toContain('a1');
  expect(out.join('')).not.toContain('workspace');
});

it('--workspace 同时决定发现用的 workspace 与派发的 cwd', async () => {
  const { io } = capture();

  const code = await main(
    ['--workspace', '/tmp/other-workspace', 'call', 'executor.list_accounts', '--args', '{}'],
    io,
  );

  expect(code).toBe(0);
  expect(posts[0]?.body.cwd).toBe(resolve(io.cwd, '/tmp/other-workspace'));
});

it('wire 失败在 --json 下把失败信封写 stderr，stdout 为空', async () => {
  const { io, out, err } = capture({
    fetchImpl: async (url, init) => {
      if (init?.method === 'POST') {
        return new Response(
          JSON.stringify({ ok: false, code: 'read-only', message: '湖只读', retryable: false }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (new URL(String(url)).pathname.endsWith('/actions')) {
        return new Response(
          JSON.stringify({ apiVersion: 1, host: { version: 'v', build: 'b' }, actions: ACTIONS }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('', { status: 404 });
    },
  });

  const code = await main(['--json', 'call', 'executor.list_accounts', '--args', '{}'], io);

  expect(code).toBe(3);
  expect(out).toEqual([]);
  expect(JSON.parse(err.join(''))).toEqual({
    ok: false,
    code: 'read-only',
    message: '湖只读',
    retryable: false,
  });
});

it('结果里的业务拒绝：--json 原样打印那个对象（spec §8），退出码非零', async () => {
  const rejection = { ok: false, code: 'not-operator', message: '别人的 Executor Session' };
  const { io, out, err } = capture({
    fetchImpl: async (url, init) => {
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ ok: true, result: rejection }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (new URL(String(url)).pathname.endsWith('/actions')) {
        return new Response(
          JSON.stringify({ apiVersion: 1, host: { version: 'v', build: 'b' }, actions: ACTIONS }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('', { status: 404 });
    },
  });

  const code = await main(['--json', 'call', 'executor.list_accounts', '--args', '{}'], io);

  expect(code).toBe(3);
  expect(err).toEqual([]);
  expect(JSON.parse(out.join(''))).toEqual(rejection);
});

it('--json + 没有宿主（--no-spawn）：stderr 是可解析的失败信封（code 5）', async () => {
  const { io, out, err } = capture({
    // 目录不存在 = 零条端点记录；DSH_WEB_URL 清空，避免命中本机在跑的真宿主。
    env: { DSH_HOME: join(home, 'missing-home'), DSH_WEB_URL: '' },
  });

  const code = await main(['--json', '--no-spawn', 'list'], io);

  expect(code).toBe(5);
  expect(out).toEqual([]);
  expect(JSON.parse(err.join(''))).toEqual({
    ok: false,
    code: 5,
    message: '没有找到宿主',
    retryable: true,
  });
});

it('没有宿主时 list 会尝试起一个；起不来 → 5，并把原因带出来', async () => {
  const { io, out, err } = capture({
    env: { DSH_HOME: join(home, 'missing-home'), DSH_WEB_URL: '' },
    spawnHost: async () => {
      throw new Error('dsh 不在 PATH');
    },
  });

  const code = await main(['--json', 'list'], io);

  expect(code).toBe(5);
  expect(out).toEqual([]);
  const parsed = JSON.parse(err.join('')) as { ok: boolean; code: number; message: string; retryable: boolean };
  expect(parsed).toMatchObject({ ok: false, code: 5, retryable: true });
  expect(parsed.message).toContain('没有找到宿主，也起不来');
  expect(parsed.message).toContain('dsh 不在 PATH');
});

it('自起的宿主在命令结束时被收掉；--keep 留着并打印它的 pid 与日志路径', async () => {
  const missing = { DSH_HOME: join(home, 'missing-home'), DSH_WEB_URL: '' };
  let stops = 0;
  const spawnHost = async (): Promise<{
    pid: number;
    origin: string;
    token: string;
    logPath: string;
    stop(): Promise<void>;
  }> => ({
    pid: 4242,
    origin: 'http://127.0.0.1:43120',
    token: 'a'.repeat(32),
    logPath: '/tmp/dsh-keep.log',
    stop: async () => {
      stops += 1;
    },
  });

  const listenersBefore = process.listenerCount('SIGTERM');

  {
    const { io, err } = capture({ env: missing, spawnHost });
    expect(await main(['list'], io)).toBe(0);
    expect(stops).toBe(1);
    expect(err).toEqual([]);
    // 正常结束时信号监听必须摘掉，否则下一条命令会叠一层。
    expect(process.listenerCount('SIGTERM')).toBe(listenersBefore);
  }

  {
    stops = 0;
    const { io, err } = capture({ env: missing, spawnHost });
    expect(await main(['--keep', 'list'], io)).toBe(0);
    expect(stops).toBe(0);
    expect(err.join('')).toContain('4242');
    expect(err.join('')).toContain('继续');
    expect(err.join('')).toContain('/tmp/dsh-keep.log');
    // `--keep` 的宿主不归这次命令收，也就不该装信号监听。
    expect(process.listenerCount('SIGTERM')).toBe(listenersBefore);
  }
});

it('自起的宿主收到 SIGTERM 时先被收掉，再按惯例退出 143', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-cli-main-signal-'));
  tempDirs.push(dir);
  const pidFile = join(dir, 'host.pid');
  const script = join(dir, 'dsh.cjs');
  await writeFile(
    script,
    `const { writeFileSync, mkdirSync } = require('node:fs');
writeFileSync(process.env.DSH_SPAWN_PID_FILE, String(process.pid));
mkdirSync(process.env.DSH_HOME + '/invest/hosts', { recursive: true });
writeFileSync(process.env.DSH_HOME + '/invest/hosts/' + process.pid + '.json', JSON.stringify({
  apiVersion: 1, origin: 'http://127.0.0.1:1', pid: process.pid, token: 'a'.repeat(32),
  workspace: process.env.DSH_INVEST_WORKSPACE, startedAt: Date.now(), version: 'v', build: 'b' }));
process.on('SIGTERM', () => process.exit(0));
setInterval(() => {}, 1000);
`,
    { mode: 0o755 },
  );

  const SIGNALS = ['SIGHUP', 'SIGINT', 'SIGTERM'] as const;
  const listenersBefore = Object.fromEntries(
    SIGNALS.map((signal) => [signal, process.listenerCount(signal)]),
  ) as Record<(typeof SIGNALS)[number], number>;

  const exitCodes: number[] = [];
  const exitSpy = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exitCodes.push(code ?? 0);
    return undefined as never;
  }) as never);

  let childPid = 0;
  const spawnHost: SpawnHost = async (options) => {
    const host = await spawnRealHost({
      ...options,
      bin: process.execPath,
      profile: script,
      env: { ...options.env, DSH_SPAWN_PID_FILE: pidFile },
    });
    childPid = host.pid;
    return host;
  };

  // listActions 挂住：命令停在"宿主活着"的那一刻，信号才有东西可收。
  let releaseFetch: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseFetch = resolve;
  });
  const fetchImpl: typeof fetch = async () => {
    await gate;
    return new Response(
      JSON.stringify({ apiVersion: 1, host: { version: 'v', build: 'b' }, actions: [] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const { io } = capture({
    env: { ...process.env, DSH_HOME: dir, DSH_WEB_URL: '', DSH_INVEST_URL: '', DSH_INVEST_TOKEN: '' },
    spawnHost,
    fetchImpl,
  });

  const running = main(['list'], io);

  try {
    await waitFor(() => childPid > 0 && process.listenerCount('SIGTERM') > listenersBefore.SIGTERM);

    process.emit('SIGTERM');

    await waitFor(() => exitCodes.length > 0);
    expect(isAlive(childPid)).toBe(false);
    expect(exitCodes).toEqual([143]);
  } finally {
    // 放行命令，让它走完 finally：正常结束必须把三个监听都摘掉。
    releaseFetch();
    await running.catch(() => undefined);
    for (const signal of SIGNALS) {
      for (const listener of process.listeners(signal).slice(listenersBefore[signal])) {
        process.removeListener(signal, listener);
      }
      expect(process.listenerCount(signal)).toBe(listenersBefore[signal]);
    }
    exitSpy.mockRestore();
    if (childPid > 0 && isAlive(childPid)) process.kill(childPid, 'SIGKILL');
  }
});

it('--profile desktop 由 Electron 独占：起不了宿主时是用法错误 2，不是 5', async () => {
  const { io, out, err } = capture({
    env: { DSH_HOME: join(home, 'missing-home'), DSH_WEB_URL: '' },
    spawnHost: async () => {
      throw new SpawnError('unsupported-profile', 'desktop profile 由 Electron 应用独占管理');
    },
  });

  expect(await main(['--profile', 'desktop', 'list'], io)).toBe(2);
  expect(out).toEqual([]);
  expect(err.join('')).toContain('desktop');
});

it('--keep 只对自己起的宿主说话：连上的宿主不停、也不打印', async () => {
  const { io, err } = capture();

  expect(await main(['--keep', 'list'], io)).toBe(0);

  expect(err).toEqual([]);
});

it('--no-spawn 遇到活写锁 → 7，一个进程都不起', async () => {
  const lockHome = await mkdtemp(join(tmpdir(), 'dsh-cli-main-lock-'));
  tempDirs.push(lockHome);
  await mkdir(join(lockHome, 'invest', 'lake'), { recursive: true });
  await writeFile(
    join(lockHome, 'invest', 'lake', '.writer.lock'),
    JSON.stringify({ pid: process.pid, at: Date.now() }),
  );

  let spawned = 0;
  const { io, out, err } = capture({
    env: { DSH_HOME: lockHome, DSH_WEB_URL: '' },
    spawnHost: async () => {
      spawned += 1;
      throw new Error('不该 spawn');
    },
  });

  expect(await main(['--no-spawn', 'list'], io)).toBe(7);

  expect(out).toEqual([]);
  expect(err.join('')).toContain(String(process.pid));
  expect(spawned).toBe(0);
});

it('--json + 宿主不可达：HostError(unreachable) 也走同一个失败信封', async () => {
  const { io, out, err } = capture({
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });

  // --url 跳过发现直接连；随后 GET /actions 网络错误 → HostError('unreachable')。
  const code = await main(['--json', '--url', 'http://127.0.0.1:1', 'list'], io);

  expect(code).toBe(5);
  expect(out).toEqual([]);
  const parsed = JSON.parse(err.join('')) as {
    ok: boolean;
    code: number;
    message: string;
    retryable: boolean;
  };
  expect(parsed).toMatchObject({ ok: false, code: 5, retryable: true });
  expect(parsed.message).toContain('连不上宿主');
});

it('--json + 用法错误：也走同一个信封（code 2）', async () => {
  const { io, out, err } = capture();

  const code = await main(['--json', 'executor', 'list_accounts', 'typo'], io);

  expect(code).toBe(2);
  expect(out).toEqual([]);
  expect(JSON.parse(err.join(''))).toMatchObject({ ok: false, code: 2, retryable: false });
});

it('全局开关放在命令之前也不藏 version（dsh-invest --json version）', async () => {
  const { io, out, err } = capture();

  const code = await main(['--json', 'version'], io);

  expect(code).toBe(0);
  expect(err).toEqual([]);
  expect(out.join('')).toMatch(/^dsh-invest \d+\.\d+\.\d+/);
});

it('没有参数 = list（spec §5）', async () => {
  const { io, out, err } = capture();

  const code = await main([], io);

  expect(code).toBe(0);
  expect(err).toEqual([]);
  expect(out.join('')).toContain('executor');
});

it('data.read_quotes 的可选 fields 不影响只传 instruments，显式冲突时拒绝派发', async () => {
  const { io, err } = capture();
  const instruments = [{ venue: 'tencent', market: 'stock', ticker: '600519' }];
  const argv = ['data', 'read_quotes', '--instruments', JSON.stringify(instruments)];
  expect(await main([...argv, '--json'], io)).toBe(0);
  expect(posts[0]?.body.args).toEqual({ instruments });
  expect(await main([...argv, '--fields', 'amount'], io)).toBe(2);
  expect(err.join('')).toContain('--args');
  expect(posts).toHaveLength(1);
});

it('--args @file 同样检查会话身份', async () => {
  const { io } = capture();
  const file = join(workspace, 'args.json');
  await writeFile(file, '{"sessionId":"someone-else"}');
  expect(await main(['call', 'strategy.attach', '--args', `@${file}`], io)).toBe(2);
  expect(posts).toEqual([]);
  await writeFile(file, '{"strategyId":"s1"}');
  expect(await main(['call', 'strategy.attach', '--args', `@${file}`], io)).toBe(0);
  expect(posts[0]?.body.args).toEqual({ strategyId: 's1' });
});

it('动作响应体停滞时退出 4，状态未知，不自动重发', async () => {
  let calls = 0;
  const { io, out, err } = capture({
    fetchImpl: async (url, init) => {
      if (init?.method !== 'POST') return fetchImpl(url, init);
      calls += 1;
      return new Response(new ReadableStream());
    },
  });
  expect(await main(['--json', '--timeout', '50', 'executor', 'list_accounts'], io)).toBe(4);
  expect(out).toEqual([]);
  expect(JSON.parse(err.join(''))).toMatchObject({ code: 4, retryable: false });
  expect(calls).toBe(1);
});
