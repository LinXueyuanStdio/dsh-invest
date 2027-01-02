/**
 * 用户故事：每个场景的第二源能被选中，并在真实页面里出数。
 *
 * 做法：排除其余候选、钉住第二源、刷新页面，再打开对应的榜单/卡片。
 *
 * 榜单页不能依赖控制 dataset 才走场景：它只补可用性与刷新下限，缺帧时客户端按
 * 共享目录里声明的 scene 兜底（不能退回主导出 dataset，否则会绕过场景选择）。
 * 出数后还看该 scene 订阅帧上的 `source` 是否等于钉住的第二源 —— 这证明页面确实
 * 通过场景读了第二源，而不是碰巧从主源拿到了行。不能要求 `lastSampleAt` 必须前进：
 * 读缓存命中时场景照常供数但不记新样本；旧源 topic 的 last 帧还会先以 stale replay
 * 到达，rows 可见不代表钉住的新源已供数，所以必须等 `source` 匹配。
 * 若页面确实走了场景、但第二源自己返回 `upstream-error`/`rate-limited`，出数超时
 * 按上游故障 skip；拿不到这条证据就照常判失败（不能拿 skip 盖住换源回归）。
 */

import { upstreamEvidence } from '../../support/upstream.ts';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { appUrl } from '../../support/env.ts';
import { openHome, openRanking } from '../../support/home.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

interface SceneCase {
  /** 场景 id。 */
  readonly scene: string;
  /** 钉住的第二源。 */
  readonly source: string;
  /** 首页二级类目名。 */
  readonly category: RegExp;
  /** 类目内榜单 chip；只有一个榜的类目没有 chip。 */
  readonly chip?: RegExp;
  /** 截图文件名（ASCII）。 */
  readonly slug: string;
}

interface SceneView {
  readonly id: string;
  readonly next: string | null;
  readonly candidates: readonly {
    readonly source: string;
    readonly blocked: boolean;
    readonly lastSampleAt: number | null;
    readonly lastError: { readonly code: string; readonly at: number; readonly evidence?: string } | null;
  }[];
}

