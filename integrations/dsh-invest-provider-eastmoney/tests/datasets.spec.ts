/**
 * 东财三个发现页 dataset 的载荷契约。
 *
 * 这一层不碰网络：`EgressPort.fetchJson` 是替身，上游 JSON 是 fixture。最贵的错误是
 * **把「上游没有」当成故障**（空表要能画「今天没有」）、**把 429 当成普通失败**
 * （会污染卡片错误态且丢掉限速语义），以及**卡片需要的字段没进载荷**（Task 20 的
 * 卡片只能渲染半边）。接线（`apply`）的用例在 `tests/index.spec.ts`。
 *
 * @module tests/datasets
 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import {
  eastmoneyCardRegistrations,
  eastmoneyDatasetProviders,
} from '../src/host/datasets.ts';
import {
  HOT_SECTORS_DATASET,
  HOT_STOCKS_DATASET,
  LIMIT_UP_DATASET,
} from '../src/shared/datasets.ts';

/** `push2 clist` 的涨幅榜响应（字段名是上游的压缩名）。 */
const HOT_STOCKS_FIXTURE = {
  rc: 0,
  rt: 6,
  svr: 181669953,
  data: {
    total: 2,
    diff: [
      { f2: 1500, f3: 1.2, f6: 1e9, f12: '600519', f14: '贵州茅台' },
      { f2: 12.34, f3: -0.5, f6: 2.5e8, f12: '000001', f14: '平安银行' },
    ],
  },
} as const;

/** `push2 clist` 的行业板块响应；第二行刻意没有领涨股与主力净流入。 */
const HOT_SECTORS_FIXTURE = {
  rc: 0,
  data: {
    total: 2,
    diff: [
      { f3: 2.4, f12: 'BK0475', f14: '银行', f62: 1.2e9, f128: '招商银行' },
      { f3: -0.8, f12: 'BK0473', f14: '证券' },
    ],
  },
} as const;

/** `push2ex getTopicZTPool` 的涨停池响应；`p` 是「元×1000」，`fbt` 是「时分的整数」。 */
const LIMIT_UP_FIXTURE = {
  rc: 0,
  data: {
    tc: 42,
    qdate: 20261117,
    pool: [
      { c: '600519', n: '贵州茅台', p: 1500000, zdp: 10, lbc: 3, zttj: { days: 5, ct: 3 }, fbt: 92500, lbt: 145959, hybk: '酿酒行业' },
      { c: '000001', n: '平安银行', p: 12340, zdp: 10.02 },
    ],
  },
} as const;

/** 一个记下 URL 的出站替身。 */
function fakePort(
  handler: (url: string) => { status?: number; body?: unknown; error?: Error } = () => ({}),
): { port: EgressPort; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    port: {
      async fetchJson(url: string) {
        urls.push(url);
        const { status = 200, body, error } = handler(url);
        if (error !== undefined) throw error;
        return { status, body };
      },
    },
  };
}

/** 读一个 provider。 */
function read(
  provider: DatasetProvider,
  params: Record<string, unknown>,
  port: EgressPort,
): Promise<unknown> {
  const ctx: DatasetReadContext = { params, port, signal: new AbortController().signal };
  return provider.read(ctx);
}

/** 按 id 取 provider。 */
function providerOf(id: string, options?: { now?: () => number }): DatasetProvider {
  const found = eastmoneyDatasetProviders(options).find((one) => one.id === id);
  if (found === undefined) throw new Error(`没有 dataset ${id}`);
  return found;
}

describe('dataset 声明', () => {
  it('恰好三个 read-only provider：5s / 5s，没有 subscribe 与 control', () => {
    const all = eastmoneyDatasetProviders();
    expect(all.map((one) => one.id)).toEqual([HOT_STOCKS_DATASET, HOT_SECTORS_DATASET, LIMIT_UP_DATASET]);
    for (const provider of all) {
      expect(provider.minIntervalMs).toBe(5000);
      expect(provider.cacheTtlMs).toBe(5000);
      expect(provider.subscribe).toBeUndefined();
      expect(provider.control).toBeUndefined();
      expect(provider.title.zh.length).toBeGreaterThan(0);
      expect(provider.title.en.length).toBeGreaterThan(0);
    }
  });
});

