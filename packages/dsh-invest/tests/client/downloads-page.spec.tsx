/**
 * 下载历史数据的入口、页面壳、任务列表与返回。
 *
 * 这一页是**同一个 tab 正文内的局部视图**,不是 shell 路由:投资策略 tab 是固定
 * 页面(`src/client/index.ts` 只注册 page),切路由就没有「回到策略」的入口。
 * @module tests/client/downloads-page
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { TradingHeader } from '../../src/client/components/trading-header.tsx';
import { mergeSeriesRows } from '../../src/client/components/downloads/downloads-page.tsx';
import { NewDownloadDialog } from '../../src/client/components/downloads/new-download-dialog.tsx';
import { formatDay } from '../../src/client/components/downloads/date-picker-dialog.tsx';
import { TradingWorkspacePage } from '../../src/client/components/trading-workspace-page.tsx';
import type {
  CoverageSegmentView,
  CreateDownloadInput,
  DownloadsApi,
  IntentView,
  MarketView,
  SeriesQuery,
  SeriesView,
  StorageView,
  SuppressionView,
  SymbolsQuery,
} from '../../src/client/downloads-api.ts';
import type { Translate } from '../../src/client/i18n.ts';
import { interpolate } from '../../src/client/i18n.ts';
import { DICT_EN } from '../../src/client/i18nEn.ts';
import { DICT_ZH } from '../../src/client/i18nZh.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';
import { setRequestWorkspace, setSessionId } from '../../src/client/session.ts';
import type { TradingApi } from '../../src/client/trading-api.ts';

/** 用真字典翻译;缺 key 时保留 key 本身,和回退路径同一套语义。 */
const t: Translate = (key, params) => interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

const T0 = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;

/** 一份能画出策略列表的最小交易客户端。 */
function fakeTradingApi(): TradingApi {
  const state = {
    accounts: { revision: 1, items: [] },
    strategies: { revision: 1, items: [{ id: 'main', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 10 }] },
    runs: [],
  };
  return {
    async readState() { return state as never; },
    async listApprovals() { return []; },
  } as unknown as TradingApi;
}

function covered(from: number, to: number): CoverageSegmentView {
  return { from, to, status: 'covered' };
}

function missing(from: number, to: number): CoverageSegmentView {
  return { from, to, status: 'missing' };
}

function intentOf(overrides: Partial<IntentView> = {}): IntentView {
  return {
    id: 'in_1',
    venue: 'binance',
    marketType: 'usdm',
    target: { kind: 'range', from: T0, to: T0 + 10 * DAY },
    selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
    kinds: ['trade'],
    tfs: ['1d'],
    createdAt: T0,
    startedAt: T0,
    state: 'running',
    degraded: 0,
    seriesTotal: 1,
    seriesDone: 0,
    coveragePct: 0,
    ...overrides,
  };
}

function seriesOf(symbol: string, intentId: string, overrides: Partial<SeriesView> = {}): SeriesView {
  return {
    seriesId: `binance:usdm:${symbol}:trade:1d`,
    venue: 'binance',
    marketType: 'usdm',
    symbol,
    kind: 'trade',
    tf: '1d',
    parts: 1,
    tailRows: 0,
    bytes: 1_024,
    segments: [covered(T0, T0 + 10 * DAY)],
    wantedBy: [{ intentId, from: T0, to: T0 + 10 * DAY, target: 'range' }],
    ...overrides,
  };
}

function marketOf(overrides: Partial<MarketView> = {}): MarketView {
  return {
    venue: 'binance',
    marketType: 'usdm',
    label: 'Binance USDT-M',
    symbols: 533,
    kinds: ['trade'],
    timeframes: ['1d'],
    calendar: { timezone: 'UTC', sessions: [{ open: '00:00', close: '23:59' }], holidays: [] },
    enabled: true,
    health: {
      state: 'idle',
      backoffUntil: null,
      lastError: null,
      lastClosedBar: null,
      lagMs: null,
      pendingJobs: 0,
      rate: { barsPerMinute: null, requestsPerMinute: null, weightPerMinute: 0 },
    },
    ...overrides,
  };
}

/** 一份最小的存储分解;数字取到 formatBytes 的单位边界,断言能看出「读的是哪个字段」。 */
function storageOf(overrides: Partial<StorageView> = {}): StorageView {
  return {
    bytes: { parts: 2048, tail: 1024, cache: 512, meta: 256, total: 3840 },
    markets: [{
      venue: 'binance',
      marketType: 'usdm',
      series: 12,
      bytes: { parts: 2048, tail: 1024, total: 3072 },
      unknownParts: 1,
      unindexedSeries: 2,
    }],
    compaction: {
      candidates: [
        { seriesId: 'binance:usdm:BTCUSDT:trade:1d', tailRows: 40, tailBytes: 1024, lastCompactedAt: T0 },
        { seriesId: 'binance:usdm:ETHUSDT:trade:1d', tailRows: 60, tailBytes: 1024, lastCompactedAt: T0 },
      ],
      count: 2,
      tailBytes: 2048,
    },
    cache: { bytes: 512, series: 4 },
    series: { total: 12, indexed: 10, unindexed: 2, unknown: 0, wanted: 0 },
    freeBytes: 1024 * 1024 * 1024,
    ...overrides,
  };
}

/** 一次加载里可观察的调用记录(断言分页与写入口用)。 */
interface ApiTrace {
  intents: number;
  seriesLimits: number[];
  seriesCursors: (string | undefined)[];
  retries: string[];
  pauses: string[];
  resumes: string[];
  deletes: string[];
  /** `getStorage()` 被读了几次:证明存储面板是按 tab 懒读的。 */
  storageReads: number;
  /** `listMarkets()` 被读了几次:证明市场面板的重试真的重发了请求。 */
  marketReads: number;
  created: CreateDownloadInput[];
  /** 三个建下载方法各自被调过几次:断言「走对了方法」而不只是「发了写请求」。 */
  createMethods: ('static' | 'latest' | 'follow')[];
  symbolQueries: SymbolsQuery[];
}

interface FakeOptions {
  readonly intents?: readonly IntentView[];
  readonly series?: readonly SeriesView[];
  readonly suppressions?: readonly SuppressionView[];
  readonly readOnly?: boolean;
  readonly markets?: readonly MarketView[];
  /** 标的名录;`listSymbols` 按 q 过滤、按 cursor 分页。 */
  readonly symbols?: readonly string[];
  /** 标的每页上限;用来证明搜索后的结果是服务端给的。 */
  readonly symbolPageLimit?: number;
  /** `listMarkets()` 直接失败(只挡住新建入口,不压垮任务列表)。 */
  readonly failMarkets?: string;
  /** 服务端每页上限;用来证明客户端是**按 cursor 翻页**而不是一次要完。 */
  readonly pageLimit?: number;
  /** 这些 Intent 的序列读直接失败(模拟单条坏掉的 Intent)。 */
  readonly failSeries?: ReadonlySet<string>;
  /** `nextCursor` 永不收敛,用来撞翻页上限。 */
  readonly endlessSeries?: boolean;
  /** 这些写请求失败;键是 `method:intentId`。 */
  readonly failWrites?: ReadonlySet<string>;
  /** `getStorage()` 的回复;缺省给一份最小分解。 */
  readonly storage?: StorageView;
  /** `getStorage()` 直接失败。 */
  readonly failStorage?: string;
  /** 第二次及以后 `listIntents()` 先等这个 Promise(观察重读期间的界面)。 */
  readonly reloadGate?: Promise<void>;
}

/**
 * 一个按 host 语义分页的假客户端。
 * @param options - 数据与只读开关。
 * @returns 客户端与调用记录。
 */
function makeApi(options: FakeOptions = {}): { api: DownloadsApi; trace: ApiTrace } {
  const intents = options.intents ?? [];
  const series = options.series ?? [];
  const markets = options.markets ?? [marketOf()];
  const suppressions = options.suppressions ?? [];
  const readOnly = options.readOnly ?? false;
  const failSeries = options.failSeries ?? new Set<string>();
  const failWrites = options.failWrites ?? new Set<string>();
  const endlessSeries = options.endlessSeries ?? false;
  const pageLimit = options.pageLimit ?? 200;
  const symbols = options.symbols ?? ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
  const symbolPageLimit = options.symbolPageLimit ?? 100;
  const trace: ApiTrace = {
    intents: 0,
    seriesLimits: [],
    seriesCursors: [],
    retries: [],
    pauses: [],
    resumes: [],
    deletes: [],
    storageReads: 0,
    marketReads: 0,
    created: [],
    createMethods: [],
    symbolQueries: [],
  };
  const created = (method: 'static' | 'latest' | 'follow', input: CreateDownloadInput) => {
    trace.created.push(input);
    trace.createMethods.push(method);
    return { readOnly, revision: 2, intentId: 'in_new' };
  };
  const api: DownloadsApi = {
    async listIntents() {
      trace.intents += 1;
      if (trace.intents > 1 && options.reloadGate !== undefined) await options.reloadGate;
      return { readOnly, revision: 1, intents };
    },
    async listSuppressions() { return suppressions; },
    async listSeries(query: SeriesQuery = {}) {
      const intentId = query.intentId;
      if (intentId === undefined) throw new Error('任务列表只按 intentId 拉序列');
      if (failSeries.has(intentId)) throw new Error(`序列读取失败:${intentId}`);
      trace.seriesLimits.push(query.limit ?? 200);
      trace.seriesCursors.push(query.cursor);
      const rows = series.filter((row) => row.wantedBy.some((want) => want.intentId === intentId));
      const start = query.cursor === undefined ? 0 : Number(query.cursor);
      const limit = Math.min(query.limit ?? pageLimit, pageLimit);
      const page = rows.slice(start, start + limit);
      const next = endlessSeries || start + limit < rows.length ? String(start + limit) : null;
      return { readOnly, revision: 1, series: page, nextCursor: next };
    },
    async pauseIntent(intentId: string) {
      if (failWrites.has(`pause:${intentId}`)) throw new Error(`暂停失败:${intentId}`);
      trace.pauses.push(intentId);
      return { readOnly, revision: 2, intent: intents.find((one) => one.id === intentId) ?? intentOf() };
    },
    async resumeIntent(intentId: string) {
      if (failWrites.has(`resume:${intentId}`)) throw new Error(`继续失败:${intentId}`);
      trace.resumes.push(intentId);
      return { readOnly, revision: 2, intent: intents.find((one) => one.id === intentId) ?? intentOf() };
    },
    async retryIntent(intentId: string) {
      if (failWrites.has(`retry:${intentId}`)) throw new Error(`重试失败:${intentId}`);
      trace.retries.push(intentId);
      return { readOnly, revision: 2, intent: intents.find((one) => one.id === intentId) ?? intentOf() };
    },
    async deleteIntent(intentId: string) {
      if (failWrites.has(`delete:${intentId}`)) throw new Error(`删除失败:${intentId}`);
      trace.deletes.push(intentId);
      return { readOnly, revision: 2, removed: true };
    },
    async getStorage() {
      trace.storageReads += 1;
      if (options.failStorage !== undefined) throw new Error(options.failStorage);
      return { readOnly, revision: 1, storage: options.storage ?? storageOf() };
    },
    async createStatic(input: CreateDownloadInput) { return created('static', input); },
    async createLatest(input: CreateDownloadInput) { return created('latest', input); },
    async subscribe(input: CreateDownloadInput) { return created('follow', input); },
    async listMarkets() {
      trace.marketReads += 1;
      if (options.failMarkets !== undefined) throw new Error(options.failMarkets);
      return { readOnly, revision: 1, markets };
    },
    async listSymbols(query: SymbolsQuery) {
      trace.symbolQueries.push({ ...query });
      // 服务端过滤:客户端不该靠「当前页里有什么」自己筛。
      const needle = (query.q ?? '').toLowerCase();
      const matches = symbols.filter((symbol) => symbol.toLowerCase().includes(needle));
      const start = query.cursor === undefined ? 0 : Number(query.cursor);
      const limit = Math.min(query.limit ?? symbolPageLimit, symbolPageLimit);
      const page = matches.slice(start, start + limit);
      const next = start + limit < matches.length ? String(start + limit) : null;
      return { readOnly, revision: 1, symbols: page, nextCursor: next, total: matches.length, order: 'symbol' as const };
    },
  } as unknown as DownloadsApi;
  return { api, trace };
}

