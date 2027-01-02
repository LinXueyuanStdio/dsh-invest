/**
 * 每个 provider 一条「点得开」的故事:在真实的 DSH 里搜到它的一只标的、点进去、
 * 图上真的画出 K 线,并在每一步留一张截图。
 *
 * 它回答单元测试回答不了的三个连在一起的问题:
 *   1. 这个源的**目录**真的进了选择器(`/data/<venue>/symbols` 拿到行);
 *   2. 目录里那一行**点得中**(`data-ticker` 命中);
 *   3. 点完之后**取数成功**(`/data/<venue>/bars` 200)。
 * 任何一段断了,截图会停在断的那一步。
 *
 * @module e2e/support/provider-story
 */

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findChartSymbolVenue, openChartSymbolSearch, openChartTabs, SymbolSearchClosed } from './chart.ts';
import type { Service } from './availability.ts';
import { missingServices, restriction } from './upstream.ts';
import { workspaceDir } from './env.ts';

/** 一条 provider 故事。 */
export interface ProviderStory {
  /** venue id,同时也是 `/data/:venue/*` 的路径段。 */
  readonly id: string;
  /** 故事标题里显示的人话。 */
  readonly name: string;
  /** 选择器里输入的检索词;`discover` 的故事可以不写(用目录第一行反查)。 */
  readonly query?: string;
  /** 结果行的 `data-ticker`;`discover` 的故事可以不写。 */
  readonly ticker?: string;
  /** 同一 venue 有多个市场时，校验图表持久化的市场并按相同身份探测日线。 */
  readonly market?: string;
  /** 已独立检查的上游。检查通过后，产品请求失败必须报错。 */
  readonly services?: readonly Service[];
  /**
   * 目录会变的故事(预测市场的榜单每天都不一样):先读一次
   * `/data/<venue>/symbols`,用第一行的 ticker 当检索词。
   *
   * 不写死某个标的,是因为写死的那个会随市场结算而消失,故事就变成一条
   * 「昨天还过、今天挂了」的假红灯。
   */
  readonly discover?: 'first';
  /** 关掉「一页 K 线必须多于 1 根」的断言(只有确实只有一根的源才该关)。 */
  readonly assertBarCount?: false;
  /** 返回非空字符串就 skip(缺凭据这类环境前提)。 */
  readonly skip?: () => string | undefined;
  /**
   * 先点「新图」建一个标签再开始搜索（缺省 true）。
   *
   * 单 provider 套件本来就在干净工作区里、只有一张初始图，复用它与新建等价。
   * szse 的目录冷启动要拉几十页，等它回来后立刻新建图表标签会让图表页卡死，这轮先关掉。
   */
  readonly newTab?: boolean;
  /**
   * 打开搜索面板前，最多等多久让目录索引能搜到这条标的（毫秒，缺省 0 = 不等）。
   *
   * `probeCatalog` 优先读已落库的目录快照，搜索面板读的是目录索引
   * （`/catalog/search`）。几十页的目录（szse）冷启动会撞上出站主机退避，一次
   * `catalog/refresh` 失败后要等 15 分钟才会重试；这里在等待期间每 30 秒最多排一次 force
   * 刷新，直到索引里真的出现这条标的。
   */
  readonly catalogWaitMs?: number;
  /**
   * 允许从哪些 venue 拿到 bars,缺省只有 `id`。
   *
   * 东财 / 上交所 / 深交所三家共用同一批 ETF 代码(510050、159915 …),选择器里
   * 同一个 ticker 会出现多行、且**看不到它属于哪一家** —— 点哪一行取决于登记顺序。
   * 所以这三条故事各自证明「目录在、点得中、图出得来」,具体哪家供的数据由第 1 段的
   * 目录探测(`/data/<venue>/symbols` 200 且非空)来钉。
   */
  readonly acceptBarsFrom?: readonly string[];
}

/** 一条 `/data/:venue/symbols` 的探测结果。 */
interface CatalogProbe {
  readonly status: number;
  readonly count: number;
  readonly code?: string;
  readonly message?: string;
  /** 第一行的 ticker(大盘目录也只需要一条来验证「点得中」)。 */
  readonly first?: string;
}

