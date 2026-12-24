import { describe, expect, it } from 'vitest';
import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import { coinglassDatasets } from '../src/host/datasets.ts';
import { createRateGate, type RateGate } from '../src/host/gate.ts';

interface Call {
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
}

interface Reading {
  readonly dataset: DatasetProvider;
  readonly ctx: DatasetReadContext;
  readonly calls: Call[];
}

/** 造一次 dataset 读取；`environment` 缺省有测试 Key。 */
function readingOf(
  id: string,
  params: Record<string, unknown>,
  response: { status: number; body: unknown } | ((url: string) => { status: number; body: unknown }),
  options: {
    readonly environment?: Record<string, string | undefined>;
    readonly workspace?: string;
    readonly gate?: RateGate;
    readonly credentials?: () => { resolve(ref: string, workspaceRoot?: string): Promise<{ value?: string } | undefined> } | undefined;
  } = {},
): Reading {
  const calls: Call[] = [];
  const port = {
    async fetchJson(url: string, init?: { headers?: Readonly<Record<string, string>> }) {
      calls.push({ url, ...(init?.headers === undefined ? {} : { headers: init.headers }) });
      return typeof response === 'function' ? response(url) : response;
    },
  } as unknown as EgressPort;
  const datasets = coinglassDatasets({
    auth: {
      environment: () => options.environment ?? { COINGLASS_API_KEY: 'test-key' },
      ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
    },
    ...(options.gate === undefined ? {} : { gate: options.gate }),
  });
  const dataset = datasets.find((one) => one.id === id);
  if (dataset === undefined) throw new Error(`少了 dataset ${id}`);
  const ctx: DatasetReadContext = {
    params,
    port,
    signal: new AbortController().signal,
    ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
  };
  return { dataset, ctx, calls };
}

const LIQUIDATION_BODY = {
  code: '0',
  data: [
    { time: 1792458000000, aggregated_long_liquidation_usd: 12.5, aggregated_short_liquidation_usd: 1.5 },
    { time: 1792461600000, aggregated_long_liquidation_usd: '3', aggregated_short_liquidation_usd: '4' },
  ],
};

/** 调 `read` 并抓错误 `code`。 */
async function codeOfRead(dataset: DatasetProvider, ctx: DatasetReadContext): Promise<string | undefined> {
  try {
    await dataset.read(ctx);
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

describe('coinglassDatasets 的声明', () => {
  it('四个 dataset：id、周期下限、缓存、描述里带署名', () => {
    const datasets = coinglassDatasets({ auth: { environment: () => ({}) } });
    expect(datasets.map((one) => one.id)).toEqual([
      'coinglass:liquidation-history',
      'coinglass:open-interest',
      'coinglass:funding-rate',
      'coinglass:etf-flows',
    ]);
    for (const one of datasets) {
      expect(one.minIntervalMs).toBe(5 * 60 * 1000);
      expect(one.cacheTtlMs).toBe(5 * 60 * 1000);
      expect(one.description?.zh).toContain('Data Source: CoinGlass');
      expect(one.description?.en).toContain('Data Source: CoinGlass');
    }
  });
});

describe('coinglass:liquidation-history', () => {
  it('成功：带 CG-API-KEY 头、URL 无 key、回显参数、数值折成 number', async () => {
    const { dataset, ctx, calls } = readingOf('coinglass:liquidation-history', { coin: 'btc' }, {
      status: 200,
      body: LIQUIDATION_BODY,
    });
    await expect(dataset.read(ctx)).resolves.toEqual({
      coin: 'BTC',
      interval: '1d',
      exchanges: ['Binance', 'OKX', 'Bybit'],
      points: [
        { time: 1792458000000, longUsd: 12.5, shortUsd: 1.5 },
        { time: 1792461600000, longUsd: 3, shortUsd: 4 },
      ],
    });
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/futures/liquidation/aggregated-history');
    expect(url.searchParams.get('exchange_list')).toBe('Binance,OKX,Bybit');
    expect(url.searchParams.get('symbol')).toBe('BTC');
    expect(url.toString()).not.toContain('CG-API-KEY');
    expect(calls[0]!.headers?.['CG-API-KEY']).toBe('test-key');
    expect(calls[0]!.headers?.['accept']).toBe('application/json');
  });

  it('data: [] 是合法空：points 为 []，不是错误', async () => {
    const { dataset, ctx } = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '0', data: [] },
    });
    await expect(dataset.read(ctx)).resolves.toMatchObject({ points: [] });
  });

  it('limit 在本地也截：只留最后 limit 条', async () => {
    const rows = [1, 2, 3].map((i) => ({
      time: i * 3_600_000,
      aggregated_long_liquidation_usd: i,
      aggregated_short_liquidation_usd: i,
    }));
    const { dataset, ctx } = readingOf('coinglass:liquidation-history', { coin: 'BTC', limit: 2 }, {
      status: 200,
      body: { code: '0', data: rows },
    });
    const payload = await dataset.read(ctx) as { points: Array<{ time: number }> };
    expect(payload.points.map((one) => one.time)).toEqual([2 * 3_600_000, 3 * 3_600_000]);
  });

  it('没配 Key → unconfigured，且不调用上游', async () => {
    const { dataset, ctx, calls } = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '0', data: [] },
    }, { environment: {} });
    expect(await codeOfRead(dataset, ctx)).toBe('unconfigured');
    expect(calls).toHaveLength(0);
  });

  it('响应形状变了（非空 data 但一行都认不出）→ upstream-error', async () => {
    const { dataset, ctx } = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '0', data: [{ nope: true }] },
    });
    expect(await codeOfRead(dataset, ctx)).toBe('upstream-error');
  });
});

