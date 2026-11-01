/**
 * 插件契约（`src/shared/plugin/**`）的守门测试。
 *
 * 这里钉的是**结构性质**，不是实现细节：
 *  · id 品牌不可互传；
 *  · 描述符是纯 JSON（含函数当场红）；
 *  · 六个面能组合、能冻结、能往返；
 *  · 频率与标的写法只有一个转换点；
 *  · SVG 图标只接受几何子集。
 */

import { describe, expect, expectTypeOf, it } from 'vitest';
import type { LocalizedText } from '../../src/shared/locale.ts';
import {
  ID_SHAPES,
  idOf,
  type Ticker,
  type VenueId,
} from '../../src/shared/ids.ts';
import {
  formatInstrument,
  instrumentKey,
  parseInstrument,
  type InstrumentKey,
} from '../../src/shared/market/ids.ts';
import {
  RESOLUTIONS,
  epochMs,
  normalizeResolution,
  resolutionMs,
} from '../../src/shared/market/time.ts';
import type { Result } from '../../src/shared/market/result.ts';
import {
  defineEngine,
  defineExchange,
  defineExecutor,
  defineLake,
  defineSource,
  engineCovers,
  fromVelaInterval,
  providerOf,
  resolveIcon,
  sanitizeSvgIcon,
  toVelaInterval,
  type ChartDescriptor,
  type EngineContribution,
  type EngineDescriptor,
  type ExchangeContribution,
  type ExchangeDescriptor,
  type ExecutorBehavior,
  type ExecutorContribution,
  type ExecutorDescriptor,
  type LakeContribution,
  type LakeDescriptor,
  type SourceContribution,
  type SourceDescriptor,
  type TradeReceipt,
} from '../../src/shared/plugin/index.ts';

const text = (zh: string, en: string = zh): LocalizedText => ({ zh, en });
const providerId = idOf('provider', 'dsh-invest-provider-binance');

type JsonSafe<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? readonly JsonSafe<U>[]
    : T extends (...args: never[]) => unknown
      ? never
      : T extends object
        ? { readonly [K in keyof T]: JsonSafe<T[K]> }
        : never;

type Assert<T extends true> = T;

/*
 * 类型级门：六个描述符必须整体是 JSON-safe。
 * 用**单向可赋值**而不是 `Equal`：交叉类型（如 `LakeLimits`）经 mapped type 后
 * 结构相同但类型身份不同；单向检查已经足够抓住「描述符里混进函数」这一类错误。
 */
type JsonSafeAssert<T> = T extends JsonSafe<T> ? true : false;
type _SourceJson = Assert<JsonSafeAssert<SourceDescriptor>>;
type _ExchangeJson = Assert<JsonSafeAssert<ExchangeDescriptor>>;
type _ExecutorJson = Assert<JsonSafeAssert<ExecutorDescriptor>>;
type _LakeJson = Assert<JsonSafeAssert<LakeDescriptor>>;
type _EngineJson = Assert<JsonSafeAssert<EngineDescriptor>>;
type _ChartJson = Assert<JsonSafeAssert<ChartDescriptor>>;

const sourceContribution: SourceContribution = {
  descriptor: {
    id: idOf('venue', 'binance'),
    providerId,
    providerKind: 'public-endpoint',
    label: text('Binance'),
    endpoint: {
      provider: idOf('provider-name', 'binance'),
      assetClass: 'crypto',
      marketType: 'spot',
      resolutions: ['1m', '1h'],
      maxLimit: 1000,
      defaultInstrument: { venue: idOf('venue', 'binance'), ticker: idOf('ticker', 'BTCUSDT') },
    },
    fields: ['open', 'high', 'low', 'close'],
    freshness: 'realtime',
    credentials: 'none',
  },
  data: {
    kind: 'rest',
    request: () => ({ ok: true, value: { url: 'https://example.test/klines' } }),
    parse: () => ({ ok: true, value: [] }),
  },
};

const exchangeContribution: ExchangeContribution = {
  descriptor: {
    id: idOf('exchange', 'binance'),
    providerId,
    label: text('Binance'),
    modes: ['live', 'testnet'],
    executors: [idOf('executor', 'binance')],
    credentials: [{ key: idOf('credential', 'apiKey'), label: text('API Key'), required: true }],
    capabilities: [
      { id: idOf('capability', 'spot-data'), label: text('现货行情'), kind: 'data', marketType: 'spot' },
    ],
  },
  behavior: {
    probe: async () => ({ ok: true, value: { capabilities: [] } }),
    cards: () => ({ ok: true, value: { accounts: [], sources: [] } }),
    source: () => ({ ok: true, value: undefined }),
  },
};

