import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDuration,
  displaySymbol,
  groupTasksByVenue,
  projectTasks,
} from '../../src/client/downloads-workspace.ts';
import type {
  CoverageSegmentView,
  IntentView,
  SeriesView,
  SuppressionView,
} from '../../src/client/downloads-api.ts';

const T0 = 1_767_225_600_000;
const DAY = 86_400_000;
const SYMBOL = 'BTCUSDT';

function covered(from: number, to: number): CoverageSegmentView {
  return { from, to, status: 'covered' };
}

function missing(from: number, to: number): CoverageSegmentView {
  return { from, to, status: 'missing' };
}

function intentView(overrides: Partial<IntentView> = {}): IntentView {
  return {
    id: 'in_1',
    venue: 'binance',
    marketType: 'usdm',
    target: { kind: 'range', from: T0, to: T0 + 10 * DAY },
    selector: { kind: 'list', symbols: [SYMBOL], frozen: true },
    kinds: ['trade'],
    tfs: ['1d'],
    createdAt: T0,
    startedAt: T0,
    state: 'running',
    degraded: 0,
    seriesTotal: 1,
    seriesDone: 0,
    coveragePct: 0,
    lastAttempt: { at: 300, outcome: 'error' },
    ...overrides,
  };
}

function seriesView(overrides: Partial<SeriesView> = {}): SeriesView {
  const symbol = overrides.symbol ?? SYMBOL;
  const kind = overrides.kind ?? 'trade';
  const tf = overrides.tf ?? '1d';
  return {
    seriesId: `binance:usdm:${symbol}:${kind}:${tf}`,
    venue: 'binance',
    marketType: 'usdm',
    symbol,
    kind,
    tf,
    parts: 1,
    tailRows: 0,
    bytes: 1_024,
    segments: [covered(T0, T0 + 10 * DAY)],
    wantedBy: [],
    ...overrides,
  };
}

function suppression(scope: SuppressionView['scope']): SuppressionView {
  return { scope, pausedAt: T0 };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value as Record<string, unknown>)) deepFreeze(item);
  }
  return value;
}

describe('displaySymbol', () => {
  it('解码 ccxt 路径编码，非法编码原样返回', () => {
    expect(displaySymbol('ACH%2FUSDT')).toBe('ACH/USDT');
    expect(displaySymbol('BAD%ZZ')).toBe('BAD%ZZ');
  });
});

describe('groupTasksByVenue', () => {
  it('同一 venue 的多个标的合成一张卡，进度按全组算、done 只进 active 之外的成员', () => {
    const tasks = projectTasks([
      intentView({ id: 'in_1', state: 'running', selector: { kind: 'all', symbols: ['AAA', 'BBB'], frozen: true } }),
    ], [
      seriesView({ symbol: 'AAA', segments: [covered(T0, T0 + 10 * DAY)] }),
      seriesView({ symbol: 'BBB', segments: [missing(T0, T0 + 5 * DAY), covered(T0 + 5 * DAY, T0 + 10 * DAY)] }),
    ], []);
    const groups = groupTasksByVenue(tasks);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.symbolCount).toBe(2);
    expect(groups[0]?.activeTasks).toHaveLength(1);
    expect(groups[0]?.seriesDone).toBe(1);
    expect(groups[0]?.coveragePct).toBeGreaterThan(0);
    expect(groups[0]?.coveragePct).toBeLessThan(100);
  });
});

describe('venue 全量进度', () => {
  it('首屏只加载了部分标的时，组进度用 Intent 的全量 seriesDone/Total，不用首屏行数冒充', () => {
    const intent = intentView({
      id: 'in_all',
      state: 'running',
      selector: { kind: 'all', symbols: ['AAA', 'BBB'], frozen: true },
      seriesTotal: 5224,
      seriesDone: 508,
      coveragePct: 9,
    });
    const tasks = projectTasks([intent], [
      seriesView({ symbol: 'AAA', segments: [covered(T0, T0 + 10 * DAY)] }),
    ], []);
    const groups = groupTasksByVenue(tasks, [intent]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.seriesTotal).toBe(5224);
    expect(groups[0]?.seriesDone).toBe(508);
    expect(groups[0]?.coveragePct).toBe(9);
  });
});