const HOME_CASES: readonly SceneCase[] = [
  { scene: 'home:ranking:eastmoney.a-share-gainers', source: 'sina:a-share-movers', category: /^(A股|A-shares)$/, chip: /^(涨幅|Gainers)$/, slug: 'a-share-gainers-sina' },
  { scene: 'home:ranking:dsh-invest-home.ths-hot', source: 'eastmoney:hot-rank', category: /^(A股|A-shares)$/, chip: /^(人气|Popular)$/, slug: 'a-share-popular-eastmoney' },
  { scene: 'home:ranking:eastmoney.a-share-losers', source: 'sina:a-share-losers', category: /^(A股|A-shares)$/, chip: /^(跌幅|Losers)$/, slug: 'a-share-losers-sina' },
  { scene: 'home:ranking:eastmoney.a-share-main-inflow', source: 'sina:a-share-inflow', category: /^(A股|A-shares)$/, chip: /^(主力净流入|Main inflow)$/, slug: 'a-share-inflow-sina' },
  { scene: 'home:ranking:eastmoney.a-share-net-outflow', source: 'sina:a-share-outflow', category: /^(A股|A-shares)$/, chip: /^(主力净流出|Net outflow)$/, slug: 'a-share-outflow-sina' },
  { scene: 'home:ranking:eastmoney.a-share-limit-up', source: 'ths:limit-up', category: /^(A股|A-shares)$/, chip: /^(涨停|Limit up)$/, slug: 'a-share-limit-up-ths' },
  { scene: 'home:ranking:eastmoney.a-share-limit-up', source: 'ths:api-limit-up', category: /^(A股|A-shares)$/, chip: /^(涨停|Limit up)$/, slug: 'a-share-limit-up-ths-api' },
  { scene: 'home:ranking:eastmoney.a-share-lhb', source: 'tushare:top-list', category: /^(A股|A-shares)$/, chip: /^(龙虎榜|Billboard)$/, slug: 'a-share-lhb-tushare' },

  { scene: 'home:ranking:eastmoney.sector-gainers', source: 'sina:sector-boards', category: /^(板块|Sectors)$/, chip: /^(涨幅|Gainers)$/, slug: 'sector-gainers-sina' },
  { scene: 'home:ranking:eastmoney.sector-industry', source: 'sina:sector-boards', category: /^(板块|Sectors)$/, chip: /^(行业热点|Industry)$/, slug: 'sector-industry-sina' },
  { scene: 'home:ranking:eastmoney.sector-concept', source: 'sina:concept-boards', category: /^(板块|Sectors)$/, chip: /^(概念热点|Concepts)$/, slug: 'sector-concept-sina' },

  { scene: 'home:ranking:eastmoney.hk-gainers', source: 'sina:hk-gainers', category: /^(港股|Hong Kong)$/, chip: /^(涨幅|Gainers)$/, slug: 'hk-gainers-sina' },
  { scene: 'home:ranking:eastmoney.hk-losers', source: 'sina:hk-losers', category: /^(港股|Hong Kong)$/, chip: /^(跌幅|Losers)$/, slug: 'hk-losers-sina' },

  { scene: 'home:ranking:dsh-invest-home.futures-cffex', source: 'sina:futures-movers', category: /^(期货|Futures)$/, chip: /^(中金所|CFFEX)$/, slug: 'futures-cffex-sina' },
  { scene: 'home:ranking:dsh-invest-home.futures-shfe', source: 'sina:futures-movers', category: /^(期货|Futures)$/, chip: /^(上期所|SHFE)$/, slug: 'futures-shfe-sina' },
  { scene: 'home:ranking:dsh-invest-home.futures-czce', source: 'sina:futures-movers', category: /^(期货|Futures)$/, chip: /^(郑商所|CZCE)$/, slug: 'futures-czce-sina' },
  { scene: 'home:ranking:dsh-invest-home.futures-ine', source: 'sina:futures-movers', category: /^(期货|Futures)$/, chip: /^(能源中心|INE)$/, slug: 'futures-ine-sina' },

  { scene: 'home:ranking:eastmoney.etf-amount', source: 'sina:etf-quotes', category: /^(ETF|ETFs)$/, chip: /^(成交额|Turnover)$/, slug: 'etf-amount-sina' },
  { scene: 'home:ranking:eastmoney.etf-gainers', source: 'sina:etf-quotes', category: /^(ETF|ETFs)$/, chip: /^(涨幅|Gainers)$/, slug: 'etf-gainers-sina' },
  { scene: 'home:ranking:eastmoney.etf-losers', source: 'sina:etf-quotes', category: /^(ETF|ETFs)$/, chip: /^(跌幅|Losers)$/, slug: 'etf-losers-sina' },

  { scene: 'home:ranking:sina.convertible-gainers', source: 'eastmoney:convertible-quotes', category: /^(可转债|Convertibles)$/, chip: /^(涨幅|Gainers)$/, slug: 'convertible-gainers-eastmoney' },
  { scene: 'home:ranking:sina.convertible-amount', source: 'eastmoney:convertible-quotes', category: /^(可转债|Convertibles)$/, chip: /^(成交额|Turnover)$/, slug: 'convertible-amount-eastmoney' },
  { scene: 'home:ranking:sina.convertible-losers', source: 'eastmoney:convertible-quotes', category: /^(可转债|Convertibles)$/, chip: /^(跌幅|Losers)$/, slug: 'convertible-losers-eastmoney' },

  { scene: 'home:ranking:eastmoney.us-gainers', source: 'fmp:movers', category: /^(美股|US)$/, chip: /^(涨幅|Gainers)$/, slug: 'us-gainers-fmp' },
  { scene: 'home:ranking:eastmoney.us-losers', source: 'fmp:movers', category: /^(美股|US)$/, chip: /^(跌幅|Losers)$/, slug: 'us-losers-fmp' },

  { scene: 'home:ranking:eastmoney.index-quotes', source: 'tencent:index-quotes', category: /^(指数|Indices)$/, slug: 'index-tencent' },
  { scene: 'home:ranking:dsh-invest-home.crypto-volume', source: 'binance:top-tickers', category: /^(加密|Crypto)$/, chip: /^(成交额|Turnover)$/, slug: 'crypto-volume-binance' },
  { scene: 'home:ranking:dsh-invest-home.crypto-gainers', source: 'binance:top-tickers', category: /^(加密|Crypto)$/, chip: /^(涨幅|Gainers)$/, slug: 'crypto-gainers-binance' },
  { scene: 'home:ranking:sina.metals', source: 'infoway:metals', category: /^(黄金商品|Commodities)$/, slug: 'metals-infoway' },
  { scene: 'home:ranking:sina.world-indices', source: 'eastmoney:world-indices', category: /^(全球|Global)$/, slug: 'world-indices-eastmoney' },
];