const executorContribution: ExecutorContribution = {
  descriptor: {
    id: idOf('executor', 'binance'),
    providerId,
    label: text('Binance'),
    modes: ['paper', 'live'],
    marketType: 'spot',
    orderTypes: ['limit'],
    credentials: [],
    venue: idOf('venue', 'binance'),
  },
  behavior: {
    place: async () => ({ ok: true, value: { status: 'unknown', clientOrderId: idOf('client-order', 'c1') } }),
  },
};

const lakeContribution: LakeContribution = {
  descriptor: {
    id: idOf('venue', 'binance-futures-usdm-perp'),
    providerId,
    label: text('Binance 永续'),
    assetClass: 'crypto',
    marketType: 'perp',
    settlement: 'usdm',
    kinds: ['trade'],
    limits: { weightPerMinute: 1200 },
  },
  behavior: {
    listInstruments: async () => ({ ok: true, value: [] }),
    fetch: async () => ({ ok: true, value: { bars: [] } }),
  },
};

const engineContribution: EngineContribution = {
  descriptor: {
    id: idOf('engine', 'builtin-simple'),
    providerId,
    label: text('内置现货'),
    assetClasses: ['crypto'],
    marketTypes: ['spot', 'perp'],
    costs: ['fees', 'slippage'],
  },
  behavior: {
    estimate: async () => ({ ok: true, value: { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: epochMs(0) } }),
    run: async () => ({
      ok: true,
      value: {
        engineId: idOf('engine', 'builtin-simple'),
        initialCash: 10_000,
        finalEquity: 10_100,
        pnl: 100,
        pnlPct: 1,
        maxDrawdownPct: 0,
        trades: [],
        cost: { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: epochMs(0) },
      },
    }),
  },
};

describe('身份原子', () => {
  it('品牌 id 不能跨域赋值', () => {
    expectTypeOf<VenueId>().not.toEqualTypeOf<Ticker>();
    expectTypeOf<SourceDescriptor['id']>().toEqualTypeOf<VenueId>();
  });

  it('形状校验在构造时发生', () => {
    expect(idOf('venue', 'binance-futures-usdm-perp')).toBe('binance-futures-usdm-perp');
    expect(() => idOf('venue', 'Binance')).toThrow(/形状/);
    expect(() => idOf('provider-name', 'binance-futures')).toThrow(/形状/);
    expect(ID_SHAPES['venue']?.test('binance-futures-usdm-perp')).toBe(true);
  });
});

describe('标的与频率', () => {
  it('venue id 与 provider 段分开', () => {
    const key = instrumentKey(idOf('venue', 'binance-futures-usdm-perp'), 'BTCUSDT');
    expect(formatInstrument(key, 'route')).toBe('binance-futures-usdm-perp:BTCUSDT');
    expect(formatInstrument(key, 'chart', idOf('provider-name', 'binancefutures'))).toBe('BINANCEFUTURES.HOST:BTCUSDT');
    expect(formatInstrument(key, 'vela', idOf('provider-name', 'binancefutures'))).toBe('BINANCEFUTURES:BTCUSDT');
  });

  it('带 .HOST 的写法能映射回 venue id', () => {
    const venue = idOf('venue', 'binance-futures-usdm-perp');
    const parsed = parseInstrument('BINANCEFUTURES.HOST:BTCUSDT', {
      byName: (name) => name === 'binancefutures' ? venue : undefined,
    });
    expect(parsed).toEqual({ venue, ticker: 'BTCUSDT' });
  });

  it('没有 venue 的代码不是标的', () => {
    expect(parseInstrument('BTC/USDT')).toBeUndefined();
    expect(parseInstrument(':BTCUSDT')).toBeUndefined();
  });

  it('60m 与 Vela 写法都归一到一个 Resolution', () => {
    expect(normalizeResolution('60m')).toBe('1h');
    expect(normalizeResolution('60')).toBe('1h');
    expect(normalizeResolution('240')).toBe('4h');
    expect(normalizeResolution('D')).toBe('1d');
    expect(normalizeResolution('1m')).toBe('1m');
    expect(normalizeResolution('1M')).toBe('1M');
    expect(normalizeResolution('nope')).toBeUndefined();
    expect(resolutionMs('1h')).toBe(3_600_000);
  });

  it('Vela 写法与规范值往返', () => {
    for (const resolution of RESOLUTIONS) {
      const vela = toVelaInterval(resolution);
      if (vela === undefined) continue;
      expect(fromVelaInterval(vela)).toBe(resolution);
    }
  });
});

