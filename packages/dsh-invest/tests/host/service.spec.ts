/**
 * 服务层的单测:选源、缓存、单飞、回声校验。
 *
 * 这里全部用假 provider,所以每条不变量都能被**单独**钉住 —— 尤其是那三条
 * "不会报错的错误":缓存键漏了 `asOf`、漏了区间、上游返回了另一只票的数据。
 * 它们在真实环境里的表现都是"数字看着都对"。
 */

import { describe, expect, it } from 'vitest';
import { epochMs } from '../../src/shared/market/time.ts';
import { instrumentId, type InstrumentId } from '../../src/shared/market/ids.ts';
import { asOfAt, LATEST, type AsOf } from '../../src/shared/market/time.ts';
import { dataFail, dataOk, type DataResult } from '../../src/shared/market/result.ts';
import type { DataField, ProviderDescriptor } from '../../src/shared/market/coverage.ts';
import type { SeriesRequest, SeriesResult } from '../../src/shared/market/series.ts';
import type { MarketDataProvider } from '../../src/host/providers/index.ts';
import { createProviderRegistry } from '../../src/host/providers/registry.ts';
import { createMarketDataService, type InstrumentScope } from '../../src/host/service/index.ts';

/** 一次请求。 */
function request(patch: Partial<SeriesRequest> = {}): SeriesRequest {
  return {
    instrumentId: instrumentId('inst-1'),
    resolution: '1d',
    asOf: LATEST,
    fields: ['close'],
    range: {},
    ...patch,
  };
}

/** 标的市场属性。 */
const SCOPE: InstrumentScope = { venue: 'SSE', assetClass: 'equity' };

/** 造一份结果。 */
function result(patch: Partial<SeriesResult> = {}): SeriesResult {
  return {
    instrumentId: instrumentId('inst-1'),
    resolution: '1d',
    asOf: LATEST,
    revision: 1,
    fetchedAt: epochMs(1_700_000_000_000),
    stale: false,
    providerId: 'test:one',
    bars: [{ eventTime: epochMs(1), open: 1, high: 2, low: 0.5, close: 1.5 }],
    ...patch,
  };
}

/** 造一个假的 provider,并记录它被调了几次。 */
function fakeProvider(options: {
  readonly id?: string;
  readonly instruments?: readonly InstrumentId[];
  readonly resolutions?: readonly string[];
  readonly fields?: readonly DataField[];
  readonly venue?: string;
  readonly assetClass?: 'equity' | 'index';
  readonly answer?: (req: SeriesRequest) => Promise<DataResult<SeriesResult>>;
  readonly caps?: Partial<ProviderDescriptor>;
} = {}): MarketDataProvider & { readonly calls: SeriesRequest[] } {
  const calls: SeriesRequest[] = [];
  const descriptor: ProviderDescriptor = {
    id: options.id ?? 'test:one',
    kind: 'user-file',
    label: { zh: '测试源', en: 'Test source' },
    capabilities: [{
      venue: options.venue ?? 'SSE',
      assetClass: options.assetClass ?? 'equity',
      resolutions: (options.resolutions ?? ['1d']) as never,
      fields: options.fields ?? ['close', 'open', 'high', 'low'],
    }],
    freshness: 'historical-only',
    credentials: 'none',
    ...(options.instruments === undefined ? {} : { instruments: options.instruments }),
    ...options.caps,
  };
  return {
    descriptor,
    calls,
    async series(req) {
      calls.push(req);
      return options.answer === undefined ? dataOk(result()) : options.answer(req);
    },
  };
}

/** 一个把 warn 收进数组的服务。 */
function makeService(providers: readonly MarketDataProvider[], cacheLimit?: number) {
  const warnings: string[] = [];
  const service = createMarketDataService({
    warn: (message) => { warnings.push(message); },
    ...(cacheLimit === undefined ? {} : { cacheLimit }),
  });
  for (const provider of providers) service.providers.register(provider);
  return { service, warnings };
}

