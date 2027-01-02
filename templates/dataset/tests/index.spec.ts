import { expect, it } from 'vitest';
import type { DatasetProvider, EgressPort, InvestHostCtx } from 'dsh-invest';
import { apply, name } from '../src/index.ts';
import { dataset } from '../src/host/dataset.ts';

const port: EgressPort = { async fetchJson() { throw new Error('Unexpected network request'); } };
function read(params: Record<string, unknown> = {}, signal = new AbortController().signal) {
  return dataset.read({ params, signal, port });
}

it('登记所属插件与缓存策略，卸载时撤销', () => {
  let active: DatasetProvider | undefined;
  const disposers: Array<() => void> = [];
  apply({
    effect(run: () => () => void) { disposers.push(run()); },
    invest: {
      provideDataset(provider: DatasetProvider) {
        active = provider;
        return () => { active = undefined; };
      },
    },
  } as unknown as InvestHostCtx);
  expect(active).toMatchObject({
    id: '__slug__:sample', plugin: name, minIntervalMs: 60_000, cacheTtlMs: 60_000,
  });
  disposers.forEach(dispose => dispose());
  expect(active).toBeUndefined();
});

it('缺省取最近三个月，最大窗口包含 12 个连续月点', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    month: new Date(Date.UTC(2025, i)).toISOString().slice(0, 7),
    value: i + 101,
  }));
  expect(await read()).toEqual({ unit: 'points', rows: rows.slice(-3) });
  expect(await read({ limit: 1 })).toEqual({ unit: 'points', rows: [{ month: '2025-12', value: 112 }] });
  expect(await read({ limit: 12 })).toEqual({ unit: 'points', rows });
});

it.each([{ limit: 0 }, { limit: 13 }, { limit: 1.5 }, { limit: '3' }, { limit: null }, { typo: 3 }])(
  '拒绝非法参数 %o',
  async params => { await expect(read(params)).rejects.toMatchObject({ code: 'bad-args' }); },
);

it('请求已取消时不再读取', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(read({}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
});
