/**
 * 按主机配额与封禁退避。
 *
 * 断言的是行为（等多久、还发不发、给什么分类），不是文案：时钟与睡眠都是注入的，
 * 所以「5 秒内 60 枪」这种真实事故在这里不需要真的等 12 秒。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EgressPort, HistoryQuery } from 'dsh-invest';
import { FeedError } from '../src/host/errors.ts';
import { eastmoneyIndexHistoryFacet } from '../src/host/index-history.ts';
import {
  classifyPacing,
  configurePacing,
  createPacer,
  pacedFetch,
  pacedFetchJson,
  pacing,
  PACING_LIMITS,
  resetPacing,
} from '../src/host/pacing.ts';

const KLINE = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=90.BK1326';
const CLIST = 'https://push2.eastmoney.com/api/qt/clist/get?fs=b:MK0021';

/** 不真等的时钟：`sleep` 只推进虚拟时间。 */
function clockwork(): {
  readonly deps: { now: () => number; sleep: (ms: number) => Promise<void> };
  readonly waited: () => number;
} {
  let now = 0;
  let waited = 0;
  return {
    deps: {
      now: () => now,
      sleep: async (ms: number) => {
        waited += ms;
        now += ms;
      },
    },
    waited: () => waited,
  };
}

describe('createPacer', () => {
  it('先给突发额度，用完才按稳态速率排队', async () => {
    const clock = clockwork();
    const pacer = createPacer({ ...PACING_LIMITS, burst: 3, perSecond: 2 }, clock.deps);
    for (let i = 0; i < 3; i += 1) await pacer.acquire(KLINE);
    expect(clock.waited()).toBe(0);
    await pacer.acquire(KLINE);
    // 2 发/秒 = 每发 500ms。
    expect(clock.waited()).toBe(500);
  });

  it('配额按主机分账：一台排队不影响另一台', async () => {
    const clock = clockwork();
    const pacer = createPacer({ ...PACING_LIMITS, burst: 1, perSecond: 1 }, clock.deps);
    await pacer.acquire(KLINE);
    await pacer.acquire(CLIST);
    expect(clock.waited()).toBe(0);
  });

  it('失败按主机退避，且逐次翻倍', () => {
    const clock = clockwork();
    const pacer = createPacer({ ...PACING_LIMITS, baseCooldownMs: 10_000, maxCooldownMs: 600_000 }, clock.deps);
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(10_000);
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(20_000);
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(40_000);
    expect(pacer.cooling(CLIST)).toBe(0);
  });

  it('退避期内不发请求，直接给 rate-limited', async () => {
    const clock = clockwork();
    const pacer = createPacer({ ...PACING_LIMITS, baseCooldownMs: 30_000, maxCooldownMs: 600_000 }, clock.deps);
    pacer.fail(KLINE);
    const error = await pacer.acquire(KLINE).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(FeedError);
    expect(classifyPacing(error)).toBe('rate-limited');
    expect((error as Error).message).toContain('30 秒');
  });

  it('一次成功清掉失败计数与退避', async () => {
    const clock = clockwork();
    const pacer = createPacer(PACING_LIMITS, clock.deps);
    pacer.fail(KLINE);
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBeGreaterThan(0);
    pacer.succeed(KLINE);
    expect(pacer.cooling(KLINE)).toBe(0);
    await expect(pacer.acquire(KLINE)).resolves.toBeUndefined();
  });

  it('退避封顶不无限翻倍', () => {
    const clock = clockwork();
    const pacer = createPacer({ ...PACING_LIMITS, baseCooldownMs: 10_000, maxCooldownMs: 60_000 }, clock.deps);
    for (let i = 0; i < 12; i += 1) pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(60_000);
  });
});

describe('pacedFetchJson', () => {
  beforeEach(() => {
    configurePacing({ burst: 10, perSecond: 1000, baseCooldownMs: 60_000, maxCooldownMs: 600_000 });
  });

  it('把掐线的对端关进退避，冷却期内不再拨号', async () => {
    const fetchJson = vi.fn(async () => {
      throw new Error('上游连接失败(fetch failed:UND_ERR_SOCKET)，已重试 1 次。');
    });
    await expect(pacedFetchJson({ fetchJson }, KLINE)).rejects.toThrow(/上游连接失败/);
    expect(fetchJson).toHaveBeenCalledTimes(1);

    const error = await pacedFetchJson({ fetchJson }, KLINE).catch((thrown: unknown) => thrown);
    expect(classifyPacing(error)).toBe('rate-limited');
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('超时不算封禁：链路慢不等于对端在拒', async () => {
    const fetchJson = vi.fn(async () => {
      throw new Error('上游请求超时(10000ms),请稍后重试。');
    });
    await expect(pacedFetchJson({ fetchJson }, KLINE)).rejects.toThrow(/超时/);
    expect(pacing().cooling(KLINE)).toBe(0);
  });

  it('429 与 5xx 进退避，退避期内连正常的 2xx 也发不出去', async () => {
    const limited = { fetchJson: async () => ({ status: 429, body: null }) };
    await pacedFetchJson(limited, CLIST);
    expect(pacing().cooling(CLIST)).toBeGreaterThan(0);

    // 退避是按主机记的：同一台主机不因为「下一个请求是好的」就放行。
    const ok = { fetchJson: async () => ({ status: 200, body: { data: null } }) };
    await expect(pacedFetchJson(ok, CLIST)).rejects.toThrow(/退避/);

    // 冷却到期后的第一条 2xx 才清账（这里直接喂 `succeed`，省掉等待）。
    pacing().succeed(CLIST);
    await expect(pacedFetchJson(ok, CLIST)).resolves.toEqual({ status: 200, body: { data: null } });
    expect(pacing().cooling(CLIST)).toBe(0);

    const broken = { fetchJson: async () => ({ status: 502, body: null }) };
    await pacedFetchJson(broken, KLINE);
    expect(pacing().cooling(KLINE)).toBeGreaterThan(0);
  });
});

describe('pacedFetch', () => {
  beforeEach(() => {
    resetPacing();
    configurePacing({ perSecond: 1000, baseCooldownMs: 1, maxCooldownMs: 1 });
  });

  it('原样透传出站函数的返回与错误', async () => {
    const call = pacedFetch(async (url: string) => ({ status: 200, body: { url } }));
    await expect(call(CLIST)).resolves.toEqual({ status: 200, body: { url: CLIST } });

    const failing = pacedFetch(async () => {
      throw new Error('boom');
    });
    await expect(failing(CLIST)).rejects.toThrow('boom');
  });
});

describe('切面分类', () => {
  beforeEach(() => {
    configurePacing({ burst: 10, perSecond: 1000, baseCooldownMs: 60_000, maxCooldownMs: 600_000 });
  });

  it('板块 K 线被掐线后，再取一次给的是 rate-limited 而不是 upstream-error', async () => {
    const port: EgressPort = {
      fetchJson: async () => {
        throw new Error('上游连接失败(fetch failed:UND_ERR_SOCKET)，已重试 1 次。');
      },
    };
    const facet = eastmoneyIndexHistoryFacet('board');
    const query: HistoryQuery = {
      series: { venue: 'eastmoney.board', family: 'stock', symbol: 'BK1326', timeframe: '1d' },
      limit: 10,
    };
    await expect(facet.fetch(query, port)).rejects.toThrow(/上游连接失败/);
    const refused = await facet.fetch(query, port).catch((thrown: unknown) => thrown);
    expect(facet.classifyError?.(refused)).toBe('rate-limited');
  });
});