describe('provider 注册表', () => {
  it('列出声明、按 id 去重、为需求选源', () => {
    const one = fakeProvider({ id: 'test:one' });
    const two = fakeProvider({ id: 'test:two' });
    const { service } = makeService([one, two]);
    expect(service.providers.descriptors().map((item) => item.id)).toEqual(['test:one', 'test:two']);
    expect(service.providers.list()).toHaveLength(2);
    const need = {
      instrumentId: instrumentId('inst-1'),
      venue: 'SSE',
      assetClass: 'equity' as const,
      resolution: '1d' as const,
      fields: ['close'] as const,
    };
    expect(service.providers.plan(need).kind).toBe('serve');
    expect(service.providers.plan({ ...need, venue: 'NASDAQ' }).kind).toBe('missing');
  });

  it('同 id 重复注册要抛(而不是静默覆盖)', () => {
    const { service } = makeService([fakeProvider({ id: 'test:one' })]);
    expect(() => service.providers.register(fakeProvider({ id: 'test:one' }))).toThrow('已经注册过了');
  });

  it('注册变化可被订阅(装配期之外还要能观察到)', () => {
    const { service } = makeService([]);
    let notifications = 0;
    const unsubscribe = service.providers.subscribe(() => { notifications += 1; });
    const unregister = service.providers.register(fakeProvider({ id: 'test:new' }));
    expect(notifications).toBe(1);
    unregister();
    expect(notifications).toBe(2);
    unsubscribe();
    service.providers.register(fakeProvider({ id: 'test:other' }));
    expect(notifications).toBe(2);
  });

  it('select 给出**可调用的** provider,plan 给出声明', () => {
    const provider = fakeProvider({ id: 'test:one' });
    const { service } = makeService([provider]);
    const need = {
      instrumentId: instrumentId('inst-1'),
      venue: 'SSE',
      assetClass: 'equity' as const,
      resolution: '1d' as const,
      fields: ['close'] as const,
    };
    const chosen = service.providers.select(need);
    expect(chosen.kind).toBe('serve');
    if (chosen.kind === 'serve') expect(chosen.provider).toBe(provider);
    const absent = service.providers.select({ ...need, venue: 'NASDAQ' });
    expect(absent.kind).toBe('missing');
    if (absent.kind === 'missing') expect(absent.error.code).toBe('not-covered');
  });
});

describe('读取与缓存', () => {
  it('选到源并返回数据', async () => {
    const provider = fakeProvider();
    const { service } = makeService([provider]);
    const result0 = await service.series(request(), SCOPE);
    expect(result0.ok).toBe(true);
    if (result0.ok) expect(result0.value.stale).toBe(false);
    expect(provider.calls).toHaveLength(1);
    expect(service.cacheSize()).toBe(1);
  });

  it('第二次同样的请求命中缓存,并且**说出来**是缓存的', async () => {
    const provider = fakeProvider();
    const { service } = makeService([provider]);
    await service.series(request(), SCOPE);
    const second = await service.series(request(), SCOPE);
    expect(provider.calls).toHaveLength(1);
    if (second.ok) expect(second.value.stale).toBe(true);
  });

  it('缓存键必须含 asOf —— 否则一次回测会读到另一代数据', async () => {
    const provider = fakeProvider();
    const { service } = makeService([provider]);
    await service.series(request({ asOf: asOfAt(epochMs(1)) }), SCOPE);
    await service.series(request({ asOf: asOfAt(epochMs(2)) }), SCOPE);
    await service.series(request({ asOf: LATEST }), SCOPE);
    expect(provider.calls).toHaveLength(3);
    expect(service.cacheSize()).toBe(3);
  });

  it('缓存键必须含区间 —— 否则"最近 5 根"与"最近 250 根"互相覆盖', async () => {
    const provider = fakeProvider();
    const { service } = makeService([provider]);
    await service.series(request({ range: { last: 5 } }), SCOPE);
    await service.series(request({ range: { last: 250 } }), SCOPE);
    await service.series(request({ range: { from: epochMs(1), to: epochMs(2) } }), SCOPE);
    expect(provider.calls).toHaveLength(3);
    // 同一区间再来一次:命中。
    await service.series(request({ range: { last: 5 } }), SCOPE);
    expect(provider.calls).toHaveLength(3);
  });

  it('字段顺序不影响缓存身份', async () => {
    const provider = fakeProvider({ fields: ['close', 'open'] });
    const { service } = makeService([provider]);
    await service.series(request({ fields: ['close', 'open'] }), SCOPE);
    await service.series(request({ fields: ['open', 'close'] }), SCOPE);
    expect(provider.calls).toHaveLength(1);
  });

  it('没有源 ⇒ not-covered(返回值,不是异常)', async () => {
    const { service } = makeService([]);
    const result0 = await service.series(request(), SCOPE);
    expect(result0.ok).toBe(false);
    if (!result0.ok) {
      expect(result0.error.code).toBe('not-covered');
      expect(result0.error.retryable).toBe(false);
    }
  });

  it('超上限淘汰最早插入的那条', async () => {
    const provider = fakeProvider();
    const { service } = makeService([provider], 2);
    await service.series(request({ range: { last: 1 } }), SCOPE);
    await service.series(request({ range: { last: 2 } }), SCOPE);
    await service.series(request({ range: { last: 3 } }), SCOPE);
    expect(service.cacheSize()).toBe(2);
    // 最早那条已被淘汰:重来会再打一次上游。
    await service.series(request({ range: { last: 1 } }), SCOPE);
    expect(provider.calls).toHaveLength(4);
    service.clearCache();
    expect(service.cacheSize()).toBe(0);
  });
});

