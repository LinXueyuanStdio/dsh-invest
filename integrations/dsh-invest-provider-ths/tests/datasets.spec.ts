/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import type { EgressPort } from 'dsh-invest';
import {
  DatasetError,
  hotListUrl,
  parseHotList,
  parseNorthbound,
  paramsOf,
  thsDatasets,
} from '../src/host/datasets.ts';
import { NORTHBOUND_URL } from '../src/shared/datasets.ts';

/** 真实响应的一角（2026-11-18 抓取，截到 3 行）。 */
const SAMPLE = {
  status_code: 0,
  data: {
    stock_list: [
      {
        market: 33,
        code: '002242',
        rate: '2186051.0',
        rise_and_fall: -9.9937,
        name: '九阳股份',
        hot_rank_chg: 0,
        tag: { concept_tag: ['绿色电力', '净水概念'], popularity_tag: '2天1板' },
        order: 1,
        analyse_title: '此前涨幅较大+小家电板块下跌+机器人概念板块下跌',
      },
      {
        market: 17,
        code: '600410',
        rate: '1453301.0',
        rise_and_fall: 10.0065,
        name: '华胜天成',
        hot_rank_chg: 0,
        tag: { concept_tag: ['抖音概念(字节概念)', '云计算'], popularity_tag: '4天3板' },
        order: 2,
        analyse_title: '华为昇腾+AI算力+算力服务',
      },
      { market: 33, code: '000530', rate: '1034635.0', rise_and_fall: 4.7257, name: '冰山冷热', order: 3 },
    ],
  },
  status_msg: 'success',
};

function port(handler: (url: string) => { status?: number; body: unknown }): { port: EgressPort; calls: string[] } {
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

describe('paramsOf', () => {
  it('缺省 limit=50 / period=hour', () => {
    expect(paramsOf({})).toEqual({ limit: 50, period: 'hour' });
  });

  it('limit 越界 / 非整数 / period 非枚举 → bad-args', () => {
    for (const params of [{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { period: 'week' }]) {
      expect(() => paramsOf(params)).toThrow(DatasetError);
    }
  });
});

describe('parseHotList', () => {
  it('映射排名/人气/涨跌/归因/概念/连板标签/市场', () => {
    const rows = parseHotList(SAMPLE, 50)!;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      ticker: '002242',
      name: '九阳股份',
      rank: 1,
      heat: 2186051,
      changePct: -9.9937,
      rankChange: 0,
      reason: '此前涨幅较大+小家电板块下跌+机器人概念板块下跌',
      concepts: ['绿色电力', '净水概念'],
      tag: '2天1板',
      market: 'sz',
    });
    // 没有 analyse / tag 的行照样出，可选字段缺席而不是补 0。
    expect(rows[2]).toEqual({
      ticker: '000530', name: '冰山冷热', rank: 3, heat: 1034635, changePct: 4.7257, market: 'sz',
    });
  });

  it('limit 截断', () => {
    expect(parseHotList(SAMPLE, 2)).toHaveLength(2);
  });

  it('status_code 非 0 / stock_list 缺失 → undefined（不返回空表）', () => {
    expect(parseHotList({ status_code: 1 }, 10)).toBeUndefined();
    expect(parseHotList({ status_code: 0, data: {} }, 10)).toBeUndefined();
  });

  it('缺代码/名称/排名的行跳过，坏代码也跳过', () => {
    const rows = parseHotList({
      status_code: 0,
      data: {
        stock_list: [
          { code: '600000', name: '浦发银行', order: 1 },
          { code: '', name: '坏', order: 2 },
          { code: '12345', name: '短', order: 3 },
          { code: '000001', name: '', order: 4 },
          { code: '000002', name: '万科A' },
        ],
      },
    }, 10)!;
    expect(rows.map((one) => one.ticker)).toEqual(['600000']);
  });
});

