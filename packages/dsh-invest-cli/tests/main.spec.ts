import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { InvestActionInfo } from 'dsh-invest';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { main, type IO } from '../src/main.ts';

/**
 * `main` 的用法错误与参数映射。发现层用注入的 fetch 替身，因为这里要证明的
 * 不是 HTTP，而是「在发请求之前就该拒绝的东西真的拒绝了」。
 */

const WORKSPACE = '/tmp/dsh-cli-main-workspace';
const SESSION = 'session-1';

const ACTIONS: readonly InvestActionInfo[] = [
  {
    name: 'account.list',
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

interface Post {
  readonly path: string;
  readonly body: { args?: Record<string, unknown>; cwd?: string; sessionId?: string };
}

let home = '';
let posts: Post[] = [];
let getCalls = 0;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-cli-main-home-'));
  const hosts = join(home, 'invest', 'hosts');
  await mkdir(hosts, { recursive: true });
  await writeFile(
    join(hosts, `${process.pid}.json`),
    JSON.stringify({
      apiVersion: 1,
      origin: 'http://127.0.0.1:43120',
      pid: process.pid,
      token: 'a'.repeat(32),
      workspace: WORKSPACE,
      startedAt: Date.now(),
      version: '0.2.0',
      build: 'test',
    }),
  );
  posts = [];
  getCalls = 0;
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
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
    return new Response(JSON.stringify({ ok: true, result: { id: 'a1', name: '主账户' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  return new Response('', { status: 404 });
};

function fakeIO(overrides: Partial<IO> = {}): IO {
  return {
    stdout: () => {},
    stderr: () => {},
    env: { DSH_HOME: home, DSH_SESSION_ID: SESSION },
    cwd: WORKSPACE,
    fetchImpl,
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

it('T8 缺口：动作参数与全局开关同名且没给 --args → 2，并点名那个开关', async () => {
  const { io, err, out } = capture();

  const code = await main(['chart', 'run_script'], io);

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

  const code = await main(['account', 'list', 'typo'], io);

  expect(code).toBe(2);
  expect(out).toEqual([]);
  expect(err.join('')).toContain('account list typo');
  // 连发现都不该发生：拼错子命令不该顺手起一个宿主。
  expect(getCalls).toBe(0);
  expect(posts).toEqual([]);
});

it('--fields 只留指定字段（两种输出模式之外，默认文本）', async () => {
  const { io, out } = capture();

  const code = await main(['account', 'list', '--fields', 'id'], io);

  expect(code).toBe(0);
  expect(out.join('')).toContain('a1');
  expect(out.join('')).not.toContain('主账户');
});

it('--workspace 同时决定发现用的 workspace 与派发的 cwd', async () => {
  const { io } = capture();

  const code = await main(
    ['--workspace', '/tmp/other-workspace', 'call', 'account.list', '--args', '{}'],
    io,
  );

  expect(code).toBe(0);
  expect(posts[0]?.body.cwd).toBe('/tmp/other-workspace');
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

  const code = await main(['--json', 'call', 'account.list', '--args', '{}'], io);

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
  const rejection = { ok: false, code: 'not-operator', message: '别人的 Run' };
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

  const code = await main(['--json', 'call', 'account.list', '--args', '{}'], io);

  expect(code).toBe(3);
  expect(err).toEqual([]);
  expect(JSON.parse(out.join(''))).toEqual(rejection);
});

it('--json + 没有宿主：stderr 是可解析的失败信封（code 5）', async () => {
  const { io, out, err } = capture({
    // 目录不存在 = 零条端点记录；DSH_WEB_URL 清空，避免命中本机在跑的真宿主。
    env: { DSH_HOME: join(home, 'missing-home'), DSH_WEB_URL: '' },
  });

  const code = await main(['--json', 'list'], io);

  expect(code).toBe(5);
  expect(out).toEqual([]);
  expect(JSON.parse(err.join(''))).toEqual({
    ok: false,
    code: 5,
    message: '没有找到宿主',
    retryable: true,
  });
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

  const code = await main(['--json', 'account', 'list', 'typo'], io);

  expect(code).toBe(2);
  expect(out).toEqual([]);
  expect(JSON.parse(err.join(''))).toMatchObject({ ok: false, code: 2, retryable: false });
});
