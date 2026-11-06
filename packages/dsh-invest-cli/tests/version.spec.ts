import { expect, it } from 'vitest';

import { main, type IO } from '../src/main.ts';

/** 全部注入:用例不需要真进程、真终端、真宿主。 */
function fakeIO(overrides: Partial<IO> = {}): IO {
  return {
    stdout: () => {},
    stderr: () => {},
    env: {},
    cwd: process.cwd(),
    ...overrides,
  };
}

it('version 打印包版本，不连宿主、不 spawn', async () => {
  const out: string[] = [];
  const code = await main(['version'], fakeIO({ stdout: (s) => out.push(s) }));
  expect(code).toBe(0);
  expect(out.join('')).toMatch(/^dsh-invest \d+\.\d+\.\d+/);
});

it('--help / -h 打印静态用法，退出码 0，不写 stderr', async () => {
  for (const flag of ['--help', '-h']) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([flag], fakeIO({ stdout: (s) => out.push(s), stderr: (s) => err.push(s) }));
    expect(code).toBe(0);
    expect(out.join('')).toContain('version');
    expect(err).toEqual([]);
  }
});

it('尚未实现的命令写 stderr 并回退出码 2', async () => {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(['doctor'], fakeIO({ stdout: (s) => out.push(s), stderr: (s) => err.push(s) }));
  expect(code).toBe(2);
  expect(err.join('')).toContain('尚未实现');
  expect(out).toEqual([]);
});
