import { expect, it, vi } from 'vitest';
import { apply as world } from '../../../../apps/dsh-invest-app-world/src/client/index.tsx';
import { apply as chain } from '../../../../apps/dsh-invest-app-industry-chain/src/client/index.tsx';
import { createInvestDataApi } from '../../src/client/data-api.ts';
import { createDatasetStore } from '../../src/client/dataset-store.ts';
import { createInvestWorkbenchService } from '../../src/client/invest/service.ts';
import type { ClientCtx } from '../../src/client/types.ts';
import { fakeDetailFace } from './helpers/detail-face.ts';

// 只替换 DSH 的注入调度和网络。工作台、注册表、订阅合并与两个应用使用真实源码。
vi.mock('dsh-invest/client', () => import('../../src/client/color-scheme.ts'));

it('独立应用注册导航和页面，通过 scene 收帧，卸载释放订阅后可再次挂载', async () => {
  vi.useFakeTimers();
  const active = new Set<string>();
  const received = new Set<string>();
  const store = createDatasetStore({
    persistence: null,
    graceMs: 0,
    stream: {
      connected: true, status: 'live', onStatus: () => () => {},
      subscribeDataset(id, _params, via, onData) {
        const key = via + '/' + id;
        active.add(key);
        if (id === 'world:countries' || id === 'chain:quotes') {
          setTimeout(() => {
            onData({ data: { rows: [] }, asOf: 1, version: 1 });
            received.add(key);
          }, 1);
        }
        return {
          status: 'live', stop: () => { active.delete(key); }, refresh() {},
          onStatus: () => () => {},
        };
      },
    },
  });
  const invest = createInvestWorkbenchService({
    data: createInvestDataApi({ store }), instrumentDetail: fakeDetailFace(), warn: vi.fn(),
  });
  const cleanups: Array<() => void> = [];
  function effect(fn: () => void | (() => void)) {
    const off = fn();
    if (off) cleanups.push(off);
    return { dispose: off };
  }
  const ctx = {
    effect,
    inject(deps: string[], cb: (ctx: { get: () => unknown }) => () => void) {
      if (deps.includes('invest')) return effect(() => cb({ get: () => invest }));
    },
  } as unknown as ClientCtx;
  const unload = () => { for (const off of cleanups.splice(0).reverse()) off(); };
  try {
    for (let mount = 0; mount < 2; mount++) {
      world(ctx);
      chain(ctx);
      for (const id of ['world', 'chain']) {
        expect(invest.nav.get(id)?.id).toBe(id);
        expect(invest.pages?.registration(id + ':focus')).toBeDefined();
      }
      if (mount === 0) {
        await vi.advanceTimersByTimeAsync(2500);
        expect(received).toEqual(new Set(['scene/world:countries', 'scene/chain:quotes']));
        expect(active.has('scene/world:countries')).toBe(false);
        expect(active.has('scene/chain:quotes')).toBe(false);
        expect(active.has('scene/world:boundaries')).toBe(true);
        expect(active.has('scene/chain:catalog')).toBe(true);
      }
      unload();
      await vi.advanceTimersByTimeAsync(3000);
      expect(active.size).toBe(0);
      for (const id of ['world', 'chain']) {
        expect(invest.nav.get(id)).toBeUndefined();
        expect(invest.pages?.registration(id + ':focus')).toBeUndefined();
      }
    }
  } finally {
    unload();
    store.dispose();
    vi.useRealTimers();
  }
});
