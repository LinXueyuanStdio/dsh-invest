import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { InvestOutboxService, InvestReadsService } from 'dsh-invest';
import type { WatchlistHostService } from 'dsh-invest/client/service';
import { instrumentRefKey } from 'dsh-invest/identity';
import { DEFAULT_INSIGHTS } from '../../src/shared/insights.ts';
import { scan, brief } from '../../src/host/insight-analysis.ts';
import { InsightService, nextInsightAt, insightRequestSchema } from '../../src/host/insights.ts';
import { createFakeScheduler } from './fake-scheduler.ts';

const item = { id: 'i', groupId: 'g', order: 0, addedAt: 1, venue: 'demo', market: 'stock', ticker: 'AAA', note: 'private' };
const quote = {
  key: instrumentRefKey(item), price: 106, prevClose: 100, pct: 6, chg: 6, asOf: 1, fetchedAt: 1,
  providerId: 'demo', stale: false, high: 108, low: 98,
  sparkTimes: [0, 1, 2, 3, 4, 5].map((n) => n * 60_000),
  spark: [100, 101, 102, 101, 100, 106], sparkVolume: [1, 1, 1, 1, 1, 3],
};
const scope = { kind: 'global' } as const;
const run = { scope: 'global', locale: 'zh', action: 'run' } as const;

describe('智能异动监控', () => {
  it('组合振幅、量比和五分钟波动，忽略缺分钟、日线、过期与无行情', () => {
    const settings = { ...DEFAULT_INSIGHTS, combine: 'all', limits: { gain: 6, range: 10, swing: 5, volume: 3 } } as const;
    const result = scan([{ item, quote }], settings, {}, 0);
    expect(result.matched).toBe(1);
    expect(result.body).toContain('3.00×');
    for (const q of [undefined, { ...quote, stale: true }, { ...quote, sparkInterval: '1d' as const },
      { ...quote, sparkTimes: [0, 60_000, 180_000, 240_000, 300_000, 360_000] }]) {
      expect(scan([{ item, quote: q }], settings, {}, 0).body).toContain('数据不足 1');
    }
    expect(scan([{ item, quote }], { ...settings, limits: { gain: 7, volume: 2 } }, {}, 0).matched).toBe(0);
    expect(scan([{ item, quote }], { ...settings, combine: 'any', limits: { gain: 7, volume: 2 } }, {}, 0).matched).toBe(1);
  });

  it('持续超限和缺数据不重发，退出后需等冷却', () => {
    let state = {};
    const hit = (minute: number, pct?: number) => {
      const result = scan([{ item, quote: pct === undefined ? undefined : { ...quote, pct } }], DEFAULT_INSIGHTS, state, minute * 60_000);
      state = result.state!;
      return result.matched;
    };
    expect([hit(0, 6), hit(1, 0), hit(2, 6), hit(31), hit(32, 6), hit(33, 0), hit(34, -7)]).toEqual([1, 0, 0, 0, 0, 0, 1]);
  });
});

