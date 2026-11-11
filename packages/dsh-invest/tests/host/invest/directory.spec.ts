import { describe, expect, it } from 'vitest';
import { createInvestDirectory } from '../../../src/host/invest/directory.ts';
import { createSourceRegistry } from '../../../src/host/sources/registry.ts';
import type { SourceRegistration } from '../../../src/host/sources/registry.ts';

const text = (zh: string, en = zh) => ({ zh, en });

function venue(id: string, timeframes: readonly string[], accepts: (ticker: string) => boolean) {
  return { id, provider: id, timeframes, maxLimit: 100, notCoveredStatus: [], accepts };
}

function source(id: string, one: ReturnType<typeof venue>, withSymbols = true): SourceRegistration {
  return {
    descriptor: { id, label: text(id) },
    venue: { ...one, ...(withSymbols ? { symbols: async () => [] } : {}) },
  } as SourceRegistration;
}

describe('InvestDirectory', () => {
  it('合并视图与 revision 来自注册表', () => {
    const registry = createSourceRegistry();
    registry.register(source('sse', venue('sse', ['D'], (t) => t.startsWith('5'))));
    const directory = createInvestDirectory(registry);
    expect(directory.venues().map((one) => one.id)).toEqual(['sse']);
    expect(directory.list().map((one) => one.id)).toEqual(['sse']);
    expect(directory.revision()).toBe(registry.signature());
  });

  it('无前缀 ticker：按 accepts + timeframe 选第一个 venue', () => {
    const registry = createSourceRegistry();
    registry.register(source('a', venue('a', ['D'], () => true)));
    registry.register(source('b', venue('b', ['D', 'W'], (t) => t === '600519')));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('600519', 'D')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'a' }) });
    expect(directory.resolveHistory('600519', 'W')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'b' }) });
  });

  it('带前缀 ticker：只认那个 venue；不存在 → no-venue', () => {
    const registry = createSourceRegistry();
    registry.register(source('sse', venue('sse', ['D'], () => true)));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('nope:510050', 'D')).toEqual({ kind: 'no-venue' });
    expect(directory.resolveHistory('sse:510050', 'D')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'sse' }) });
  });

  it('venue 接受 ticker 但不支持该周期 → no-timeframe', () => {
    const registry = createSourceRegistry();
    registry.register(source('sse', venue('sse', ['D'], () => true)));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('sse:510050', 'W')).toEqual({ kind: 'no-timeframe', venue: expect.objectContaining({ id: 'sse' }) });
  });

  it('resolveQuote：有前缀只认那个 venue，裸 ticker 取第一个 accepts 的', () => {
    const registry = createSourceRegistry();
    registry.register(source('a', venue('a', ['D'], () => true)));
    registry.register(source('b', venue('b', ['D'], (t) => t === '600519')));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveQuote('sse:510050')).toEqual({ kind: 'no-venue' });
    expect(directory.resolveQuote('a:510050')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'a' }) });
    expect(directory.resolveQuote('600519')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'a' }) });
  });

  it('resolveCatalog 只留能枚举的 venue，可按 id 过滤', () => {
    const registry = createSourceRegistry();
    registry.register(source('a', venue('a', ['D'], () => true), true));
    registry.register(source('b', venue('b', ['D'], () => true), false));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveCatalog().map((one) => one.id)).toEqual(['a']);
    expect(directory.resolveCatalog('b')).toEqual([]);
  });
});