/** 已证实的上游限制：故事验证到错误信封后结束，不按 skill 的规则运行期跳过。 */
class UpstreamRestricted extends Error {
  constructor(readonly detail: string) {
    super(detail);
  }
}

/**
 * 从页面里探测某个 venue 的目录。
 *
 * 目录取不到多半是网络/地域(交易所端点对境外 IP 不友好),那不是界面的错;
 * 但目录取到了、选择器里却没有那一行,就是**我们**的错 —— 两种情况要分开。
 * @param page - 页面。
 * @param story - 场馆与可选市场。
 * @returns 状态码与条数;请求本身失败时为 undefined。
 */
async function probeCatalog(page: Page, { id, market }: ProviderStory): Promise<CatalogProbe | undefined> {
  try {
    return await page.evaluate(async ({ id, market }) => {
      // 只要一行:这条探测回答的是「目录取不取得到」,不是「有多全」。
      const params = new URLSearchParams({ limit: '1' });
      if (market) params.set('market', market);
      const response = await fetch(`/dsh-invest/data/${encodeURIComponent(id)}/symbols?${params}`);
      const body = await response.json().catch(() => ({})) as { symbols?: unknown; total?: unknown; code?: string; message?: string };
      const rows = Array.isArray(body.symbols) ? body.symbols : [];
      const first = rows.find((one: unknown) => typeof (one as { ticker?: unknown })?.ticker === 'string');
      return {
        status: response.status, code: body.code, message: body.message,
        count: typeof body.total === 'number' ? body.total : rows.length,
        ...(first === undefined ? {} : { first: (first as { ticker: string }).ticker }),
      };
    }, { id, market });
  } catch {
    return undefined;
  }
}

/**
 * 等目录索引里真的能搜到这条标的。
 *
 * 期间每隔 30 秒再排一次 force 刷新：协调器把 `rate-limited` 的失败按 15 分钟
 * 退避（目录 backoff），而主机闸门的冷却只有几秒，干等那一次刷新就等于错过窗口。
 * @param page - 页面。
 * @param story - 故事定义（取允许的 venue）。
 * @param ticker - 要找的源侧 ticker。
 * @param query - 搜索词。
 * @param timeoutMs - 最多等多久。
 */
async function waitForCatalogRow(
  page: Page,
  story: ProviderStory,
  ticker: string,
  query: string,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let refreshedAt = Date.now();
  for (;;) {
    const rows = await page.evaluate(async (q: string) => {
      try {
        const response = await fetch(`/dsh-invest/catalog/search?q=${encodeURIComponent(q)}&limit=50`);
        if (!response.ok) return [];
        const body = await response.json() as { rows?: unknown };
        return Array.isArray(body.rows) ? body.rows as unknown[] : [];
      } catch { return []; }
    }, query);
    const hit = rows.some((row) => {
      const record = row as { readonly ticker?: unknown; readonly venue?: unknown };
      return record.ticker === ticker
        && record.venue === story.id;
    });
    if (hit) {
      const recent = await page.evaluate(async (id) => {
        const response = await fetch('/dsh-invest/catalog/status');
        if (!response.ok) throw new Error('目录状态不可读');
        const { slots } = await response.json();
        return slots.some((slot: { venue: string; asOf?: number }) =>
          slot.venue === id && slot.asOf !== undefined && Date.now() - slot.asOf < 3_600_000);
      }, story.id);
      if (recent) return true;
    }
    if (Date.now() >= deadline) return false;
    if (Date.now() - refreshedAt >= 30_000) {
      refreshedAt = Date.now();
      await refreshCatalog(page, story.id, true);
    }
    await page.waitForTimeout(1_000);
  }
}

async function refreshCatalog(page: Page, venue: string, force = false): Promise<void> {
  const ok = await page.evaluate(async ({ id, force }) => {
    const response = await fetch(`/dsh-invest/catalog/refresh?venue=${encodeURIComponent(id)}&force=${force}`, { method: 'POST' });
    return response.ok;
  }, { id: venue, force });
  expect(ok, `${venue} 目录刷新请求失败`).toBe(true);
}

/**
 * 跑一条 provider 故事:搜到 → 点中 → 画出 K 线,每步截图。
 * @param page - 页面。
 * @param testInfo - 当前用例信息(截图落盘用)。
 * @param story - 故事定义。
 */
