/**
 * 插件数据源注册表:设置页显示的那份元数据。
 * @module tests/host/sources/registry
 */
import { describe, expect, it } from 'vitest';
import { createSourceRegistry } from '../../../src/host/sources/registry.ts';

const text = (zh: string, en = zh) => ({ zh, en });

describe('createSourceRegistry', () => {
  it('注册、list 快照、disposer 幂等', () => {
    const registry = createSourceRegistry();
    const dispose = registry.register({
      descriptor: { id: 'plugin-x', label: text('Plugin X'), description: text('来自插件') },
    });
    expect(registry.list()).toEqual([
      { id: 'plugin-x', label: text('Plugin X'), description: text('来自插件') },
    ]);
    // 第二次调用是幂等的(不能把 revision 再推一次,也不能删掉别人)。
    dispose();
    dispose();
    expect(registry.list()).toEqual([]);
  });

  it('同 id 拒绝;空 id 拒绝;双语 label 缺一不可', () => {
    const registry = createSourceRegistry();
    registry.register({ descriptor: { id: 'a', label: text('A') } });
    expect(() => registry.register({ descriptor: { id: 'a', label: text('again') } })).toThrow(/已经注册/);
    expect(() => registry.register({ descriptor: { id: ' ', label: text('x') } })).toThrow(/不能为空/);
    expect(() => registry.register({ descriptor: { id: 'b', label: { zh: '只有中文' } as never } })).toThrow(/双语/);
  });

  it('disposer 之后再注册同 id 是允许的,新条目保留', () => {
    const registry = createSourceRegistry();
    const old = registry.register({ descriptor: { id: 'a', label: text('old') } });
    old();
    registry.register({ descriptor: { id: 'a', label: text('new') } });
    expect(registry.list()).toEqual([{ id: 'a', label: text('new') }]);
  });
});

describe('插件 venue', () => {
  /** 一个最小 venue:只为了让 `venues()` 能拿回同一个对象。 */
  const venue = (id = 'tencent') => ({
    id,
    provider: id,
    timeframes: ['1', 'D'],
    maxLimit: 320,
    notCoveredStatus: [],
    request: () => ({ url: `https://example.test/${id}` }),
    parse: () => [],
  });

  it('list 只投影元数据,venues 返回带函数的对象', () => {
    const registry = createSourceRegistry();
    const tencent = venue();
    registry.register({ descriptor: { id: 'tencent', label: text('腾讯行情') }, venue: tencent });
    expect(registry.list()).toEqual([{
      id: 'tencent',
      label: text('腾讯行情'),
      venue: {
        id: 'tencent',
        timeframes: ['1', 'D'],
        maxLimit: 320,
        displayName: text('腾讯行情'),
        capabilities: { enumerate: false, stream: true, symbolInfo: false },
      },
    }]);
    expect(registry.venues()).toEqual([tencent]);
    // JSON 里不能出现函数被静默丢掉后的空对象。
    expect(JSON.parse(JSON.stringify(registry.list()))[0].venue).toEqual({
      id: 'tencent',
      timeframes: ['1', 'D'],
      maxLimit: 320,
      displayName: text('腾讯行情'),
      capabilities: { enumerate: false, stream: true, symbolInfo: false },
    });
  });

  it('投影时钟、图标与能力;clockOf 让 symbolInfo 为 true（长桥形状）', () => {
    const registry = createSourceRegistry();
    registry.register({
      descriptor: { id: 'tencent', label: text('腾讯行情') },
      venue: {
        ...venue(),
        clock: {
          timezone: 'Asia/Shanghai',
          sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
        },
        symbolIcon: 'https://example.test/{ticker}.png',
        requiresApiKey: true,
        symbols: async () => [],
      },
    });
    registry.register({
      descriptor: { id: 'longbridge', label: text('长桥') },
      venue: {
        ...venue('longbridge'),
        clockOf: () => ({ timezone: 'Asia/Hong_Kong', sessions: [{ open: '09:30', close: '16:00' }] }),
      },
    });

    const tencent = registry.list().find((one) => one.id === 'tencent')?.venue;
    expect(tencent).toMatchObject({
      clock: {
        timezone: 'Asia/Shanghai',
        sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
        holidays: [],
      },
      symbolIcon: 'https://example.test/{ticker}.png',
      requiresApiKey: true,
      capabilities: { enumerate: true, stream: true, symbolInfo: true },
    });
    expect(registry.list().find((one) => one.id === 'longbridge')?.venue).toMatchObject({
      capabilities: { enumerate: false, stream: true, symbolInfo: true },
    });
  });

  it('venue id 不能为空,且必须与描述符 id 一致', () => {
    const registry = createSourceRegistry();
    expect(() => registry.register({ descriptor: { id: 'x', label: text('X') }, venue: { ...venue(), id: ' ' } }))
      .toThrow(/venue id/);
    expect(() => registry.register({ descriptor: { id: 'a', label: text('A') }, venue: venue('tencent') }))
      .toThrow(/不一致/);
  });

  it('内置预设清空后,coinbase 这类原「内置 id」可以由插件注册', () => {
    const registry = createSourceRegistry();
    expect(() => registry.register({ descriptor: { id: 'coinbase', label: text('Coinbase') }, venue: venue('coinbase') }))
      .not.toThrow();
    expect(registry.venues().map((one) => one.id)).toEqual(['coinbase']);
  });

  it('同一注册表内同 id 不能重复', () => {
    const registry = createSourceRegistry();
    registry.register({ descriptor: { id: 'tencent', label: text('A') }, venue: venue('tencent') });
    expect(() => registry.register({ descriptor: { id: 'tencent', label: text('B') }, venue: venue('tencent') }))
      .toThrow(/已经注册/);
  });

  it('disposer 同时移除元数据与 venue;signature 随注册表变化', () => {
    const registry = createSourceRegistry();
    const before = registry.signature();
    const dispose = registry.register({ descriptor: { id: 'tencent', label: text('腾讯行情') }, venue: venue() });
    const registered = registry.signature();
    expect(registered).not.toBe(before);
    dispose();
    // 第二次调用是幂等的(不能把 revision 再推一次,也不能删掉别人)。
    dispose();
    expect(registry.list()).toEqual([]);
    expect(registry.venues()).toEqual([]);
    expect(registry.signature()).not.toBe(registered);
  });
});