describe('图标', () => {
  it('几何子集通过', () => {
    const result = sanitizeSvgIcon({ kind: 'svg', viewBox: '0 0 24 24', body: '<path d="M0 0h24v24H0z"/>' });
    expect(result.ok).toBe(true);
  });

  it('脚本、事件、外链、超大片段全部拒绝', () => {
    expect(sanitizeSvgIcon({ kind: 'svg', viewBox: '0 0 24 24', body: '<script>alert(1)</script>' }).ok).toBe(false);
    expect(sanitizeSvgIcon({ kind: 'svg', viewBox: '0 0 24 24', body: '<path d="M0 0" onload="x()"/>' }).ok).toBe(false);
    expect(sanitizeSvgIcon({ kind: 'svg', viewBox: '0 0 24 24', body: '<path d="M0 0" xlink:href="https://x"/>' }).ok).toBe(false);
    expect(sanitizeSvgIcon({ kind: 'svg', viewBox: '0 0 24 24', body: `<path d="${'M0 0'.repeat(4000)}"/>` }).ok).toBe(false);
  });

  it('认不出的内置图标退到 landmark', () => {
    expect(resolveIcon({ kind: 'builtin', id: 'nope' as never })).toEqual({ kind: 'builtin', id: 'landmark' });
  });
});

describe('组合与守门', () => {
  it('六个面都能通过 define 并冻结', () => {
    const source = defineSource(sourceContribution);
    const exchange = defineExchange(exchangeContribution);
    const executor = defineExecutor(executorContribution);
    const lake = defineLake(lakeContribution);
    const engine = defineEngine(engineContribution);
    for (const contribution of [source, exchange, executor, lake, engine]) {
      expect(Object.isFrozen(contribution)).toBe(true);
    }
    expect(Object.isFrozen(source.descriptor)).toBe(true);
  });

  it('描述符 JSON 往返不丢字段', () => {
    for (const descriptor of [
      sourceContribution.descriptor,
      exchangeContribution.descriptor,
      executorContribution.descriptor,
      lakeContribution.descriptor,
      engineContribution.descriptor,
    ]) {
      expect(JSON.parse(JSON.stringify(descriptor))).toEqual(descriptor);
    }
  });

  it('描述符里混进函数当场报错', () => {
    const bad = {
      ...sourceContribution,
      descriptor: { ...sourceContribution.descriptor, handler: () => undefined },
    } as unknown as SourceContribution;
    expect(() => defineSource(bad)).toThrow(/JSON/);
  });

  it('重复项与默认标的错配都拒绝', () => {
    const duplicate = {
      ...sourceContribution,
      descriptor: {
        ...sourceContribution.descriptor,
        endpoint: { ...sourceContribution.descriptor.endpoint, resolutions: ['1h', '1h'] as const },
      },
    } as unknown as SourceContribution;
    expect(() => defineSource(duplicate)).toThrow(/重复/);

    const wrongFallback = {
      ...sourceContribution,
      descriptor: {
        ...sourceContribution.descriptor,
        endpoint: {
          ...sourceContribution.descriptor.endpoint,
          defaultInstrument: instrumentKey(idOf('venue', 'binance-testnet'), 'BTCUSDT'),
        },
      },
    } as unknown as SourceContribution;
    expect(() => defineSource(wrongFallback)).toThrow(/属于这个端点/);
  });

  it('providerOf 派生覆盖格与标的过滤', () => {
    const provider = providerOf(sourceContribution.descriptor);
    expect(provider.capabilities).toHaveLength(1);
    expect(provider.capabilities[0]?.venue).toBe('binance');
    expect(provider.instruments).toBeUndefined();
  });

  it('引擎按市场分类覆盖，而不是按源名', () => {
    const engine = engineContribution.descriptor;
    expect(engineCovers(engine, { venue: idOf('venue', 'binance-futures-usdm-perp'), assetClass: 'crypto', marketType: 'perp' })).toBe(true);
    expect(engineCovers(engine, { venue: idOf('venue', 'binance'), assetClass: 'equity', marketType: 'spot' })).toBe(false);
    expect(engineCovers(engine, { venue: idOf('venue', 'binance'), assetClass: 'crypto', marketType: 'option' })).toBe(false);
  });
});

describe('Result 契约', () => {
  it('执行器 place 返回 Result<TradeReceipt>', () => {
    const behavior: ExecutorBehavior = {
      place: async () => ({ ok: true, value: { status: 'unknown', clientOrderId: idOf('client-order', 'c1') } }),
    };
    const result: Promise<Result<TradeReceipt>> = behavior.place(
      {} as never,
      {} as never,
    );
    expect(result).toBeInstanceOf(Promise);
  });
});
