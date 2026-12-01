/**
 * 自选变更推送：URL 的作用域线索、open/changed/error 三态。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWatchlistChanges } from '../../src/client/changes.ts';

/** 记录构造参数并允许手动触发事件的 EventSource 替身。 */
class FakeEventSource {
  static last: FakeEventSource | undefined;
  readonly url: string;
  readonly listeners = new Map<string, Array<() => void>>();
  closed = false;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }
  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  close(): void { this.closed = true; }
  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeEventSource.last = undefined;
});

describe('createWatchlistChanges', () => {
  it('没有 EventSource 时返回 undefined（由 store 继续轮询）', () => {
    vi.stubGlobal('EventSource', undefined);
    expect(createWatchlistChanges({ scope: 'workspace' })).toBeUndefined();
  });

  it('工作区把 session/workspace 放进查询串；全局用 scope=global', () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    createWatchlistChanges({ scope: 'workspace', sessionId: 's-1', workspace: '/w/x' })!
      .subscribe(() => undefined);
    const url = new URL(FakeEventSource.last!.url, 'http://x');
    expect(url.pathname).toBe('/dsh-invest/watchlist/events');
    expect(url.searchParams.get('session')).toBe('s-1');
    expect(url.searchParams.get('workspace')).toBe('/w/x');

    createWatchlistChanges({ scope: 'global' })!.subscribe(() => undefined);
    expect(new URL(FakeEventSource.last!.url, 'http://x').searchParams.get('scope')).toBe('global');
  });

  it('open 报 live；changed 回调；error 关闭并报 down', () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const onChange = vi.fn();
    const statuses: string[] = [];
    createWatchlistChanges({ scope: 'global' })!.subscribe(onChange, (status) => statuses.push(status));
    const source = FakeEventSource.last!;
    source.emit('open');
    source.emit('changed');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(['live']);
    source.emit('error');
    expect(source.closed).toBe(true);
    expect(statuses).toEqual(['live', 'down']);
  });

  it('stop 关闭连接，之后事件不再回调', () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const onChange = vi.fn();
    const stop = createWatchlistChanges({ scope: 'global' })!.subscribe(onChange);
    const source = FakeEventSource.last!;
    stop();
    expect(source.closed).toBe(true);
    source.emit('changed');
    expect(onChange).not.toHaveBeenCalled();
  });
});
