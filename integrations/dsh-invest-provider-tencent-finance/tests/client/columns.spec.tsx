/**
 * 腾讯的参考自选列：声明 data、读 cells、标题跟随 locale 服务。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WatchlistColumnContribution, WatchlistItem } from 'dsh-invest/client/service';
import { apply } from '../../src/client/index.tsx';

const disposers: Array<() => void> = [];
const collect = (result: unknown): void => {
  if (typeof result === 'function') disposers.push(result as () => void);
};

function fakeContext(active: 'zh' | 'en') {
  const columns: WatchlistColumnContribution[] = [];
  const invest = {
    features: ['watchlist'],
    watchlist: {
      features: ['watchlist:columns'],
      registerColumn: vi.fn((column: WatchlistColumnContribution) => {
        columns.push(column);
        return () => {};
      }),
    },
  };
  const locale = {
    register: () => () => {},
    bind: () => () => '',
    getSnapshot: () => ({ active }),
    subscribe: () => () => {},
  };
  const ctx = {
    effect: (fn: () => (() => void) | void) => { collect(fn()); },
    inject: (_deps: readonly string[], fn: (injected: { get(name: string): unknown }) => unknown) => {
      collect(fn({
        get: (name: string) => (name === 'invest' ? invest : name === 'locale' ? locale : undefined),
      }));
    },
  };
  return { ctx, columns };
}

afterEach(() => { for (const dispose of disposers.splice(0)) dispose(); });

const ITEM = {
  id: 'm-1',
  instrumentId: 'tencent:600519',
  groupId: 'g',
  order: 0,
  addedAt: 1,
} as unknown as WatchlistItem;

describe('腾讯参考列', () => {
  it('声明 data，标题跟随语言，cell 读 cells.open', () => {
    const { ctx, columns } = fakeContext('en');
    apply(ctx as never);

    expect(columns).toHaveLength(1);
    const column = columns[0]!;
    expect(column.id).toBe('tencent:open');
    expect(column.data).toEqual(['open']);
    expect((column.title as () => string)()).toBe('Open');
    expect(column.cell({ item: ITEM, quote: { cells: { open: 12 } } as never, t: () => '' })).toBe('12.00');
    expect(column.cell({ item: ITEM, quote: undefined, t: () => '' })).toBe('—');
  });

  it('中文界面用中文字典', () => {
    const { ctx, columns } = fakeContext('zh');
    apply(ctx as never);
    expect((columns[0]!.title as () => string)()).toBe('开盘价');
  });
});