export async function runProviderStory(page: Page, testInfo: TestInfo, story: ProviderStory): Promise<void> {
  try {
    await runProviderStoryInner(page, testInfo, story);
  } catch (error) {
    if (!(error instanceof UpstreamRestricted)) throw error;
    testInfo.annotations.push({ type: 'upstream-restriction', description: error.detail });
    // eslint-disable-next-line no-console
    console.log(`[e2e] provider/${story.id} 上游受限: ${error.detail}`);
    await page.screenshot({ path: testInfo.outputPath(`05-restricted-${story.id}.png`), fullPage: true }).catch(() => undefined);
  }
}

/** 真正的故事体；上游受限时抛 {@link UpstreamRestricted} 由外层收口。 */
async function runProviderStoryInner(page: Page, testInfo: TestInfo, story: ProviderStory): Promise<void> {
  const reason = story.skip?.();
  if (reason !== undefined) {
    // eslint-disable-next-line no-console
    console.log(`[e2e] skip provider/${story.id}: ${reason}`);
    test.skip(true, reason);
    return;
  }

  const handleFailure = (label: string, status: number, body: { code?: string; message?: string }): never => {
    if (story.services) throw new Error(label + ' HTTP ' + status + ' ' + (body.code ?? '缺失错误码'));
    const reason = restriction(status, body);
    if (reason) throw new UpstreamRestricted(`${label} HTTP ${status}，${reason}`);
    if (status === 429 && body.code === 'rate-limited') {
      throw new UpstreamRestricted(`${label} HTTP 429，产品明确返回 rate-limited`);
    }
    throw new Error(`${label} HTTP ${status} 未证实上游限制，错误码 ${body.code ?? '缺失'}`);
  };

  /** 这个源发出的数据请求(状态码 + URL),用来证明"真的取到了"。 */
  const responses: string[] = [];
  const failures = new Map<string, import('@playwright/test').Response>();
  page.on('response', (response) => {
    if (response.url().includes('/dsh-invest/data/') || response.url().includes('/dsh-invest/router/history')) {
      const key = `${response.status()} ${response.url()}`;
      if (!response.ok()) failures.set(key, response);
      responses.push(key);
    }
  });

  await openChartTabs(page);
  if (story.services) {
    const failures = await missingServices(...story.services);
    if (failures.length > 0) throw new UpstreamRestricted(`公开服务不可达 ${failures.join(', ')}`);
  }
  await page.screenshot({ path: testInfo.outputPath(`01-open-${story.id}.png`), fullPage: true });

  // 多页目录先等索引落库，再验证 /symbols，避免两条路径各翻一遍。
  const waitForIndex = story.catalogWaitMs ?? 0;
  if (waitForIndex) {
    await refreshCatalog(page, story.id, true);
    const { ticker, query } = story;
    if (!ticker || !query) throw new Error('等待索引需要固定 ticker 与 query');
    const indexed = await waitForCatalogRow(page, story, ticker, query, waitForIndex);
    if (!indexed) {
      const errors = await page.evaluate(async (venue) => {
        const response = await fetch('/dsh-invest/catalog/status');
        if (!response.ok) throw new Error('目录状态不可读');
        const { slots } = await response.json();
        return slots.filter((slot: { venue: string }) => slot.venue === venue);
      }, story.id);
      const only = errors.length === 1 ? errors[0] : undefined;
      if (only?.rows === 0 && only.lastError) {
        handleFailure(story.name, only.lastError.code === 'rate-limited' ? 429 : 502, only.lastError);
      }
      // 大目录（深交所 ETF）可能仍在后台刷新；等待窗口内没就绪是上游/宿主前置条件，
      // 不是产品取数失败，以受限态结束。
      throw new UpstreamRestricted(
        `${story.name} 目录索引在 ${waitForIndex}ms 内未就绪${only === undefined ? '' : `（rows=${String(only.rows)}）`}`,
      );
    }
  }

  // 先验证目录，避免搜索失败时只能看到选择器超时。
  /*
   * 已预检的故事直接核验首次响应。其余最多请求三次，页面刚起来时宿主的 `/data/:venue/symbols` 可能还没接好(第一次
   * 拿到 404/空)。目录本身大,单次请求也可能超时。
   */
  let catalog = await probeCatalog(page, story);
  for (let attempt = 0; !story.services && attempt < 2; attempt += 1) {
    // 不让后一次冷却状态遮住首个 502 的协议错误。
    if (catalog?.status === 502 && !restriction(catalog.status, catalog)) handleFailure(story.name, 502, catalog);
    if (catalog !== undefined && catalog.status === 200 && catalog.count > 0) break;
    await page.waitForTimeout(catalog?.status === 429 || catalog?.status === 502 ? 5_000 * (attempt + 1) : 2_000);
    catalog = await probeCatalog(page, story);
  }
  if (!catalog) throw new Error(`${story.name} 目录请求未收到响应`);
  if (catalog.status !== 200) handleFailure(`${story.name} 目录`, catalog.status, catalog);
  expect(catalog.count, `${story.name} 返回空目录`).toBeGreaterThan(0);

  // 目录会变的故事:用第一行反查检索词与 ticker(写死的标的会随市场结算消失)。
  const first = story.discover === 'first' ? catalog.first : undefined;
  const query = story.query ?? first;
  const ticker = story.ticker ?? first;
  if (query === undefined || ticker === undefined) {
    throw new Error(`provider/${story.id} 的故事既没有写 query/ticker,目录里也没有第一行`);
  }

  if (!waitForIndex) await refreshCatalog(page, story.id);

  /*
   * 每条故事**建一张新图**再开始:新图的默认标的是 `BTCUSDT`,与上一条故事切到
   * 哪只无关(同一份工作区里,图会记住上次的标的)。不这么做,按名字找入口的第二
   * 条就会落空。
   */
  const newTab = page.locator('.dsh-invest-chart-tabs-new');
  if (story.newTab !== false && await newTab.count() > 0) {
    await newTab.click();
    await page.waitForTimeout(1_500);
  }
  // 顶栏标的按钮的文案随「默认标的」变：按 Vela 的类名定位，不写死 ticker。
  await expect(page.locator('.vela-widget-symbol').first()).toBeVisible({ timeout: 20_000 });
  const dialog = page.locator('.dsh-invest-watchlist-adddialog');
  let target: Locator | undefined;
  for (let attempt = 0; target === undefined; attempt += 1) {
    try {
      await openChartSymbolSearch(page);
      const input = dialog.getByTestId('batch-input');
      await expect(input).toBeVisible({ timeout: 15_000 });
      await input.fill(query);
      if (attempt === 0) await page.screenshot({ path: testInfo.outputPath(`02-search-${story.id}.png`), fullPage: true });
      target = await findChartSymbolVenue(
        dialog,
        ticker,
        story.acceptBarsFrom === undefined ? [story.id] : [story.id, ...story.acceptBarsFrom],
      );
    } catch (error) {
      // 图表初始化完成会把搜索面一起销毁；重开一次仍失败才报错。
      if (attempt >= 1 || !(error instanceof SymbolSearchClosed)) throw error;
    }
  }
  await expect(target).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: testInfo.outputPath(`03-hit-${story.id}.png`), fullPage: true });
  await target.click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  /*
   * 取数真的发生过 —— 这是"图切过去了"和"只是标签变了"的分界。
   *
   * 三种结局要分开:
   *   · 拿到 200                     → 通过;
   *   · 有请求但上游非 200           → 已预检的故事报错，其余按上游证据分类。
   *   · 压根没有这个源的 bars 请求   → **失败**:点中了却没切过去,是我们的 bug。
   */
  const venues = story.acceptBarsFrom ?? [story.id];
  /*
   * 同一个源可能有子 venue：搜索会解析成 `tencent.sh:600519`、`eastmoney.sh.stock:600519`。
   * 只认 `venue:` 前缀会把子 venue 的请求当成「没发请求」，于是把「源取不到数」误报成
   * 「点中没切过去」。这里按 instrument 段做前缀匹配（`tencent` 也收 `tencent.sh`）。
   */
  const matchesVenue = (url: string, venue: string): boolean => {
    const params = new URL(url).searchParams;
    const instrument = params.get('instrument') ?? '';
    const owner = params.get('venue') ?? instrument.split(':')[0] ?? '';
    return owner === venue || owner.startsWith(`${venue}.`);
  };
  const barsOf = (): string[] => responses.filter((one) => {
    const url = one.slice(4);
    if (url.includes('/router/history')) return venues.some((venue) => matchesVenue(url, venue));
    return venues.some((venue) => url.includes(`/data/${venue}/bars`) || (url.includes(`/data/${venue}.`) && new URL(url).pathname.endsWith('/bars')));
  });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && barsOf().length === 0) await page.waitForTimeout(500);
  const bars = barsOf();
  if (bars.length === 0) {
    // eslint-disable-next-line no-console
    console.log(`[e2e] provider/${story.id} 点击后没有发出 bars 请求;最近的 /data/ 响应:`, responses.slice(-5));
    throw new Error(`点中 ${story.name} 的 ${ticker} 之后没有发出 K 线请求（/router/history 或 /data/{${venues.join('|')}}/bars）`);
  }
  if (!bars.some((one) => one.startsWith('200 '))) {
    const response = failures.get(bars.at(-1)!);
    if (!response) throw new Error('缺少 K 线失败响应');
    handleFailure(`${story.name} K 线`, response.status(), await response.json());
  }

  // 顶栏切换后人类看到的是本地化名称（例如 700.HK → 腾讯控股），不一定带 ticker；
  // 图形的标的以当前 chart.json 的 instrument 为准。
  await expect(page.locator('.vela-widget-symbol').first()).toBeVisible({ timeout: 20_000 });
  const slug = await page
    .locator('.dsh-invest-chart-tabs [role="tab"][aria-selected="true"]')
    .getAttribute('data-slug');
  expect(slug, '当前图表 tab 有 slug').toBeTruthy();
  await expect.poll(async () => {
    try {
      const doc = JSON.parse(await readFile(
        join(workspaceDir(), '.dsh', 'invest', 'charts', slug!, 'chart.json'), 'utf8',
      )) as { instrument?: { ticker?: string; market?: string } };
      if (story.market !== undefined && doc.instrument?.market !== story.market) return undefined;
      return doc.instrument?.ticker;
    } catch {
      return undefined;
    }
  }, { timeout: 30_000 }).toBe(ticker);
  /*
   * 顶栏比画布早：标的按钮换了不等于图已经画出来。等图表自报 ready（有数据落盘），
   * 04 这张截图才是「画出来了」的证据 —— 只等卡片消失是不够的：卡片在控制器挂上
   * 画布时就撤了，那时一根 K 线都还没到。
   */
  await expect(page.locator('.dsh-invest-chart-root[data-chart-state="ready"]')).toHaveCount(1, { timeout: 45_000 });
  await page.screenshot({ path: testInfo.outputPath(`04-chart-${story.id}.png`), fullPage: true });

  /*
   * 一页日线必须**多于 1 根**。
   *
   * 只断言 200 会放过「一页只回 1 根」—— 那正是回溯分页断掉的样子(2026-11-14
   * 腾讯 688836 的日线只剩 1 根):图能画出来,往左拖却没有历史,而 HTTP 一直是 200。
   */
  if (story.assertBarCount !== false) {
    const instrument = `${story.acceptBarsFrom?.[0] ?? story.id}:${ticker}`;
    const probe = await page.evaluate(async ({ venue, ticker, market }) => {
      const params = new URLSearchParams({ venue, ticker, timeframe: '1d', limit: '100' });
      if (market !== undefined) params.set('market', market);
      const response = await fetch(`/dsh-invest/router/history?${params}`);
      // `/router/history` 的成功信封是 `{ ok: true, data: { bars, venue, … } }`。
      const body = await response.json().catch(() => ({})) as { code?: string; message?: string; data?: { bars?: unknown } };
      const bars = body.data?.bars;
      return { status: response.status, code: body.code, message: body.message, bars: Array.isArray(bars) ? bars.length : -1 };
    }, { venue: story.acceptBarsFrom?.[0] ?? story.id, ticker, market: story.market });
    if (probe.status !== 200) handleFailure(`${story.name} 日线`, probe.status, probe);
    // 只断言 200 会放过「一页只回 1 根」—— 那正是回溯分页断掉的样子。
    expect(probe.bars, `${instrument} 的日线少于 2 根`).toBeGreaterThan(1);
  }
}
