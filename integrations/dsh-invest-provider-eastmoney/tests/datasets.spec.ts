/**
 * 东财 dataset 面：榜单的 URL、映射、单位与失败语义。
 *
 * 这一层不碰网络：`EgressPort.fetchJson` 是替身，上游 JSON 是 fixture。
 * 最贵的错误是**单位**（涨停池的价格是「元×1000」，涨跌幅已经是百分数）与
 * **把空列表当故障 / 把故障当空列表**。
 * @module tests/datasets
 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import { eastmoneyDatasets } from '../src/host/datasets.ts';

/** 一个 clist 响应。 */
function clist(rows: unknown[], total = rows.length): unknown {
  return { rc: 0, data: { total, diff: rows } };
}

/** 一个涨停池响应。 */
function zt(pool: unknown[]): unknown {
  return { rc: 0, data: { pool } };
}

/** 记下 URL 的出站面；`handler` 决定每次返回什么。 */
function stub(handler: (url: string) => { status?: number; body: unknown } = (url) => (
  url.includes('getTopicZTPool') ? { body: zt([]) } : { body: clist([]) }
)): { port: EgressPort; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    port: {
      async fetchJson(url: string) {
        calls.push(url);
        const { status = 200, body } = handler(url);
        return { status, body };
      },
    },
  };
}

/** 读一个 dataset。 */
function read(provider: DatasetProvider, params: Record<string, unknown>, port: EgressPort) {
  const ctx: DatasetReadContext = {
    params,
    port,
    signal: new AbortController().signal,
  };
  return provider.read(ctx);
}

/** 按 id 取 provider（四个一起造）。 */
function providerOf(id: string, options: Parameters<typeof eastmoneyDatasets>[0] = {}): DatasetProvider {
  const found = eastmoneyDatasets(options).find((one) => one.id === id);
  if (found === undefined) throw new Error(`没有 ${id}`);
  return found;
}

describe('dataset 声明', () => {
  it('四个 id 都是 <plugin>:<local>，且标题双语', () => {
    const all = eastmoneyDatasets();
    expect(all.map((one) => one.id)).toEqual([
      'eastmoney:hot-stocks',
      'eastmoney:hot-sectors',
      'eastmoney:limit-up',
      'eastmoney:capital-flow',
    ]);
    for (const one of all) {
      expect(one.id).toMatch(/^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/);
      expect(one.title.zh.length).toBeGreaterThan(0);
      expect(one.title.en.length).toBeGreaterThan(0);
      // 榜单没有控制面语义，不能被当成布局类 dataset（那会把 5s 地板关掉）。
      expect(one.control).toBeUndefined();
    }
  });
});

describe('eastmoney:hot-stocks', () => {
  it('按涨幅取前 N，并映射代码/名称/价/涨跌幅/换手/成交额', async () => {
    const { port, calls } = stub(() => ({
      body: clist([
        { f12: '600519', f14: '贵州茅台', f2: 1500.5, f3: 2.31, f6: 1234567890, f8: 0.42 },
        { f12: '000001', f14: '平安银行', f2: 11.2, f3: 1.05, f6: 9.9e8, f8: 1.1 },
      ]),
    }));
    const payload = await read(providerOf('eastmoney:hot-stocks'), { limit: 2 }, port) as {
      items: Array<Record<string, unknown>>;
    };
    expect(payload.items).toHaveLength(2);
    expect(payload.items[0]).toEqual({
      ticker: '600519',
      name: '贵州茅台',
      price: 1500.5,
      changePct: 2.31,
      turnoverRate: 0.42,
      amount: 1234567890,
    });
    const url = decodeURIComponent(calls[0]!);
    expect(url).toContain('/api/qt/clist/get');
    expect(url).toContain('pz=2');
    expect(url).toContain('fid=f3');
    expect(url).toContain('fs=m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048');
    expect(url).toContain('fields=f2,f3,f6,f8,f12,f14');
  });

  it('缺代码或名称的行丢掉，其余保持上游顺序', async () => {
    const { port } = stub(() => ({
      body: clist([
        { f12: '600519', f14: '贵州茅台', f2: 1, f3: 1 },
        { f12: '--', f14: '坏行', f2: 1, f3: 1 },
        { f12: '000001', f14: '', f2: 1, f3: 1 },
        { f12: '300750', f14: '宁德时代', f2: 2, f3: 2 },
      ]),
    }));
    const payload = await read(providerOf('eastmoney:hot-stocks'), {}, port) as {
      items: Array<{ ticker: string }>;
    };
    expect(payload.items.map((one) => one.ticker)).toEqual(['600519', '300750']);
  });

  it('limit 越界直接 bad-args，不发请求', async () => {
    const { port, calls } = stub();
    await expect(read(providerOf('eastmoney:hot-stocks'), { limit: 0 }, port)).rejects.toMatchObject({ code: 'bad-args' });
    await expect(read(providerOf('eastmoney:hot-stocks'), { limit: 101 }, port)).rejects.toMatchObject({ code: 'bad-args' });
    await expect(read(providerOf('eastmoney:hot-stocks'), { limit: 1.5 }, port)).rejects.toMatchObject({ code: 'bad-args' });
    expect(calls).toHaveLength(0);
  });
});

