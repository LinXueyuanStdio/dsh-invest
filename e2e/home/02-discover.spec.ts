/**
 * 用户故事 2:首页「发现」页 —— 卡片网格、详情栈、自定义布局与搜索。
 *
 * 上游是真实 DSH + 真实数据源插件(tencent / 东财 / viben mock),所以断言只落到
 * **形状、顺序与可读文案**上,不绑定某一刻的行情数字。
 *
 * 三条轨迹:
 *  1. 进入发现页 → 6 张东财真卡取到数据、4 个非真卡位置各说自己缺什么 → masonry
 *     容器与末尾「自定义首页」→ 点开卡片详情 → Esc 返回;
 *  2. 自定义首页:关掉一张卡、把热门股票下移 → 保存 → 网格立刻变 → 刷新后仍是新布局
 *     → 恢复默认(把工作区还给下一条故事);
 *  3. 搜索浮层:打开、输入、落到一个可断言的状态、Esc 关闭;空态(全部卡片关掉)、
 *     深色与窄容器。
 *
 * 五态里 `loading`/`error`/`stale` **不**在这里造:它们由上游时序与失败注入决定,
 * 断言在 `packages/dsh-invest-home/tests/client/discover/*` 与东财的卡片测试里。
 * 这条故事证明的是「真页面里用户能看到什么」,不是重测五态分派。
 */

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { dismissStartupGates } from '../charts/helpers.ts';
import { openDiscover } from './helpers.ts';

/** 六张已随本版发布的东财卡片。 */
const REAL = [
  'eastmoney:hot-stocks',
  'eastmoney:hot-sectors',
  'eastmoney:limit-up',
  'eastmoney:capital-flow',
  'eastmoney:calendar',
  'eastmoney:ma',
] as const;
/** 目录里有、但这版没有数据源的 4 个位置。 */
const PLACEHOLDERS = [
  'viben:today',
  'tencent:turnover',
  'tencent:global',
  'eastmoney:data-center',
] as const;

const CUSTOMIZE_TITLE = /自定义首页|Customize home/;
const SAVE = /^保存$|^Save$/;
const RESET = /恢复默认|Restore defaults/;

/** 一个卡槽(外框 + 状态)。`data-card-id` 同时出现在外框与卡槽上,所以从卡槽取。 */
function slot(page: Page, id: string): Locator {
  return page.locator(`.dsh-invest-home-masonry-item[data-card-id="${id}"]`);
}

/** 当前渲染出来的卡片 id 顺序。 */
function visibleOrder(page: Page): Promise<string[]> {
  return page.locator('.dsh-invest-home-masonry-item').evaluateAll((items) =>
    items.map((item) => item.getAttribute('data-card-id') ?? ''));
}

/**
 * 截图:写进 `testInfo.outputPath`,同时 attach 一份。
 *
 * 只用 `outputPath` 不够 —— Playwright 默认在测试通过后删掉 output 目录,
 * 「跑绿了就看不到图」正是 e2e 最该避免的。attach 让它留在 HTML 报告里。
 * @param page - Playwright 页面。
 * @param testInfo - 当前测试的信息。
 * @param name - 文件名(ASCII)。
 * @param fullPage - 是否整页。
 */
async function shot(page: Page, testInfo: TestInfo, name: string, fullPage = true): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

/** 打开「自定义首页」弹窗(宿主 Modal,portal 到 body)。 */
async function openCustomize(page: Page): Promise<Locator> {
  await page.locator('.dsh-invest-home-discover-customize').click();
  const dialog = page.getByRole('dialog', { name: CUSTOMIZE_TITLE });
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  return dialog;
}

/**
 * 把布局恢复成默认,让重试与后续故事从同一页开始。
 *
 * 上一条失败的运行可能留下「关了某张卡 / 调过顺序」的布局;故事开头不能假设它是
 * 干净的。网格顺序与数量直接回答「是不是默认」。
 * @param page - Playwright 页面。
 */
