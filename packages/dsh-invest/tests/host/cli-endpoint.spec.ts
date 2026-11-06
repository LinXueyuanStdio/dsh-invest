/**
 * 端点记录:CLI 找运行中宿主的唯一入口。
 *
 * 每条用例都在临时目录里断言**磁盘上的事实**(路径、权限、删没删),因为这份记录
 * 的价值全在「另一个进程读得到」;内存视图再正确也不算数。存活探测一律注入,
 * 用例不会去 kill 真实 pid。
 * @module tests/host/cli-endpoint
 */

import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hostsDir, pruneEndpoints, removeEndpoint, waitForOrigin, writeEndpoint } from '../../src/host/cli-endpoint.ts';

/** 用例的临时 DSH_HOME。 */
let home = '';

/** 端点目录(与实现无关,由 `$DSH_HOME/invest/hosts` 推出)。 */
function dir(): string {
  return join(home, 'invest', 'hosts');
}

function record(pid: number) {
  return {
    apiVersion: 1, origin: `http://127.0.0.1:${4000 + pid}`, pid, token: 'a'.repeat(32),
    workspace: '/tmp/ws', startedAt: Date.now(), version: '0.0.0-test', build: 'b',
  };
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-cli-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('端点文件', () => {
  it('写到 $DSH_HOME/invest/hosts/<pid>.json 且权限是 0600', async () => {
    // hostsDir 读 env.DSH_HOME
    expect(hostsDir({ DSH_HOME: home } as NodeJS.ProcessEnv)).toBe(dir());
    const file = await writeEndpoint(record(12345), { DSH_HOME: home } as NodeJS.ProcessEnv);
    expect(file).toBe(join(dir(), '12345.json'));
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, 'utf8')).token).toBe('a'.repeat(32));
  });

  it('写入时清掉 pid 已死的记录,保留活着的', async () => {
    await mkdir(dir(), { recursive: true });
    await writeFile(join(dir(), '1.json'), JSON.stringify(record(1)));
    await writeFile(join(dir(), '2.json'), JSON.stringify(record(2)));
    await writeEndpoint(record(3), { DSH_HOME: home } as NodeJS.ProcessEnv, (pid) => pid === 2);
    await expect(readFile(join(dir(), '1.json'))).rejects.toThrow();
    expect(await readFile(join(dir(), '2.json'), 'utf8')).toContain('"pid":2');
    expect(await readFile(join(dir(), '3.json'), 'utf8')).toContain('"pid":3');
  });

  it('pruneEndpoints 把读不成记录的文件也算陈旧', async () => {
    await mkdir(dir(), { recursive: true });
    await writeFile(join(dir(), '1.json'), '{ 这不是记录');
    await writeFile(join(dir(), '2.json'), JSON.stringify(record(2)));
    await pruneEndpoints(dir(), (pid) => pid === 2);
    expect(await readdir(dir())).toEqual(['2.json']);
  });

  it('removeEndpoint 删掉记录,目录里已经没有它也不算错', async () => {
    const file = await writeEndpoint(record(7), { DSH_HOME: home } as NodeJS.ProcessEnv);
    await removeEndpoint(file);
    await expect(readFile(file)).rejects.toThrow();
    await expect(removeEndpoint(file)).resolves.toBeUndefined();
  });
});

describe('等待 origin', () => {
  it('origin 还没出现时按 pollMs 重试', async () => {
    let attempts = 0;
    const origin = await waitForOrigin(() => {
      attempts += 1;
      if (attempts < 3) throw new Error('还没打印');
      return 'http://127.0.0.1:5000';
    }, 2_000, 1);
    expect(origin).toBe('http://127.0.0.1:5000');
    expect(attempts).toBe(3);
  });

  it('超时返回 undefined(而不是把最后一次异常抛给调用方)', async () => {
    await expect(waitForOrigin(() => '', 20, 5)).resolves.toBeUndefined();
  });
});