const BREADTH: SceneCase = {
  scene: 'market:breadth',
  source: 'tushare:market-breadth',
  category: /^(A股|A-shares)$/,
  slug: 'breadth-tushare',
};

/**
 * 页面自己发的会话头。
 *
 * pin 必须落进页面读数用的那一格工作区：裸 request 只能猜路径（macOS 上
 * `/var` 与 `/private/var` 是两个字符串），所以先看页面真正发了什么。
 */
async function pageHeaders(page: Page): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const listener = (request: import('@playwright/test').Request): void => {
    const sent = request.headers();
    for (const key of ['x-dsh-invest-session', 'x-dsh-invest-workspace']) {
      const value = sent[key];
      if (typeof value === 'string' && value !== '') headers[key] = value;
    }
  };
  page.on('request', listener);
  await openHome(page);
  await expect.poll(() => Object.keys(headers).length, { timeout: 20_000 }).toBeGreaterThan(0);
  page.off('request', listener);
  return headers;
}

/** 场景当前读数；`next` 是新订阅会选的候选。 */
async function sceneOf(
  request: APIRequestContext,
  scene: string,
  headers: Record<string, string>,
): Promise<SceneView | undefined> {
  const response = await request.get(new URL('/dsh-invest/scenes', appUrl()).toString(), { headers });
  expect(response.ok()).toBe(true);
  const body = await response.json() as {
    data?: { scenes?: SceneView[] };
  };
  return body.data?.scenes?.find((one) => one.id === scene);
}

/** 场景的候选 source 列表。 */
async function candidatesOf(
  request: APIRequestContext,
  scene: string,
  headers: Record<string, string>,
): Promise<readonly string[]> {
  const found = await sceneOf(request, scene, headers);
  return found?.candidates.map((one) => one.source) ?? [];
}

interface FrameMessage {
  readonly code?: string;
  readonly message?: string;
  readonly ch?: string;
  readonly kind?: string;
  readonly id?: string;
  readonly key?: { readonly dataset?: string; readonly scene?: boolean };
  readonly source?: string;
  readonly payload?: { readonly rows?: unknown };
}