async function ensureDefaultLayout(page: Page): Promise<void> {
  const order = await visibleOrder(page);
  const defaultOrder = order.includes('eastmoney:limit-up')
    && order.indexOf('eastmoney:hot-stocks') < order.indexOf('eastmoney:hot-sectors')
    && order.length === 10;
  if (defaultOrder) return;
  const dialog = await openCustomize(page);
  await dialog.getByRole('button', { name: RESET }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect.poll(async () => (await visibleOrder(page)).length, { timeout: 15_000 }).toBe(10);
}

test.describe('US-2 首页发现卡片', () => {
  test('卡片网格、详情栈与自定义布局(保存/刷新/恢复)', async ({ page }, testInfo) => {
    const root = await openDiscover(page);
    await ensureDefaultLayout(page);

    // ── masonry 容器与末尾「自定义首页」──────────────────────────────
    const masonry = root.locator('.dsh-invest-home-masonry');
    await expect(masonry).toBeVisible();
    expect(await masonry.evaluate((element) => getComputedStyle(element).display)).toBe('grid');
    await expect(slot(page, 'eastmoney:hot-stocks')).toHaveAttribute('data-span', '2');

    const customize = root.locator('.dsh-invest-home-discover-customize');
    await expect(customize).toBeVisible();
    await expect(customize).toContainText(CUSTOMIZE_TITLE);
    // 尾巴在网格之后(同一 section 的最后一个元素)。
    expect(await root.locator('.dsh-invest-home-discover-cards > :last-child')
      .evaluate((element) => element.className)).toContain('dsh-invest-home-discover-customize');

    // ── 6 张真卡:外框可用、客户端组件真的挂上、至少一张取到数据 ──────
    /*
     * 东财三个 `clist` 榜单(热门股票/热门板块/暗盘资金)在某些网络里会被上游拒绝,
     * 而涨停池(`push2ex`)、财经日历(华尔街见闻)与并购重组(数据中心)仍可用;所以六张卡
     * 都断言「组件挂上了」,但只要求**至少一张**
     * 真的画出数据列 —— 具体哪一张由上游决定,故事不该绑死某一个端点。
     */
    for (const id of REAL) {
      const card = slot(page, id).locator('.dsh-invest-home-card');
      await expect(card).toHaveAttribute('data-available', 'true');
      await expect(card.locator('.dsh-invest-home-card-title')).toBeVisible();
      await expect(slot(page, id).locator('[data-eastmoney-card]')).toBeVisible({ timeout: 15_000 });
    }
    await expect.poll(async () => page.locator('.dsh-invest-home-masonry-item[data-card-state="ready"]').count(), {
      timeout: 60_000,
    }).toBeGreaterThan(0);
    await expect(page.locator('.dsh-invest-home-masonry-item[data-card-state="ready"]').first())
      .toContainText(/涨跌幅|Change|首封|First seal|涨停数|Limits|重要度|High|Medium|Low|实际|Previous|Forecast|进展|Progress/);

    // ── 财经日历:可直接进截图的用户可见证据 ──────────────────────────
    /*
     * 日历在上游可用时不是第一张 ready 卡,前面的截图看不到它。滚到它再截一张:
     * 底部必须写清数据来源(华尔街见闻),值带单位(`13.5%`)。上游临时不可用时
     * 卡片是 error,来源脚注不画 —— 那是数据面,不让故事在这里失败。
     */
    const calendar = slot(page, 'eastmoney:calendar');
    await calendar.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot(page, testInfo, 'us2-calendar');
    if (await calendar.getAttribute('data-card-state') === 'ready') {
      await expect(calendar).toContainText(/数据来源：华尔街见闻|Source: Wallstreetcn/);
    }

    // ── 并购重组:自有详情(不是标的页)的入口 ─────────────────────────
    /*
     * 并购标的未必是上市公司,所以这张卡没有行内标的动作 —— 详情是卡片自己的
     * `card-details`。点标题进栈、Esc 回网格,证明这条路径在真页面上接通;
     * 上游临时不可用时详情画错误态,不在这里断言数据面。
     */
    const ma = slot(page, 'eastmoney:ma');
    await ma.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot(page, testInfo, 'us2-ma');
    /*
     * 判据是**真画出了行**，不是 `data-card-state="ready"`：`{ rows: [] }` 也是 ready，
     * 但卡片画的是「暂无数据」，此时再去要求详情有一行就会因为数据面失败 —— 而这条
     * 故事不负责断言并购重组的上游有货。
     */
    const maHasRows = await ma.locator('[data-ma-index]').count() > 0;
    await ma.locator('.dsh-invest-home-card-title').click();
    const maDetail = root.locator('.dsh-invest-home-detail[data-card-id="eastmoney:ma"]');
    await expect(maDetail).toBeVisible({ timeout: 15_000 });
    await expect(maDetail.locator('[data-eastmoney-detail="ma"]')).toBeVisible();
    if (maHasRows) {
      await expect(maDetail.locator('[data-ma-index]').first()).toBeVisible();
      await shot(page, testInfo, 'us2-ma-detail');
    }
    await page.keyboard.press('Escape');
    await expect(maDetail).toBeHidden({ timeout: 15_000 });

    // ── 非真卡位置各说各的:4 个待安装 ──────────────────────────────
    for (const id of PLACEHOLDERS) {
      await expect(slot(page, id).locator('.dsh-invest-home-card-placeholder')).toContainText(/待安装数据源|Data source not installed/);
    }
    await expect(page.locator('.dsh-invest-home-card-placeholder')).toHaveCount(PLACEHOLDERS.length);

    // 卡片高度在 error/ready 切换时会让 masonry 重新量跨度;等它落定再截图。
    await page.waitForTimeout(700);
    await shot(page, testInfo, 'us2-discover');

    // ── 详情:点标题进栈,同一内容区换成详情,Esc/返回回到网格 ─────────
    /*
     * 用「涨停聚焦」进详情:它的上游在本环境可用,详情会**立刻**拿到与卡片同一帧
     * 数据(验证「卡片有数据、详情空白」不会发生);两个 clist 榜单在部分网络里
     * 还在 loading,拿它们截图证明不了详情的数据面。
     */
    await expect(slot(page, 'eastmoney:limit-up'))
      .toHaveAttribute('data-card-state', 'ready', { timeout: 60_000 });
    const title = slot(page, 'eastmoney:limit-up').locator('.dsh-invest-home-card-title');
    await title.click();
    const detail = root.locator('.dsh-invest-home-detail[data-card-id="eastmoney:limit-up"]');
    await expect(detail).toBeVisible({ timeout: 15_000 });
    await expect(detail.getByRole('heading', { name: /涨停聚焦|Limit-up focus/ })).toBeVisible();
    await expect(root.locator('.dsh-invest-home-discover')).toHaveAttribute('data-detail-open', 'true');
    await expect(detail.locator('[data-eastmoney-detail="limit-up"]')).toBeVisible();
    await expect(detail).toContainText(/首封|First seal/);
    await shot(page, testInfo, 'us2-detail');

    await page.keyboard.press('Escape');
    await expect(detail).toBeHidden({ timeout: 15_000 });
    await expect(root.locator('.dsh-invest-home-discover')).toHaveAttribute('data-detail-open', 'false');
    await expect(title).toBeFocused();

    // ── 自定义:关掉涨停聚焦 + 热门股票下移,保存后网格立刻变 ───────────
    const dialog = await openCustomize(page);
    const limitSwitch = dialog.getByRole('switch', { name: /涨停聚焦|Limit-up focus/ });
    await expect(limitSwitch).toHaveAttribute('aria-checked', 'true');
    await limitSwitch.click();
    await expect(limitSwitch).toHaveAttribute('aria-checked', 'false');

    await dialog.getByRole('button', { name: /下移 热门股票|Move .*Hot stocks.* down/ }).click();
    // 宿主 Modal 有进入动画;等它落定再截,否则会截到半透明的一帧。
    await page.waitForTimeout(450);
    await shot(page, testInfo, 'us2-customize');

    await dialog.getByRole('button', { name: SAVE }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    await expect(slot(page, 'eastmoney:limit-up')).toHaveCount(0);
    await expect.poll(async () => {
      const order = await visibleOrder(page);
      return order.indexOf('eastmoney:hot-sectors') < order.indexOf('eastmoney:hot-stocks');
    }, { timeout: 15_000 }).toBe(true);
    await expect(slot(page, 'eastmoney:hot-sectors')).toBeVisible();

    // ── 刷新后仍是新布局(布局落在工作区 SQLite,不是内存)─────────────
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissStartupGates(page);
    await openDiscover(page);
    await expect(slot(page, 'eastmoney:limit-up')).toHaveCount(0);
    await expect.poll(async () => {
      const order = await visibleOrder(page);
      return order.indexOf('eastmoney:hot-sectors') < order.indexOf('eastmoney:hot-stocks');
    }, { timeout: 15_000 }).toBe(true);

    // ── 恢复默认,把工作区还给后面的故事 ─────────────────────────────
    const restore = await openCustomize(page);
    await restore.getByRole('button', { name: RESET }).click();
    await expect(restore).toBeHidden({ timeout: 15_000 });
    await expect(slot(page, 'eastmoney:limit-up')).toHaveCount(1, { timeout: 15_000 });
    await expect.poll(async () => {
      const order = await visibleOrder(page);
      return order.indexOf('eastmoney:hot-stocks') < order.indexOf('eastmoney:hot-sectors');
    }, { timeout: 15_000 }).toBe(true);

    await expect(root).toBeVisible();
  });

  test('搜索浮层:打开、输入、落到可断言的状态、Esc 关闭', async ({ page }, testInfo) => {
    const root = await openDiscover(page);

    /*
     * 冷启动时目录索引是空的,搜索只会落到「没有找到」。先按需预热一个源
     * (`tencent` 的目录走公开端点),命中时才能把「点结果 → 打开标的详情」
     * 这条轨迹也证明掉。预热失败/太慢就退回空态分支 —— 那是环境前提,不是断言。
     */
    const catalogHit = await page.evaluate(async () => {
      try {
        await fetch('/dsh-invest/catalog/warm?venues=tencent', { method: 'POST' });
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const response = await fetch('/dsh-invest/catalog/search?q=600519&limit=5');
          if (response.ok) {
            const body = await response.json();
            if (Array.isArray(body?.rows) && body.rows.length > 0) return true;
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
        return false;
      } catch {
        return false;
      }
    });

    await root.getByRole('button', { name: /^搜索$|^Search$/ }).click();
    const dialog = page.getByRole('dialog', { name: /搜索标的|Search instruments/ });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    const input = dialog.getByRole('combobox');
    await input.click();
    await expect(input).toBeFocused();
    // idle 不画结果区;背景是搜索协议自己的五种状态之一。
    await expect(dialog.locator('.dsh-invest-home-search-results, .dsh-invest-home-search-state')).toHaveCount(0);

    await input.fill('600519');
    const results = dialog.locator('.dsh-invest-home-search-results');
    const state = dialog.locator('.dsh-invest-home-search-state');
    // 先等 loading 过去:它一定先出现,截图/断言要落在落定后的那个状态。
    await expect.poll(async () => {
      if (await dialog.locator('.dsh-invest-home-search-state', { hasText: /正在搜索|Searching/ }).count() > 0) {
        return 'loading';
      }
      return (await results.count()) + (await state.count()) > 0 ? 'settled' : 'pending';
    }, { timeout: 45_000 }).toBe('settled');
    await shot(page, testInfo, 'us2-search');

    /*
     * 目录索引可能还没建好(warming)、也可能是空/命中。三种都是用户能看到的真实
     * 状态;命中时顺便证明「点结果打开标的详情」这条轨迹真的接通。
     */
    if (catalogHit) {
      // 目录能查到这条时,浮层必须出结果 —— 否则是搜索链路断了,不是「没命中」。
      await expect(results).toBeVisible({ timeout: 15_000 });
    }
    if (await results.count() > 0) {
      const first = results.getByRole('option').first();
      if (await first.getAttribute('aria-disabled') !== 'true') {
        await first.click();
        await expect(dialog).toBeHidden({ timeout: 15_000 });
        /*
         * 点结果打开的是核心的标的详情**模态层**(`instrument-detail-dialog`,
         * aria-modal)。它和搜索浮层不是同一个对话框,所以关闭也要走它自己的语义:
         * Esc(= back)优先,焦点不在层内时退回标题栏的返回键。
         */
        // 详情页里的 K 线也有一个同 testid 的内层容器;模态的那份带 role="dialog"。
        const instrument = page.locator('[data-testid="instrument-detail-dialog"][role="dialog"]');
        await expect(instrument).toBeVisible({ timeout: 15_000 });
        await expect(instrument.locator('[data-testid="instrument-detail-identity"]'))
          .toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(500);
        await shot(page, testInfo, 'us2-instrument');
        await page.keyboard.press('Escape');
        if (await instrument.isVisible().catch(() => false)) {
          await instrument.getByTestId('instrument-detail-back').click({ timeout: 5_000 }).catch(() => undefined);
        }
        await expect(instrument).toBeHidden({ timeout: 15_000 });
      } else {
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden({ timeout: 15_000 });
      }
    } else {
      await expect(state).toContainText(/没有找到|No results found|标的库正在准备|warming|搜索暂不可用|Search is unavailable|搜索失败|Search failed/);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden({ timeout: 15_000 });
    }

    // Esc 之外的出口:关闭键也把浮层关掉(宿主 Modal 的语义)。
    await root.getByRole('button', { name: /^搜索$|^Search$/ }).click();
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(root.getByRole('button', { name: /^搜索$|^Search$/ })).toBeFocused();
  });

  test('空态、深色与窄容器', async ({ page }, testInfo) => {
    const root = await openDiscover(page);
    await ensureDefaultLayout(page);

    // ── 全部关掉 → 网格位置换成一句可断言的空态 ──────────────────────
    const dialog = await openCustomize(page);
    const rows = dialog.locator('.dsh-invest-home-customize-row');
    await expect(rows).toHaveCount(10);
    for (let index = 0; index < await rows.count(); index += 1) {
      const toggle = rows.nth(index).getByRole('switch');
      if (await toggle.getAttribute('aria-checked') === 'true') await toggle.click();
    }
    await dialog.getByRole('button', { name: SAVE }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const empty = root.locator('.dsh-invest-home-discover-empty');
    await expect(empty).toBeVisible({ timeout: 15_000 });
    await expect(empty).toContainText(/首页卡片都关掉了|All home cards are turned off/);
    await shot(page, testInfo, 'us2-empty');

    // 空态里「自定义首页」仍然在,否则用户没有出路。
    await expect(root.locator('.dsh-invest-home-discover-customize')).toBeVisible();
    const restore = await openCustomize(page);
    await restore.getByRole('button', { name: RESET }).click();
    await expect(restore).toBeHidden({ timeout: 15_000 });
    await expect(empty).toBeHidden({ timeout: 15_000 });
    await expect.poll(async () => (await visibleOrder(page)).length, { timeout: 15_000 }).toBe(10);

    // ── 深色:同一份 DOM 只换令牌,卡片仍可读 ─────────────────────────
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await page.waitForTimeout(400);
    // 深色只换令牌,卡片外框与标题必须还在(数据列由上游决定,不在这一步断言)。
    await expect(slot(page, 'eastmoney:limit-up').locator('.dsh-invest-home-card-title')).toBeVisible();
    await shot(page, testInfo, 'us2-dark');
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    // ── 窄容器:单列(masonry 压成一列),不横向溢出 ──────────────────
    await page.setViewportSize({ width: 390, height: 820 });
    await page.waitForTimeout(500);
    const columns = await root.locator('.dsh-invest-home-masonry')
      .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(1);
    const overflowX = await root.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflowX).toBeLessThanOrEqual(0);
    await shot(page, testInfo, 'us2-narrow');
    await page.setViewportSize({ width: 1440, height: 900 });

    await expect(root).toBeVisible();
  });
});