describe('coinglass:open-interest', () => {
  it('回显 unit，OHLC 转 number', async () => {
    const { dataset, ctx } = readingOf('coinglass:open-interest', { coin: 'BTC', unit: 'coin', limit: 1 }, {
      status: 200,
      body: {
        code: '0',
        data: [
          { time: 1, open: '1', high: '2', low: '0.5', close: '1.5' },
          { time: 2, open: 2, high: 3, low: 1, close: 2.5 },
        ],
      },
    });
    await expect(dataset.read(ctx)).resolves.toEqual({
      coin: 'BTC',
      interval: '1d',
      unit: 'coin',
      points: [{ time: 2, open: 2, high: 3, low: 1, close: 2.5 }],
    });
  });
});

describe('coinglass:funding-rate', () => {
  it('回显 exchange / symbol，百分数原样保留', async () => {
    const { dataset, ctx, calls } = readingOf('coinglass:funding-rate', {
      exchange: 'Binance',
      symbol: 'BTCUSDT',
      interval: '4h',
      limit: 2,
    }, {
      status: 200,
      body: {
        code: '0',
        data: [
          { time: 1, open: '0.008789', high: '0.009085', low: '0.008441', close: '0.009059' },
          { time: 2, open: '-0.01', high: '0.02', low: '-0.03', close: '-0.005' },
        ],
      },
    });
    await expect(dataset.read(ctx)).resolves.toEqual({
      exchange: 'Binance',
      symbol: 'BTCUSDT',
      interval: '4h',
      points: [
        { time: 1, open: 0.008789, high: 0.009085, low: 0.008441, close: 0.009059 },
        { time: 2, open: -0.01, high: 0.02, low: -0.03, close: -0.005 },
      ],
    });
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/futures/funding-rate/history');
    expect(url.searchParams.get('exchange')).toBe('Binance');
    expect(url.searchParams.get('symbol')).toBe('BTCUSDT');
    expect(url.searchParams.get('interval')).toBe('4h');
  });
});

describe('coinglass:etf-flows', () => {
  it('按 asset 拼路径、本地只留最近 days 天', async () => {
    const rows = [1, 2, 3].map((day) => ({
      timestamp: day * 86_400_000,
      flow_usd: day * 100,
      price_usd: 1000,
      etf_flows: [{ etf_ticker: 'IBIT', flow_usd: day * 10 }],
    }));
    const { dataset, ctx, calls } = readingOf('coinglass:etf-flows', { asset: 'ethereum', days: 2 }, {
      status: 200,
      body: { code: '0', data: rows },
    });
    const payload = await dataset.read(ctx) as { asset: string; days: number; points: Array<{ time: number }> };
    expect(payload.asset).toBe('ethereum');
    expect(payload.days).toBe(2);
    expect(payload.points.map((one) => one.time)).toEqual([2 * 86_400_000, 3 * 86_400_000]);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/etf/ethereum/flow-history');
    expect(url.search).toBe('');
  });
});