/** 解一帧 mux 文本；Playwright 给的 payload 可能是跨 realm 的二进制视图。 */
function frameOf(payload: unknown): FrameMessage | undefined {
  let text: string;
  if (typeof payload === 'string') text = payload;
  else if (ArrayBuffer.isView(payload)) text = new TextDecoder().decode(payload as unknown as Uint8Array);
  else if (payload instanceof ArrayBuffer) text = new TextDecoder().decode(new Uint8Array(payload));
  else return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed as FrameMessage : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 取数帧把 provider 的读取超时标成 upstream-error/rate-limited，消息是
 * 「<源>: 读取超时(Nms)」。结构化错误码已经由宿主给出时，这段可读超时就是证据。
 */
function readTimeoutEvidence(message: string): string | undefined {
  return /读取超时\(\d+ms\)|No data arrived within \d+ seconds|数据在 \d+ 秒内没有到达/.exec(message)?.[0];
}

/** 记录某个 scene 订阅实际收到的供数 `source`（缓存回放也会带）。 */
function watchSceneSource(page: Page, scene: string) {
  const errors = new Map<string, string>();
  const sources = new Set<string>();
  let emptySource: string | undefined;
  page.on('websocket', (socket) => {
    const sceneById = new Map<string, string>();
    socket.on('framesent', ({ payload }) => {
      const frame = frameOf(payload);
      if (frame?.ch === 'sub' && frame.kind === 'dataset' && frame.id !== undefined
        && frame.key?.scene === true && frame.key.dataset === scene) {
        sceneById.set(frame.id, scene);
      }
    });
    socket.on('framereceived', ({ payload }) => {
      const frame = frameOf(payload);
      if (frame?.ch === 'err' && frame.id !== undefined && sceneById.get(frame.id) === scene
        && frame.message && (frame.code === 'rate-limited' || frame.code === 'upstream-error')) {
        errors.set(frame.message, frame.code);
      }
      if (frame?.ch === 'frame' && frame.id !== undefined && frame.source !== undefined
        && sceneById.get(frame.id) === scene) {
        sources.add(frame.source);
        const rows = frame.payload?.rows;
        emptySource = Array.isArray(rows) && rows.length === 0 ? frame.source : undefined;
      }
    });
  });
  return {
    receivedEmpty: (source: string) => emptySource === source,
    saw: (source: string) => sources.has(source),
    errorCode: (message: string) => errors.get(message),
    evidenceFor(source: string) {
      for (const [message, code] of errors) {
        if (!message.startsWith(source + ':')) continue;
        const evidence = upstreamEvidence(message)
          ?? (code === 'upstream-error' || code === 'rate-limited' ? readTimeoutEvidence(message) : undefined);
        if (evidence) return evidence;
      }
      return undefined;
    },
  };
}

/** 钉住一个源（`source: null` 回到自动）。 */
async function pin(
  request: APIRequestContext,
  scene: string,
  source: string | null,
  headers: Record<string, string>,
): Promise<void> {
  const response = await request.put(
    new URL(`/dsh-invest/scenes/${encodeURIComponent(scene)}/pin`, appUrl()).toString(),
    { data: { source }, headers },
  );
  expect(response.ok()).toBe(true);
}

/** 排除/恢复一个候选。 */
async function setExcluded(
  request: APIRequestContext,
  scene: string,
  source: string,
  excluded: boolean,
  headers: Record<string, string>,
): Promise<void> {
  const response = await request.put(
    new URL(`/dsh-invest/scenes/${encodeURIComponent(scene)}/exclude`, appUrl()).toString(),
    { data: { source, excluded }, headers },
  );
  expect(response.ok()).toBe(true);
}

/** 主列至少一格不是破折号：空表/错列会整列 `—`。 */
async function expectPrimaryValues(panel: Locator): Promise<void> {
  const cells = panel.locator('.dsh-invest-home-ranking-row .dsh-invest-home-ranking-metric[data-tier="primary"]');
  const values = (await cells.allTextContents()).map((one) => one.trim());
  expect(values.length).toBeGreaterThan(0);
  expect(values.some((one) => one !== '' && one !== '—')).toBe(true);
}

/**
 * 榜单错误态的重试入口：桌面悬停时行内按钮会隐藏，改由标题状态条上的按钮承接。
 * 两者任一存在都算页面提供了可操作的重试。
 */
function retryLocator(panel: Locator): Locator {
  return panel.locator(
    '.dsh-invest-home-ranking-sources .dsh-invest-home-card-retry, '
    + '.dsh-invest-home-ranking-state .dsh-invest-home-ranking-retry');
}

/** 当前是否已有可用的重试入口；不等待，供轮询使用。 */
async function retryable(panel: Locator): Promise<boolean> {
  const retry = retryLocator(panel);
  return await retry.count() > 0 && await retry.first().isEnabled().catch(() => false);
}

/**
 * 出数/出帧失败时收集证据：只有「页面已按场景选中钉住的源，且该源本轮确实报
 * rate-limited/upstream-error」才返回受限说明；否则返回 undefined 让调用方照常失败。
 */
async function pinnedUpstreamFailure(
  page: Page,
  panel: Locator,
  one: SceneCase,
  headers: Record<string, string>,
  sampleAt: number,
  watched: ReturnType<typeof watchSceneSource>,
): Promise<string | undefined> {
  // 刚切换涨跌榜时可能仍显示上一张榜的错误，等目标榜本轮采样后再核对。
  const sample = async () => (await sceneOf(page.request, one.scene, headers))
    ?.candidates.find((item) => item.source === one.source);
  let candidate = await sample();
  if ((candidate?.lastSampleAt ?? 0) <= sampleAt) {
    // 同一 dataset 的涨跌榜共享负缓存。命中时不重复记一次上游失败，
    // 必须同时验证当前场景的错误帧、来源和界面的同一条错误。
    let confirmed: string | undefined;
    await expect.poll(async () => {
      candidate = await sample();
      if ((candidate?.lastSampleAt ?? 0) > sampleAt) return true;
      const message = (await panel.getByRole('alert').allTextContents()).join(' ').trim();
      const code = watched.errorCode(message.replace(/(?:重试|Retry)$/i, '').trim());
      const proof = upstreamEvidence(message) ?? readTimeoutEvidence(message);
      if (proof && message.startsWith(one.source + ':') && code && await retryable(panel)) {
        confirmed = `${one.source} 本轮订阅 ${code}，可重试，${proof}`;
        return true;
      }
      return false;
    }, { timeout: 90_000 }).toBe(true).catch(() => undefined);
    if (confirmed) return confirmed;
  }
  const alert = await panel.locator('[role="alert"]').allTextContents();
  const visibleAlert = alert.join(' ').trim();
  const alertProof = visibleAlert === '' ? undefined
    : upstreamEvidence(visibleAlert)
      ?? (visibleAlert.startsWith(one.source + ':') ? readTimeoutEvidence(visibleAlert) : undefined);
  if (alertProof && visibleAlert.includes(one.source + ':') && await retryable(panel)) {
    return `${one.source} 已显示可重试的上游限制，${alertProof}`;
  }
  const usedPinned = (candidate?.lastSampleAt ?? 0) > sampleAt;
  const failedPinned = candidate?.lastError !== null
    && candidate?.lastError !== undefined
    && candidate.lastError.at > sampleAt;
  const blockedPinned = candidate?.blocked === true
    && candidate?.lastError !== null
    && candidate?.lastError !== undefined
    && ['rate-limited', 'upstream-error'].includes(candidate.lastError.code)
    && (candidate.lastError.evidence ?? watched.evidenceFor(one.source)) !== undefined;
  if (!(usedPinned && failedPinned) && !blockedPinned) return undefined;
  const code = candidate.lastError.code;
  const reason = alert.join(' ').trim();
  // 不能仅凭一次失败采样跳过。必须看见可操作的错误态，或旧数据仍可读。
  if (reason) {
    const retry = retryLocator(panel);
    expect(await retry.count()).toBeGreaterThan(0);
    await expect(retry.first()).toBeEnabled();
  } else {
    await expectPrimaryValues(panel);
  }
  // 熔断后最新错误可能只剩冷却提示。只接受本次页面订阅中同场景、同源的上游证据。
  const evidence = candidate.lastError.evidence ?? upstreamEvidence(reason)
    ?? (candidate.blocked ? watched.evidenceFor(one.source) : undefined);
  if (!evidence || !['rate-limited', 'upstream-error'].includes(code)) return undefined;
  return usedPinned && failedPinned
    ? `${one.source} 本轮采样 ${code}，${reason ? '可重试' : '保留已验证的旧数据'}，${evidence}`
    : `${one.source} 仍在熔断冷却中（上次 ${code}），${reason ? '可重试' : '保留已验证的旧数据'}，${evidence}`;
}

for (const one of HOME_CASES) {
  test(`US-20 第二源出数：${one.scene} ← ${one.source}`, async ({ page }, testInfo) => {
    test.skip(one.source === 'ths:api-limit-up' && !process.env.HITHINK_FINANCE_API_KEY?.trim(), '同花顺官方涨停池需要 API Key');
    test.setTimeout(420_000);
    const headers = await pageHeaders(page);
    const candidates = await candidatesOf(page.request, one.scene, headers);
    test.skip(!candidates.includes(one.source), `这个部署没有候选 ${one.source}`);
    const others = candidates.filter((source) => source !== one.source);
    for (const source of others) await setExcluded(page.request, one.scene, source, true, headers);
    await pin(page.request, one.scene, one.source, headers);
    try {
      const pinnedScene = await sceneOf(page.request, one.scene, headers);
      expect(pinnedScene?.next).toBe(one.source);
      const sampleAt = pinnedScene?.candidates.find((candidate) => candidate.source === one.source)?.lastSampleAt ?? 0;
      const watched = watchSceneSource(page, one.scene);
      await page.reload();
      const { ranking } = await openRanking(page);
      const category = ranking.locator('.dsh-invest-home-ranking-cats')
        .getByRole('tab', { name: one.category });
      await expect(category).toBeVisible({ timeout: 20_000 });
      await category.click();
      const panel = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
      await expect(panel).toBeVisible({ timeout: 20_000 });
      if (one.chip !== undefined) {
        const chip = panel.locator('.dsh-invest-home-ranking-chip').filter({ hasText: one.chip });
        await expect(chip).toHaveCount(1, { timeout: 20_000 });
        // 已是当前榜时按钮上叠着标题状态条（失败时的重试），不要再点它。
        if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click();
      }
      const rows = panel.locator('.dsh-invest-home-ranking-row');
      const content = rows.first().or(panel.getByRole('alert')).first();
      // 锁定的源需要凭据但此部署没配（例如没有 INFOWAY_API_KEY）：面板只给配置入口。
      const setup = panel.locator('.dsh-invest-home-source-setup');
      if (one.scene === 'home:ranking:eastmoney.a-share-limit-up') {
        // 盘前可以没有涨停股。必须是目标订阅的明确空数组，且当前榜单也展示空态。
        const empty = panel.locator('.dsh-invest-home-ranking-state').filter({ hasText: /^(暂无数据|No data)$/ });
        await expect.poll(async () => await content.isVisible()
          || await setup.isVisible().catch(() => false)
          || (watched.receivedEmpty(one.source) && await empty.isVisible()), { timeout: 90_000 }).toBe(true);
        if (watched.receivedEmpty(one.source) && await empty.isVisible()) {
          await expect(rows).toHaveCount(0);
          await page.screenshot({ path: testInfo.outputPath(one.slug + '-empty.png'), fullPage: true });
          return;
        }
      } else {
        await expect.poll(async () => await setup.isVisible().catch(() => false)
          || await content.isVisible(), { timeout: 90_000 }).toBe(true);
      }
      if (await setup.isVisible().catch(() => false)) {
        testInfo.annotations.push({
          type: 'upstream-restriction',
          description: `${one.source} 未配置凭据，页面停在数据源配置引导`,
        });
        await page.screenshot({ path: testInfo.outputPath(one.slug + '-unconfigured.png'), fullPage: true });
        return;
      }
      if (!await rows.first().isVisible()) {
        const failure = await pinnedUpstreamFailure(page, panel, one, headers, sampleAt, watched);
        if (failure !== undefined) {
          testInfo.annotations.push({ type: 'upstream-restriction', description: failure });
          await page.screenshot({ path: testInfo.outputPath(`${one.slug}-restricted.png`), fullPage: true });
          return;
        }
        try {
          await expect(rows.first()).toBeVisible({ timeout: 90_000 });
        } catch (error) {
          // 错误帧可能比第一次轮询晚到；再确认一次可重试的上游限制，别把它当产品失败。
          const late = await pinnedUpstreamFailure(page, panel, one, headers, sampleAt, watched);
          if (late !== undefined) {
            testInfo.annotations.push({ type: 'upstream-restriction', description: late });
            await page.screenshot({ path: testInfo.outputPath(`${one.slug}-restricted.png`), fullPage: true });
            return;
          }
          throw error;
        }
      }
      expect(await rows.count()).toBeGreaterThan(0);
      await expectPrimaryValues(panel);
      try {
        await expect.poll(() => watched.saw(one.source), {
          // 海外/东财榜单第一帧偶发很慢（同一次运行的下一轮通常 10s 内到）；给它更长的到达窗口。
          timeout: 240_000,
          message: `页面没有通过场景读到钉住的 ${one.source}（订阅帧 source）`,
        }).toBe(true);
      } catch (error) {
        /*
         * 上一轮/上次订阅的 last 帧会先以 stale replay 到达（source 是旧源），
         * 所以 rows 可见不代表钉住的新源已供数。若新源自己只是上游失败/限流，
         * 同样带证据 skip。
         */
        const reason = await pinnedUpstreamFailure(page, panel, one, headers, sampleAt, watched);
        if (reason !== undefined) {
          testInfo.annotations.push({ type: 'upstream-restriction', description: reason });
          await page.screenshot({ path: testInfo.outputPath(`${one.slug}-restricted.png`), fullPage: true });
          return;
        }
        throw error;
      }
      await page.screenshot({ path: testInfo.outputPath(`${one.slug}.png`), fullPage: true });
    } finally {
      await pin(page.request, one.scene, null, headers).catch(() => undefined);
      for (const source of others) {
        await setExcluded(page.request, one.scene, source, false, headers).catch(() => undefined);
      }
    }
  });
}

test(`US-20 第二源出数：${BREADTH.scene} ← ${BREADTH.source}`, async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const headers = await pageHeaders(page);
  const candidates = await candidatesOf(page.request, BREADTH.scene, headers);
  test.skip(!candidates.includes(BREADTH.source), `这个部署没有候选 ${BREADTH.source}`);
  const others = candidates.filter((source) => source !== BREADTH.source);
  for (const source of others) await setExcluded(page.request, BREADTH.scene, source, true, headers);
  await pin(page.request, BREADTH.scene, BREADTH.source, headers);
  try {
    await page.reload();
    await openMarket(page);
    const panel = await openMarketTab(page, 'a-share');
    const breadth = panel.locator('.dsh-invest-market-breadth');
    try {
      await expect(breadth).toBeVisible({ timeout: 90_000 });
    } catch (error) {
      const notice = panel.locator('[role="alert"][data-error-code]').first();
      if (await notice.isVisible().catch(() => false)) {
        const code = await notice.getAttribute('data-error-code') ?? '';
        const message = await notice.getAttribute('title') ?? '';
        const retry = notice.getByRole('button', { name: /重试|Retry/i }).first();
        const proven = code === 'rate-limited' || code === 'upstream-error' || upstreamEvidence(message) !== undefined;
        if (proven && await retry.isEnabled().catch(() => false)) {
          testInfo.annotations.push({ type: 'upstream-restriction', description: `${BREADTH.source} ${code} ${message}` });
          await page.screenshot({ path: testInfo.outputPath(`${BREADTH.slug}-restricted.png`), fullPage: true });
          return;
        }
      }
      throw error;
    }
    const label = await breadth.getAttribute('aria-label');
    expect(label).toMatch(/Up|Down|涨|跌/u);
    expect(label).toMatch(/\d/u);
    await page.screenshot({ path: testInfo.outputPath(`${BREADTH.slug}.png`), fullPage: true });
  } finally {
    await pin(page.request, BREADTH.scene, null, headers).catch(() => undefined);
    for (const source of others) {
      await setExcluded(page.request, BREADTH.scene, source, false, headers).catch(() => undefined);
    }
  }
});
