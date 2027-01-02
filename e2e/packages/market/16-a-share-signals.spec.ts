import { expect, test, type Locator, type TestInfo } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('A 股大盘切换资金、情绪、股指期货、利率、估值与国债', async ({ page }, info) => {
  test.setTimeout(100_000);
  const points = Array.from({ length: 61 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 9, 31 + i)).toISOString().slice(0, 10),
    close: 3400 + i + 21 * Math.sin(i / 3) + 6 * Math.cos(i * 3),
  }));
  await routeDataset(page, (id, { symbol, tickers, index, history }) => {
    if (id === 'market:signal-minutes') return { symbol, points: points.slice(0, 30).map((p, i) => ({
      date: '2026-12-31 09:' + (30 + i), value: symbol === 'turnover' ? (i + 1) * 1e8 : p.close / (symbol === 'GC001' ? 2500 : 1),
    })) };
    if (id === 'market:reverse-repo-closes') return { symbol: 'GC001', points: points.map(p => ({ ...p, close: p.close / 2200 })) };
    if (id === 'market:index-closes') return { series: (tickers as string[]).map(ticker => ({ ticker, points })) };
    if (id === 'market:index-valuation') return { market: 'cn', index, peTtm: 14, pb: 1.62,
      history: history ? points.map(p => ({ date: p.date, peTtm: p.close / 210, pb: p.close / 2000 })) : undefined };
    if (id === 'market:futures-closes') return { symbol, points: points.map((p, i) => ({
      ...p, close: (symbol === 't' || symbol === 'ts' ? 108 : 13000) * (1 + Math.sin(i / 9) / 100),
    })) };
    if (id === 'market:repo-fixing') return { kind: 'FR', rows: points.map(p =>
      ({ date: p.date, r001: p.close / 2000, r007: p.close / 1800 })) };
    if (id === 'market:usd-cny-reference') return { symbol: 'USDCNY', points: points.map(p => ({ ...p, close: p.close / 500 })) };
    if (id === 'market:etf-flow') return { daily: { dates: points.map(p => p.date), total: points.map(p => p.close - 3440),
      coverage: points.map(() => 452), szCount: points.map(() => 120), prices: { sh000001: points.map(p => p.close) } } };
    if (id === 'market:northbound-turnover') return { date: '2026-12-30', markets: [
      { market: 'SSE Northbound', turnover: 12e9 }, { market: 'SZSE Northbound', turnover: 8e9 },
    ] };
  }, {
    'market:signal-minutes': 'sina:signal-minutes',
    'market:index-closes': 'tencent:index-closes',
    'market:index-valuation': 'cnindex:index-valuation',
    'market:etf-flow': 'market:etf-flow-panel',
    'market:northbound-turnover': 'hkex:northbound',
    'market:repo-fixing': 'chinamoney:repo-fixing',
  });
  await openMarket(page);
  await useChinese(page);
  try {
    await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
    const panel = await openMarketTab(page, 'a-share');
    const card = (kind: string) => panel.locator('[data-section="' + kind + '"]');
    for (const width of [1440, 390]) {
      await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
      await page.setViewportSize({ width, height: 880 });
      await page.mouse.move(width - 24, 96);
      await expect(page.locator('[data-nav-autohide="true"][data-nav-revealed="true"]')).toHaveCount(0);
      for (const kind of ['flows', 'mood', 'linkage', 'money', 'valuation', 'bonds']) {
        const section = card(kind);
        await section.scrollIntoViewIfNeeded();
        if (kind === 'valuation') await section.getByText('上证指数', { exact: true }).click();
        await expect(section.getByRole('slider')).toBeVisible();
        await expect.poll(() => section.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        if (kind === 'mood' || kind === 'valuation') {
          await section.screenshot({ path: info.outputPath(kind + '-' + width + '.png'), animations: 'disabled' });
        }
        if (kind === 'mood') {
          await expect(section.locator('.dsh-invest-market-section-head [data-source]')).toHaveText('腾讯财经');
          await section.evaluate(el => el.scrollIntoView({ block: 'center' }));
          await page.screenshot({ path: info.outputPath('signals-' + width + '.png'), animations: 'disabled' });
        }
      }
    }
    const provider = card('flows').locator('.dsh-invest-market-section-head [data-source]');
    await expect(provider).toHaveText('行情汇总');
    await card('flows').getByText('北向成交', { exact: true }).click();
    await expect(provider).toHaveText('港交所');
    await expect(card('flows')).toContainText('200.00 亿');
    await card('mood').getByText('创成长', { exact: true }).click();
    await card('mood').getByRole('slider').press('Home');
    await expect(card('mood').locator('time')).toHaveText(points[14]!.date);
    await card('linkage').getByText('道指期货').click();
    await expect(card('linkage').getByRole('slider')).toHaveAccessibleName('道指期货');
    // Verify the computed tick colors respond to the same variables the host changes.
    const ticks = card('linkage').locator('.dsh-invest-market-signal-tick [data-tone]');
    const palette = await ticks.evaluateAll(elements => {
      const css = document.documentElement.style;
      const colors = () => elements.map(el => getComputedStyle(el).color);
      const up = css.getPropertyValue('--dsh-invest-up');
      const down = css.getPropertyValue('--dsh-invest-down');
      try {
        css.setProperty('--dsh-invest-up', '#f6465d');
        css.setProperty('--dsh-invest-down', '#0ecb81');
        const cn = colors();
        css.setProperty('--dsh-invest-up', '#0ecb81');
        css.setProperty('--dsh-invest-down', '#f6465d');
        return { cn, intl: colors(), tones: elements.map(el => el.getAttribute('data-tone')) };
      } finally {
        css.setProperty('--dsh-invest-up', up);
        css.setProperty('--dsh-invest-down', down);
      }
    });
    for (const tone of ['up', 'down']) {
      const i = palette.tones.indexOf(tone);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(palette.cn[i]).not.toBe(palette.intl[i]);
    }
    await card('money').getByText('美元 / 人民币').click();
    await expect(card('money').getByRole('slider')).toHaveAccessibleName('USD/CNY');
    await card('flows').getByText('两市成交额', { exact: true }).first().click();
    for (const kind of ['flows', 'mood', 'linkage', 'money', 'bonds']) {
      const section = card(kind);
      await section.getByRole('button', { name: '当日', exact: true }).click();
      await expect(section.locator('time')).toHaveText('2026-12-31 09:59');
      await expect(section.getByRole('slider')).toHaveAttribute('aria-valuemax', '30');
      await expect.poll(() => section.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await expect(card('flows')).toContainText('30.00 亿元');
    await card('money').getByRole('button', { name: '国债逆回购' }).click();
    await expect(card('money').getByRole('slider')).toHaveAccessibleName('GC001');
    await card('money').getByRole('button', { name: '历史' }).click();
    await expect(card('money').locator('time')).toHaveText(points.at(-1)!.date);
    await card('bonds').getByRole('button', { name: '120 日' }).click();
    await expect(card('bonds').locator('time')).toHaveText(points.at(-1)!.date);
    await expect(card('bonds').getByRole('button', { name: '收起' })).toHaveCount(0);
  } finally {
    await page.setViewportSize({ width: 1440, height: 940 });
    await restorePreferences(page, { languageOnly: true });
  }
});

test.describe('手机实盘', () => {
  test.use({ hasTouch: true, deviceScaleFactor: 2 });

  async function capture(section: Locator, name: string, info: TestInfo) {
    await section.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const cached = section.locator('.dsh-invest-market-signal-readout[role=status]').first();
    await cached.waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
    await expect.poll(() => section.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await section.screenshot({ path: info.outputPath('live-' + name + '.png'), animations: 'disabled' });
  }

  test('A 股大盘分钟行情经真实场景返回最近交易时段', async ({ page }, info) => {
    test.skip(process.env.DSH_E2E_SIGNAL_LIVE !== '1', '需要 DSH_E2E_SIGNAL_LIVE=1');
    test.setTimeout(250_000);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await openMarket(page);
    await useChinese(page);
    try {
      await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
      const panel = await openMarketTab(page, 'a-share');
      await page.setViewportSize({ width: 390, height: 880 });
      const card = (kind: string) => panel.locator('[data-section="' + kind + '"]');
      for (const [kind, option, id] of [
        ['linkage', '富时A50期指', 'a50'], ['linkage', '道指期货', 'ym'],
        ['money', '美元 / 人民币', 'fx'], ['money', '国债逆回购', 'gc001'],
        ['bonds', '十年国债', 't'], ['bonds', '二年国债', 'ts'], ['flows', '两市成交额', 'turnover'],
        ['mood', '上证指数', 'sse'], ['mood', '上证50', 'sse50'], ['mood', '创成长', 'growth'],
      ] as const) {
        const section = card(kind);
        await section.scrollIntoViewIfNeeded();
        await section.getByRole('button', { name: option, exact: true }).click();
        const history = kind === 'linkage' ? '120 日' : kind === 'bonds' ? '20 日' : '历史';
        // Capture the active period first so switching symbols doesn't start and immediately
        // cancel a request that would replay from the host cache on the second click.
        const day = section.getByRole('button', { name: '当日', exact: true });
        const dayFirst = await day.getAttribute('aria-pressed') === 'true' || id === 'a50' || id === 'fx';
        const periods = dayFirst ? ['当日', history] : [history, '当日'];
        for (const period of periods) {
          await section.getByRole('button', { name: period, exact: true }).click();
          const minute = period === '当日';
          const retry = section.getByRole('alert').getByRole('button', { name: '重试' }).first();
          // First-screen data can resize earlier cards. Keep this subscription in view.
          await expect.poll(async () => {
            await section.evaluate(el => el.scrollIntoView({ block: 'center' }));
            return await section.locator('time').isVisible() || await retry.isVisible();
          }, { timeout: 25000, intervals: [500, 1000, 2000] }).toBe(true);
          if (await retry.isVisible()) await retry.click();
          await expect(section.locator('time')).toHaveText(minute ? /^\d{4}-\d\d-\d\d \d\d:\d\d$/ : /^\d{4}-\d\d-\d\d$/, { timeout: 25000 });
          await expect(section.getByRole('slider')).toBeVisible();
          await expect(section.locator('.dsh-invest-market-signal-source')).toBeVisible();
          if (minute) await expect(section.locator('.dsh-invest-market-signal-source')).toContainText('新浪财经');
          await expect.poll(() => section.evaluate(el => {
            const svg = el.querySelector('svg[role=slider]')!;
            return el.querySelector('.dsh-invest-market-signal')!.clientWidth - svg.getBoundingClientRect().width;
          })).toBeLessThanOrEqual(1);
          await capture(card(kind), id + (minute ? '-day' : '-history'), info);
          if (id === 'a50' && minute) {
            await section.evaluate(el => el.scrollIntoView({ block: 'center' }));
            await page.screenshot({ path: info.outputPath('live-phone.png') });
          }
        }
      }
      await card('money').scrollIntoViewIfNeeded();
      await card('money').getByRole('button', { name: '回购定盘利率' }).click();
      await expect(card('money').getByRole('slider')).toBeVisible({ timeout: 20000 });
      await capture(card('money'), 'fixing', info);
      await card('flows').scrollIntoViewIfNeeded();
      await card('flows').getByRole('button', { name: '北向成交' }).click();
      await expect(card('flows').locator('time')).toBeVisible({ timeout: 20000 });
      await capture(card('flows'), 'north', info);
      await card('flows').getByRole('button', { name: 'ETF 资金' }).click();
      await expect(card('flows').locator('.dsh-invest-market-signal-source')).toBeVisible({ timeout: 45000 });
      await capture(card('flows'), 'etf', info);
      if (await card('valuation').count()) {
        await capture(card('valuation'), 'valuation', info);
        await card('valuation').getByRole('button', { name: '上证指数', exact: true }).click();
        await card('valuation').locator('.dsh-invest-market-signal-source').waitFor({ timeout: 18000 }).catch(() => {});
        await capture(card('valuation'), 'pe', info);
      }
    } finally {
      await page.setViewportSize({ width: 1440, height: 940 });
      await restorePreferences(page, { languageOnly: true });
    }
  });

  test('板块领涨切换分组，进入研究并点开热力格和热点', async ({ page }, info) => {
    test.skip(process.env.DSH_E2E_SIGNAL_LIVE !== '1', '需要 DSH_E2E_SIGNAL_LIVE=1');
    test.setTimeout(125_000);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await openMarket(page);
    await useChinese(page);
    try {
      await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
      await page.setViewportSize({ width: 390, height: 880 });
      // 切换语言和手机布局会重挂工作台，导航有可能回到首页。
      const marketNav = page.locator('.dsh-invest-nav-item[data-nav-id="market"]:visible').last();
      const surface = page.getByTestId('market-root').last();
      await expect(async () => {
        if (!await surface.isVisible()) await marketNav.click({ timeout: 3000 });
        await expect(surface).toBeVisible({ timeout: 3000 });
        const panel = await openMarketTab(page, 'a-share');
        const leaders = panel.locator('[data-section="leaders"]');
        await leaders.scrollIntoViewIfNeeded({ timeout: 3000 });
        await expect(leaders).toBeInViewport({ timeout: 3000 });
      }).toPass({ timeout: 30000 });
      const panel = surface.locator('[role="tabpanel"][data-category="a-share"]');
      const card = (kind: string) => panel.locator('[data-section="' + kind + '"]');
      const leaders = card('leaders');
      const retry = async (kind: string) => {
        const button = card(kind).getByRole('button', { name: '重试' }).first();
        if (await button.isVisible()) await button.click();
      };
      await retry('leaders');
      const tiles = leaders.locator('.dsh-invest-market-leader');
      await expect(tiles.first()).toBeVisible({ timeout: 20000 });
      for (const [option, id] of [['概念', 'concept'], ['行业', 'industry']] as const) {
        await leaders.getByRole('button', { name: option, exact: true }).click();
        await retry('leaders');
        if (await tiles.count()) await capture(card('leaders'), id, info);
      }
      const openBoard = async (entry: Locator, id: string) => {
        await entry.evaluate(el => el.scrollIntoView({ block: 'center' }));
        await entry.tap();
        const detail = page.locator('[data-testid="instrument-detail-page"][data-template="market:board"]').last();
        await expect(detail).toBeVisible();
        await expect(detail.getByTestId('instrument-detail-back')).toBeVisible();
        if (await detail.getAttribute('data-chart') === 'false') {
          await expect(detail.getByTestId('market-board-quote')).toContainText('新浪财经');
          await expect(detail.getByTestId('market-constituent').first()).toBeVisible({ timeout: 25000 });
          await expect(detail.getByTestId('market-board-quote')).toContainText('成交额', { timeout: 15000 });
        }
        await page.screenshot({ path: info.outputPath('live-detail-' + id + '.png'), animations: 'disabled' });
        if (id === 'heat' && await detail.getByTestId('market-board-quote').count()) {
          const member = detail.getByTestId('market-constituent').first();
          const leader = detail.getByTestId('market-board-quote').locator('button[data-ticker]');
          for (const pick of [member, leader]) {
            if (pick === leader && !await leader.count()) continue;
            const ticker = (await pick.getAttribute('data-ticker'))?.replace(/^(?:sh|sz|bj)/, '');
            expect(ticker).toMatch(/^\d{6}$/);
            await pick.tap();
            const stock = page.locator('[data-testid="instrument-detail-page"]:visible').last();
            await expect(stock.getByTestId('instrument-detail-identity')).toContainText(ticker!);
            await stock.getByTestId('instrument-detail-back').tap();
            await expect(detail).toBeVisible();
          }
        }
        await detail.getByTestId('instrument-detail-back').tap();
        await expect(panel).toBeVisible();
      };
      if (!await tiles.count()) await leaders.getByRole('button', { name: '概念', exact: true }).click();
      await openBoard(tiles.first(), 'leader');
      await leaders.getByRole('button', { name: '更多' }).tap();
      await expect(panel.locator('[data-segment=sectors]')).toHaveAttribute('aria-pressed', 'true');
      await card('sector-heat').scrollIntoViewIfNeeded();
      await retry('sector-heat');
      await expect(card('sector-heat').locator('.dsh-invest-market-heat-cell').first()).toBeEnabled({ timeout: 20000 });
      await capture(card('sector-heat'), 'heat', info);
      await card('hotspots').scrollIntoViewIfNeeded();
      await retry('hotspots');
      await expect(card('hotspots').locator('.dsh-invest-market-row.is-clickable').first()).toBeVisible({ timeout: 20000 });
      // Together the lists are taller than the space between the two pinned navigation bars.
      for (const group of ['industry', 'concept']) {
        const list = card('hotspots').locator('[data-module="' + group + '"]');
        if (await list.locator('.dsh-invest-market-row').count()) await capture(list, 'hotspots-' + group, info);
      }
      await openBoard(card('sector-heat').locator('.dsh-invest-market-heat-cell').first(), 'heat');
      for (const group of ['industry', 'concept']) {
        const pick = card('hotspots').locator('[data-module="' + group + '"] .dsh-invest-market-row.is-clickable').first();
        if (await pick.count()) await openBoard(pick, group);
      }
    } finally {
      await page.setViewportSize({ width: 1440, height: 940 });
      await restorePreferences(page, { languageOnly: true });
    }
  });
});
