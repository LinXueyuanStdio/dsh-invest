/**
 * 按主机配额与封禁退避。
 *
 * 断言的是行为（等多久、还发不发、给什么分类），不是文案：时钟与睡眠都是注入的，
 * 所以「5 秒内 60 枪」这种真实事故在这里不需要真的等 12 秒。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EgressPort, HistoryQuery } from 'dsh-invest';
import { FeedError } from '../src/host/errors.ts';
import { eastmoneyDatasetProviders } from '../src/host/datasets.ts';
import { eastmoneyIndexHistoryFacet } from '../src/host/index-history.ts';
import { getJson } from '../src/host/http.ts';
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

/** 不真等的时钟：`sleep` 只推进虚拟时间；抖动固定为 0。 */
function clockwork(): {
  readonly deps: { now: () => number; sleep: (ms: number) => Promise<void>; random: () => number };
  readonly waited: () => number;
  readonly advance: (ms: number) => void;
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
      random: () => 0,
    },
    waited: () => waited,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

/** 「不成闸但我们还要看冷却」：速率极快、窗口不设顶、抖动为 0。 */
const FAST = {
  perSecond: 1000,
  minuteLimit: 0,
  fiveMinuteLimit: 0,
  jitterMs: 0,
} as const;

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

  it('push2 编号镜像和主站共用速率、窗口和拒绝后的退避', async () => {
    const clock = clockwork();
    const pacer = createPacer({ ...PACING_LIMITS, burst: 1, perSecond: 1, jitterMs: 0, minuteLimit: 2 }, clock.deps);
    const mirror = CLIST.replace('push2.', '84.push2.');
    await pacer.acquire(CLIST);
    await pacer.acquire(mirror);
    expect(clock.waited()).toBe(1000);
    await expect(pacer.acquire(CLIST)).rejects.toMatchObject({ code: 'rate-limited' });
    pacer.fail(mirror, 429);
    expect(pacer.cooling(CLIST)).toBe(PACING_LIMITS.baseCooldownMs);
    expect(pacer.cooling(KLINE)).toBe(0);
  });

  it('60 秒滑动窗口比稳态更硬：超出窗口上限的枪要等最早那一枪滑出去', async () => {
    const clock = clockwork();
    const pacer = createPacer(
      { ...PACING_LIMITS, burst: 99, perSecond: 1000, jitterMs: 0, minuteLimit: 2, fiveMinuteLimit: 0, maxWaitMs: 120_000 },
      clock.deps,
    );
    await pacer.acquire(KLINE);
    await pacer.acquire(KLINE);
    expect(clock.waited()).toBe(0);
    await pacer.acquire(KLINE);
    expect(clock.waited()).toBe(60_000);
  });

  it('排队超过上限就不发：让调用方去用上次的结果', async () => {
    const clock = clockwork();
    const pacer = createPacer({ ...PACING_LIMITS, burst: 1, perSecond: 0.8, maxWaitMs: 1_000 }, clock.deps);
    await pacer.acquire(KLINE);
    const error = await pacer.acquire(KLINE).catch((thrown: unknown) => thrown);
    expect(classifyPacing(error)).toBe('rate-limited');
    expect((error as Error).message).toContain('排队过长');
    // 一秒都没等：它明明是「要等 1250ms」才轮到的，超过上限就直接拒。
    expect(clock.waited()).toBe(0);
  });

  it('失败按主机退避，逐回合翻倍', async () => {
    const clock = clockwork();
    const pacer = createPacer(
      { ...PACING_LIMITS, ...FAST, baseCooldownMs: 10_000, maxCooldownMs: 600_000 },
      clock.deps,
    );
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(10_000);
    expect(pacer.cooling(CLIST)).toBe(0);
    // 冷却到期探一枪（成功/失败都清掉这一回合），再失败才翻倍。
    clock.advance(10_000);
    await pacer.acquire(KLINE);
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(20_000);
    clock.advance(20_000);
    await pacer.acquire(KLINE);
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(40_000);
  });

  it('同一回合里的多次失败只算一次：三发在飞一起失败不该连翻三次', () => {
    const clock = clockwork();
    const pacer = createPacer(
      { ...PACING_LIMITS, ...FAST, baseCooldownMs: 10_000, maxCooldownMs: 600_000 },
      clock.deps,
    );
    pacer.fail(KLINE);
    pacer.fail(KLINE);
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(10_000);
  });

  it('退避期内不发请求，直接给 rate-limited', async () => {
    const clock = clockwork();
    const pacer = createPacer(
      { ...PACING_LIMITS, baseCooldownMs: 30_000, maxCooldownMs: 600_000 },
      clock.deps,
    );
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
    expect(pacer.cooling(KLINE)).toBeGreaterThan(0);
    pacer.succeed(KLINE);
    expect(pacer.cooling(KLINE)).toBe(0);
    await expect(pacer.acquire(KLINE)).resolves.toBeUndefined();
  });

  it('退避封顶不无限翻倍', async () => {
    const clock = clockwork();
    const pacer = createPacer(
      { ...PACING_LIMITS, ...FAST, baseCooldownMs: 10_000, maxCooldownMs: 60_000 },
      clock.deps,
    );
    for (let i = 0; i < 8; i += 1) {
      pacer.fail(KLINE);
      clock.advance(pacer.cooling(KLINE));
      await pacer.acquire(KLINE);
    }
    pacer.fail(KLINE);
    expect(pacer.cooling(KLINE)).toBe(60_000);
  });
});