describe('业务码与 HTTP 状态', () => {
  it('HTTP 200 但 code 401 → unconfigured；403 → not-covered', async () => {
    const unauthorized = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '401', msg: 'API key missing.' },
    });
    expect(await codeOfRead(unauthorized.dataset, unauthorized.ctx)).toBe('unconfigured');

    const forbidden = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '403', msg: 'need upgrade plan' },
    });
    expect(await codeOfRead(forbidden.dataset, forbidden.ctx)).toBe('not-covered');
  });

  it('code 400：Invalid API key → unconfigured，其它参数错 → bad-args', async () => {
    const invalidKey = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '400', msg: 'Invalid API key provided' },
    });
    expect(await codeOfRead(invalidKey.dataset, invalidKey.ctx)).toBe('unconfigured');

    const badParam = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '400', msg: 'bad interval' },
    });
    expect(await codeOfRead(badParam.dataset, badParam.ctx)).toBe('bad-args');
  });

  it('HTTP 429 → rate-limited', async () => {
    const { dataset, ctx } = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, { status: 429, body: {} });
    expect(await codeOfRead(dataset, ctx)).toBe('rate-limited');
  });

  it('HTTP 500 / 没有 code → upstream-error', async () => {
    const http500 = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, { status: 500, body: {} });
    expect(await codeOfRead(http500.dataset, http500.ctx)).toBe('upstream-error');

    const noCode = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, { status: 200, body: { data: [] } });
    expect(await codeOfRead(noCode.dataset, noCode.ctx)).toBe('upstream-error');
  });

  it('code 429 之后冷却：同一闸上的下一次读不再打上游', async () => {
    const calls: Call[] = [];
    const port = {
      async fetchJson(url: string, init?: { headers?: Readonly<Record<string, string>> }) {
        calls.push({ url, ...(init?.headers === undefined ? {} : { headers: init.headers }) });
        return { status: 200, body: { code: '429', msg: 'too many requests' } };
      },
    } as unknown as EgressPort;
    const gate = createRateGate({ limit: 30, windowMs: 60_000, waitMs: 100, now: () => 0, sleep: async () => {} });
    const [liquidation] = coinglassDatasets({ auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) }, gate });
    const ctx: DatasetReadContext = {
      params: { coin: 'BTC' },
      port,
      signal: new AbortController().signal,
    };
    expect(await codeOfRead(liquidation!, ctx)).toBe('rate-limited');
    expect(await codeOfRead(liquidation!, ctx)).toBe('rate-limited');
    expect(calls).toHaveLength(1);
  });
});

describe('凭据', () => {
  it('凭据缝拿到的 workspace 会传给 resolve；缝里的值优先于环境变量', async () => {
    const seen: Array<{ ref: string; root?: string }> = [];
    const { dataset, ctx, calls } = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '0', data: [] },
    }, {
      environment: { COINGLASS_API_KEY: 'env-key' },
      workspace: '/w',
      credentials: () => ({
        resolve: async (ref, root) => {
          seen.push({ ref, ...(root === undefined ? {} : { root }) });
          return { value: 'seam-key' };
        },
      }),
    });
    await dataset.read(ctx);
    expect(seen).toEqual([{ ref: 'COINGLASS_API_KEY', root: '/w' }]);
    expect(calls[0]!.headers?.['CG-API-KEY']).toBe('seam-key');
  });

  it('凭据缝没有值时退回环境变量', async () => {
    const { dataset, ctx, calls } = readingOf('coinglass:liquidation-history', { coin: 'BTC' }, {
      status: 200,
      body: { code: '0', data: [] },
    }, {
      environment: { COINGLASS_API_KEY: 'env-key' },
      credentials: () => ({ resolve: async () => undefined }),
    });
    await dataset.read(ctx);
    expect(calls[0]!.headers?.['CG-API-KEY']).toBe('env-key');
  });
});

describe('共享令牌闸', () => {
  it('四个 dataset 共用一个默认闸：30 次之后第 31 次 rate-limited', async () => {
    const calls: Call[] = [];
    const port = {
      async fetchJson(url: string) {
        calls.push({ url });
        return { status: 200, body: { code: '0', data: [] } };
      },
    } as unknown as EgressPort;
    const datasets = coinglassDatasets({ auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) } });
    const byId = (id: string): DatasetProvider => {
      const found = datasets.find((one) => one.id === id);
      if (found === undefined) throw new Error(`少了 dataset ${id}`);
      return found;
    };
    const ctxOf = (params: Record<string, unknown>): DatasetReadContext => ({
      params,
      port,
      signal: new AbortController().signal,
    });
    const reads: Array<{ readonly id: string; readonly params: Record<string, unknown> }> = [
      { id: 'coinglass:liquidation-history', params: { coin: 'BTC' } },
      { id: 'coinglass:open-interest', params: { coin: 'BTC' } },
      { id: 'coinglass:funding-rate', params: { exchange: 'Binance', symbol: 'BTCUSDT' } },
      { id: 'coinglass:etf-flows', params: {} },
    ];
    for (let i = 0; i < 30; i += 1) {
      const read = reads[i % reads.length]!;
      await byId(read.id).read(ctxOf(read.params));
    }
    expect(calls).toHaveLength(30);
    expect(await codeOfRead(byId('coinglass:etf-flows'), ctxOf({}))).toBe('rate-limited');
    expect(calls).toHaveLength(30);
  });
});