describe('eastmoney:hot-sectors', () => {
  it('映射板块涨跌、涨跌家数、领涨股', async () => {
    const { port, calls } = stub(() => ({
      body: clist([{ f12: 'BK0475', f14: '银行', f3: 1.2, f104: 30, f105: 2, f128: '招商银行', f136: 3.4, f6: 5e9 }]),
    }));
    const payload = await read(providerOf('eastmoney:hot-sectors'), { limit: 12 }, port) as {
      items: Array<Record<string, unknown>>;
    };
    expect(payload.items[0]).toEqual({
      code: 'BK0475',
      name: '银行',
      changePct: 1.2,
      upCount: 30,
      downCount: 2,
      leader: '招商银行',
      leaderChangePct: 3.4,
      amount: 5e9,
    });
    expect(decodeURIComponent(calls[0]!)).toContain('fs=m:90+t:2');
  });
});

describe('eastmoney:limit-up', () => {
  const row = {
    c: '600519', n: '贵州茅台', p: 1500500, zdp: 10.01, lbc: 2, zbc: 1,
    fbt: 92500, lbt: 145959, fund: 123456789, hybk: '酿酒行业', amount: 9.9e8, ltsz: 1.8e12, hs: 0.31,
    zttj: { days: 5, ct: 3 },
  };

  it('价格是元×1000（要除），涨跌幅已是百分数（不除），封板时间补零', async () => {
    const { port, calls } = stub(() => ({ body: zt([row]) }));
    const payload = await read(providerOf('eastmoney:limit-up'), { limit: 20, date: '2026-11-17' }, port) as {
      date: string;
      items: Array<Record<string, unknown>>;
    };
    expect(payload.date).toBe('2026-11-17');
    expect(payload.items[0]).toMatchObject({
      ticker: '600519',
      name: '贵州茅台',
      price: 1500.5,
      changePct: 10.01,
      limitDays: 2,
      stat: '5天3板',
      firstSeal: '09:25:00',
      lastSeal: '14:59:59',
      sealFund: 123456789,
      breakTimes: 1,
      industry: '酿酒行业',
    });
    const url = decodeURIComponent(calls[0]!);
    expect(url).toContain('getTopicZTPool');
    expect(url).toContain('date=20261117');
    expect(url).toContain('pagesize=20');
  });

  it('date 缺省是北京时间今天（UTC+8）', async () => {
    // 2026-11-17T16:30:00Z = 北京时间 11-18 00:30。
    const now = Date.parse('2026-11-17T16:30:00Z');
    const { port, calls } = stub(() => ({ body: zt([]) }));
    const payload = await read(providerOf('eastmoney:limit-up', { now: () => now }), {}, port) as { date: string };
    expect(payload.date).toBe('2026-11-18');
    expect(calls[0]).toContain('date=20261118');
  });

  it('date 写法不对 → bad-args', async () => {
    const { port, calls } = stub();
    await expect(read(providerOf('eastmoney:limit-up'), { date: '2026/11/17' }, port))
      .rejects.toMatchObject({ code: 'bad-args' });
    expect(calls).toHaveLength(0);
  });

  it('空池是空列表（交易日但没有涨停），不是错误', async () => {
    const { port } = stub(() => ({ body: zt([]) }));
    const payload = await read(providerOf('eastmoney:limit-up'), {}, port) as { items: unknown[] };
    expect(payload.items).toEqual([]);
  });

  it('data:null（非交易日）→ not-covered，不是空表', async () => {
    const { port } = stub(() => ({ body: { rc: 0, data: null } }));
    await expect(read(providerOf('eastmoney:limit-up'), {}, port)).rejects.toMatchObject({ code: 'not-covered' });
  });
});

describe('eastmoney:capital-flow', () => {
  it('主力净额与净占比来自 f62/f184，按净额排序', async () => {
    const { port, calls } = stub(() => ({
      body: clist([{ f12: '601318', f14: '中国平安', f2: 48.2, f3: -0.5, f62: -1.2e8, f184: -3.1 }]),
    }));
    const payload = await read(providerOf('eastmoney:capital-flow'), { limit: 5 }, port) as {
      items: Array<Record<string, unknown>>;
    };
    expect(payload.items[0]).toEqual({
      ticker: '601318',
      name: '中国平安',
      price: 48.2,
      changePct: -0.5,
      mainNet: -1.2e8,
      mainPct: -3.1,
    });
    const url = decodeURIComponent(calls[0]!);
    expect(url).toContain('fid=f62');
    expect(url).toContain('fields=f2,f3,f12,f14,f62,f184');
  });
});

describe('失败语义与限流', () => {
  it('diff 不是数组 → upstream-error（不返回空表）', async () => {
    const { port } = stub(() => ({ body: { rc: 0, data: { total: 0, diff: 42 } } }));
    await expect(read(providerOf('eastmoney:hot-stocks'), {}, port)).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('HTTP 429 → upstream-error，且换主机重试', async () => {
    let first = true;
    const { port, calls } = stub(() => {
      if (first) {
        first = false;
        return { status: 429, body: null };
      }
      return { body: clist([{ f12: '600519', f14: '贵州茅台', f2: 1, f3: 1 }]) };
    });
    const payload = await read(providerOf('eastmoney:hot-stocks'), {}, port) as { items: unknown[] };
    expect(payload.items).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(new URL(calls[0]!).host).not.toBe(new URL(calls[1]!).host);
  });

  it('四个 dataset 共用一条串行闸：第二次读至少等一个间隔', async () => {
    let clock = 0;
    const waits: number[] = [];
    const options = {
      now: () => clock,
      sleep: async (ms: number) => { waits.push(ms); clock += ms; },
      minIntervalMs: 1000,
    };
    const { port } = stub(() => ({ body: clist([]) }));
    const [hot, flow] = eastmoneyDatasets(options) as [DatasetProvider, DatasetProvider];
    await Promise.all([read(hot, {}, port), read(flow, {}, port)]);
    expect(waits).toEqual([1000]);
  });
});
