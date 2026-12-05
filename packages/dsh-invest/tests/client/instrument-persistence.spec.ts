/**
 * 详情实例的持久化：tab 按模板记忆、最后标的、坏值与不可用存储。
 */

import { describe, expect, test, vi } from 'vitest';
import { createDetailPersistence } from '../../src/client/instrument/persistence.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
  };
}

describe('createDetailPersistence', () => {
  test('tab 按 persistKey + template 记忆', () => {
    const store = createDetailPersistence({ storage: memoryStorage() });
    store.writeTab('global', 'stock', 'core:news');
    expect(store.readTab('global', 'stock')).toBe('core:news');
    expect(store.readTab('global', 'index')).toBeUndefined();
    expect(store.readTab('watchlist', 'stock')).toBeUndefined();
  });

  test('坏 JSON / 坏形状的最后标的被丢掉', () => {
    const storage = memoryStorage({ 'dsh-invest:detail:last': '{bad json' });
    expect(createDetailPersistence({ storage }).readLast()).toBeUndefined();
    storage.setItem('dsh-invest:detail:last', JSON.stringify({ nope: true }));
    expect(createDetailPersistence({ storage }).readLast()).toBeUndefined();
    // 旧记录只有 instrumentId、没有 ticker：完全迁移后不再兜底解析。
    storage.setItem('dsh-invest:detail:last', JSON.stringify({ instrumentId: 'binance:BTCUSDT' }));
    expect(createDetailPersistence({ storage }).readLast()).toBeUndefined();
  });

  test('最后标的往返，只保留已知字段', () => {
    const store = createDetailPersistence({ storage: memoryStorage() });
    store.writeLast({ instrumentId: 'binance:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', assetClass: 'crypto', market: 'spot', name: 'BTC', code: 'BTCUSDT' });
    expect(store.readLast()).toEqual({
      instrumentId: 'binance:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT',
      assetClass: 'crypto',
      market: 'spot',
      name: 'BTC',
      code: 'BTCUSDT',
    });
  });

  test('存储抛错时读 undefined、写静默', () => {
    const storage = {
      getItem: vi.fn(() => { throw new Error('nope'); }),
      setItem: vi.fn(() => { throw new Error('nope'); }),
    };
    const store = createDetailPersistence({ storage });
    expect(store.readTab('global', 'stock')).toBeUndefined();
    expect(store.readLast()).toBeUndefined();
    expect(() => store.writeTab('global', 'stock', 'core:news')).not.toThrow();
    expect(() => store.writeLast({ instrumentId: 'x:1', venue: 'x', ticker: '1' })).not.toThrow();
  });
});