describe('简报', () => {
  it('取近 24 小时标题，汇总有效报价，模型输入排除备注与工作区路径', async () => {
    const at = Date.now();
    const reads = { detail: async () => ({ ok: true, data: { items: [
      { id: '1', publishedAt: at - 90_000_000, title: 'expired' },
      { id: '2', publishedAt: at + 10, title: 'future' },
      { id: '3', publishedAt: at - 500, title: 'headline' },
    ] } }) } as unknown as InvestReadsService;
    const model = { model: 'selected', provider: 'local' };
    const stream = vi.fn(async function* (_params: Record<string, unknown>) { yield { type: 'text-delta', text: '概要' }; });
    const llm = { listProviders: () => [], listModels: async () => [], stream };
    const result = await brief([{ item, quote }, { item: { ...item, ticker: 'BBB' } }], { kind: 'workspace', workspace: '/private' },
      DEFAULT_INSIGHTS, at, reads, llm, model, new AbortController().signal);
    expect(result.model).toBe('selected');
    expect(result.body).toContain('概要');
    expect(result.body).toContain('缺报价 1');
    expect(result.body.match(/headline/g)).toHaveLength(1);
    expect(JSON.stringify(stream.mock.calls)).not.toMatch(/private|expired|future/);
    await brief([{ item, quote }], scope, { ...DEFAULT_INSIGHTS, ai: false }, at, reads, llm, model, new AbortController().signal);
    expect(stream).toHaveBeenCalledTimes(1);
    const fallback = await brief([{ item, quote }], scope, DEFAULT_INSIGHTS, at, undefined, undefined, undefined, new AbortController().signal);
    expect(fallback.aiUnavailable).toBe(true);
    expect(fallback.body).toContain('+6.00%');
  });

  it('模型流挂起时可以中止并降级到行情快照', async () => {
    const controller = new AbortController();
    const llm = {
      listProviders: () => [], listModels: async () => [],
      stream: async function* () {
        controller.abort();
        await new Promise(() => {});
        yield {};
      },
    };
    const result = await brief([{ item, quote }], scope, DEFAULT_INSIGHTS, Date.now(), undefined, llm,
      { model: 'selected', provider: 'local' }, controller.signal);
    expect(result.aiUnavailable).toBe(true);
    expect(result.body).toContain('AAA');
  });

  it('周一至周五排期跨周末，拒绝非法时间与未知指标', () => {
    const settings = { ...DEFAULT_INSIGHTS, enabled: true };
    expect(nextInsightAt('brief', settings, new Date(2026, 11, 4, 16).getTime())).toBe(new Date(2026, 11, 7, 15, 15).getTime());
    for (const patch of [{ time: '24:00' }, { limits: { fake: 5 } }, { every: 0 }, { cooldown: -1 }]) {
      expect(insightRequestSchema.safeParse({ ...run, action: 'save', settings: { ...settings, ...patch } }).success).toBe(false);
    }
  });
});

it('按作用域持久化、恢复排期、幂等领取和去重，按实时分组扫描，停用时注销', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-insights-'));
  const push = vi.fn();
  const items = [item, { ...item, id: 'duplicate', groupId: 'other' }];
  const getQuotes = vi.fn(async () => ({ ok: true, quotes: [quote] }));
  const lists = { get: async () => ({ ok: true, document: { items, groups: [{ id: 'g', name: 'Group' }] } }), getQuotes };
  const open = () => new InsightService({
    file: join(folder, 'test.sqlite'), lists: lists as unknown as WatchlistHostService,
    outbox: () => ({ push }) as unknown as InvestOutboxService, reads: () => undefined, llm: () => undefined, model: () => undefined,
  });
  const fake = createFakeScheduler(Date.now);
  let service = open();
  try {
    const settings = { ...DEFAULT_INSIGHTS, enabled: true, groupId: 'g' };
    const saved = await service.request('moves', scope, { ...run, action: 'save', settings });
    service.attach(fake.service);
    const job = [...fake.defined.values()][0]!;
    const due = { at: saved.next!, scheduledAt: saved.next!, cause: 'due', signal: new AbortController().signal } as const;
    await job.run(due);
    await job.run(due);
    expect(getQuotes).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    service.close();
    expect(fake.defined.size).toBe(0);
    service = open();
    service.attach(fake.service);
    expect(fake.defined.size).toBe(1);
    const next = await service.request('moves', scope, run);
    expect(next.last?.matched).toBe(0);
    expect(next.history).toHaveLength(1);
    expect(next.next).toBe(due.at + settings.every * 60_000);
    expect(push).toHaveBeenCalledTimes(1);
    const isolated = await service.request('moves', { kind: 'workspace', workspace: folder }, { ...run, scope: 'workspace', action: 'read' });
    expect(isolated.history).toHaveLength(0);
    expect(isolated.settings.enabled).toBe(false);
    const report = await service.request('brief', scope, run);
    expect(report.last?.body).toContain('自选 1');
    expect(report.last?.delivered).toBe(true);
    items.shift();
    expect((await service.request('moves', scope, run)).last?.body).toContain('扫描 0');
    await service.request('moves', scope, { ...run, action: 'save', settings: DEFAULT_INSIGHTS });
    expect(fake.defined.size).toBe(0);
  } finally {
    service.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
