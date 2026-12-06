import { describe, expect, it } from 'vitest';
import { createInvestDirectory } from '../../../src/host/invest/directory.ts';
import { createTestSources } from '../../helpers/source-registry.ts';
import type { TestSource } from '../../helpers/source-registry.ts';
import type { SymbolMatchContext } from '../../../src/shared/invest/manifest.ts';

const text = (zh: string, en = zh) => ({ zh, en });

function venue(id: string, timeframes: readonly string[], accepts: (ticker: string) => boolean) {
  return { id, provider: id, timeframes, maxLimit: 100, notCoveredStatus: [], accepts };
}

function source(id: string, one: ReturnType<typeof venue>, withSymbols = true): TestSource {
  return {
    descriptor: { id, label: text(id) },
    venue: { ...one, ...(withSymbols ? { symbols: async () => [] } : {}) },
  } as TestSource;
}

describe('InvestDirectory', () => {
  it('合并视图来自注册表，revision 由调用方注入', () => {
    const registry = createTestSources();
    registry.register(source('sse', venue('sse', ['D'], (t) => t.startsWith('5'))));
    const directory = createInvestDirectory(registry, { revision: () => 7 });
    expect(directory.venues().map((one) => one.id)).toEqual(['sse']);
    expect(directory.list().map((one) => one.id)).toEqual(['sse']);
    expect(directory.revision()).toBe('7');
  });

  it('无前缀 ticker：按 accepts + timeframe 选第一个 venue', () => {
    const registry = createTestSources();
    registry.register(source('a', venue('a', ['D'], () => true)));
    registry.register(source('b', venue('b', ['D', 'W'], (t) => t === '600519')));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('600519', 'D')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'a' }) });
    expect(directory.resolveHistory('600519', 'W')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'b' }) });
  });

  it('多市场且无前缀 ticker：用 defaultMarket 解析，不判 no-timeframe', () => {
    const registry = createTestSources();
    registry.register(source('binance', {
      ...venue('binance', ['D'], () => true),
      markets: ['spot', 'linear-usdt'],
      defaultMarket: 'spot',
      caps: { history: { markets: ['spot', 'linear-usdt'], timeframes: ['1d'], pageSize: 100, adjust: ['none'] } },
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('binance:BTCUSDT', 'D')).toEqual({
      kind: 'ok',
      venue: expect.objectContaining({ id: 'binance' }),
    });
  });

  it('带前缀 ticker：只认那个 venue；不存在 → no-venue', () => {
    const registry = createTestSources();
    registry.register(source('sse', venue('sse', ['D'], () => true)));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('nope:510050', 'D')).toEqual({ kind: 'no-venue' });
    expect(directory.resolveHistory('sse:510050', 'D')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'sse' }) });
  });

  it('resolveHistoryRef：venue 与 ticker 分开给，不拆串', () => {
    const registry = createTestSources();
    registry.register(source('sse', venue('sse', ['D'], (t) => t.startsWith('5'))));
    registry.register(source('szse', {
      ...venue('szse', ['D'], () => true),
      markets: ['etf'],
      caps: { history: { markets: ['etf'], timeframes: ['1d'], pageSize: 100, adjust: ['none'] } },
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistoryRef?.({ venue: 'sse', ticker: '510050' }, 'D'))
      .toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'sse' }) });
    // ticker 里带市场段但结构化 market 没给时，按该 venue 声明的市场表剥一次。
    expect(directory.resolveHistoryRef?.({ venue: 'szse', ticker: 'etf:159915' }, 'D'))
      .toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'szse' }) });
    expect(directory.resolveHistoryRef?.({ venue: 'nope', ticker: '510050' }, 'D')).toEqual({ kind: 'no-venue' });
    expect(directory.resolveHistoryRef?.({ venue: 'sse', ticker: '510050' }, 'W')).toEqual({ kind: 'no-timeframe', venue: expect.objectContaining({ id: 'sse' }) });
  });

  it('venue 接受 ticker 但不支持该周期 → no-timeframe', () => {
    const registry = createTestSources();
    registry.register(source('sse', venue('sse', ['D'], () => true)));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('sse:510050', 'W')).toEqual({ kind: 'no-timeframe', venue: expect.objectContaining({ id: 'sse' }) });
  });

  it('resolveQuote：有前缀只认那个 venue，裸 ticker 取第一个 accepts 的', () => {
    const registry = createTestSources();
    registry.register(source('a', venue('a', ['D'], () => true)));
    registry.register(source('b', venue('b', ['D'], (t) => t === '600519')));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveQuoteRef({ venue: 'sse', ticker: '510050' })).toEqual({ kind: 'no-venue' });
    expect(directory.resolveQuoteRef({ venue: 'a', ticker: '510050' })).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'a' }) });
    expect(directory.resolveQuoteRef({ venue: 'a', ticker: '600519' })).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'a' }) });
  });

  it('resolveQuote：市场键前缀不是 ticker 的一部分', () => {
    const registry = createTestSources();
    registry.register(source('binance', {
      ...venue('binance', ['D'], () => true),
      markets: ['spot', 'linear-usdt'],
      caps: {
        snapshot: { markets: ['spot'] },
        history: { markets: ['spot'], timeframes: ['1d'], pageSize: 100, adjust: ['none'] },
      },
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveQuoteRef({ venue: 'binance', ticker: 'BTCUSDT', market: 'spot' })).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'binance' }) });
    // snapshot 不覆盖 linear-usdt：能力表拒绝，而不是拿带前缀的 ticker 误判。
    expect(directory.resolveQuoteRef({ venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' })).toEqual({ kind: 'no-venue' });
  });

  it('resolveQuote：只声明 quote 切面的 venue 也能被选中', () => {
    const registry = createTestSources();
    registry.register(source('tencent', {
      ...venue('tencent', ['D'], () => true),
      markets: ['stock', 'etf'],
      caps: { quote: { markets: ['stock', 'etf'] } },
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveQuoteRef({ venue: 'tencent', ticker: '600519', market: 'stock' })).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'tencent' }) });
    expect(directory.resolveQuoteRef({ venue: 'tencent', ticker: '510050', market: 'etf' })).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'tencent' }) });
  });

  it('resolveHistory：市场键前缀不是 ticker 的一部分（严格 accepts 也要剥）', () => {
    const registry = createTestSources();
    registry.register(source('tencent', {
      ...venue('tencent', ['D'], (ticker) => ticker === '603986'),
      markets: ['stock'],
      caps: { history: { markets: ['stock'], timeframes: ['1d'], pageSize: 100, adjust: ['none'] } },
    } as never));
    const directory = createInvestDirectory(registry);
    // 腾讯这类单市场 venue 的 accepts 只认纯代码；前缀必须由目录层剥掉。
    expect(directory.resolveHistory('tencent:stock:603986', 'D')).toEqual({
      kind: 'ok',
      venue: expect.objectContaining({ id: 'tencent' }),
    });
    // 没声明过的段不剥：`nope` 不是市场键，不能把它当 ticker 前缀吞掉。
    expect(directory.resolveHistory('tencent:nope:603986', 'D')).toEqual({ kind: 'no-venue' });
  });

  it('resolveCatalog 只留能枚举的 venue，可按 id 过滤', () => {
    const registry = createTestSources();
    registry.register(source('a', venue('a', ['D'], () => true), true));
    registry.register(source('b', venue('b', ['D'], () => true), false));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveCatalog().map((one) => one.id)).toEqual(['a']);
    expect(directory.resolveCatalog('b')).toEqual([]);
  });
});

