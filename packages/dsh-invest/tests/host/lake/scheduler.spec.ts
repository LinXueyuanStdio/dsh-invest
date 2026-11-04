import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAttempts } from '../../../src/host/lake/attempts.ts';
import { openLakeCache } from '../../../src/host/lake/cache.ts';
import { readCompletions, setCompletion } from '../../../src/host/lake/completions.ts';
import type { Intent, IntentsFile } from '../../../src/host/lake/intents.ts';
import { recordBars } from '../../../src/host/lake/record.ts';
import { createScheduler, type SchedulerOptions } from '../../../src/host/lake/scheduler.ts';
import type { SuppressionsFile } from '../../../src/host/lake/suppressions.ts';
import { bar, TF_MS, type Bar, type LakeCache } from '../../../src/host/lake/types.ts';
import { createVenueRegistry, type VenueRegistry } from '../../../src/host/lake/venues/registry.ts';
import type {
  BarRequest,
  BarPage,
  MarketMeta,
  VenueDriver,
  VenueErrorKind,
} from '../../../src/host/lake/venues/types.ts';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);
/** 24x7 市场：`lastClosedBar(1d, NOW) = T0 + 9d`，断言好写。 */
const NOW = T0 + 10 * DAY;
const NO_SUPPRESSIONS: SuppressionsFile = { version: 1, items: [] };

let root = '';
let cache: LakeCache | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lake-scheduler-'));
  await mkdir(join(root, '_cache'), { recursive: true });
  cache = openLakeCache({
    path: join(root, '_cache', 'lake.sqlite'),
    lakeRoot: root,
    now: () => NOW,
    warn: () => {},
  });
});