describe('失败与回声校验(三条不会报错的错误)', () => {
  it('provider 返回失败 ⇒ 原样返回,**不进缓存**(重试必须真的再打一次)', async () => {
    const provider = fakeProvider({
      answer: async () => dataFail('rate-limited', '被限速了', { providerId: 'test:one' }),
    });
    const { service } = makeService([provider]);
    const first = await service.series(request(), SCOPE);
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error.code).toBe('rate-limited');
    await service.series(request(), SCOPE);
    expect(provider.calls).toHaveLength(2);
    expect(service.cacheSize()).toBe(0);
  });

  it('provider 异步抛错 ⇒ 折成 upstream-error', async () => {
    const provider = fakeProvider({ answer: async () => { throw new Error('网络断了'); } });
    const { service } = makeService([provider]);
    const result0 = await service.series(request(), SCOPE);
    expect(result0.ok).toBe(false);
    if (!result0.ok) {
      expect(result0.error.code).toBe('upstream-error');
      expect(result0.error.retryable).toBe(true);
      expect(result0.error.message).toContain('网络断了');
    }
  });

  it('provider **同步**抛错也要折成 upstream-error,而且不留残余的在飞记录', async () => {
    let broken = true;
    const provider = fakeProvider({
      answer: async () => { throw new Error('还没修好'); },
    });
    const sync = {
      descriptor: provider.descriptor,
      calls: provider.calls,
      series: (req: SeriesRequest) => {
        provider.calls.push(req);
        if (broken) throw new Error('同步就炸了');
        return Promise.resolve(dataOk(result()));
      },
    } as MarketDataProvider & { readonly calls: SeriesRequest[] };
    const { service } = makeService([sync]);
    const first = await service.series(request(), SCOPE);
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error.message).toContain('同步就炸了');
    // 关键:如果清理跑在 `inFlight.set` 之前,这条在飞记录会永远留着,
    // 修好之后的请求会拿到那个陈旧的失败结果。
    broken = false;
    const second = await service.series(request(), SCOPE);
    expect(second.ok).toBe(true);
    expect(sync.calls).toHaveLength(2);
  });

  it('上游返回**别的标的** ⇒ 拦下并报错,且不缓存', async () => {
    // 这类错误不报错、只是数字属于另一只票 —— 必须在这里拦下。
    const provider = fakeProvider({
      answer: async () => dataOk(result({ instrumentId: instrumentId('inst-999') })),
    });
    const { service } = makeService([provider]);
    const first = await service.series(request(), SCOPE);
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.error.code).toBe('upstream-error');
      expect(first.error.message).toContain('返回的标的是 inst-999');
      expect(first.error.message).toContain('provider 实现有误');
    }
    expect(service.cacheSize()).toBe(0);
    await service.series(request(), SCOPE);
    expect(provider.calls).toHaveLength(2);
  });

  it('上游返回**别的频率** ⇒ 同样拦下', async () => {
    const provider = fakeProvider({ answer: async () => dataOk(result({ resolution: '1m' })) });
    const { service } = makeService([provider]);
    const outcome = await service.series(request(), SCOPE);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.message).toContain('返回的频率是 1m');
  });
});

describe('单飞', () => {
  it('并发同一请求只打一次上游,两边拿到同一份结果', async () => {
    let resolve: ((value: DataResult<SeriesResult>) => void) | undefined;
    const gate = new Promise<DataResult<SeriesResult>>((settle) => { resolve = settle; });
    const provider = fakeProvider({ answer: async () => gate });
    const { service } = makeService([provider]);
    const first = service.series(request(), SCOPE);
    const second = service.series(request(), SCOPE);
    resolve?.(dataOk(result()));
    const [a, b] = await Promise.all([first, second]);
    expect(provider.calls).toHaveLength(1);
    expect(a.ok && b.ok).toBe(true);
  });

  it('失败的并发请求不会互相污染缓存(两次都失败,都没进缓存)', async () => {
    const provider = fakeProvider({ answer: async () => dataFail('upstream-error', '不行') });
    const { service } = makeService([provider]);
    await Promise.all([service.series(request(), SCOPE), service.series(request(), SCOPE)]);
    expect(provider.calls).toHaveLength(1);
    expect(service.cacheSize()).toBe(0);
    await service.series(request(), SCOPE);
    expect(provider.calls).toHaveLength(2);
  });
});

describe('asOf 是必填的(类型面)', () => {
  it('不同 asOf 得到不同结果的身份', async () => {
    const seen: AsOf[] = [];
    const provider = fakeProvider({
      answer: async (req) => { seen.push(req.asOf); return dataOk(result({ asOf: req.asOf })); },
    });
    const { service } = makeService([provider]);
    const at = asOfAt(epochMs(1_700_000_000_000));
    await service.series(request({ asOf: at }), SCOPE);
    await service.series(request({ asOf: LATEST }), SCOPE);
    expect(seen).toEqual([at, LATEST]);
  });
});