describe('dataset', () => {
  it('声明 id / 地板 / 参数，并请求 hour 榜', async () => {
    const { port: egress, calls } = port(() => ({ body: SAMPLE }));
    const [dataset] = thsDatasets({ fetch: egress.fetchJson });
    expect(dataset!.id).toBe('ths:hot-list');
    expect(dataset!.minIntervalMs).toBe(5000);
    const payload = await dataset!.read({
      params: { limit: 2 },
      port: egress,
      signal: new AbortController().signal,
    }) as { items: unknown[]; period: string };
    expect(payload.period).toBe('hour');
    expect(payload.items).toHaveLength(2);
    expect(calls[0]).toBe(hotListUrl('hour'));
  });

  it('period=day 走 day 榜', async () => {
    const { port: egress, calls } = port(() => ({ body: SAMPLE }));
    const [dataset] = thsDatasets({ fetch: egress.fetchJson });
    await dataset!.read({ params: { period: 'day' }, port: egress, signal: new AbortController().signal });
    expect(calls[0]).toContain('type=day');
  });

  it('HTTP 失败 / 结构变化 → upstream-error；空榜是空列表', async () => {
    const [dataset] = thsDatasets({ fetch: port(() => ({ status: 500, body: null })).port.fetchJson });
    await expect(dataset!.read({ params: {}, port: port(() => ({ status: 500, body: null })).port, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'upstream-error' });

    const bad = thsDatasets({ fetch: port(() => ({ body: { status_code: 0, data: {} } })).port.fetchJson })[0]!;
    await expect(bad.read({ params: {}, port: port(() => ({ body: { status_code: 0, data: {} } })).port, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'upstream-error' });

    const empty = thsDatasets({ fetch: port(() => ({ body: { status_code: 0, data: { stock_list: [] } } })).port.fetchJson })[0]!;
    const payload = await empty.read({ params: {}, port: port(() => ({ body: { status_code: 0, data: { stock_list: [] } } })).port, signal: new AbortController().signal }) as { items: unknown[] };
    expect(payload.items).toEqual([]);
  });
});

describe('北向资金', () => {
  /** 真实响应的一角（2026-11-18 抓取）：time 5 格、hgt 5 点、sgt 只回 2 点。 */
  const NORTHBOUND = {
    time: ['09:30', '09:31', '09:32', '09:33', '09:34'],
    hgt: [1.45, 4.95, 5.02, 6.11, 4.53],
    sgt: [364.81, 365.5],
  };

  it('两条通道各取自己的前缀；短的那条标 partial', () => {
    const payload = parseNorthbound(NORTHBOUND)!;
    expect(payload.slots).toBe(5);
    expect(payload.channels.hgt).toEqual({
      points: [
        { time: '09:30', value: 1.45 },
        { time: '09:31', value: 4.95 },
        { time: '09:32', value: 5.02 },
        { time: '09:33', value: 6.11 },
        { time: '09:34', value: 4.53 },
      ],
      partial: false,
    });
    expect(payload.channels.sgt).toEqual({
      points: [{ time: '09:30', value: 364.81 }, { time: '09:31', value: 365.5 }],
      partial: true,
    });
  });

  it('两条通道都缺席 → 两个空序列（盘前/非交易日），不是错误', () => {
    const payload = parseNorthbound({ time: ['09:30'] })!;
    expect(payload.channels.hgt).toEqual({ points: [], partial: true });
    expect(payload.channels.sgt).toEqual({ points: [], partial: true });
  });

  it('通道比格点长 / 坏时间 / 坏数值 → undefined（真的错位，不裁）', () => {
    expect(parseNorthbound({ time: ['09:30'], hgt: [1, 2] })).toBeUndefined();
    expect(parseNorthbound({ time: ['0930'], hgt: [1] })).toBeUndefined();
    expect(parseNorthbound({ time: ['09:30'], hgt: ['x'] })).toBeUndefined();
    expect(parseNorthbound({ time: [] })).toBeUndefined();
    expect(parseNorthbound(null)).toBeUndefined();
  });

  it('dataset 读北向：URL、载荷、HTTP 失败', async () => {
    const { port: egress, calls } = port(() => ({ body: NORTHBOUND }));
    const dataset = thsDatasets({ fetch: egress.fetchJson }).find((one) => one.id === 'ths:northbound')!;
    const payload = await dataset.read({ params: {}, port: egress, signal: new AbortController().signal }) as {
      slots: number; channels: { hgt: { partial: boolean } };
    };
    expect(calls[0]).toBe(NORTHBOUND_URL);
    expect(payload.slots).toBe(5);
    expect(payload.channels.hgt.partial).toBe(false);

    const failing = thsDatasets({ fetch: port(() => ({ status: 500, body: null })).port.fetchJson })[1]!;
    await expect(failing.read({ params: {}, port: port(() => ({ status: 500, body: null })).port, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'upstream-error' });
  });
});