afterEach(async () => {
  cache?.close();
  cache = undefined;
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

/** 按请求区间铺满该 tf 的 bar（两端闭）。 */
function barsBetween(request: BarRequest): BarPage {
  const step = TF_MS[request.tf];
  const records: Bar[] = [];
  for (let time = request.from; time <= request.to; time += step) {
    records.push(bar(time, 1, 1, 1, 1));
  }
  return { records };
}

type TestDriver = VenueDriver & Partial<MarketMeta>;

function driverOf(options: {
  readonly fetchBars: (request: BarRequest) => Promise<BarPage>;
  readonly classifyError?: (error: unknown) => VenueErrorKind;
  readonly calendar?: MarketMeta['calendar'];
}): TestDriver {
  return {
    id: 'binance',
    marketTypes: ['usdm'],
    kinds: ['trade'],
    ...(options.calendar === undefined ? {} : { calendar: options.calendar }),
    bars: {
      id: 'binance',
      marketTypes: ['usdm'],
      kinds: ['trade'],
      limits: { weightPerMinute: 1200, cost: () => 1 },
      listInstruments: async () => [],
      fetchBars: options.fetchBars,
      classifyError: options.classifyError ?? (() => ({ kind: 'transient' })),
    },
  };
}

function intent(overrides: Partial<Intent> = {}): Intent {
  return {
    id: 'in_1',
    venue: 'binance',
    marketType: 'usdm',
    target: { kind: 'range', from: T0, to: T0 + 5 * DAY },
    selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
    kinds: ['trade'],
    tfs: ['1d'],
    createdAt: T0,
    ...overrides,
  };
}

function fileOf(...intents: readonly Intent[]): IntentsFile {
  return { version: 1, revision: 0, intents };
}

function schedulerOf(
  driver: TestDriver,
  intents: IntentsFile,
  overrides: Partial<SchedulerOptions> = {},
): ReturnType<typeof createScheduler> {
  if (cache === undefined) throw new Error('cache 未初始化');
  const registry: VenueRegistry = createVenueRegistry();
  registry.register(driver);
  return createScheduler({
    root,
    cache,
    registry,
    intents,
    suppressions: NO_SUPPRESSIONS,
    completions: () => readCompletions(root),
    attempts: () => readAttempts(root),
    now: () => NOW,
    ...overrides,
  });
}

describe('lake scheduler', () => {
  it('一次 tick 执行 missing 窗口，落 attempt，下一 tick 不重复', async () => {
    const fetchBars = vi.fn(async (request: BarRequest) => barsBetween(request));
    const record = vi.fn(recordBars);
    const scheduler = schedulerOf(driverOf({ fetchBars }), fileOf(intent()), { record });

    await scheduler.tick();
    expect(fetchBars).toHaveBeenCalledTimes(1);
    expect(fetchBars.mock.calls[0]![0]).toMatchObject({
      venue: 'binance',
      marketType: 'usdm',
      symbol: 'BTCUSDT',
      kind: 'trade',
      tf: '1d',
      from: T0,
      to: T0 + 5 * DAY,
    });
    expect(record).toHaveBeenCalledTimes(1);

    const attempts = await readAttempts(root);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      type: 'attempt',
      intentId: 'in_1',
      outcome: 'bars',
      from: T0,
      to: T0 + 5 * DAY,
    });

    await scheduler.tick();
    expect(fetchBars).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('429 只停该市场本轮并设置退避，退避到期后恢复', async () => {
    let clock = NOW;
    let limited = true;
    const fetchBars = vi.fn(async (request: BarRequest) => {
      if (limited) throw Object.assign(new Error('too many requests'), { code: '429' });
      return barsBetween(request);
    });
    const classifyError = (error: unknown): VenueErrorKind =>
      (error as { code?: string }).code === '429'
        ? { kind: 'rate-limit', retryAfterMs: 60_000 }
        : { kind: 'transient' };
    const scheduler = schedulerOf(
      driverOf({ fetchBars, classifyError }),
      fileOf(intent({
        target: { kind: 'range', from: T0, to: T0 + 2 * DAY },
        selector: { kind: 'list', symbols: ['BTCUSDT', 'ETHUSDT'], frozen: true },
      })),
      { now: () => clock },
    );

    await scheduler.tick();
    // 第一个标的中了 429，同市场的第二个标的这一轮不再取。
    expect(fetchBars).toHaveBeenCalledTimes(1);
    // 429 不是致命错误：不写 attempt，下一轮还会重排。
    expect(await readAttempts(root)).toHaveLength(0);

    await scheduler.tick();
    expect(fetchBars).toHaveBeenCalledTimes(1);

    clock = NOW + 61_000;
    limited = false;
    await scheduler.tick();
    expect(fetchBars).toHaveBeenCalledTimes(3);
    const attempts = await readAttempts(root);
    expect(attempts).toHaveLength(2);
    expect(attempts.every((event) => event.type === 'attempt' && event.outcome === 'bars')).toBe(true);
  });

  it('同窗口 empty 三次之后不再取', async () => {
    const fetchBars = vi.fn(async () => ({ records: [] }));
    const scheduler = schedulerOf(
      driverOf({ fetchBars }),
      fileOf(intent({ target: { kind: 'range', from: T0, to: T0 + 2 * DAY } })),
    );

    for (let round = 0; round < 4; round += 1) await scheduler.tick();

    expect(fetchBars).toHaveBeenCalledTimes(3);
    const attempts = await readAttempts(root);
    expect(attempts).toHaveLength(3);
    expect(attempts.every((event) => event.type === 'attempt' && event.outcome === 'empty')).toBe(true);
  });

  it('fatal 错误落 error attempt 并挡住该序列', async () => {
    const fetchBars = vi.fn(async () => {
      throw Object.assign(new Error('invalid symbol'), { code: '-1121' });
    });
    const scheduler = schedulerOf(
      driverOf({ fetchBars, classifyError: () => ({ kind: 'fatal' }) }),
      fileOf(intent()),
    );

    await scheduler.tick();
    await scheduler.tick();

    expect(fetchBars).toHaveBeenCalledTimes(1);
    const attempts = await readAttempts(root);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      type: 'attempt',
      intentId: 'in_1',
      outcome: 'error',
      code: '-1121',
    });
  });

  it('latest 追平后写一次 completion，resolvedTo 取各 tf 的最小终点', async () => {
    const fetchBars = vi.fn(async (request: BarRequest) => barsBetween(request));
    const scheduler = schedulerOf(
      driverOf({ fetchBars }),
      fileOf(intent({ target: { kind: 'latest', from: T0 }, tfs: ['1h', '1d'] })),
    );

    await scheduler.tick();
    const first = await readCompletions(root);
    expect(first.items['in_1']).toEqual({ resolvedTo: T0 + 9 * DAY, at: NOW });
    const fetched = fetchBars.mock.calls.length;

    await scheduler.tick();
    expect(fetchBars).toHaveBeenCalledTimes(fetched);

    // 已有 completion 不会被覆盖（即使被手工改成更早的终点）。
    await setCompletion(root, 'in_1', T0 + DAY, T0);
    await scheduler.tick();
    expect((await readCompletions(root)).items['in_1']).toEqual({ resolvedTo: T0 + DAY, at: T0 });
    expect(fetchBars).toHaveBeenCalledTimes(fetched);
  });

  it('一个坏序列不阻断另一个', async () => {
    const warn = vi.fn();
    const fetchBars = vi.fn(async (request: BarRequest) => barsBetween(request));
    const scheduler = schedulerOf(
      driverOf({ fetchBars }),
      fileOf(intent({
        selector: { kind: 'list', symbols: ['BAD:SYMBOL', 'BTCUSDT'], frozen: true },
      })),
      { warn },
    );

    await scheduler.tick();

    expect(fetchBars).toHaveBeenCalledTimes(1);
    expect(fetchBars.mock.calls[0]![0]).toMatchObject({ symbol: 'BTCUSDT' });
    expect(warn.mock.calls.some(([message]) => String(message).includes('BAD:SYMBOL'))).toBe(true);
  });

  it('session 装不下的 tf 被跳过，其余 tf 照常执行', async () => {
    const warn = vi.fn();
    const fetchBars = vi.fn(async (request: BarRequest) => barsBetween(request));
    const scheduler = schedulerOf(
      driverOf({
        fetchBars,
        // 1 小时 session 装不下 2h（`lastClosedBar` 会抛），5m 可以。
        calendar: { timezone: 'UTC', sessions: [{ open: '00:00', close: '01:00' }], holidays: [] },
      }),
      fileOf(intent({ target: { kind: 'latest', from: T0 + 9 * DAY }, tfs: ['5m', '2h'] })),
      { warn },
    );

    await scheduler.tick();

    expect(fetchBars).toHaveBeenCalledTimes(1);
    expect(fetchBars.mock.calls[0]![0]).toMatchObject({
      tf: '5m',
      from: T0 + 9 * DAY,
      to: T0 + 9 * DAY + 55 * 60_000,
    });
    expect(warn).toHaveBeenCalled();
  });
});