describe('projectTasks 聚合', () => {
  it('一条 Intent 多个标的 → 一标的一张卡，kinds/tfs 取自 Intent', () => {
    const tasks = projectTasks(
      [intentView({
        selector: { kind: 'list', symbols: ['BTCUSDT', 'ETHUSDT'], frozen: true },
        kinds: ['trade', 'markPrice'],
        tfs: ['1h', '1d'],
      })],
      [],
      [],
    );

    expect(tasks.map((task) => task.taskId)).toEqual([
      'task:binance:usdm:BTCUSDT',
      'task:binance:usdm:ETHUSDT',
    ]);
    const btc = tasks[0]!;
    expect(btc.venue).toBe('binance');
    expect(btc.marketType).toBe('usdm');
    expect(btc.symbol).toBe('BTCUSDT');
    expect(btc.intentIds).toEqual(['in_1']);
    expect(btc.kinds).toEqual(['trade', 'markPrice']);
    expect(btc.tfs).toEqual(['1h', '1d']);
    expect(btc.from).toBe(T0);
    expect(btc.to).toBe(T0 + 10 * DAY);
    expect(btc.seriesTotal).toBe(4);
    expect(btc.seriesDone).toBe(0);
    expect(btc.coveragePct).toBe(0);
    expect(btc.state).toBe('running');
  });

  it('全市场 Intent 整体 running 时，单卡覆盖完成就显示 done', () => {
    const intents = [intentView({
      id: 'in_all',
      state: 'running',
      target: { kind: 'latest', from: T0 },
      selector: { kind: 'all', symbols: ['BTCUSDT', 'ETHUSDT'], frozen: true },
      kinds: ['trade'],
      tfs: ['1d'],
      seriesTotal: 2,
      seriesDone: 0,
    })];
    const rows = [
      seriesView({ symbol: 'BTCUSDT', state: 'done', segments: [covered(T0, T0 + 10 * DAY)], wantedBy: [{ intentId: 'in_all', from: T0, to: null, target: 'latest' }] }),
      seriesView({ symbol: 'ETHUSDT', state: 'running', segments: [missing(T0, T0 + 10 * DAY)], wantedBy: [{ intentId: 'in_all', from: T0, to: null, target: 'latest' }] }),
    ];
    const tasks = projectTasks(intents, rows, []);
    expect(tasks.find((task) => task.symbol === 'BTCUSDT')?.state).toBe('done');
    expect(tasks.find((task) => task.symbol === 'ETHUSDT')?.state).toBe('running');
  });

  it('同一标的多个 Intent 合成一行，intentIds 按 createdAt 排序，kinds/tfs 取并集', () => {
    const older = intentView({
      id: 'in_old',
      createdAt: T0,
      kinds: ['trade'],
      tfs: ['1d'],
      target: { kind: 'range', from: T0, to: T0 + 5 * DAY },
      state: 'done',
      seriesTotal: 1,
      seriesDone: 1,
      coveragePct: 100,
    });
    const newer = intentView({
      id: 'in_new',
      createdAt: T0 + 1_000,
      kinds: ['trade', 'markPrice'],
      tfs: ['1h'],
      target: { kind: 'range', from: T0, to: T0 + 10 * DAY },
      state: 'running',
      seriesTotal: 2,
      seriesDone: 0,
      coveragePct: 0,
    });

    const tasks = projectTasks(
      // 故意倒序传入：输出顺序与 intentIds 排序都不能依赖入参顺序。
      [newer, older],
      [
        seriesView({ tf: '1d', lastTs: T0 + 5 * DAY, segments: [covered(T0, T0 + 5 * DAY)] }),
        seriesView({ tf: '1h', lastTs: T0 + 10 * DAY, segments: [missing(T0, T0 + 10 * DAY)] }),
      ],
      [],
    );

    expect(tasks).toHaveLength(1);
    const task = tasks[0]!;
    expect(task.intentIds).toEqual(['in_old', 'in_new']);
    expect(task.kinds).toEqual(['trade', 'markPrice']);
    expect(task.tfs).toEqual(['1h', '1d']);
    expect(task.seriesTotal).toBe(3);
    // 1d 已 covered；1h 与 markPrice 没有完成事实。
    expect(task.seriesDone).toBe(1);
    expect(task.coveragePct).toBe(33);
    expect(task.state).toBe('running');
    expect(task.from).toBe(T0);
    expect(task.to).toBe(T0 + 10 * DAY);
  });

  it('follow 的 selector 快照为空时靠 series 的 wantedBy 找到标的', () => {
    const follow = intentView({
      id: 'in_follow',
      target: { kind: 'follow', from: T0 },
      selector: { kind: 'all', symbols: [], frozen: false },
      state: 'live',
    });

    const tasks = projectTasks(
      [follow],
      [
        seriesView({
          symbol: 'ETHUSDT',
          kind: 'trade',
          tf: '1d',
          lastTs: T0 + 3 * DAY,
          segments: [covered(T0, T0 + 3 * DAY)],
          wantedBy: [{ intentId: 'in_follow', from: T0, to: null, target: 'follow' }],
        }),
        // wantedBy 落在没请求过的 tf 上：不扩张目标集合，也不产生卡片。
        seriesView({
          symbol: 'SOLUSDT',
          tf: '5m',
          wantedBy: [{ intentId: 'in_follow', from: T0, to: null, target: 'follow' }],
        }),
        // 别的市场的同名序列不是同一个标的。
        seriesView({
          symbol: 'XRPUSDT',
          venue: 'okx',
          wantedBy: [{ intentId: 'in_follow', from: T0, to: null, target: 'follow' }],
        }),
      ],
      [],
    );

    expect(tasks.map((task) => task.symbol)).toEqual(['ETHUSDT']);
    expect(tasks[0]!.state).toBe('live');
    // follow 没有有限终点：用该组已知的数据末端兜底。
    expect(tasks[0]!.to).toBe(T0 + 3 * DAY);
  });

  it('状态优先级 paused > blocked > failed > running > queued > live > done', () => {
    const states = ['paused', 'blocked', 'failed', 'running', 'queued', 'live', 'done'] as const;
    const all = states.map((state, index) => intentView({
      id: `in_${state}`,
      createdAt: T0 + index,
      state,
      ...(state === 'blocked' ? { reason: 'indexing' as const } : {}),
      selector: { kind: 'list', symbols: [SYMBOL], frozen: true },
    }));

    for (let cut = 0; cut < states.length; cut += 1) {
      const tasks = projectTasks(all.slice(cut), [], []);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.state).toBe(states[cut]);
      expect(tasks[0]!.reason).toBe(states[cut] === 'blocked' ? 'indexing' : undefined);
    }
  });

  it('blocked 的原因按 venue-unavailable > indexing > unsupported 取最高优先级', () => {
    const reasonOf = (reasons: readonly ('venue-unavailable' | 'indexing' | 'unsupported')[]): string | undefined => {
      const tasks = projectTasks(
        reasons.map((reason, index) => intentView({
          id: `in_${index}`,
          state: 'blocked',
          reason,
          selector: { kind: 'list', symbols: [SYMBOL], frozen: true },
        })),
        [],
        [],
      );
      return tasks[0]!.reason;
    };

    expect(reasonOf(['unsupported', 'indexing'])).toBe('indexing');
    expect(reasonOf(['indexing', 'venue-unavailable'])).toBe('venue-unavailable');
    expect(reasonOf(['unsupported'])).toBe('unsupported');
  });

  it('once 全 done 且没有 follow 才 done；follow 未追平仍是 running，追平才是 live', () => {
    const once = intentView({ id: 'in_once', target: { kind: 'range', from: T0, to: T0 + 10 * DAY }, state: 'done' });
    const row = seriesView({ segments: [covered(T0, T0 + 10 * DAY)] });

    const onlyOnce = projectTasks([once], [row], [])[0]!;
    expect(onlyOnce.state).toBe('done');
    expect(onlyOnce.seriesDone).toBe(1);
    expect(onlyOnce.coveragePct).toBe(100);

    const followLive = intentView({ id: 'in_follow', target: { kind: 'follow', from: T0 }, state: 'live' });
    expect(projectTasks([once, followLive], [row], [])[0]!.state).toBe('live');

    // follow 还缺数据时 host 报 running：这张卡不能因为 once 已经 done 就宣布 done。
    const followRunning = intentView({ id: 'in_follow', target: { kind: 'follow', from: T0 }, state: 'running' });
    expect(projectTasks([once, followRunning], [row], [])[0]!.state).toBe('running');
  });

  it('symbol / series / intent 级暂停都把成员 Intent 压成 paused，并压过 blocked 的原因', () => {
    const running = intentView({ id: 'in_1' });
    const blocked = intentView({ id: 'in_2', state: 'blocked', reason: 'indexing', selector: { kind: 'list', symbols: [SYMBOL], frozen: true } });

    const symbolScope = suppression({ kind: 'symbol', venue: 'binance', marketType: 'usdm', symbol: SYMBOL });
    expect(projectTasks([running], [seriesView()], [symbolScope])[0]!.state).toBe('paused');
    // 同一标的在别的市场不是同一条暂停。
    expect(projectTasks([running], [seriesView()], [suppression({
      kind: 'symbol', venue: 'okx', marketType: 'usdm', symbol: SYMBOL,
    })])[0]!.state).toBe('running');

    const seriesScope = suppression({ kind: 'series', seriesId: 'binance:usdm:BTCUSDT:trade:1d' });
    expect(projectTasks([running], [seriesView({
      wantedBy: [{ intentId: 'in_1', from: T0, to: T0 + 10 * DAY, target: 'range' }],
    })], [seriesScope])[0]!.state).toBe('paused');

    // 暂停压过 blocked：paused 的优先级在 host 里最高，原因要跟着消失。
    const intentScope = suppression({ kind: 'intent', intentId: 'in_2' });
    const paused = projectTasks([blocked], [], [intentScope])[0]!;
    expect(paused.state).toBe('paused');
    expect(paused.reason).toBeUndefined();
  });

  it('coveragePct 是各序列进度的算术平均，seriesTotal/Done 是求和', () => {
    const task = projectTasks(
      [intentView({
        kinds: ['trade', 'markPrice', 'indexPrice'],
        tfs: ['1d'],
      })],
      [
        seriesView({ kind: 'trade', tf: '1d', segments: [covered(T0, T0 + 10 * DAY)] }),
        seriesView({ kind: 'markPrice', tf: '1d', segments: [covered(T0, T0 + 5 * DAY), missing(T0 + 5 * DAY, T0 + 10 * DAY)] }),
        seriesView({ kind: 'indexPrice', tf: '1d', parts: 0, tailRows: 0, segments: [missing(T0, T0 + 10 * DAY)] }),
      ],
      [],
    )[0]!;

    expect(task.seriesTotal).toBe(3);
    expect(task.seriesDone).toBe(1);
    // (1 + 0.5 + 0) / 3
    expect(task.coveragePct).toBe(50);
  });

  it('verified-empty / closed 是核对过的空档，算完成不算缺口', () => {
    const task = projectTasks(
      [intentView()],
      [seriesView({
        segments: [
          covered(T0, T0 + 5 * DAY),
          { from: T0 + 5 * DAY, to: T0 + 8 * DAY, status: 'verified-empty' },
          { from: T0 + 8 * DAY, to: T0 + 10 * DAY, status: 'closed' },
        ],
      })],
      [],
    )[0]!;

    expect(task.seriesDone).toBe(1);
    expect(task.coveragePct).toBe(100);
  });

  it('任务与 Intent 的百分比一致：blocked 只关 done，不清零进度', () => {
    const row = seriesView({
      blockedBy: ['in_1'],
      segments: [covered(T0, T0 + 5 * DAY), missing(T0 + 5 * DAY, T0 + 10 * DAY)],
    });
    const task = projectTasks([intentView({ state: 'failed', coveragePct: 50, seriesDone: 0 })], [row], [])[0]!;

    expect(task.coveragePct).toBe(50);
    expect(task.seriesDone).toBe(0);
    expect(task.state).toBe('failed');
  });

  it('任务只在成员 Intent 命中 blockedBy 时才不把序列算完成', () => {
    const coveredRow = (blockedBy: readonly string[]): SeriesView => seriesView({
      blockedBy,
      segments: [covered(T0, T0 + 10 * DAY)],
    });

    const other = projectTasks([intentView({ id: 'in_1' })], [coveredRow(['in_other'])], [])[0]!;
    expect(other.seriesDone).toBe(1);
    expect(other.coveragePct).toBe(100);

    const own = projectTasks([intentView({ id: 'in_1', state: 'failed' })], [coveredRow(['in_1'])], [])[0]!;
    expect(own.seriesDone).toBe(0);
    expect(own.coveragePct).toBe(100);
  });

  it('resolvedTo 参与任务的已知终点（latest 完成之后不再往后追）', () => {
    const latest = intentView({
      id: 'in_latest',
      target: { kind: 'latest', from: T0 },
      resolvedTo: T0 + 4 * DAY,
      state: 'done',
    });
    expect(projectTasks([latest], [], [])[0]!.to).toBe(T0 + 4 * DAY);
  });

  it('keeps finishedAt only when every member Intent is done', () => {
    const tasks = projectTasks([
      intentView({ id: 'a', state: 'done', finishedAt: 200, startedAt: 10 }),
      intentView({ id: 'b', state: 'running', startedAt: 20 }),
    ], [
      seriesView({ wantedBy: [{ intentId: 'a', from: T0, to: T0 + 10 * DAY, target: 'range' }] }),
      seriesView({ wantedBy: [{ intentId: 'b', from: T0, to: T0 + 10 * DAY, target: 'range' }] }),
    ], []);
    expect(tasks[0]?.finishedAt).toBeUndefined();
    expect(tasks[0]?.startedAt).toBe(10);
    expect(tasks[0]?.lastAttempt).toMatchObject({ at: 300, outcome: 'error' });
  });

  it('全部 done 时 finishedAt 取最大值；detail 优先用已结算 Intent 的 detail', () => {
    const tasks = projectTasks([
      intentView({ id: 'a', state: 'done', startedAt: 30, finishedAt: 200, detail: '全部完成' }),
      intentView({ id: 'b', state: 'done', startedAt: 20, finishedAt: 400, detail: '后完成的这条' }),
    ], [], []);

    expect(tasks[0]?.startedAt).toBe(20);
    expect(tasks[0]?.finishedAt).toBe(400);
    expect(tasks[0]?.detail).toBe('全部完成');
  });

  it('没有 lastAttempt 时不编造字段', () => {
    const tasks = projectTasks([intentView({ id: 'a', state: 'running', lastAttempt: undefined })], [], []);
    expect(tasks[0] !== undefined && 'lastAttempt' in tasks[0]).toBe(false);
  });

  it('全部 done 且都没有结算 detail 时不回退到旧 attempt 文案', () => {
    const tasks = projectTasks([
      intentView({
        id: 'a', state: 'done', finishedAt: 200,
        lastAttempt: { at: 100, outcome: 'error', message: '旧的 429' },
      }),
    ], [], []);
    expect(tasks[0]?.detail).toBeUndefined();
  });

  it('成员都 done 但有一条没有 finishedAt 时不报完成时间（不拿覆盖推算）', () => {
    const tasks = projectTasks([
      intentView({ id: 'a', state: 'done', finishedAt: 200 }),
      intentView({ id: 'b', state: 'done' }),
    ], [], []);

    expect(tasks[0]?.finishedAt).toBeUndefined();
  });

  it('没有 settlement 时 detail 退回最近一次 attempt 的 message，lastAttempt 取 at 最大的一条', () => {
    const tasks = projectTasks([
      intentView({ id: 'a', lastAttempt: { at: 100, outcome: 'empty' } }),
      intentView({ id: 'b', lastAttempt: { at: 300, outcome: 'error', code: 'http-429', message: '请求过于频繁' } }),
    ], [], []);

    expect(tasks[0]?.finishedAt).toBeUndefined();
    expect(tasks[0]?.lastAttempt).toMatchObject({ at: 300, code: 'http-429' });
    expect(tasks[0]?.detail).toBe('请求过于频繁');
  });

  it('同一标的上没被请求过的序列（别的 tf）不把这张卡的时间范围撑大', () => {
    const task = projectTasks(
      [intentView({ target: { kind: 'range', from: T0, to: T0 + 5 * DAY }, tfs: ['1d'] })],
      [
        seriesView({ tf: '1d', lastTs: T0 + 5 * DAY, segments: [covered(T0, T0 + 5 * DAY)] }),
        // 1h 那条数据下到了很远，但它不属于这张卡请求的序列。
        seriesView({ tf: '1h', lastTs: T0 + 200 * DAY, segments: [covered(T0, T0 + 200 * DAY)] }),
      ],
      [],
    )[0]!;

    expect(task.seriesTotal).toBe(1);
    expect(task.to).toBe(T0 + 5 * DAY);
  });

  it('没有 Intent 认领的 series 不产生任务卡', () => {
    const tasks = projectTasks(
      [],
      [seriesView({ wantedBy: [{ intentId: 'in_missing', from: T0, to: null, target: 'latest' }] })],
      [],
    );
    expect(tasks).toEqual([]);
  });

  it('输出顺序稳定：按 venue/marketType/symbol 排序，与入参顺序无关', () => {
    const first = projectTasks(
      [
        intentView({ id: 'in_eth', selector: { kind: 'list', symbols: ['ETHUSDT'], frozen: true } }),
        intentView({ id: 'in_btc', selector: { kind: 'list', symbols: [SYMBOL], frozen: true } }),
      ],
      [],
      [],
    );
    const second = projectTasks(
      [
        intentView({ id: 'in_btc', selector: { kind: 'list', symbols: [SYMBOL], frozen: true } }),
        intentView({ id: 'in_eth', selector: { kind: 'list', symbols: ['ETHUSDT'], frozen: true } }),
      ],
      [],
      [],
    );

    expect(first.map((task) => task.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(second.map((task) => task.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
  });

  it('wire 形状：只含文档字段（blocked 时多一个 reason）', () => {
    const running = projectTasks([intentView({ id: 'in_1' })], [], [])[0]!;
    expect(Object.keys(running).sort()).toEqual([
      'coveragePct', 'from', 'intentIds', 'kinds', 'lastAttempt', 'marketType', 'seriesDone',
      'seriesTotal', 'startedAt', 'state', 'symbol', 'taskId', 'tfs', 'to', 'venue',
    ]);
    // 没有 settlement 就没有完成时间与终止原因：不能拿覆盖或 lastAttempt 编出来。
    expect('finishedAt' in running).toBe(false);
    expect('detail' in running).toBe(false);

    const blocked = projectTasks([intentView({ id: 'in_1', state: 'blocked', reason: 'venue-unavailable' })], [], [])[0]!;
    expect(blocked.reason).toBe('venue-unavailable');
  });

  it('不修改入参（深冻结后调用）', () => {
    const intents = deepFreeze([
      intentView({
        id: 'in_1',
        selector: { kind: 'list', symbols: ['BTCUSDT', 'ETHUSDT'], frozen: true },
        kinds: ['trade'],
        tfs: ['1d'],
      }),
      // 只落在 ETH 上：BTC 那张卡不该因为它的暂停也变成 paused。
      intentView({ id: 'in_2', createdAt: T0 + 1, selector: { kind: 'list', symbols: ['ETHUSDT'], frozen: true } }),
    ]);
    const rows = deepFreeze([
      seriesView({
        segments: [covered(T0, T0 + 10 * DAY)],
        wantedBy: [{ intentId: 'in_1', from: T0, to: T0 + 10 * DAY, target: 'range' }],
      }),
    ]);
    const suppressions = deepFreeze([suppression({ kind: 'intent', intentId: 'in_2' })]);

    const before = JSON.stringify({ intents, rows, suppressions });
    const tasks = projectTasks(intents, rows, suppressions);
    expect(JSON.stringify({ intents, rows, suppressions })).toBe(before);
    expect(tasks).toHaveLength(2);
    expect(tasks[0]!.intentIds).toEqual(['in_1']);
    expect(tasks[0]!.state).toBe('running');
    expect(tasks[1]!.intentIds).toEqual(['in_1', 'in_2']);
    expect(tasks[1]!.state).toBe('paused');
  });
});

describe('formatBytes', () => {
  it('按 1024 进位、十进制一位小数；字节整数不带小数', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.0 KiB');
    expect(formatBytes(1536)).toBe('1.5 KiB');
    expect(formatBytes(1024 ** 2)).toBe('1.0 MiB');
    expect(formatBytes(1.5 * 1024 ** 2)).toBe('1.5 MiB');
    expect(formatBytes(1024 ** 3)).toBe('1.0 GiB');
    expect(formatBytes(2 * 1024 ** 4)).toBe('2.0 TiB');
  });

  it('缺失或非法值给破折号，不冒充 0 B', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('formatDuration', () => {
  it('给下载页用的粗粒度时长：亚秒保留毫秒，之后是 s/m/h/d', () => {
    // 0 是「还没有用时」，不是「一毫秒」。
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(1)).toBe('1ms');
    expect(formatDuration(999)).toBe('999ms');
    expect(formatDuration(1_000)).toBe('1s');
    expect(formatDuration(59_000)).toBe('59s');
    expect(formatDuration(61_000)).toBe('1m 01s');
    expect(formatDuration(3_600_000)).toBe('1h 00m');
    expect(formatDuration(25 * 3_600_000)).toBe('1d 01h');
  });

  it('缺失或非法值给破折号', () => {
    expect(formatDuration(-1)).toBe('—');
    expect(formatDuration(Number.NaN)).toBe('—');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