describe('eastmoney:hot-stocks', () => {
  it('把涨幅榜 fixture 解析成稳定载荷', async () => {
    const { port, urls } = fakePort(() => ({ body: HOT_STOCKS_FIXTURE }));
    const payload = await read(providerOf(HOT_STOCKS_DATASET), { limit: 2 }, port);
    expect(payload).toEqual({
      rows: [
        { ticker: '600519', name: '贵州茅台', price: 1500, changePct: 1.2, turnover: 1e9 },
        { ticker: '000001', name: '平安银行', price: 12.34, changePct: -0.5, turnover: 2.5e8 },
      ],
    });
    const url = new URL(urls[0]!);
    expect(url.pathname).toBe('/api/qt/clist/get');
    expect(url.searchParams.get('pz')).toBe('2');
    expect(url.searchParams.get('fid')).toBe('f3');
    expect(url.searchParams.get('fields')).toContain('f2');
    expect(url.searchParams.get('fields')).toContain('f14');
  });

  it('缺代码/名称/价格/涨跌幅/成交额的行丢掉，其余保持上游顺序', async () => {
    const body = {
      rc: 0,
      data: {
        diff: [
          { f2: 1, f3: 1, f6: 1, f12: '600519', f14: '贵州茅台' },
          { f2: 1, f3: 1, f6: 1, f12: '--', f14: '坏代码' },
          { f2: 1, f3: 1, f6: 1, f12: '000001', f14: '' },
          { f2: null, f3: 1, f6: 1, f12: '300750', f14: '没有价格' },
          { f2: 2, f3: 2, f6: 2, f12: '002594', f14: '比亚迪' },
        ],
      },
    };
    const { port } = fakePort(() => ({ body }));
    const payload = await read(providerOf(HOT_STOCKS_DATASET), {}, port) as { rows: Array<{ ticker: string }> };
    expect(payload.rows.map((one) => one.ticker)).toEqual(['600519', '002594']);
  });

  it('limit 被夹到 1–100，缺省 20', async () => {
    const { port, urls } = fakePort(() => ({ body: { rc: 0, data: { diff: [] } } }));
    await read(providerOf(HOT_STOCKS_DATASET), { limit: 0 }, port);
    await read(providerOf(HOT_STOCKS_DATASET), { limit: 500 }, port);
    await read(providerOf(HOT_STOCKS_DATASET), { limit: 'x' }, port);
    const sizes = urls.map((one) => new URL(one).searchParams.get('pz'));
    expect(sizes).toEqual(['1', '100', '20']);
  });
});

describe('eastmoney:hot-sectors', () => {
  it('把行业板块 fixture 解析成稳定载荷（leader / inflow 可缺）', async () => {
    const { port, urls } = fakePort(() => ({ body: HOT_SECTORS_FIXTURE }));
    const payload = await read(providerOf(HOT_SECTORS_DATASET), { limit: 2 }, port);
    expect(payload).toEqual({
      rows: [
        { code: 'BK0475', name: '银行', changePct: 2.4, inflow: 1.2e9, leader: '招商银行' },
        { code: 'BK0473', name: '证券', changePct: -0.8 },
      ],
    });
    expect(urls[0]).toContain('fs=m:90+t:2');
    expect(urls[0]).toContain('f62');
    expect(new URL(urls[0]!).searchParams.get('pz')).toBe('2');
  });
});

describe('eastmoney:limit-up', () => {
  it('把涨停池 fixture 解析成稳定载荷：价格除 1000、时间补零、原因/行业、streak 可缺', async () => {
    const { port, urls } = fakePort(() => ({ body: LIMIT_UP_FIXTURE }));
    const payload = await read(providerOf(LIMIT_UP_DATASET), { limit: 2, date: '2026-11-17' }, port);
    expect(payload).toEqual({
      count: 42,
      rows: [
        {
          ticker: '600519',
          name: '贵州茅台',
          price: 1500,
          changePct: 10,
          streak: 3,
          time: '09:25:00',
          reason: '酿酒行业',
          industry: '酿酒行业',
        },
        { ticker: '000001', name: '平安银行', price: 12.34, changePct: 10.02 },
      ],
    });
    const url = new URL(urls[0]!);
    expect(url.pathname).toBe('/getTopicZTPool');
    expect(url.searchParams.get('pagesize')).toBe('2');
    expect(url.searchParams.get('date')).toBe('20261117');
  });

  it('只有 zttj 时 streak 退到它的 ct', async () => {
    const body = {
      rc: 0,
      data: { tc: 1, pool: [{ c: '600519', n: '贵州茅台', p: 1500000, zdp: 10, zttj: { days: 5, ct: 2 } }] },
    };
    const { port } = fakePort(() => ({ body }));
    const payload = await read(providerOf(LIMIT_UP_DATASET), {}, port) as { rows: Array<{ streak?: number }> };
    expect(payload.rows[0]?.streak).toBe(2);
  });

  it('只有最后封板时间时 time 退到 lbt', async () => {
    const body = {
      rc: 0,
      data: { tc: 1, pool: [{ c: '600519', n: '贵州茅台', p: 1500000, zdp: 10, lbt: 145959 }] },
    };
    const { port } = fakePort(() => ({ body }));
    const payload = await read(providerOf(LIMIT_UP_DATASET), {}, port) as { rows: Array<{ time?: string }> };
    expect(payload.rows[0]?.time).toBe('14:59:59');
  });

  it('date 缺省是北京时间今天', async () => {
    // 2026-11-17T16:30:00Z = 北京时间 11-18 00:30。
    const now = Date.parse('2026-11-17T16:30:00Z');
    const { port, urls } = fakePort(() => ({ body: { rc: 0, data: { tc: 0, pool: [] } } }));
    await read(providerOf(LIMIT_UP_DATASET, { now: () => now }), {}, port);
    expect(new URL(urls[0]!).searchParams.get('date')).toBe('20261118');
  });

  it('date 写法不对是 bad-args，不发请求', async () => {
    const { port, urls } = fakePort();
    await expect(read(providerOf(LIMIT_UP_DATASET), { date: '2026/11/17' }, port))
      .rejects.toMatchObject({ code: 'bad-args' });
    expect(urls).toHaveLength(0);
  });

  it('没有池数据时是空载荷，不是错误', async () => {
    for (const body of [
      { rc: 0, data: { tc: 0, pool: [] } },
      { rc: 0, data: null },
    ]) {
      const { port } = fakePort(() => ({ body }));
      await expect(read(providerOf(LIMIT_UP_DATASET), {}, port)).resolves.toEqual({ count: 0, rows: [] });
    }
  });
});