describe('pacedFetchJson', () => {
  beforeEach(() => {
    configurePacing({ ...FAST, baseCooldownMs: 60_000, maxCooldownMs: 600_000 });
  });

  it.each(['hot-stocks', 'board-members', 'breadth'])('%s 连接中断时保留传输错误，目录与其它行情不再逐台重拨', async (id) => {
    const fetchJson = vi.fn(async () => { throw new Error('上游连接失败(fetch failed:UND_ERR_SOCKET)，已重试 1 次。'); });
    const providers = eastmoneyDatasetProviders();
    const read = (key: string) => providers.find((p) => p.id === `eastmoney:${key}`)!.read({
      params: key === 'board-members' ? { board: 'BK0475' } : {},
      port: { fetchJson }, signal: new AbortController().signal,
    });
    await expect(read(id)).rejects.toMatchObject({ code: 'upstream-error', transport: true });
    await expect(read('index-quotes')).rejects.toMatchObject({ code: 'rate-limited' });
    await expect(pacedFetch(fetchJson)(CLIST.replace('push2.', '82.push2.'))).rejects.toMatchObject({ code: 'rate-limited' });
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('单台 503 冷却留在原主机，未拒绝访问的镜像仍能正常回退', async () => {
    const urls: string[] = [];
    const fetchJson = async (url: string) => {
      urls.push(url);
      return { status: urls.length === 1 ? 503 : 200, body: { rc: 0, data: { diff: [] } } };
    };
    const provider = eastmoneyDatasetProviders().find((p) => p.id === 'eastmoney:hot-stocks')!;
    await expect(provider.read({ params: {}, port: { fetchJson }, signal: new AbortController().signal }))
      .resolves.toEqual({ rows: [] });
    expect(urls).toHaveLength(2);
    expect(pacing().cooling(urls[0]!)).toBeGreaterThan(0);
    expect(pacing().cooling(urls[1]!)).toBe(0);
  });

  it('原站 503 之后镜像明确返回 429，保留 HTTP 限流分类并停止整组', async () => {
    const fetchJson = vi.fn()
      .mockResolvedValueOnce({ status: 503, body: null })
      .mockResolvedValue({ status: 429, body: null });
    const provider = eastmoneyDatasetProviders().find((p) => p.id === 'eastmoney:hot-stocks')!;
    await expect(provider.read({ params: {}, port: { fetchJson }, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'rate-limited', status: 429 });
    await expect(pacedFetchJson({ fetchJson }, CLIST.replace('push2.', '1.push2.')))
      .rejects.toMatchObject({ code: 'rate-limited' });
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('宿主出站闸的限流错误不触发目录镜像回退，保留重试时间', async () => {
    const limited = Object.assign(new Error('host cooling'), { code: 'rate-limited', retryAfterMs: 13_000 });
    const fetchJson = vi.fn(async () => { throw limited; });
    const provider = eastmoneyDatasetProviders().find((p) => p.id === 'eastmoney:hot-stocks')!;
    await expect(provider.read({ params: {}, port: { fetchJson }, signal: new AbortController().signal }))
      .rejects.toBe(limited);
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('目录耗尽突发后，大盘四项摘要共享原速率，连续刷新仍给已排队的榜单机会', async () => {
    vi.useFakeTimers();
    try {
      configurePacing({ jitterMs: 0 });
      const sent: string[] = [];
      const port = (id: string) => ({ fetchJson: async () => {
        sent.push(id);
        return { status: 200, body: { rc: 0, data: { diff: [] } } };
      } });
      const catalog = pacedFetch((_url: string) => port('catalog').fetchJson());
      await Promise.all([catalog(CLIST), catalog(CLIST), catalog(CLIST)]);
      const providers = eastmoneyDatasetProviders();
      const run = (id: string) => providers.find((p) => p.id === `eastmoney:${id}`)!
        .read({ params: {}, port: port(id), signal: new AbortController().signal });
      const rankings = Promise.allSettled(['us-movers', 'hk-movers', 'a-share-heat'].map(run));
      await vi.advanceTimersByTimeAsync(167);
      const ids = ['index-quotes', 'breadth', 'distribution', 'size-style'];
      const snapshots = Promise.allSettled([...ids, 'index-quotes'].map(run));
      await vi.advanceTimersByTimeAsync(4_832);
      expect(sent).toEqual(['catalog', 'catalog', 'catalog', ...ids.slice(0, 3)]);
      await vi.advanceTimersByTimeAsync(1);
      expect(sent.slice(3)).toEqual(ids);
      await vi.advanceTimersByTimeAsync(2_500);
      expect(sent.slice(7)).toEqual(['us-movers', 'index-quotes']);
      await vi.advanceTimersByTimeAsync(1_000);
      await Promise.all([rankings, snapshots]);
      expect(sent).toHaveLength(9);
    } finally {
      vi.useRealTimers();
    }
  });

  it('同主机共享并发和队长，取消队首让出位置，其他主机不被阻塞', async () => {
    configurePacing({ ...FAST, maxConcurrent: 1, maxQueue: 1 });
    let finish!: () => void;
    const held = new Promise<void>((resolve) => { finish = resolve; });
    const fetchJson = vi.fn(async () => {
      await held;
      return { status: 200, body: { data: { diff: [] } } };
    });
    const providers = eastmoneyDatasetProviders();
    const run = (id: string, signal = new AbortController().signal) =>
      providers.find((p) => p.id === id)!.read({ params: {}, port: { fetchJson }, signal });
    const first = run('eastmoney:hot-stocks');
    await vi.waitFor(() => expect(fetchJson).toHaveBeenCalledTimes(1));
    const controller = new AbortController();
    const second = run('eastmoney:hot-sectors', controller.signal);
    try {
      await expect(run('eastmoney:capital-flow')).rejects.toMatchObject({ code: 'rate-limited' });
      await expect(run('eastmoney:breadth')).rejects.toMatchObject({ code: 'rate-limited' });
      await expect(pacedFetchJson({ fetchJson }, CLIST.replace('push2.', '84.push2.')))
        .rejects.toMatchObject({ code: 'rate-limited' });
      controller.abort();
      await expect(second).rejects.toMatchObject({ name: 'AbortError' });
      expect(fetchJson).toHaveBeenCalledTimes(1);
      await expect(pacedFetchJson({ fetchJson: async () => ({ status: 200, body: {} }) }, KLINE))
        .resolves.toMatchObject({ status: 200 });
    } finally {
      finish();
      await Promise.allSettled([first, second]);
    }
    await expect(run('eastmoney:capital-flow')).resolves.toMatchObject({ rows: [] });
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('翻页读在第一页后取消，后续页不消耗出站配额', async () => {
    const controller = new AbortController();
    const fetchJson = vi.fn(async () => {
      controller.abort();
      return { status: 200, body: { success: true, result: { pages: 3, data: [] } } };
    });
    const provider = eastmoneyDatasetProviders().find((p) => p.id === 'eastmoney:lpr')!;
    const read = provider.read({ port: { fetchJson }, params: {}, signal: controller.signal });
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('五分钟窗口在并发请求间共享，窗口结束才放行下一次', async () => {
    vi.useFakeTimers();
    try {
      configurePacing({ ...FAST, fiveMinuteLimit: 2, maxWaitMs: 301_000 });
      const fetchJson = vi.fn(async () => ({ status: 200, body: {} }));
      const pending = Promise.all([1, 2, 3].map((id) => pacedFetchJson({ fetchJson }, CLIST + '&id=' + id)));
      await vi.advanceTimersByTimeAsync(299_999);
      expect(fetchJson).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(fetchJson).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('等待令牌时取消不再出站，等待并发位超时也不补发', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const blocked = new Promise<void>((resolve) => { finish = resolve; });
    try {
      configurePacing({ ...FAST, burst: 1, perSecond: 2, maxWaitMs: 1000, maxConcurrent: 2 });
      const fetchJson = vi.fn(async () => {
        await blocked;
        return { status: 200, body: {} };
      });
      const first = pacedFetchJson({ fetchJson }, CLIST);
      const controller = new AbortController();
      const aborted = pacedFetchJson({ fetchJson, signal: controller.signal }, CLIST);
      await vi.advanceTimersByTimeAsync(100);
      controller.abort();
      await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
      const second = pacedFetchJson({ fetchJson }, CLIST);
      await vi.advanceTimersByTimeAsync(400);
      expect(fetchJson).toHaveBeenCalledTimes(2);
      const timedOut = expect(pacedFetchJson({ fetchJson }, CLIST)).rejects.toMatchObject({ code: 'rate-limited' });
      await vi.advanceTimersByTimeAsync(1001);
      await timedOut;
      finish();
      await Promise.all([first, second]);
      expect(fetchJson).toHaveBeenCalledTimes(2);
    } finally {
      finish();
      vi.useRealTimers();
    }
  });

  it('同批晚到的成功不解除 429 冷却，冷却后能恢复', async () => {
    vi.useFakeTimers();
    try {
      configurePacing({ ...FAST, baseCooldownMs: 1000 });
      let finish!: () => void;
      const slow = new Promise<void>((resolve) => { finish = resolve; });
      const ok = vi.fn(async () => {
        await slow;
        return { status: 200, body: {} };
      });
      const earlier = pacedFetchJson({ fetchJson: ok }, CLIST);
      await pacedFetchJson({ fetchJson: async () => ({ status: 429, body: null }) }, CLIST);
      finish();
      await earlier;
      await expect(pacedFetchJson({ fetchJson: ok }, CLIST)).rejects.toMatchObject({ code: 'rate-limited' });
      expect(ok).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1001);
      await pacedFetchJson({ fetchJson: ok }, CLIST);
      expect(ok).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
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

  it('403 是封禁而不是参数错：进冷却，并折成 rate-limited', async () => {
    const blocked = { fetchJson: async () => ({ status: 403, body: null }) };
    await expect(pacedFetchJson(blocked, CLIST)).resolves.toEqual({ status: 403, body: null });
    expect(pacing().cooling(CLIST)).toBeGreaterThan(0);

    // 403 不解一次封就换镜像主机：同一张 IP 换哪台都一样。
    await expect(pacedFetchJson(blocked, CLIST)).rejects.toThrow(/退避/);

    const error = await getJson({ fetchJson: async () => ({ status: 403, body: null }) }, KLINE, '东财榜单')
      .catch((thrown: unknown) => thrown);
    expect(classifyPacing(error)).toBe('rate-limited');
  });

  it('别的 4xx 说明主机还活着：不进冷却', async () => {
    const missing = { fetchJson: async () => ({ status: 404, body: null }) };
    await pacedFetchJson(missing, CLIST);
    expect(pacing().cooling(CLIST)).toBe(0);
  });
});

describe('pacedFetch', () => {
  beforeEach(() => {
    resetPacing();
    configurePacing({ ...FAST, baseCooldownMs: 1, maxCooldownMs: 1 });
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
    configurePacing({ ...FAST, baseCooldownMs: 60_000, maxCooldownMs: 600_000 });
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