describe('InvestDirectory 用 supports() 判能力', () => {
  it('旧 timeframes 含 W，但 caps.history 不含 1w → no-timeframe', () => {
    const registry = createTestSources();
    registry.register(source('sse', {
      ...venue('sse', ['D', 'W'], () => true),
      caps: { history: { markets: ['etf'], timeframes: ['1d'], pageSize: 100, adjust: ['none'] } },
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistory('sse:510050', 'D')).toEqual({ kind: 'ok', venue: expect.objectContaining({ id: 'sse' }) });
    expect(directory.resolveHistory('sse:510050', 'W')).toEqual({ kind: 'no-timeframe', venue: expect.objectContaining({ id: 'sse' }) });
  });

  it('caps.snapshot 缺席 → quote 不选它；caps.catalog 不覆盖市场 → 目录过滤', () => {
    const registry = createTestSources();
    registry.register(source('sse', {
      ...venue('sse', ['D'], () => true),
      caps: { catalog: { markets: ['etf'] }, history: { markets: ['etf'], timeframes: ['1d'], pageSize: 100, adjust: ['none'] } },
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveQuoteRef({ venue: 'sse', ticker: '510050' })).toEqual({ kind: 'no-venue' });
    expect(directory.resolveCatalog(undefined, 'spot')).toEqual([]);
    expect(directory.resolveCatalog(undefined, 'etf')).toHaveLength(1);
  });
});

describe('裸标的的自动选源跳过 synthetic', () => {
  const history = (extra: Record<string, unknown> = {}) => ({
    history: { markets: ['spot'], timeframes: ['1d'], pageSize: 100, adjust: ['none'], ...extra },
  });

  it('测试网不进裸标的候选，但显式前缀仍可读', () => {
    const registry = createTestSources();
    registry.register(source('binance', {
      ...venue('binance', ['D'], () => true),
      caps: history(),
    } as never));
    registry.register(source('binance-testnet', {
      ...venue('binance-testnet', ['D'], () => true),
      caps: history({ synthetic: true }),
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistoryCandidates!('BTCUSDT', 'D').map((one) => one.id)).toEqual(['binance']);
    expect(directory.resolveHistoryCandidates!('binance-testnet:BTCUSDT', 'D').map((one) => one.id))
      .toEqual(['binance-testnet']);
  });

  it('只有 synthetic 能供时仍返回它：宁可读到测试网，也不要说这个标的没人供', () => {
    const registry = createTestSources();
    registry.register(source('binance-testnet', {
      ...venue('binance-testnet', ['D'], () => true),
      caps: history({ synthetic: true }),
    } as never));
    const directory = createInvestDirectory(registry);
    expect(directory.resolveHistoryCandidates!('BTCUSDT', 'D').map((one) => one.id))
      .toEqual(['binance-testnet']);
  });
});

describe('结构化标的上下文', () => {
  it('请求带的 market / type 原样传给 accepts', () => {
    const seen: Array<{ market?: string; type?: string }> = [];
    const registry = createTestSources();
    registry.register(source('kalshi', venue('kalshi', ['D'], (ticker, context?: SymbolMatchContext) => {
      seen.push(context ?? {});
      return ticker === '559652';
    })));
    const directory = createInvestDirectory(registry);
    const venues = directory.resolveHistoryCandidates!('kalshi:559652', 'D', {
      market: 'prediction',
      type: 'prediction',
    });
    expect(venues.map((one) => one.id)).toEqual(['kalshi']);
    expect(seen.at(-1)).toEqual({ market: 'prediction', type: 'prediction' });
  });
});