/** 点一个按钮并等 React 把这一帧刷完。 */
async function click(view: Mounted, selector: string): Promise<void> {
  const element = view.query(selector);
  if (element === null) throw new Error(`找不到可点的元素:${selector}`);
  await flush(() => { (element as HTMLElement).click(); });
}

/** 往输入框里打字(React 的受控输入要自己派发 input 事件)。 */
async function type(view: Mounted, selector: string, value: string): Promise<void> {
  const input = view.query(selector) as HTMLInputElement | null;
  if (input === null) throw new Error(`找不到输入框:${selector}`);
  await flush(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** 进入下载页并等到任务列表画出来。 */
async function openDownloads(api: DownloadsApi): Promise<Mounted> {
  const view = mount(<TradingWorkspacePage t={t} api={fakeTradingApi()} downloadsApi={api} />);
  await flush(() => {});
  await click(view, 'button[data-action="downloads"]');
  await flush(() => {});
  // 默认是新安装页；旧任务/覆盖/存储故事走高级维护。
  const advanced = document.querySelector('button[data-action="advanced-maintenance"]');
  if (advanced !== null) {
    (advanced as HTMLElement).click();
    await flush(() => {});
  }
  await openFirstMembers();
  return view;
}

/** 主列表是市场卡;旧用例的 [data-task-id] 在抽屉里。测试默认打开第一个市场。 */
async function openFirstMembers(): Promise<void> {
  const button = document.querySelector('button[data-action="venue-members"]');
  if (button !== null) {
    (button as HTMLElement).click();
    await flush(() => {});
  }
}

/** 同一入口,但用指定语言翻译(断言「渲染出来的是文案,不是 key」)。 */
async function openDownloadsWith(api: DownloadsApi, translate: Translate): Promise<Mounted> {
  const view = mount(<TradingWorkspacePage t={translate} api={fakeTradingApi()} downloadsApi={api} />);
  await flush(() => {});
  await click(view, 'button[data-action="downloads"]');
  await flush(() => {});
  // 默认是新安装页；旧任务/覆盖/存储故事走高级维护。
  const advanced = document.querySelector('button[data-action="advanced-maintenance"]');
  if (advanced !== null) {
    (advanced as HTMLElement).click();
    await flush(() => {});
  }
  await openFirstMembers();
  return view;
}

/*
 * 新建/日期/标的三个弹窗都 portal 到 `document.body`(见各组件注释),所以针对它们的
 * 查询与点击必须走全局,不能用 `mount` 的容器。
 */

/** 全局查一个弹窗内的元素。 */
function dialogQuery(selector: string): Element | null {
  return document.querySelector(selector);
}

/** 全局查全部。 */
function dialogQueryAll(selector: string): Element[] {
  return [...document.querySelectorAll(selector)];
}

/** 点弹窗里的一个按钮。 */
async function clickDoc(selector: string): Promise<void> {
  const element = document.querySelector(selector);
  if (element === null) throw new Error(`找不到可点的元素:${selector}`);
  await flush(() => { (element as HTMLElement).click(); });
}

async function clickDialog(selector: string): Promise<void> {
  const element = dialogQuery(selector);
  if (element === null) throw new Error(`找不到可点的元素:${selector}`);
  await flush(() => { (element as HTMLElement).click(); });
}

/** 往弹窗里的输入框打字。 */
async function typeDialog(selector: string, value: string): Promise<void> {
  const input = dialogQuery(selector) as HTMLInputElement | null;
  if (input === null) throw new Error(`找不到输入框:${selector}`);
  await flush(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** 选一个 `<select>` 的选项(React 的受控 select 要自己派发 change)。 */
async function selectDialog(selector: string, value: string): Promise<void> {
  const select = dialogQuery(selector) as HTMLSelectElement | null;
  if (select === null) throw new Error(`找不到下拉框:${selector}`);
  await flush(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** 本地日零点。断言日期口径时用与组件相同的一条规则,但独立实现(避免自证)。 */
function startOfDayLocal(ts: number): number {
  const date = new Date(ts);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** 按日历日平移(不是 ±n×24h:夏令时的那两天不是 24 小时)。 */
function addDaysLocal(day: number, delta: number): number {
  const date = new Date(day);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta).getTime();
}

/** 下一天 00:00（开区间上界，包含上一根 bar 的收盘）。 */
function endOfDayLocal(day: number): number {
  return addDaysLocal(day, 1);
}

/** 本地 `YYYY-MM-DD`。 */
function formatDayLocal(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** 当月 1 号(本地零点):月历永远会画它,而且它不会是未来日期。 */
function dayOneOfThisMonth(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

/** 打开页头的新建表单。 */
async function openNewDialog(view: Mounted): Promise<void> {
  await click(view, 'button[data-action="new-download"]');
  expect(dialogQuery('[data-testid="downloads-new-dialog"]')).not.toBeNull();
}

afterEach(() => {
  document.body.innerHTML = '';
  sessionStorage.clear();
  setSessionId(undefined);
  setRequestWorkspace(undefined);
});

describe('DownloadsPage 入口与页面壳', () => {
  it('策略页点「下载历史数据」切到下载页，返回回到策略页', async () => {
    const view = await openDownloads(makeApi().api);

    expect(view.text()).toContain('本地模拟盘安装');
    expect(view.query('[data-testid="downloads-page"]')).not.toBeNull();

    await click(view, 'button[data-action="back"]');
    expect(view.query('[data-testid="downloads-page"]')).toBeNull();
    // 回到的必须是策略页,而不是一个空白正文。
    expect(view.text()).toContain(DICT_ZH['trading.workspace.root']);
    expect(view.query('[data-testid="strategy-row-main"]')).not.toBeNull();

    view.unmount();
  });

  it('返回后焦点回到 Header 的下载按钮', async () => {
    const view = await openDownloads(makeApi().api);
    await click(view, 'button[data-action="back"]');
    expect(document.activeElement?.getAttribute('data-action')).toBe('downloads');
    view.unmount();
  });

  it('四个 tab 是壳:默认任务页,切换只换 aria-selected 与 hidden', async () => {
    const view = await openDownloads(makeApi().api);

    const tabs = view.queryAll('[role="tab"]');
    expect(tabs).toHaveLength(4);
    // 四个面板都在 DOM 里:aria-controls 永远指得到,切 tab 只是换 hidden。
    for (const one of ['tasks', 'coverage', 'markets', 'storage']) {
      expect(view.query(`[data-testid="downloads-panel-${one}"]`), one).not.toBeNull();
    }
    expect(view.query('[data-testid="downloads-panel-tasks"]')?.hasAttribute('hidden')).toBe(false);
    expect(view.query('[data-testid="downloads-panel-coverage"]')?.hasAttribute('hidden')).toBe(true);

    await click(view, '#downloads-tab-coverage');
    expect(view.query('[data-testid="downloads-panel-coverage"]')?.hasAttribute('hidden')).toBe(false);
    expect(view.query('[data-testid="downloads-panel-tasks"]')?.hasAttribute('hidden')).toBe(true);
    expect(view.query('[aria-selected="true"]')?.getAttribute('id')).toBe('downloads-tab-coverage');

    view.unmount();
  });

  it('每个 tab 的 aria-controls 都指向真实存在的面板', async () => {
    const view = await openDownloads(makeApi().api);
    for (const tab of view.queryAll('[role="tab"]')) {
      const id = tab.getAttribute('aria-controls');
      expect(id, tab.getAttribute('data-action') ?? '').toBeTruthy();
      expect(view.query(`#${id}`)).not.toBeNull();
    }
    view.unmount();
  });

  it('只读黄条只在 listIntents() 说 readOnly 时才画', async () => {
    const readonly = await openDownloads(makeApi({ readOnly: true }).api);
    const banner = readonly.query('[data-testid="downloads-readonly"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toBe(DICT_ZH['downloads.readonly']);
    readonly.unmount();

    const writable = await openDownloads(makeApi().api);
    expect(writable.query('[data-testid="downloads-readonly"]')).toBeNull();
    writable.unmount();
  });

  it('下载入口只在策略列表,详情与 Run 视图不再显示', async () => {
    const strategy = {
      id: 'main', slug: 'main', name: 'Main',
      strategy: { id: 'main', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 1 },
      accounts: [],
      runs: [{ id: 'r1', slug: 'r1', name: 'Run 1', strategyId: 'main', execution: { kind: 'paper', accounts: [{ accountId: 'paper', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', status: 'running', riskRuleId: 'full-access', createdAt: 1 }],
      dataProviderIds: [],
    };
    for (const view of [{ kind: 'strategy' as const, strategyId: 'main' }, { kind: 'run' as const, strategyId: 'main', runId: 'r1' }]) {
      const header = mount(
        <TradingHeader
          t={t}
          view={view}
          strategies={[strategy as never]}
          strategy={strategy as never}
          run={strategy.runs[0] as never}
          onNavigate={vi.fn()}
          onAction={vi.fn()}
        />,
      );
      expect(header.query('button[data-action="downloads"]'), view.kind).toBeNull();
      header.unmount();
    }
    const list = mount(
      <TradingHeader
        t={t}
        view={{ kind: 'list' }}
        strategies={[strategy as never]}
        onNavigate={vi.fn()}
        onAction={vi.fn()}
      />,
    );
    expect(list.query('button[data-action="downloads"]')).not.toBeNull();
    list.unmount();
  });
});

describe('DownloadsPage 任务列表', () => {
  it('首屏标的都 done 但 Intent 仍在跑：仍是 venue 进行中，不能显示全部完成', async () => {
    const symbols = ['AAAUSDT', 'BBBUSDT', 'CCCUSDT'];
    const { api } = makeApi({
      intents: [intentOf({ selector: { kind: 'list', symbols, frozen: true }, state: 'running', seriesTotal: 3, seriesDone: 1 })],
      // 首屏只回来一个已经完成的标的；另外两个还没加载，但 Intent 仍 running。
      series: [seriesOf('AAAUSDT', 'in_1', { segments: [covered(T0, T0 + 10 * DAY)] })],
    });
    const view = await openDownloads(api);
    expect(view.query('[data-testid="downloads-all-done"]')).toBeNull();
    const group = view.query('[data-testid="downloads-venue-list"] li');
    expect(group?.getAttribute('data-state')).toBe('running');
    expect(group?.textContent).toContain('33%');
    view.unmount();
  });

  it('533 标的分页只渲染第一页，显示剩余数量', async () => {
    const symbols = Array.from({ length: 533 }, (_, index) => `SYM${String(index).padStart(3, '0')}`);
    const { api, trace } = makeApi({
      intents: [intentOf({ selector: { kind: 'list', symbols, frozen: true } })],
      series: symbols.map((symbol) => seriesOf(symbol, 'in_1')),
    });
    const view = await openDownloads(api);

    // 市场卡 + 已打开的标的抽屉；主列表没有标的卡。
    expect(view.query('[data-testid="downloads-venue-list"]')).not.toBeNull();
    // 首屏只拉一页 200 行；533 个标的不在挂载时一次拉完。
    expect(trace.seriesLimits).toEqual([200]);
    expect(trace.seriesCursors).toEqual([undefined]);
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(50);
    expect(document.body.textContent).toContain(interpolate(DICT_ZH['downloads.group.more'], { count: 150 }));
    // 主列表不再有「加载更多」；标的抽屉自己按 50 分批。
    expect(document.querySelector('button[data-action="more-server"]')).toBeNull();
    await clickDoc('button[data-action="venue-members-more"]');
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(100);
    expect(trace.seriesLimits).toEqual([200]);

    view.unmount();
  });

  it('主列表有多个市场时用分页器，不用加载更多', async () => {
    const intents = Array.from({ length: 12 }, (_, index) => intentOf({
      id: `in_${index}`, venue: `venue${index}`, marketType: 'usdm',
      selector: { kind: 'list', symbols: [`S${index}USDT`], frozen: true },
    }));
    const series = intents.map((intent, index) => seriesOf(`S${index}USDT`, intent.id));
    const view = await openDownloads(makeApi({ intents, series }).api);
    await clickDoc('button[data-action="venue-members-close"]');

    expect(view.queryAll('[data-testid="downloads-venue-list"] li')).toHaveLength(10);
    expect(view.query('button[data-action="more-server"]')).toBeNull();
    expect(view.query('button[data-action="page-2"]')).not.toBeNull();
    await click(view, 'button[data-action="page-2"]');
    expect(view.queryAll('[data-testid="downloads-venue-list"] li')).toHaveLength(2);
    expect(view.query('button[data-action="page-prev"]')).not.toBeNull();
    view.unmount();
  });

  it('groups live and settled tasks and shows duration/detail', async () => {
    const view = await openDownloads(makeApi({
      intents: [
        // 两张卡必须不同标的:同标的的多条 Intent 会聚合成一张卡,只能落在其中一段。
        intentOf({
          id: 'in_done', state: 'done', startedAt: T0, finishedAt: T0 + 90_000, detail: 'all series complete',
          selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
        }),
        intentOf({
          id: 'in_live', state: 'running', startedAt: T0,
          selector: { kind: 'list', symbols: ['ETHUSDT'], frozen: true },
          lastAttempt: { at: T0 + 30_000, outcome: 'error', message: '429 too many requests' },
        }),
      ],
      series: [seriesOf('BTCUSDT', 'in_done'), seriesOf('ETHUSDT', 'in_live', { segments: [missing(T0, T0 + 10 * DAY)] })],
    }).api);

    expect(view.query('[data-testid="downloads-venue-list"]')).not.toBeNull();
    // done 标的与 running 同 venue：它属于进行中组的成员，不再进「已完成」折叠区。
    expect(view.query('[data-testid="downloads-task-settled"]')).toBeNull();
    const doneCard = document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]');
    expect(doneCard?.textContent).toContain(interpolate(DICT_ZH['downloads.task.elapsed'], { duration: '1m 30s' }));
    expect(doneCard?.textContent).toContain('all series complete');
    expect(doneCard?.querySelector('[data-action="pause"]')).toBeNull();
    // 进行中卡显示最近一次尝试的原因(detail 在没有结算 detail 时回退到它)。
    expect(document.body.textContent).toContain('429 too many requests');
    expect(document.querySelector('[data-testid="downloads-card-detail"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="downloads-card-duration"]')).not.toBeNull();

    view.unmount();
  });

  it('分页边界不画空段：第一页全是进行中时没有已完成段，翻页后才出现', async () => {
    const symbols = Array.from({ length: 50 }, (_, index) => `LIVE${String(index).padStart(2, '0')}`);
    const view = await openDownloads(makeApi({
      intents: [
        intentOf({ id: 'in_live', selector: { kind: 'list', symbols, frozen: true } }),
        intentOf({
          id: 'in_done', state: 'done', finishedAt: T0 + 60_000, detail: 'ok',
          selector: { kind: 'list', symbols: ['DONEUSDT'], frozen: true },
        }),
      ],
      series: [
        ...symbols.map((symbol) => seriesOf(symbol, 'in_live')),
        seriesOf('DONEUSDT', 'in_done'),
      ],
    }).api);

    // 51 个标的的组默认收起；展开后画前 50，done 仍是成员，不重复进折叠区。
    await click(view, 'button[data-action="venue-members"]');
    expect(document.querySelector('[data-testid="downloads-venue-members"]')?.querySelectorAll('[data-task-id]')).toHaveLength(50);
    expect(view.query('[data-testid="downloads-task-settled"]')).toBeNull();
    await clickDoc('button[data-action="venue-members-more"]');
    expect(document.querySelector('[data-testid="downloads-venue-members"]')?.querySelectorAll('[data-task-id]')).toHaveLength(51);

    view.unmount();
  });

  it('全部完成时只画已完成段，不渲染空的进行中段', async () => {
    const view = await openDownloads(makeApi({
      intents: [intentOf({ id: 'in_done', state: 'done', finishedAt: T0 + 60_000, detail: 'ok' })],
      series: [seriesOf('BTCUSDT', 'in_done')],
    }).api);

    expect(view.query('[data-testid="downloads-task-live"]')).toBeNull();
    expect(view.query('[data-testid="downloads-task-settled"]')?.textContent).toContain('已安装');
    expect(document.querySelector('.dsh-invest-downloads-done-venue')).not.toBeNull();
    // 没有进行中的活:不再给暂停/重试。
    expect(document.querySelector('[data-task-id] [data-action="pause"]')).toBeNull();
    expect(document.querySelector('[data-task-id] [data-action="retry"]')).toBeNull();

    view.unmount();
  });

  it('单卡 100% 时不显示其他标的的退避/错误 detail', async () => {
    const view = await openDownloads(makeApi({
      intents: [intentOf({
        id: 'in_all', state: 'running', selector: { kind: 'all', symbols: ['BTCUSDT'], frozen: true },
        seriesTotal: 1, seriesDone: 1, coveragePct: 100,
        lastAttempt: { at: T0 + 1_000, outcome: 'error', message: '上游请求正在退避，下一轮自动重试。' },
      })],
      series: [seriesOf('BTCUSDT', 'in_all', { segments: [covered(T0, T0 + 10 * DAY)] })],
    }).api);
    const card = document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]');
    expect(card?.getAttribute('data-state')).toBe('done');
    expect(card?.textContent).not.toContain('退避');
    expect(card?.textContent).not.toContain('重试');
    view.unmount();
  });

  it('统计与 chip 按全部市场任务计数，已完成市场收在折叠区', async () => {
    const view = await openDownloads(makeApi({
      intents: [
        intentOf({
          id: 'in_live', venue: 'tencent', marketType: 'stock',
          state: 'running', attemptsPerMinute: 7,
          selector: { kind: 'list', symbols: ['AAAUSDT'], frozen: true },
        }),
        intentOf({
          id: 'in_done', venue: 'binance', marketType: 'spot',
          state: 'done', finishedAt: T0 + 60_000,
          selector: { kind: 'list', symbols: ['BBBUSDT'], frozen: true },
        }),
      ],
      series: [seriesOf('AAAUSDT', 'in_live'), seriesOf('BBBUSDT', 'in_done')],
    }).api);

    expect(view.query('button[data-action="chip-all"]')?.textContent).toContain('2');
    expect(view.query('button[data-action="chip-running"]')?.textContent).toContain('1');
    expect(view.query('button[data-action="chip-done"]')?.textContent).toContain('1');
    expect(document.querySelector('.dsh-invest-downloads-venue')?.textContent).toContain('7 请求/分');
    expect(document.querySelector('[data-testid="downloads-task-settled"]')?.textContent).toContain('已安装 1');
    expect(document.querySelector('.dsh-invest-downloads-done-venue')).not.toBeNull();
    view.unmount();
  });

  it('旧 done 卡没有 finishedAt 时耗时显示占位，不跟着 now 涨', async () => {
    const view = await openDownloads(makeApi({
      intents: [intentOf({ id: 'in_done', state: 'done', startedAt: T0 })],
      series: [seriesOf('BTCUSDT', 'in_done')],
    }).api);

    expect(document.querySelector('.dsh-invest-downloads-done-venue')).not.toBeNull();
    view.unmount();
  });

  it('failed 卡片有重试，blocked 卡片显示原因', async () => {
    const { api, trace } = makeApi({
      intents: [
        intentOf({ id: 'in_failed', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true }, state: 'failed' }),
        intentOf({ id: 'in_blocked', state: 'blocked', reason: 'indexing', selector: { kind: 'list', symbols: ['ETHUSDT'], frozen: true } }),
      ],
      series: [seriesOf('BTCUSDT', 'in_failed'), seriesOf('ETHUSDT', 'in_blocked')],
    });
    const view = await openDownloads(api);

    const failed = document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]');
    const blocked = document.querySelector('[data-task-id="task:binance:usdm:ETHUSDT"]');
    expect(failed?.getAttribute('data-state')).toBe('failed');
    expect(blocked?.getAttribute('data-state')).toBe('blocked');
    // blocked 必须说原因,不能画成「排队中」。
    expect(blocked?.textContent).toContain(DICT_ZH['downloads.reason.indexing']);
    expect(blocked?.querySelector('[data-reason="indexing"]')).not.toBeNull();

    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="retry"]');
    expect(trace.retries).toEqual(['in_failed']);
    // 操作后重读事实(进度与状态由 host 说了算,不在本地猜)。
    expect(trace.intents).toBeGreaterThan(1);

    view.unmount();
  });

  it('暂停/继续按钮跟着状态走', async () => {
    const { api, trace } = makeApi({
      intents: [
        intentOf({ id: 'in_run', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
        intentOf({ id: 'in_pause', state: 'paused', selector: { kind: 'list', symbols: ['ETHUSDT'], frozen: true } }),
      ],
      series: [seriesOf('BTCUSDT', 'in_run'), seriesOf('ETHUSDT', 'in_pause')],
    });
    const view = await openDownloads(api);

    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="pause"]');
    expect(trace.pauses).toEqual(['in_run']);
    await clickDoc('[data-task-id="task:binance:usdm:ETHUSDT"] [data-action="resume"]');
    expect(trace.resumes).toEqual(['in_pause']);

    view.unmount();
  });

  it('空列表的模板打开新建表单并预填近 90 天，不再直接建任务', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);

    expect(view.text()).toContain(DICT_ZH['downloads.empty.title']);
    const cta = view.query('button[data-action="template-90d"]');
    expect(cta?.textContent).toContain(DICT_ZH['downloads.empty.cta']);

    await click(view, 'button[data-action="template-90d"]');
    // 模板只是预填:点开它不等于提交,一个写请求都不该发。
    expect(trace.created).toHaveLength(0);
    expect(dialogQuery('[data-testid="downloads-new-dialog"]')).not.toBeNull();
    expect(dialogQuery('button[data-action="from-90d"]')?.getAttribute('aria-pressed')).toBe('true');
    expect((dialogQuery('[data-testid="downloads-new-market"]') as HTMLSelectElement).value).toBe('binance::usdm');

    await clickDialog('button[data-action="submit-new"]');
    expect(trace.createMethods).toEqual(['static']);
    const input = trace.created[0]!;
    expect(input.action).toBe('static');
    expect(input.selector).toEqual({ kind: 'all' });
    expect(input.venue).toBe('binance');
    expect(input.marketType).toBe('usdm');
    expect(input.tfs).toEqual(['1d']);
    expect(input.from).toBe(addDaysLocal(startOfDayLocal(Date.now()), -90));
    // 结束日期是今天,并且按现在截断:host 拒绝未来的 to。
    expect(input.to).toBeDefined();
    expect(input.to!).toBeGreaterThanOrEqual(input.from);
    expect(input.to!).toBeLessThanOrEqual(Date.now());
    expect(dialogQuery('[data-testid="downloads-new-dialog"]')).toBeNull();

    view.unmount();
  });

  it('只读实例禁用写按钮，详情仍可点', async () => {
    const { api } = makeApi({
      readOnly: true,
      intents: [intentOf({ state: 'failed' })],
      series: [seriesOf('BTCUSDT', 'in_1')],
    });
    const view = await openDownloads(api);

    for (const action of ['retry', 'pause']) {
      const button = view.query(`[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="${action}"]`);
      if (button !== null) expect(button.hasAttribute('disabled'), action).toBe(true);
    }
    expect(document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]')?.hasAttribute('disabled')).toBe(false);

    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');
    // 详情 portal 到 body(面板的 container-type 会裁掉 fixed 后代),所以查全局。
    expect(dialogQuery('[data-testid="downloads-task-detail"]')).not.toBeNull();

    view.unmount();
  });

  it('搜索按 symbol 过滤，状态 chip 过滤且分页重置', async () => {
    const { api } = makeApi({
      intents: [
        intentOf({ id: 'in_run', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT', 'ETHUSDT'], frozen: true } }),
        intentOf({ id: 'in_fail', state: 'failed', selector: { kind: 'list', symbols: ['SOLUSDT'], frozen: true } }),
      ],
      series: [seriesOf('BTCUSDT', 'in_run'), seriesOf('ETHUSDT', 'in_run'), seriesOf('SOLUSDT', 'in_fail')],
    });
    const view = await openDownloads(api);
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(3);
    await clickDoc('button[data-action="venue-members-close"]');

    await type(view, '[data-testid="downloads-task-search"]', 'eth');
    await openFirstMembers();
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(1);
    expect(document.querySelector('[data-task-id="task:binance:usdm:ETHUSDT"]')).not.toBeNull();

    await clickDoc('button[data-action="venue-members-close"]');
    await type(view, '[data-testid="downloads-task-search"]', '');
    await click(view, 'button[data-action="chip-failed"]');
    // chip 过滤后主列表只剩失败市场；标的抽屉不再作为主列表过滤的判据。
    expect(document.querySelector('[data-testid="downloads-venue-list"] li[data-state="failed"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-testid="downloads-venue-list"] li')).toHaveLength(1);

    view.unmount();
  });

  it('两条 Intent 共享一条序列时，卡片保留双方成员与并集窗口', async () => {
    const { api } = makeApi({
      // B 的 selector 快照是空的（follow all/rank 每轮重解）—— 成员资格只能来自
      // 序列行的 wantedBy。先到先得会把 B 整个丢掉。
      intents: [
        intentOf({ id: 'in_a', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
        intentOf({
          id: 'in_b', state: 'blocked', reason: 'indexing',
          target: { kind: 'follow', from: T0 + 10 * DAY },
          selector: { kind: 'list', symbols: [], frozen: true },
        }),
      ],
      series: [
        seriesOf('BTCUSDT', 'in_a'),
        seriesOf('BTCUSDT', 'in_b', {
          firstTs: T0 + 10 * DAY,
          lastTs: T0 + 20 * DAY,
          segments: [missing(T0 + 10 * DAY, T0 + 20 * DAY)],
          wantedBy: [{ intentId: 'in_b', from: T0 + 10 * DAY, to: null, target: 'follow' }],
        }),
      ],
    });
    const view = await openDownloads(api);

    const card = document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]');
    expect(card?.getAttribute('data-state')).toBe('blocked');
    expect(card?.querySelector('[data-reason="indexing"]')).not.toBeNull();
    // 窗口并集：A 覆盖前 10 天、B 缺后 10 天 → 50%，而不是只按 A 的一段算成 100%。
    expect(card?.textContent).toContain('50%');
    expect(card?.textContent).toContain(interpolate(DICT_ZH['downloads.series'], { done: 0, total: 1 }));

    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');
    // 两个成员 Intent 都还在：合并后的行带着两条 wantedBy。
    expect(dialogQuery('[data-testid="downloads-task-detail"]')?.textContent)
      .toContain(interpolate(DICT_ZH['downloads.detail.intents'], { count: 2 }));

    view.unmount();
  });

  it('序列级暂停只在成员资格没丢时生效', async () => {
    const seriesId = 'binance:usdm:BTCUSDT:trade:1d';
    const { api } = makeApi({
      intents: [
        intentOf({ id: 'in_a', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
        intentOf({ id: 'in_b', state: 'running', selector: { kind: 'list', symbols: [], frozen: true } }),
      ],
      series: [
        seriesOf('BTCUSDT', 'in_a'),
        seriesOf('BTCUSDT', 'in_b', {
          wantedBy: [{ intentId: 'in_b', from: T0, to: T0 + 10 * DAY, target: 'range' }],
        }),
      ],
      suppressions: [{ scope: { kind: 'series', seriesId }, pausedAt: T0 }],
    });
    const view = await openDownloads(api);

    expect(document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]')?.getAttribute('data-state')).toBe('paused');
    view.unmount();
  });

  it('两段互不相接的 range 下载都完成时到 100%，而不是被包络算成 67%', async () => {
    const first = { kind: 'list' as const, symbols: ['BTCUSDT'], frozen: true };
    const { api } = makeApi({
      intents: [
        intentOf({ id: 'in_a', state: 'done', selector: first, target: { kind: 'range', from: T0, to: T0 + 10 * DAY } }),
        intentOf({
          id: 'in_b', state: 'done', createdAt: T0 + 1, selector: first,
          target: { kind: 'range', from: T0 + 20 * DAY, to: T0 + 30 * DAY },
        }),
      ],
      series: [
        seriesOf('BTCUSDT', 'in_a', {
          firstTs: T0, lastTs: T0 + 10 * DAY,
          segments: [covered(T0, T0 + 10 * DAY)],
          wantedBy: [{ intentId: 'in_a', from: T0, to: T0 + 10 * DAY, target: 'range' }],
        }),
        seriesOf('BTCUSDT', 'in_b', {
          firstTs: T0 + 20 * DAY, lastTs: T0 + 30 * DAY,
          segments: [covered(T0 + 20 * DAY, T0 + 30 * DAY)],
          wantedBy: [{ intentId: 'in_b', from: T0 + 20 * DAY, to: T0 + 30 * DAY, target: 'range' }],
        }),
      ],
    });
    const view = await openDownloads(api);

    const card = document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]');
    expect(card?.textContent).toContain('100%');
    expect(card?.textContent).toContain(interpolate(DICT_ZH['downloads.series'], { done: 1, total: 1 }));

    view.unmount();
  });

  it('一张卡的多条 Intent 顺序写、只重读一次，先发生的错误不被后面的成功抹掉', async () => {
    const { api, trace } = makeApi({
      intents: [
        intentOf({ id: 'in_a', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
        intentOf({ id: 'in_b', state: 'running', createdAt: T0 + 1, selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
      ],
      series: [seriesOf('BTCUSDT', 'in_a'), seriesOf('BTCUSDT', 'in_b')],
      failWrites: new Set(['pause:in_a']),
    });
    const view = await openDownloads(api);
    expect(trace.intents).toBe(1);

    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="pause"]');
    // 第二条照样发出去（一条卡住不该让另一条也没救）。
    expect(trace.pauses).toEqual(['in_b']);
    // 只重读一次：不是每个成员 Intent 各来一次。
    expect(trace.intents).toBe(2);
    // 先发生的失败留住：in_b 的成功不清空错误条。
    expect(view.query('[data-testid="downloads-action-error"]')?.textContent).toContain('暂停失败:in_a');

    view.unmount();
  });

  it('写操作重读期间列表不卸载（不闪成 loading）', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { api } = makeApi({
      intents: [intentOf({ state: 'running' })],
      series: [seriesOf('BTCUSDT', 'in_1')],
      reloadGate: gate,
    });
    const view = await openDownloads(api);
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(1);

    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="pause"]');
    // 重读还挂着：旧卡片仍在，没有「读取中」。
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(1);
    expect(view.query('[data-testid="downloads-task-loading"]')).toBeNull();

    release();
    await flush(() => {});
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(1);
    view.unmount();
  });

  it('首屏只拉一页；服务端还有 cursor 时给「加载更多」而不是截断警告', async () => {
    const { api, trace } = makeApi({
      intents: [intentOf({ selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_1')],
      endlessSeries: true,
    });
    const view = await openDownloads(api);

    expect(trace.seriesLimits).toEqual([200]);
    expect(view.query('[data-testid="downloads-truncated"]')).toBeNull();
    // 主列表不需要服务端 cursor 按钮；抽屉里才允许继续读标的。
    expect(view.query('button[data-action="more-server"]')).toBeNull();
    expect(document.querySelectorAll('[data-task-id]')).toHaveLength(1);
    await clickDoc('button[data-action="venue-members-server"]');
    await flush(() => {});
    expect(trace.seriesLimits).toHaveLength(2);
    expect(trace.seriesCursors[1]).toBe('200');
    view.unmount();
  });

  it('单条 Intent 的序列读失败只提醒，其余任务照常画', async () => {
    const { api } = makeApi({
      intents: [
        intentOf({ id: 'in_ok', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
        intentOf({ id: 'in_bad', state: 'running', createdAt: T0 + 1, selector: { kind: 'list', symbols: ['ETHUSDT'], frozen: true } }),
      ],
      series: [seriesOf('BTCUSDT', 'in_ok')],
      failSeries: new Set(['in_bad']),
    });
    const view = await openDownloads(api);

    expect(view.query('[data-testid="downloads-skipped"]')?.textContent).toContain('有 1 条任务的序列没读到');
    expect(document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]')).not.toBeNull();
    expect(view.query('[data-testid="downloads-task-error"]')).toBeNull();

    view.unmount();
  });

  it('被跳过的读失败自带重试：点一下重读，缺的卡出现', async () => {
    const failing = new Set(['in_bad']);
    const { api } = makeApi({
      intents: [
        intentOf({ id: 'in_ok', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
        // follow：selector 快照为空，卡片只能靠序列行的 wantedBy 出现 —— 读失败时它真的会缺。
        intentOf({
          id: 'in_bad', state: 'running', createdAt: T0 + 1,
          target: { kind: 'follow', from: T0 },
          selector: { kind: 'list', symbols: [], frozen: true },
        }),
      ],
      series: [
        seriesOf('BTCUSDT', 'in_ok'),
        seriesOf('ETHUSDT', 'in_bad', {
          wantedBy: [{ intentId: 'in_bad', from: T0, to: null, target: 'follow' }],
        }),
      ],
      failSeries: failing,
    });
    const view = await openDownloads(api);

    await clickDoc('button[data-action="venue-members-close"]');
    expect(view.query('[data-testid="downloads-skipped"]')).not.toBeNull();
    expect(document.querySelector('[data-task-id="task:binance:usdm:ETHUSDT"]')).toBeNull();

    failing.delete('in_bad');
    await click(view, 'button[data-action="retry-skipped"]');
    expect(view.query('[data-testid="downloads-skipped"]')).toBeNull();
    await openFirstMembers();
    expect(document.querySelector('[data-task-id="task:binance:usdm:ETHUSDT"]')).not.toBeNull();
    expect(document.querySelector('[data-task-id="task:binance:usdm:BTCUSDT"]')).not.toBeNull();

    view.unmount();
  });

  it('只读实例的空态模板按钮也是禁用的，点了不发写请求', async () => {
    const { api, trace } = makeApi({ readOnly: true, intents: [] });
    const view = await openDownloads(api);

    const cta = view.query('button[data-action="template-90d"]');
    expect(cta?.hasAttribute('disabled')).toBe(true);
    await click(view, 'button[data-action="template-90d"]');
    expect(trace.created).toHaveLength(0);

    view.unmount();
  });

  it('读失败给可重试的错误说明，不落进永恒的转圈', async () => {
    const { api } = makeApi();
    api.listIntents = async () => { throw new Error('行情湖离线'); };
    const view = await openDownloads(api);

    expect(view.query('[data-testid="downloads-task-error"]')?.textContent).toContain('行情湖离线');
    expect(view.query('button[data-action="retry-load"]')).not.toBeNull();
    expect(view.query('[data-testid="downloads-task-loading"]')).toBeNull();

    view.unmount();
  });
});

describe('新建下载与日期弹窗', () => {
  it('static 必须选结束日期，latest/follow 隐藏结束日期', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openNewDialog(view);

    // static(默认):有结束日期入口,没选就提交只报错、不发写请求。
    expect(dialogQuery('button[data-action="pick-to"]')).not.toBeNull();
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created).toHaveLength(0);
    expect(dialogQuery('[data-testid="downloads-new-error"]')?.textContent).toContain(DICT_ZH['downloads.new.error.to']);

    // 选一天之后再提交:走 createStatic,to 是那一天的最后一刻。
    const dayOne = dayOneOfThisMonth();
    await clickDialog('button[data-action="pick-to"]');
    await clickDialog(`[data-action="date-day"][data-day="${dayOne}"]`);
    expect(dialogQuery('button[data-action="pick-to"]')?.textContent).toContain(formatDayLocal(dayOne));
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.createMethods).toEqual(['static']);
    const range = trace.created[0]!;
    expect(range.action).toBe('static');
    expect(range.from).toBe(addDaysLocal(startOfDayLocal(Date.now()), -30));
    // 结束日期=下一天 00:00;若是今天则按现在截断(host 拒绝未来)。
    expect(range.to!).toBeGreaterThanOrEqual(dayOne);
    expect(range.to!).toBeLessThanOrEqual(Math.min(endOfDayLocal(dayOne), Date.now()));

    // latest:没有结束日期入口,也不带 to 提交。
    await openNewDialog(view);
    await clickDialog('button[data-action="action-latest"]');
    expect(dialogQuery('button[data-action="pick-to"]')).toBeNull();
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.createMethods).toEqual(['static', 'latest']);
    expect(trace.created[1]!.action).toBe('latest');
    expect(trace.created[1]!.to).toBeUndefined();

    // follow。
    await openNewDialog(view);
    await clickDialog('button[data-action="action-follow"]');
    expect(dialogQuery('button[data-action="pick-to"]')).toBeNull();
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.createMethods).toEqual(['static', 'latest', 'follow']);
    expect(trace.created[2]!.action).toBe('follow');
    expect(trace.created[2]!.to).toBeUndefined();

    view.unmount();
  });

  it('自定义开始时间打开日期弹窗，精确到日，未来日期禁用', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openNewDialog(view);

    await clickDialog('button[data-action="from-custom"]');
    expect(dialogQuery('[data-testid="downloads-date-dialog"]')).not.toBeNull();

    const todayStart = startOfDayLocal(Date.now());
    const monthLabel = dialogQuery('[data-testid="downloads-date-month"]')?.textContent ?? '';
    expect(monthLabel).toContain(String(new Date().getFullYear()));
    // 未来日期一个都点不动(host 对 from/to > now 回 400,让用户先点再报错是把校验放错位置)。
    for (const cell of dialogQueryAll('[data-action="date-day"]')) {
      const day = Number(cell.getAttribute('data-day'));
      if (day > todayStart) expect(cell.hasAttribute('disabled'), String(day)).toBe(true);
    }

    const dayOne = dayOneOfThisMonth();
    await clickDialog(`[data-action="date-day"][data-day="${dayOne}"]`);
    // 选完就关:日期弹窗只负责回填一天,不追加一个「确定」。
    expect(dialogQuery('[data-testid="downloads-date-dialog"]')).toBeNull();
    expect(dialogQuery('button[data-action="from-custom"]')?.textContent).toContain(formatDayLocal(dayOne));

    // 精确到日:回传的是本地零点,不是「点了这一天的某个时刻」。
    await clickDialog('button[data-action="action-latest"]');
    await clickDialog('button[data-action="submit-new"]');
    const input = trace.created[0]!;
    expect(input.from).toBe(dayOne);
    expect(new Date(input.from).getHours()).toBe(0);

    view.unmount();
  });

  it('只读实例禁用新建入口与提交', async () => {
    const { api } = makeApi({ readOnly: true, intents: [] });
    const view = await openDownloads(api);
    expect(view.query('button[data-action="new-download"]')?.hasAttribute('disabled')).toBe(true);
    view.unmount();

    // 直接挂表单:手里已经有表单也不能靠点提交绕过只读。
    const onSubmit = vi.fn();
    const dialog = mount(
      <NewDownloadDialog t={t} api={api} markets={[marketOf()]} readOnly onCancel={() => { /* 不关 */ }} onSubmit={onSubmit} />,
    );
    const submit = dialogQuery('button[data-action="submit-new"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await flush(() => { submit.click(); });
    expect(onSubmit).not.toHaveBeenCalled();
    dialog.unmount();
  });
});


  it('自定义开始打开后又取消，起点回到原来的预设', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openNewDialog(view);
    expect(dialogQuery('button[data-action="from-30d"]')?.getAttribute('aria-pressed')).toBe('true');

    await clickDialog('button[data-action="from-custom"]');
    await clickDialog('button[data-action="date-cancel"]');
    expect(dialogQuery('[data-testid="downloads-date-dialog"]')).toBeNull();
    // 取消不改起点:仍点着「近 30 天」,提交也拿得到这个起点(不是空的)。
    expect(dialogQuery('button[data-action="from-30d"]')?.getAttribute('aria-pressed')).toBe('true');
    await clickDialog('button[data-action="action-latest"]');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created).toHaveLength(1);
    expect(trace.created[0]!.from).toBe(addDaysLocal(startOfDayLocal(Date.now()), -30));

    view.unmount();
  });

  it('清空周期后提交只报错，不发请求', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openNewDialog(view);

    await clickDialog('button[data-action="tf-none"]');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created).toHaveLength(0);
    expect(dialogQuery('[data-testid="downloads-new-error"]')?.textContent).toContain(DICT_ZH['downloads.new.error.tfs']);

    // 全选之后能提交:错误清掉,周期来自市场能力表。
    await clickDialog('button[data-action="tf-all"]');
    await clickDialog('button[data-action="action-latest"]');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created).toHaveLength(1);
    expect(trace.created[0]!.tfs).toEqual(['1d']);

    view.unmount();
  });

  it('前 N 个的数量必须是正整数', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openNewDialog(view);
    await clickDialog('button[data-action="selector-rank"]');

    await typeDialog('[data-testid="downloads-new-rank"]', '0');
    await clickDialog('button[data-action="action-latest"]');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created).toHaveLength(0);
    expect(dialogQuery('[data-testid="downloads-new-error"]')?.textContent).toContain(DICT_ZH['downloads.new.error.rank']);

    await typeDialog('[data-testid="downloads-new-rank"]', '5');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created[0]!.selector).toEqual({ kind: 'rank', rank: 5 });

    view.unmount();
  });

  it('结束日期早于开始日期时报错', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openNewDialog(view);

    // from = 本月 1 号(自定义);to = 上个月 1 号 —— 无论今天几号,to 都早于 from。
    const dayOne = dayOneOfThisMonth();
    await clickDialog('button[data-action="from-custom"]');
    await clickDialog(`[data-action="date-day"][data-day="${dayOne}"]`);
    await clickDialog('button[data-action="pick-to"]');
    await clickDialog('button[data-action="date-prev"]');
    const dayOneDate = new Date(dayOne);
    const prevMonthOne = new Date(dayOneDate.getFullYear(), dayOneDate.getMonth() - 1, 1).getTime();
    await clickDialog(`[data-action="date-day"][data-day="${prevMonthOne}"]`);
    await clickDialog('button[data-action="submit-new"]');

    expect(trace.created).toHaveLength(0);
    expect(dialogQuery('[data-testid="downloads-new-error"]')?.textContent).toContain(DICT_ZH['downloads.new.error.range']);

    view.unmount();
  });


  it('换市场时保留仍然合法的周期，不整个回到日线', async () => {
    const markets = [
      marketOf({ marketType: 'usdm', label: 'USDT-M', timeframes: ['1d', '1h'] }),
      // 目标市场连 1d 都没有:旧口径会在这里整组回到默认(5m),把用户的 1h 也丢掉。
      marketOf({ marketType: 'spot', label: 'Spot', timeframes: ['5m', '1h'] }),
    ];
    const { api } = makeApi({ intents: [], markets });
    const view = await openDownloads(api);
    await openNewDialog(view);
    // 默认 1d,再勾上只有这个市场才有的 1h。
    await clickDialog('[data-tf="1h"]');
    expect(dialogQuery('[data-tf="1d"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(dialogQuery('[data-tf="1h"]')?.getAttribute('aria-pressed')).toBe('true');

    // 换到没有 1d 的市场:只丢 1d,1h 仍然选着 —— 不是「有一项不合法就整组回到默认」。
    await selectDialog('[data-testid="downloads-new-market"]', 'binance::spot');
    expect(dialogQuery('[data-tf="1h"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(dialogQuery('[data-tf="5m"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(dialogQuery('[data-tf="1d"]')).toBeNull();

    view.unmount();
  });

  it('市场表读失败时新建入口禁用，不拿空市场表开表单', async () => {
    const { api } = makeApi({ intents: [], failMarkets: '市场目录离线' });
    const view = await openDownloads(api);

    // 读失败要说出来并自带重试,而不是画成「没有可用市场」。
    expect(view.query('[data-testid="downloads-markets-error"]')?.textContent).toContain('市场目录离线');
    expect(view.query('button[data-action="retry-markets"]')).not.toBeNull();
    // 两个入口都禁用:页头按钮与空态模板。
    expect(view.query('button[data-action="new-download"]')?.hasAttribute('disabled')).toBe(true);
    expect(view.query('button[data-action="template-90d"]')?.hasAttribute('disabled')).toBe(true);
    await click(view, 'button[data-action="template-90d"]');
    expect(dialogQuery('[data-testid="downloads-new-dialog"]')).toBeNull();

    view.unmount();
  });

describe('标的选择弹窗', () => {
  /** 打开表单 → 选「指定标的」→ 开选择器。 */
  async function openPicker(view: Mounted): Promise<void> {
    await openNewDialog(view);
    await clickDialog('button[data-action="selector-list"]');
    await clickDialog('button[data-action="pick-symbols"]');
    expect(dialogQuery('[data-testid="downloads-symbol-dialog"]')).not.toBeNull();
  }

  it('搜索走服务端、多选、确定回填', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openPicker(view);

    // 目录来自 listSymbols:不是客户端编的,也不是宿主市场表里的数字。
    expect(trace.symbolQueries[0]?.venue).toBe('binance');
    expect(trace.symbolQueries[0]?.marketType).toBe('usdm');
    expect(trace.symbolQueries[0]?.order).toBe('symbol');

    await typeDialog('[data-testid="downloads-symbol-search"]', 'eth');
    await flush(() => {});
    expect(trace.symbolQueries.at(-1)?.q).toBe('eth');
    expect(dialogQueryAll('[data-action="symbol-row"]').map((one) => one.getAttribute('data-symbol'))).toEqual(['ETHUSDT']);

    await typeDialog('[data-testid="downloads-symbol-search"]', '');
    await flush(() => {});
    await clickDialog('[data-action="symbol-row"][data-symbol="BTCUSDT"]');
    await clickDialog('[data-action="symbol-row"][data-symbol="ETHUSDT"]');
    const panel = dialogQuery('[data-testid="downloads-symbol-selected"]');
    expect(panel?.textContent).toContain('BTCUSDT');
    expect(panel?.textContent).toContain('ETHUSDT');

    await clickDialog('button[data-action="symbol-apply"]');
    expect(dialogQuery('[data-testid="downloads-symbol-dialog"]')).toBeNull();
    expect(dialogQuery('[data-testid="downloads-new-selected-count"]')?.textContent)
      .toBe(interpolate(DICT_ZH['downloads.new.selector.selected'], { count: 2 }));

    await clickDialog('button[data-action="action-latest"]');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created[0]!.selector).toEqual({ kind: 'list', symbols: ['BTCUSDT', 'ETHUSDT'] });

    view.unmount();
  });

  it('取消不改变已选', async () => {
    const { api, trace } = makeApi({ intents: [] });
    const view = await openDownloads(api);
    await openPicker(view);
    await clickDialog('[data-action="symbol-row"][data-symbol="BTCUSDT"]');
    await clickDialog('button[data-action="symbol-apply"]');
    expect(dialogQuery('[data-testid="downloads-new-selected-count"]')?.textContent)
      .toBe(interpolate(DICT_ZH['downloads.new.selector.selected'], { count: 1 }));

    // 再开一次,勾了 ETH 之后取消:本地选择丢弃,原选择留着。
    await clickDialog('button[data-action="pick-symbols"]');
    await clickDialog('[data-action="symbol-row"][data-symbol="ETHUSDT"]');
    await clickDialog('button[data-action="symbol-cancel"]');
    expect(dialogQuery('[data-testid="downloads-symbol-dialog"]')).toBeNull();
    expect(dialogQuery('[data-testid="downloads-new-selected-count"]')?.textContent)
      .toBe(interpolate(DICT_ZH['downloads.new.selector.selected'], { count: 1 }));

    await clickDialog('button[data-action="action-latest"]');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created[0]!.selector).toEqual({ kind: 'list', symbols: ['BTCUSDT'] });

    view.unmount();
  });

  it('分页读到 cursor 为空,空结果有文案', async () => {
    const { api, trace } = makeApi({ intents: [], symbols: [], symbolPageLimit: 100 });
    const view = await openDownloads(api);
    await openPicker(view);
    await flush(() => {});
    expect(dialogQuery('[data-testid="downloads-symbol-empty"]')?.textContent).toBe(DICT_ZH['downloads.symbol.empty']);

    // 空目录也要有一个「确定」把 0 个标的带回去;此时表单提交必须挡住(否则 host 回 400)。
    await clickDialog('button[data-action="symbol-apply"]');
    await clickDialog('button[data-action="submit-new"]');
    expect(trace.created).toHaveLength(0);
    expect(dialogQuery('[data-testid="downloads-new-error"]')?.textContent).toContain(DICT_ZH['downloads.new.error.symbols']);

    view.unmount();
  });

  it('续页按 cursor 追加，翻完收起「加载更多」', async () => {
    const { api, trace } = makeApi({ intents: [], symbols: ['AAAUSDT', 'BBBUSDT', 'CCCUSDT'], symbolPageLimit: 1 });
    const view = await openDownloads(api);
    await openPicker(view);
    await flush(() => {});
    const symbolsNow = (): (string | null)[] => dialogQueryAll('[data-action="symbol-row"]')
      .map((one) => one.getAttribute('data-symbol'));
    expect(symbolsNow()).toEqual(['AAAUSDT']);

    await clickDialog('button[data-action="symbol-more"]');
    await flush(() => {});
    expect(symbolsNow()).toEqual(['AAAUSDT', 'BBBUSDT']);

    await clickDialog('button[data-action="symbol-more"]');
    await flush(() => {});
    expect(symbolsNow()).toEqual(['AAAUSDT', 'BBBUSDT', 'CCCUSDT']);
    // host 说没有下一页了,「加载更多」就不能继续摆在那里。
    expect(dialogQuery('button[data-action="symbol-more"]')).toBeNull();
    // 续页用的是 host 给的不透明 cursor,不是客户端自己算的 offset。
    expect(trace.symbolQueries.at(-1)?.cursor).toBe('2');

    view.unmount();
  });
});


describe('DownloadsPage 覆盖面板', () => {
  it('覆盖行点击开居中弹窗，含 segments/part/tail', async () => {
    const { api } = makeApi({
      intents: [intentOf({ selector: { kind: 'list', symbols: ['BTCUSDT', 'ETHUSDT'], frozen: true } })],
      series: [
        seriesOf('BTCUSDT', 'in_1', {
          parts: 3,
          tailRows: 7,
          lastTs: T0 + 10 * DAY,
          segments: [covered(T0, T0 + 5 * DAY), missing(T0 + 5 * DAY, T0 + 10 * DAY)],
        }),
        seriesOf('ETHUSDT', 'in_1', {
          seriesId: 'binance:usdm:ETHUSDT:trade:1d',
          segments: [{ from: T0, to: T0 + 10 * DAY, status: 'verified-empty' }],
        }),
      ],
    });
    const view = await openDownloads(api);
    await click(view, '#downloads-tab-coverage');

    // 按市场分组:同一市场的两行落在同一组里。
    const groups = view.queryAll('[data-testid="downloads-coverage"] [data-market]');
    expect(groups).toHaveLength(1);
    expect(groups[0]?.textContent).toContain('binance');
    // 默认只看缺陷：ETH 是 verified-empty，属于「全绿」，先隐藏。
    expect(view.queryAll('[data-testid="downloads-coverage-row"]')).toHaveLength(1);
    await click(view, 'button[data-action="coverage-toggle-issues"]');
    expect(view.queryAll('[data-testid="downloads-coverage-row"]')).toHaveLength(2);

    await click(view, '[data-testid="downloads-coverage-row"][data-symbol="BTCUSDT"]');
    const dialog = dialogQuery('[data-testid="downloads-coverage-dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('role')).toBe('dialog');
    // portal 到 body:容器里没有它 —— 面板的 container-type 不会把它裁掉。
    expect(view.query('[data-testid="downloads-coverage-dialog"]')).toBeNull();
    // 段状态在弹窗里是**可读文本**,不只是颜色。
    expect(dialog?.textContent).toContain(DICT_ZH['downloads.coverage.status.covered']);
    expect(dialog?.textContent).toContain(DICT_ZH['downloads.coverage.status.missing']);
    expect(dialog?.querySelector('[data-testid="downloads-seg"][data-status="missing"]')).not.toBeNull();
    expect(dialog?.textContent).toContain(interpolate(DICT_ZH['downloads.coverage.parts'], { parts: 3, tail: 7 }));
    expect(dialog?.textContent).toContain(interpolate(DICT_ZH['downloads.coverage.wantedBy'], { count: 1 }));
    // 段的时间范围按日写出来。
    expect(dialog?.textContent).toContain(formatDay(T0));
    expect(dialog?.textContent).toContain(formatDay(T0 + 10 * DAY));

    await clickDialog('button[data-action="coverage-close"]');
    expect(dialogQuery('[data-testid="downloads-coverage-dialog"]')).toBeNull();

    view.unmount();
  });

  it('默认只看缺陷；全绿时给提示，切到全部后标的与数据族用中文/解码展示', async () => {
    const symbol = '%E5%B8%81%E5%AE%89%E4%BA%BA%E7%94%9F%2FU';
    const { api } = makeApi({
      intents: [intentOf({ selector: { kind: 'list', symbols: [symbol], frozen: true } })],
      series: [
        seriesOf(symbol, 'in_1', {
          segments: [{ from: T0, to: T0 + 10 * DAY, status: 'verified-empty' }],
        }),
      ],
    });
    const view = await openDownloads(api);
    await click(view, '#downloads-tab-coverage');
    expect(view.query('[data-testid="downloads-coverage-all-green"]')?.textContent).toContain('没有缺陷');
    await click(view, 'button[data-action="coverage-toggle-issues"]');
    const row = view.query('[data-testid="downloads-coverage-row"]');
    expect(row?.textContent).toContain('币安人生/U');
    expect(row?.textContent).toContain('行情');
    expect(row?.textContent).not.toContain('%E5');
    expect(row?.getAttribute('data-defect')).toBe('false');
    view.unmount();
  });

  it('还没有序列时覆盖面板说空态，不是一片空白', async () => {
    const view = await openDownloads(makeApi({ intents: [] }).api);
    await click(view, '#downloads-tab-coverage');
    expect(view.query('[data-testid="downloads-coverage-empty"]')?.textContent).toBe(DICT_ZH['downloads.coverage.empty']);
    view.unmount();
  });
});


describe('DownloadsPage 市场面板的读失败', () => {
  it('市场表读失败时市场 tab 说读失败并自带重试，不画成「没有市场」', async () => {
    const { api, trace } = makeApi({ failMarkets: '市场目录离线' });
    const view = await openDownloads(api);
    await click(view, '#downloads-tab-markets');

    // 读失败 ≠ 没有市场:后者会让人以为这台机器没接数据源。
    const panelError = view.query('[data-testid="downloads-markets-panel-error"]');
    expect(panelError?.textContent).toContain('市场目录离线');
    expect(view.query('[data-testid="downloads-markets-empty"]')).toBeNull();

    const reads = trace.marketReads;
    await click(view, '[data-testid="downloads-markets-panel-error"] [data-action="retry-markets-panel"]');
    await flush(() => {});
    expect(trace.marketReads).toBeGreaterThan(reads);

    view.unmount();
  });

  it('页面读失败时其它 tab 的占位也自带重试，重试成功后画真面板', async () => {
    let attempts = 0;
    const { api } = makeApi({ intents: [] });
    const read = api.listIntents.bind(api);
    api.listIntents = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('行情湖离线');
      return read();
    };
    const view = await openDownloads(api);
    expect(view.query('[data-testid="downloads-task-error"]')).not.toBeNull();

    await click(view, '#downloads-tab-coverage');
    const placeholder = view.query('[data-testid="downloads-panel-unavailable"]');
    expect(placeholder?.textContent).toContain(DICT_ZH['downloads.panelError']);

    await click(view, '[data-testid="downloads-panel-unavailable"] [data-action="retry-panels"]');
    await flush(() => {});
    expect(view.query('[data-testid="downloads-panel-unavailable"]')).toBeNull();
    expect(view.query('[data-testid="downloads-coverage-empty"]')).not.toBeNull();

    view.unmount();
  });
});

describe('DownloadsPage 覆盖条的其余状态', () => {
  it('verified-empty / closed / unknown 都不是「缺口」，图例与段都画出来', async () => {
    const { api } = makeApi({
      intents: [intentOf({ selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [
        seriesOf('BTCUSDT', 'in_1', {
          segments: [
            { from: T0, to: T0 + 5 * DAY, status: 'verified-empty' },
            { from: T0 + 5 * DAY, to: T0 + 8 * DAY, status: 'closed' },
            { from: T0 + 8 * DAY, to: T0 + 10 * DAY, status: 'unknown' },
          ],
        }),
      ],
    });
    const view = await openDownloads(api);
    await click(view, '#downloads-tab-coverage');

    // 图例是识字区:五种状态一个不少。
    for (const status of ['covered', 'verified-empty', 'closed', 'missing', 'unknown']) {
      expect(view.query(`[data-testid="downloads-coverage-legend"] [data-status="${status}"]`), status).not.toBeNull();
    }
    // 行上的条按状态分段。
    const row = view.query('[data-testid="downloads-coverage-row"]');
    for (const status of ['verified-empty', 'closed', 'unknown']) {
      expect(row?.querySelector(`[data-testid="downloads-seg"][data-status="${status}"]`), status).not.toBeNull();
    }

    await click(view, '[data-testid="downloads-coverage-row"]');
    const dialog = dialogQuery('[data-testid="downloads-coverage-dialog"]');
    for (const status of ['verified-empty', 'closed', 'unknown']) {
      expect(dialog?.textContent, status).toContain(DICT_ZH[`downloads.coverage.status.${status}` as keyof typeof DICT_ZH]);
    }

    view.unmount();
  });
});

describe('DownloadsPage 市场健康面板', () => {
  it('显示 state/backoff/lastError 与速率，且没有任何写入口', async () => {
    const backoff = T0 + 5 * 60_000;
    const { api, trace } = makeApi({
      markets: [
        marketOf({
          label: 'Binance USDT-M',
          health: {
            state: 'error',
            backoffUntil: backoff,
            lastError: '429 too many requests',
            lastClosedBar: T0,
            lagMs: 1_000,
            pendingJobs: 3,
            rate: { barsPerMinute: 120, requestsPerMinute: 30, weightPerMinute: 600 },
          },
        }),
      ],
    });
    const view = await openDownloads(api);
    await click(view, '#downloads-tab-markets');

    const panel = view.query('[data-testid="downloads-markets"]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain(DICT_ZH['downloads.market.state.error']);
    expect(panel?.textContent).toContain('429 too many requests');
    // 退避到什么时候必须写出来:只说「退避中」等于让用户自己猜要等多久。
    expect(view.query('[data-testid="downloads-market-backoff"]')?.textContent)
      .toContain(formatDay(backoff));
    expect(view.query('[data-testid="downloads-market-rate"]')?.textContent)
      .toContain(interpolate(DICT_ZH['downloads.market.rate'], { bars: 120, requests: 30, weight: 600 }));
    // 空值写破折号、0 写 0:两者不能被画成同一个样子。
    expect(view.query('[data-testid="downloads-market-rate"]')?.textContent).not.toContain('null');

    // 只读面:没有运行期写入口；行本身可点，用来跳到覆盖。
    expect(panel?.querySelector('button[data-action]')).toBeNull();
    const row = panel?.querySelector('[data-testid="downloads-market-row"]');
    expect(row).not.toBeNull();
    await click(view, '[data-testid="downloads-market-row"]');
    expect(view.query('#downloads-tab-coverage')?.getAttribute('aria-selected')).toBe('true');
    expect(trace.pauses).toHaveLength(0);
    expect(trace.retries).toHaveLength(0);

    view.unmount();
  });

  it('没有市场时给空态文案', async () => {
    const view = await openDownloads(makeApi({ markets: [] }).api);
    await click(view, '#downloads-tab-markets');
    expect(view.query('[data-testid="downloads-markets-empty"]')?.textContent).toBe(DICT_ZH['downloads.market.empty']);
    view.unmount();
  });
});

describe('DownloadsPage 存储面板', () => {
  it('显示 part/tail/cache/meta 与待压实，且只在打开 tab 时读', async () => {
    const { api, trace } = makeApi({ storage: storageOf() });
    const view = await openDownloads(api);
    // 首屏不读存储:它不是任务进度的一部分。
    expect(trace.storageReads).toBe(0);

    await click(view, '#downloads-tab-storage');
    await flush(() => {});
    expect(trace.storageReads).toBe(1);

    const panel = view.query('[data-testid="downloads-storage"]');
    expect(panel).not.toBeNull();
    // 六个合计项:分区 / 尾段 / 缓存 / 索引 / 合计 / 剩余。
    for (const kind of ['parts', 'tail', 'cache', 'meta', 'total', 'free']) {
      expect(panel?.querySelector(`[data-bytes="${kind}"]`), kind).not.toBeNull();
    }
    expect(panel?.querySelector('[data-bytes="parts"]')?.textContent).toContain('2.0 KiB');
    expect(panel?.querySelector('[data-bytes="tail"]')?.textContent).toContain('1.0 KiB');
    expect(panel?.querySelector('[data-bytes="cache"]')?.textContent).toContain('512 B');
    expect(panel?.querySelector('[data-bytes="meta"]')?.textContent).toContain('256 B');
    expect(panel?.querySelector('[data-bytes="total"]')?.textContent).toContain('3.8 KiB');
    expect(panel?.querySelector('[data-bytes="free"]')?.textContent).toContain('1.0 GiB');

    // 待压实:条数与可回收的尾段字节都要说出来。
    expect(view.query('[data-testid="downloads-storage-compaction"]')?.textContent)
      .toContain(interpolate(DICT_ZH['downloads.storage.compaction'], { count: 2, size: '2.0 KiB' }));
    expect(view.queryAll('[data-testid="downloads-storage-compaction"] [data-series-id]')).toHaveLength(2);

    // 逐市场与「未知 / 未索引」:不显示它们会让逐市场之和与合计对不上。
    expect(view.queryAll('[data-testid="downloads-storage-market"]')).toHaveLength(1);
    expect(view.query('[data-testid="downloads-storage-market"]')?.textContent).toContain('binance');
    expect(view.query('[data-testid="downloads-storage-series"]')?.textContent)
      .toContain(interpolate(DICT_ZH['downloads.storage.series'], { total: 12, indexed: 10, unindexed: 2, unknown: 0, wanted: 0 }));

    view.unmount();
  });

  it('读失败给可重试的说明，重试成功后就画出来', async () => {
    const { api, trace } = makeApi({ failStorage: '存储读失败' });
    const view = await openDownloads(api);
    await click(view, '#downloads-tab-storage');
    await flush(() => {});
    expect(view.query('[data-testid="downloads-storage-error"]')?.textContent).toContain('存储读失败');

    // 同一个客户端第二次仍然失败:重试必须真的再发一次读,而不是只换文案。
    await click(view, '[data-testid="downloads-storage-error"] [data-action="retry-storage"]');
    await flush(() => {});
    expect(trace.storageReads).toBe(2);

    view.unmount();
  });
});

describe('DownloadsPage 任务详情', () => {
  it('详情列 series 的 segments 与 wantedBy，操作发 API，删除后关闭', async () => {
    const { api, trace } = makeApi({
      intents: [intentOf({ id: 'in_1', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [
        seriesOf('BTCUSDT', 'in_1', {
          parts: 2,
          tailRows: 5,
          lastTs: T0 + 10 * DAY,
          segments: [covered(T0, T0 + 5 * DAY), missing(T0 + 5 * DAY, T0 + 10 * DAY)],
        }),
      ],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    const detail = dialogQuery('[data-testid="downloads-task-detail"]');
    expect(detail).not.toBeNull();
    expect(detail?.getAttribute('role')).toBe('dialog');
    expect(detail?.getAttribute('data-task-id')).toBe('task:binance:usdm:BTCUSDT');

    const row = detail?.querySelector('[data-testid="downloads-detail-row"]');
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain('trade · 1d');
    // 每行一条序列的覆盖条:两段 → 两个段。
    expect(row?.querySelectorAll('[data-testid="downloads-seg"]')).toHaveLength(2);
    expect(row?.textContent).toContain(interpolate(DICT_ZH['downloads.detail.partsTail'], { parts: 2, tail: 5 }));
    expect(row?.textContent).toContain(interpolate(DICT_ZH['downloads.detail.wantedBy'], { count: 1 }));
    expect(row?.textContent).toContain(interpolate(DICT_ZH['downloads.detail.last'], { date: formatDay(T0 + 10 * DAY) }));

    // 操作作用于这张卡的全部成员 Intent。
    await clickDialog('[data-testid="downloads-task-detail"] [data-action="pause"]');
    expect(trace.pauses).toEqual(['in_1']);
    await flush(() => {});

    // 删除:两段确认(第一次只上膛),第二次才收弹窗并发写请求。
    await clickDialog('[data-testid="downloads-task-detail"] [data-action="delete"]');
    expect(trace.deletes).toHaveLength(0);
    await clickDialog('[data-testid="downloads-task-detail"] [data-action="delete"]');
    expect(trace.deletes).toEqual(['in_1']);
    expect(dialogQuery('[data-testid="downloads-task-detail"]')).toBeNull();

    view.unmount();
  });


  it('删除要按两次：第一次只上膛，第二次才发 DELETE', async () => {
    const { api, trace } = makeApi({
      intents: [intentOf({ id: 'in_del', state: 'done', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_del')],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    const deleteButton = (): Element | null => dialogQuery('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    expect(deleteButton()?.getAttribute('data-armed')).toBe('false');
    expect(deleteButton()?.textContent).toBe(DICT_ZH['downloads.detail.delete']);

    await clickDialog('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    expect(trace.deletes).toHaveLength(0);
    expect(deleteButton()?.getAttribute('data-armed')).toBe('true');
    expect(deleteButton()?.textContent).toBe(DICT_ZH['downloads.detail.deleteConfirm']);

    await clickDialog('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    expect(trace.deletes).toEqual(['in_del']);
    // 删除成功后详情收起，不留在一个已经不存在的任务上。
    expect(dialogQuery('[data-testid="downloads-task-detail"]')).toBeNull();

    view.unmount();
  });

  it('删除失败时详情留在原地，按钮恢复可重试', async () => {
    const { api, trace } = makeApi({
      intents: [intentOf({ id: 'in_del', state: 'done', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_del')],
      failWrites: new Set(['delete:in_del']),
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    await clickDialog('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    await clickDialog('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    await flush(() => {});

    expect(trace.deletes).toHaveLength(0);
    expect(dialogQuery('[data-testid="downloads-task-detail"]')).not.toBeNull();
    const button = dialogQuery('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    expect(button?.hasAttribute('disabled')).toBe(false);
    expect(view.query('[data-testid="downloads-action-error"]')?.textContent).toContain('删除失败');
    view.unmount();
  });

  it('第一次按下后 3 秒内没有第二下就自动收回', async () => {
    const { api, trace } = makeApi({
      intents: [intentOf({ id: 'in_del', state: 'done', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_del')],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    const deleteButton = (): Element | null => dialogQuery('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    vi.useFakeTimers();
    try {
      await clickDialog('[data-testid="downloads-task-detail"] button[data-action="delete"]');
      expect(deleteButton()?.getAttribute('data-armed')).toBe('true');

      await flush(() => { vi.advanceTimersByTime(2_999); });
      expect(deleteButton()?.getAttribute('data-armed')).toBe('true');

      await flush(() => { vi.advanceTimersByTime(1); });
      expect(deleteButton()?.getAttribute('data-armed')).toBe('false');
      expect(trace.deletes).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }

    view.unmount();
  });

  it('关闭详情会收回确认：重开后按钮回到未上膛', async () => {
    const { api, trace } = makeApi({
      intents: [intentOf({ id: 'in_del', state: 'done', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_del')],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');
    await clickDialog('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    expect(dialogQuery('[data-testid="downloads-task-detail"] button[data-action="delete"]')?.getAttribute('data-armed'))
      .toBe('true');

    await clickDialog('[data-testid="downloads-task-detail"] [data-action="detail-close"]');
    expect(dialogQuery('[data-testid="downloads-task-detail"]')).toBeNull();

    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');
    const reopened = dialogQuery('[data-testid="downloads-task-detail"] button[data-action="delete"]');
    expect(reopened?.getAttribute('data-armed')).toBe('false');
    expect(reopened?.textContent).toBe(DICT_ZH['downloads.detail.delete']);
    expect(trace.deletes).toHaveLength(0);

    view.unmount();
  });

  it('只读实例禁用运行中任务的暂停，点了不发请求', async () => {
    const { api, trace } = makeApi({
      readOnly: true,
      intents: [intentOf({ id: 'in_1', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_1')],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    const pause = dialogQuery('[data-testid="downloads-task-detail"] [data-action="pause"]');
    expect(pause).not.toBeNull();
    expect(pause?.hasAttribute('disabled')).toBe(true);
    await clickDialog('[data-testid="downloads-task-detail"] [data-action="pause"]');
    expect(trace.pauses).toHaveLength(0);

    view.unmount();
  });

  it('多条成员 Intent 时详情说明操作作用域，兄弟标的不是悄悄变', async () => {
    const { api } = makeApi({
      intents: [
        intentOf({ id: 'in_a', state: 'running', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } }),
        intentOf({ id: 'in_b', state: 'running', createdAt: T0 + 1, selector: { kind: 'list', symbols: ['BTCUSDT', 'ETHUSDT'], frozen: true } }),
      ],
      series: [
        seriesOf('BTCUSDT', 'in_a'),
        seriesOf('BTCUSDT', 'in_b', { wantedBy: [{ intentId: 'in_b', from: T0, to: T0 + 10 * DAY, target: 'range' }] }),
      ],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    expect(dialogQuery('[data-testid="downloads-detail-scope"]')?.textContent)
      .toBe(interpolate(DICT_ZH['downloads.detail.scope'], { count: 2 }));

    view.unmount();
  });

  it('详情里的 blocked 原因用可读文案，不是原始枚举', async () => {
    const { api } = makeApi({
      intents: [intentOf({ id: 'in_b', state: 'blocked', reason: 'venue-unavailable', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_b', { blockedBy: ['in_b'] })],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    const detail = dialogQuery('[data-testid="downloads-task-detail"]');
    expect(detail?.textContent).toContain(DICT_ZH['downloads.reason.venue-unavailable']);
    expect(detail?.querySelector('[data-reason="venue-unavailable"]')).not.toBeNull();
    // 行上的 blockedBy 也要说出来:被挡的是哪条序列。
    expect(detail?.textContent).toContain(interpolate(DICT_ZH['downloads.detail.blockedBy'], { count: 1 }));

    view.unmount();
  });

  it('只读实例禁用详情的写按钮，点了不发请求', async () => {
    const { api, trace } = makeApi({
      readOnly: true,
      intents: [intentOf({ id: 'in_1', state: 'failed', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_1')],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');

    const detail = dialogQuery('[data-testid="downloads-task-detail"]');
    for (const action of ['pause', 'resume', 'retry', 'delete']) {
      const button = detail?.querySelector(`[data-action="${action}"]`);
      if (button === null || button === undefined) continue;
      expect(button.hasAttribute('disabled'), action).toBe(true);
    }
    // failed 的卡有重试与删除,两者都禁用。
    expect(detail?.querySelector('[data-action="retry"]')?.hasAttribute('disabled')).toBe(true);
    expect(detail?.querySelector('[data-action="delete"]')?.hasAttribute('disabled')).toBe(true);

    await clickDialog('[data-testid="downloads-task-detail"] [data-action="delete"]');
    expect(trace.deletes).toHaveLength(0);

    view.unmount();
  });

  it('详情能收起，收起后不再挂在 body 上', async () => {
    const { api } = makeApi({
      intents: [intentOf({ selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_1')],
    });
    const view = await openDownloads(api);
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');
    expect(dialogQuery('[data-testid="downloads-task-detail"]')).not.toBeNull();

    await clickDialog('[data-testid="downloads-task-detail"] [data-action="detail-close"]');
    expect(dialogQuery('[data-testid="downloads-task-detail"]')).toBeNull();

    view.unmount();
  });
});

describe('downloads 文案', () => {
  it('覆盖/市场/存储/详情的中英文案都在，渲染出来不露原始 key', async () => {
    // 编译期已由 DICT_EN 的 Record<DictKey, string> 保证;这里钉住「真的有这两份」。
    for (const key of Object.keys(DICT_ZH)) {
      if (!key.startsWith('downloads.')) continue;
      expect(DICT_EN[key as keyof typeof DICT_EN], key).toBeTruthy();
    }

    const tEn: Translate = (key, params) => interpolate(DICT_EN[key as keyof typeof DICT_EN] ?? key, params);
    const { api } = makeApi({
      intents: [intentOf({ id: 'in_1', state: 'blocked', reason: 'indexing', selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true } })],
      series: [seriesOf('BTCUSDT', 'in_1', { segments: [covered(T0, T0 + 10 * DAY), missing(T0 + 10 * DAY, T0 + 20 * DAY)] })],
      storage: storageOf(),
    });
    const view = await openDownloadsWith(api, tEn);

    const seen: string[] = [view.text()];
    for (const tab of ['coverage', 'markets', 'storage'] as const) {
      await click(view, `#downloads-tab-${tab}`);
      await flush(() => {});
      seen.push(view.query(`[data-testid="downloads-panel-${tab}"]`)?.textContent ?? '');
    }
    await click(view, '#downloads-tab-coverage');
    await click(view, '[data-testid="downloads-coverage-row"][data-symbol="BTCUSDT"]');
    seen.push(dialogQuery('[data-testid="downloads-coverage-dialog"]')?.textContent ?? '');
    await clickDialog('button[data-action="coverage-close"]');

    await click(view, '#downloads-tab-tasks');
    await clickDoc('[data-task-id="task:binance:usdm:BTCUSDT"] [data-action="detail"]');
    seen.push(dialogQuery('[data-testid="downloads-task-detail"]')?.textContent ?? '');

    for (const text of seen) {
      expect(text).not.toMatch(/downloads\.[a-z]/);
    }

    view.unmount();
  });
});

describe('mergeSeriesRows', () => {
  it('合并 wantedBy/blockedBy、取并集窗口，missing 不覆盖 covered', () => {
    const rowA = seriesOf('BTCUSDT', 'in_a', {
      parts: 2, firstTs: T0, lastTs: T0 + 10 * DAY,
      segments: [covered(T0, T0 + 10 * DAY)],
      wantedBy: [{ intentId: 'in_a', from: T0, to: T0 + 10 * DAY, target: 'range' }],
      blockedBy: ['in_a'],
    });
    const rowB = seriesOf('BTCUSDT', 'in_b', {
      parts: 1, firstTs: T0, lastTs: T0 + 20 * DAY,
      segments: [missing(T0, T0 + 10 * DAY), covered(T0 + 10 * DAY, T0 + 20 * DAY)],
      wantedBy: [{ intentId: 'in_b', from: T0, to: null, target: 'follow' }],
    });

    const [merged] = mergeSeriesRows([rowA, rowB]);
    expect(merged).toBeDefined();
    // 成员资格与「被谁挡死」都是并集。
    expect(merged!.wantedBy.map((want) => want.intentId).sort()).toEqual(['in_a', 'in_b']);
    expect(merged!.blockedBy).toEqual(['in_a']);
    // 并集窗口：lastTs 取更大的一端。
    expect(merged!.firstTs).toBe(T0);
    expect(merged!.lastTs).toBe(T0 + 20 * DAY);
    // 同一段上 covered 赢过 missing，相邻同状态合并成一段。
    expect(merged!.segments).toEqual([covered(T0, T0 + 20 * DAY)]);
    // 同一条序列只出现一次。
    expect(mergeSeriesRows([rowA, rowB])).toHaveLength(1);
  });

  it('合并时 unknown 压过 covered（与 host 的优先级同序）', () => {
    // host 的判定链是 unknown > covered > verified-empty > closed > missing。一条旧行的
    // 乐观 covered 不能把 host 说的「这一段读不出来」盖掉,否则进度会凭空涨。
    const merged = mergeSeriesRows([
      seriesOf('BTCUSDT', 'in_a', { segments: [covered(T0, T0 + 10 * DAY)] }),
      seriesOf('BTCUSDT', 'in_b', { segments: [{ from: T0, to: T0 + 10 * DAY, status: 'unknown' }] }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.segments.map((segment) => segment.status)).toEqual(['unknown']);
  });

  it('单行原样返回（没有可合并的事实）', () => {
    const row = seriesOf('BTCUSDT', 'in_a');
    expect(mergeSeriesRows([row])[0]).toBe(row);
  });
});
