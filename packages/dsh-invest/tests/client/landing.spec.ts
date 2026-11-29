import { describe, expect, it, vi } from 'vitest';
import { adoptLandingPath } from '../../src/client/landing.ts';

/** 最小的壳替身：路径变化会通知订阅者。 */
function fakeShell(initial: string) {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => ({ path: current }),
    setPath(next: string) {
      if (next === current) return;
      current = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    get path() { return current; },
  };
}

/** 导航表替身：`register` 模拟插件晚注册。 */
function fakeNav(ids: Array<string | { id: string; order?: number }>) {
  const entries = ids.map((one) => (typeof one === 'string' ? { id: one } : { ...one }));
  const listeners = new Set<() => void>();
  return {
    list: () => [...entries].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    has: (id: string) => entries.some((entry) => entry.id === id),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    register(id: string | { id: string; order?: number }) {
      entries.push(typeof id === 'string' ? { id } : { ...id });
      for (const listener of [...listeners]) listener();
    },
  };
}

describe('默认落点', () => {
  it('没有存过路径时落到导航第一项（home）', () => {
    const shell = fakeShell('chart');
    const writes: string[] = [];
    adoptLandingPath({
      shell,
      nav: fakeNav(['home', 'chart']),
      storage: { read: () => undefined, write: (path) => writes.push(path) },
    });
    expect(shell.path).toBe('home');
    expect(writes).toEqual(['home']);
  });

  it('存过的路径仍注册时优先于第一项', () => {
    const shell = fakeShell('chart');
    adoptLandingPath({
      shell,
      nav: fakeNav(['home', 'chart']),
      storage: { read: () => 'chart', write: () => {} },
    });
    expect(shell.path).toBe('chart');
  });

  it('存过的路径不存在时回退第一项', () => {
    const shell = fakeShell('chart');
    adoptLandingPath({
      shell,
      nav: fakeNav(['home', 'chart']),
      storage: { read: () => 'gone', write: () => {} },
    });
    expect(shell.path).toBe('home');
  });

  it('chart 先注册、更靠前的 home 后注册时改落 home', () => {
    const shell = fakeShell('chart');
    const nav = fakeNav([{ id: 'chart', order: 10 }]);
    adoptLandingPath({ shell, nav, storage: { read: () => undefined, write: () => {} } });
    expect(shell.path).toBe('chart');
    nav.register({ id: 'home', order: 0 });
    expect(shell.path).toBe('home');
  });

  it('首页比壳晚注册时，注册后补落点', () => {
    const shell = fakeShell('chart');
    const nav = fakeNav([]);
    adoptLandingPath({ shell, nav, storage: { read: () => undefined, write: () => {} } });
    expect(shell.path).toBe('chart');
    nav.register('home');
    expect(shell.path).toBe('home');
  });

  it('显式导航不被覆盖，之后的切换才持久化', () => {
    const shell = fakeShell('watchlist');
    const writes: string[] = [];
    adoptLandingPath({
      shell,
      nav: fakeNav(['home', 'chart']),
      storage: { read: () => undefined, write: (path) => writes.push(path) },
    });
    expect(shell.path).toBe('watchlist');
    expect(writes).toEqual([]);
    shell.setPath('chart');
    expect(writes).toEqual(['chart']);
  });

  it('存过的页面比第一个页面晚注册时，补落到存过的那页', () => {
    const shell = fakeShell('chart');
    const nav = fakeNav([{ id: 'chart', order: 10 }]);
    const writes: string[] = [];
    adoptLandingPath({
      shell,
      nav,
      storage: { read: () => 'watchlist', write: (path) => writes.push(path) },
    });
    // 自选插件还没注册：先显示 chart，但不能把它写回去。
    expect(shell.path).toBe('chart');
    expect(writes).toEqual([]);
    nav.register({ id: 'watchlist', order: 20 });
    expect(shell.path).toBe('watchlist');
    expect(writes).toEqual(['watchlist']);
  });

  it('补落存过的页面时，不被更靠前的新页面抢走', () => {
    const shell = fakeShell('chart');
    const nav = fakeNav([{ id: 'chart', order: 10 }]);
    adoptLandingPath({ shell, nav, storage: { read: () => 'watchlist', write: () => {} } });
    nav.register({ id: 'home', order: 0 });
    expect(shell.path).toBe('home');
    nav.register({ id: 'watchlist', order: 20 });
    expect(shell.path).toBe('watchlist');
  });

  it('用户先自己切页后，晚注册的存过页面不再抢', () => {
    const shell = fakeShell('chart');
    const nav = fakeNav([{ id: 'chart', order: 10 }]);
    const writes: string[] = [];
    adoptLandingPath({
      shell,
      nav,
      storage: { read: () => 'watchlist', write: (path) => writes.push(path) },
    });
    shell.setPath('strategy');
    expect(writes).toEqual(['strategy']);
    nav.register({ id: 'watchlist', order: 20 });
    expect(shell.path).toBe('strategy');
    expect(writes).toEqual(['strategy']);
  });

  it('存过的页面一直没注册时落第一项，且不覆盖记录', () => {
    const shell = fakeShell('chart');
    const writes: string[] = [];
    adoptLandingPath({
      shell,
      nav: fakeNav(['home', 'chart']),
      storage: { read: () => 'gone', write: (path) => writes.push(path) },
    });
    expect(shell.path).toBe('home');
    expect(writes).toEqual([]);
  });

  it('storage 读抛错等同没有记录', () => {
    const shell = fakeShell('chart');
    adoptLandingPath({
      shell,
      nav: fakeNav(['home', 'chart']),
      storage: { read: () => { throw new Error('denied'); }, write: () => {} },
    });
    expect(shell.path).toBe('home');
  });

  it('dispose 之后不再写', () => {
    const shell = fakeShell('chart');
    const write = vi.fn();
    const dispose = adoptLandingPath({ shell, nav: fakeNav(['home', 'chart']), storage: { read: () => undefined, write } });
    dispose();
    shell.setPath('chart');
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('home');
  });
});
