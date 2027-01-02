import { expect, it } from 'vitest';
import { apply as world } from '../../../../apps/dsh-invest-app-world/src/index.ts';
import { apply as chain } from '../../../../apps/dsh-invest-app-industry-chain/src/index.ts';
import { createInvestRuntime } from '../../src/host/invest/runtime.ts';

it('世界和产业链复用同一核心，场景和来源按应用独立撤销', () => {
  const invest = createInvestRuntime();
  const cleanups: Array<() => void> = [];
  const ctx = {
    effect: () => {},
    inject(deps: readonly string[], cb: (ctx: { get: () => unknown }) => void | (() => void)) {
      if (deps.length !== 1 || deps[0] !== 'invest') return;
      const off = cb({ get: () => invest });
      if (off) cleanups.push(off);
    },
  };
  try {
    world(ctx);
    chain(ctx);
    const sources = (id: string) => invest.scenes().find((scene) => scene.id === id)?.candidates;
    expect(sources('world:countries')).toContain('worldbank:countries');
    expect(sources('chain:quotes')).toContain('tencent:quotes');
    cleanups.pop()?.();
    expect(sources('chain:quotes')).toBeUndefined();
    expect(sources('world:countries')).toContain('worldbank:countries');
    cleanups.pop()?.();
    expect(invest.scenes()).toEqual([]);
  } finally {
    invest.dispose();
  }
});