describe('失败语义', () => {
  it('HTTP 429 折成 rate-limited（且 classifyError 认得），不换主机重试', async () => {
    const { port, urls } = fakePort(() => ({ status: 429, body: null }));
    const provider = providerOf(HOT_STOCKS_DATASET);
    let caught: unknown;
    try {
      await read(provider, {}, port);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ name: 'FeedError', code: 'rate-limited' });
    expect(provider.classifyError?.(caught)).toBe('rate-limited');
    expect(urls).toHaveLength(1);
  });

  it('clist 空 diff 是空载荷', async () => {
    const { port } = fakePort(() => ({ body: { rc: 0, data: { total: 0, diff: [] } } }));
    await expect(read(providerOf(HOT_STOCKS_DATASET), {}, port)).resolves.toEqual({ rows: [] });
    await expect(read(providerOf(HOT_SECTORS_DATASET), {}, port)).resolves.toEqual({ rows: [] });
  });

  it('结构不对是 upstream-error，不返回空表、也不换主机重试', async () => {
    const { port, urls } = fakePort(() => ({ body: { rc: 0, data: { diff: 42 } } }));
    await expect(read(providerOf(HOT_STOCKS_DATASET), {}, port)).rejects.toMatchObject({ code: 'upstream-error' });
    expect(urls).toHaveLength(1);
  });

  it('自报还有行却没有行集合 → upstream-error（不永远停在 empty）', async () => {
    const stocks = fakePort(() => ({ body: { rc: 0, data: { total: 5 } } }));
    await expect(read(providerOf(HOT_STOCKS_DATASET), {}, stocks.port))
      .rejects.toMatchObject({ code: 'upstream-error' });

    const limitUp = fakePort(() => ({ body: { rc: 0, data: { tc: 5 } } }));
    await expect(read(providerOf(LIMIT_UP_DATASET), {}, limitUp.port))
      .rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('网络失败换镜像主机；5xx 也换，429 不换', async () => {
    // 第一台网络失败，第二台成功。
    let calls = 0;
    const network = fakePort(() => {
      calls += 1;
      return calls === 1
        ? { error: new Error('ECONNRESET') }
        : { body: HOT_STOCKS_FIXTURE };
    });
    await expect(read(providerOf(HOT_STOCKS_DATASET), {}, network.port)).resolves.toMatchObject({ rows: expect.any(Array) });
    expect(network.urls).toHaveLength(2);
    expect(new URL(network.urls[0]!).host).not.toBe(new URL(network.urls[1]!).host);

    // 第一台 503，第二台成功。
    let statuses = 0;
    const serverError = fakePort(() => {
      statuses += 1;
      return statuses === 1 ? { status: 503, body: null } : { body: HOT_STOCKS_FIXTURE };
    });
    await expect(read(providerOf(HOT_STOCKS_DATASET), {}, serverError.port)).resolves.toMatchObject({ rows: expect.any(Array) });
    expect(serverError.urls).toHaveLength(2);
  });
});

describe('宿主卡片元数据', () => {
  it('三张卡的 id / 跨度 / dataset / target 与首页 seed 对齐', () => {
    const cards = eastmoneyCardRegistrations();
    expect(cards.map((one) => one.id)).toEqual([HOT_STOCKS_DATASET, HOT_SECTORS_DATASET, LIMIT_UP_DATASET]);
    expect(cards.map((one) => one.defaultSpan)).toEqual([2, 1, 1]);
    expect(cards.map((one) => one.dataset?.id)).toEqual([HOT_STOCKS_DATASET, HOT_SECTORS_DATASET, LIMIT_UP_DATASET]);
    for (const card of cards) {
      expect(card.name.zh.length).toBeGreaterThan(0);
      expect(card.name.en.length).toBeGreaterThan(0);
      expect(card.description.zh.length).toBeGreaterThan(0);
      expect(card.description.en.length).toBeGreaterThan(0);
      expect(card.target).toEqual({ kind: 'detail' });
    }
    // 榜单按 f3 排序，不是「人气」；说明必须与取数口径一致。
    expect(cards[0]?.description.zh).toContain('涨跌幅');
    expect(cards[0]?.description.zh).not.toContain('人气');
  });
});
