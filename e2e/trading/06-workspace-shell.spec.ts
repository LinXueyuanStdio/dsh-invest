/**
 * 用户故事 6:策略工作区壳。
 *
 * 行为轨迹:进交易 → 管理工作区建 Strategy/Executor Session（paper 执行器 + 起始资金）
 * → 返回策略列表 → 打开策略详情 → 打开 Executor Session → 用面包屑菜单回到策略详情。
 *
 * 这一条只钉**导航与布局**,不替代 US-2 的下单闭环。
 */

import { expect, test } from '@playwright/test';
import {
  attachStrategy, createStrategy, createExecutorSession, openTrading, unique,
} from './helpers.ts';

test.describe('US-6 策略工作区壳', () => {
  test('列表、详情、Executor Session 与面包屑菜单可用', async ({ page }, testInfo) => {
    await openTrading(page);

    const strategy = await createStrategy(page, unique('e2e-workspace'), 'Workspace Strategy');
    await attachStrategy(page, strategy);
    await createExecutorSession(page, 'Workspace Executor Session', 'full-access', { executorId: 'paper:binance:spot', cash: '10000' });

    await page.locator('.dsh-invest-workspace-legacy-bar button').click();
    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 15_000 });
    await expect(list).toContainText('Workspace Strategy');
    const tradeRoot = page.locator('.dsh-invest-trade-root');
    /*
     * 列降级看的是**容器**宽度,而 DSH 侧栏在本机只有 ~640px。为了真的验证
     * >720 这一档,这里直接把 trade-root 撑到目标宽度;若目标比侧栏宽,再向左
     * 平移,让最右的 Last/动作列仍落在侧栏(也就是视口)里。
     */
    const fitPanel = async (width: number): Promise<number> => {
      // 先按目标宽度摆好、left 归零,量出它自然的横坐标;窄视口下侧栏会变成
      // 覆盖层,parent 的 clientWidth 是 0,这时只能用视口宽兜底。
      await tradeRoot.evaluate((root, target) => {
        const element = root as HTMLElement;
        /*
         * 容器查询量的是**内容盒**,而页面根开了 border-box 与 12px 内边距:
         * 直接把 width 设成 target 会让容器看到 target - 24。这里把内边距加回去,
         * 「面板宽度」才真的是目标值。
         */
        const style = getComputedStyle(element);
        const paddingX = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
        element.style.width = `${target + paddingX}px`;
        element.style.maxWidth = 'none';
        element.style.position = 'relative';
        element.style.left = '0px';
        element.style.transform = '';
        element.style.transformOrigin = '';
      }, width);
      await page.waitForTimeout(100);
      const left = await tradeRoot.evaluate((root, target) => {
        const element = root as HTMLElement;
        const parent = element.parentElement;
        const style = parent === null ? null : getComputedStyle(parent);
        const parentWidth = parent === null || style === null
          ? 0
          : parent.clientWidth - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0);
        const available = parentWidth > 0 ? parentWidth : window.innerWidth;
        // 只向左移,保证右边缘(Last / 动作列)留在视口里。
        return Math.min(0, available - target - element.getBoundingClientRect().x);
      }, width);
      await tradeRoot.evaluate((root, nextLeft) => {
        (root as HTMLElement).style.left = `${nextLeft}px`;
      }, left);
      await page.waitForTimeout(250);
      /*
       * 用 offsetWidth 而不是 clientWidth:后者会扣掉**滚动条**宽度,而这一行要
       * 量的是「布局宽度」—— 内容超出面板时那 15-24px 是滚动条,不是布局缩水。
       */
      return tradeRoot.evaluate((root) => {
        const element = root as HTMLElement;
        const style = getComputedStyle(element);
        const px = (name: string): number => Number.parseFloat(style.getPropertyValue(name)) || 0;
        return element.offsetWidth - px('padding-left') - px('padding-right') - px('border-left-width') - px('border-right-width');
      });
    };
    const displayOf = async (col: string): Promise<string> =>
      page.locator(`.dsh-invest-strategy-table [data-col="${col}"]`).first()
        .evaluate((cell) => getComputedStyle(cell).display);

    // 宽容器:Last 列必须真的可见(不是“文本在 DOM 里”),且动作在视口内。
    // 900px 比侧栏宽,缩到 0.7 再截图,布局宽度仍是 900,容器查询看的是布局宽度。
    const widePanel = await tradeRoot.evaluate((root) => {
      const element = root as HTMLElement;
      const style = getComputedStyle(element);
      const px = (name: string): number => Number.parseFloat(style.getPropertyValue(name)) || 0;
      const paddingX = px('padding-left') + px('padding-right');
      element.style.width = `${900 + paddingX}px`;
      element.style.maxWidth = 'none';
      element.style.transform = 'scale(0.7)';
      element.style.transformOrigin = 'top left';
      return element.offsetWidth - px('padding-left') - px('padding-right') - px('border-left-width') - px('border-right-width');
    });
    expect(widePanel).toBe(900);
    const lastHeader = page.locator('.dsh-invest-strategy-table thead [data-col="last"]');
    await expect(lastHeader).toBeVisible();
    await expect(lastHeader).toBeInViewport();
    await expect(page.getByTestId(`strategy-session-${strategy}`)).toBeInViewport();
    // 元素截图:900px 容器即使比侧栏宽,也要把 Last 与动作列完整留在证据里。
    await tradeRoot.screenshot({ path: testInfo.outputPath('us6-wide-900-list.png') });

    for (const width of [720, 620, 560, 500]) {
      await page.setViewportSize({ width, height: 900 });
      const panel = await fitPanel(width);
      expect(panel, `forced panel width ${width}`).toBe(width);
      const hidden = {
        last: await displayOf('last') === 'none',
        sources: await displayOf('sources') === 'none',
        accounts: await displayOf('accounts') === 'none',
        risk: await displayOf('risk') === 'none',
      };
      if (panel <= 560) {
        expect(hidden, `panel=${panel} @viewport ${width}`).toEqual({ last: true, sources: true, accounts: true, risk: true });
      } else if (panel <= 720) {
        expect(hidden, `panel=${panel} @viewport ${width}`).toEqual({ last: true, sources: true, accounts: false, risk: false });
      } else {
        expect(hidden, `panel=${panel} @viewport ${width}`).toEqual({ last: false, sources: false, accounts: false, risk: false });
      }
      // 动作列不在任何降级档里:窄到 500 也必须还在视口内(贴右常驻)。
      expect(await displayOf('actions')).not.toBe('none');
      await expect(page.getByTestId(`strategy-session-${strategy}`)).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`us6-${width}-list.png`), fullPage: true });
    }

    // 675px:设计稿的单列断点。策略行动作仍要在视口里,不能靠横向滚动才能用。
    await page.setViewportSize({ width: 675, height: 900 });
    expect(await fitPanel(675)).toBe(675);
    await expect(page.getByTestId(`strategy-session-${strategy}`)).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('us6-675-list.png'), fullPage: true });

    // 还原容器/视口,后续详情/Executor Session 页按真实侧栏宽度渲染。
    await page.setViewportSize({ width: 1440, height: 900 });
    await tradeRoot.evaluate((root) => {
      const element = root as HTMLElement;
      element.style.width = '';
      element.style.maxWidth = '';
      element.style.position = '';
      element.style.left = '';
      element.style.transform = '';
      element.style.transformOrigin = '';
    });
    await page.waitForTimeout(250);

    await list.locator(`[data-testid="strategy-open-${strategy}"]`).click();
    const detail = page.locator('.dsh-invest-strategy-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Workspace Executor Session');
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-detail.png'), fullPage: true });

    /*
     * 详情页的 Runs 表是另一张 11 列的表,不能套用列表的降级规则:640px 正是
     * 侧栏的真实宽度,而它的 min-width 曾经是 640 —— PnL 就贴在裁切边上。
     * 这里钉两档:≤720 先丢时间列,≤560 再丢结果列;五列导航始终保留。
     */
    const detailDisplay = async (col: string): Promise<string> =>
      page.locator(`.dsh-invest-strategy-detail .dsh-invest-strategy-table [data-col="${col}"]`).first()
        .evaluate((cell) => getComputedStyle(cell).display);
    const resetPanel = async (): Promise<void> => {
      await tradeRoot.evaluate((root) => {
        const element = root as HTMLElement;
        element.style.width = '';
        element.style.maxWidth = '';
        element.style.position = '';
        element.style.left = '';
        element.style.transform = '';
        element.style.transformOrigin = '';
      });
    };

    for (const width of [640, 560]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await fitPanel(width)).toBe(width);
      const hidden = {
        started: await detailDisplay('started') === 'none',
        duration: await detailDisplay('duration') === 'none',
        session: await detailDisplay('session') === 'none',
        pnl: await detailDisplay('pnl') === 'none',
        orders: await detailDisplay('orders') === 'none',
        trades: await detailDisplay('trades') === 'none',
      };
      expect(hidden, `detail executorSessions @panel ${width}`).toEqual(width <= 560
        ? { started: true, duration: true, session: true, pnl: true, orders: true, trades: true }
        : { started: true, duration: true, session: true, pnl: false, orders: false, trades: false });
      // Executor Session/状态/类型/账户/风险是导航列:任何一档都不能被藏掉。
      for (const col of ['name', 'status', 'type', 'accounts', 'risk']) {
        expect(await detailDisplay(col), `${col} @panel ${width}`).not.toBe('none');
      }
      // 表格的横向溢出必须被表卡自己吸收:页面不出现第二条滚动条,卡片也不被撑破。
      const wrap = page.locator('.dsh-invest-strategy-detail .dsh-invest-strategy-table-wrap').first();
      const overflow = await wrap.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
      expect(overflow.scrollWidth, `table overflow @panel ${width}`).toBeLessThanOrEqual(overflow.clientWidth + 1);
      const pageWidth = await tradeRoot.evaluate((root) => ({ scrollWidth: root.scrollWidth, clientWidth: root.clientWidth }));
      expect(pageWidth.scrollWidth, `page overflow @panel ${width}`).toBeLessThanOrEqual(pageWidth.clientWidth + 1);
      if (width > 560) {
        // 640 时 PnL 既可见,也完整落在表卡里(不是被裁到一半)。
        const pnl = page.locator('.dsh-invest-strategy-detail [data-col="pnl"]').last();
        await expect(pnl).toBeVisible();
        const pnlBox = await pnl.boundingBox();
        const wrapBox = await wrap.boundingBox();
        expect(pnlBox).not.toBeNull();
        expect(wrapBox).not.toBeNull();
        expect(pnlBox!.x).toBeGreaterThanOrEqual(wrapBox!.x - 1);
        expect(pnlBox!.x + pnlBox!.width).toBeLessThanOrEqual(wrapBox!.x + wrapBox!.width + 1);
      }
      await page.screenshot({ path: testInfo.outputPath(`us6-detail-${width}-sessions.png`), fullPage: true });
    }
    // 还原容器/视口:后面的 Executor Session 页按真实侧栏宽度渲染。
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetPanel();
    await page.waitForTimeout(250);

    await detail.locator('tbody button.dsh-invest-strategy-link').first().click();
    const sessionRoot = page.locator('.dsh-invest-trade-root');
    await expect(sessionRoot).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('trading-manual-order')).toBeVisible();
    // Executor Session 页不再画 Risk 卡片(输入 52):风控模式留在身份条里,不要断言已删掉的标题。
    await expect(page.locator('body')).not.toContainText('trading.risk.policies');
    await expect(sessionRoot).toContainText(/Full access|完全权限/);
    await expect(sessionRoot).not.toContainText(/Active risk policies|生效的风控策略/);
    await page.screenshot({ path: testInfo.outputPath('us6-session-status.png'), fullPage: true });

    /*
     * 抽屉和启动器都 portal 到 body:遮罩必须盖住**整页**,而不是只盖侧栏。
     * 675px 下同时验证 Esc 关闭、body 滚动锁回滚、焦点回到触发按钮。
     */
    await page.setViewportSize({ width: 675, height: 900 });
    await page.waitForTimeout(250);
    const viewport = page.viewportSize()!;
    await page.getByTestId('trading-manual-order').click();
    // 第一次手动下单先出独立风险模态;确认后抽屉才出现。
    const risk = page.locator('.dsh-invest-manual-risk');
    if (await risk.isVisible().catch(() => false)) {
      await page.getByTestId('manual-risk-ack').check();
      await page.getByTestId('manual-risk-continue').click();
      await expect(risk).toBeHidden();
    }
    await expect(page.getByTestId('order-instrument')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('order-place')).toBeDisabled();
    const drawerOverlay = page.locator('.dsh-invest-order-drawer-overlay');
    const drawerBox = await drawerOverlay.boundingBox();
    expect(drawerBox).not.toBeNull();
    expect(drawerBox!.x).toBeLessThanOrEqual(0.5);
    expect(drawerBox!.y).toBeLessThanOrEqual(0.5);
    expect(drawerBox!.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(drawerBox!.height).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    await page.screenshot({ path: testInfo.outputPath('us6-manual-order-675.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('order-instrument')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('trading-manual-order')).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');

    await page.getByTestId('trading-strategy-segment').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-menu-675.png'), fullPage: true });
    await page.getByRole('menuitem').filter({ hasText: 'Workspace Strategy' }).first().click();
    await expect(detail).toBeVisible();

    // 运行启动器由宿主 Modal 承载:它 portal 到 body(所以不受交易页根的容器包含块
    // 限制),Esc 关闭后焦点回到「运行新实例」。
    const sessionButton = page.getByTestId('trading-session-strategy');
    await sessionButton.click();
    const launcher = page.locator('.dsh-invest-backtest-card');
    await expect(launcher).toBeVisible();
    expect(await launcher.evaluate((element) => element.closest('.dsh-invest-trade-root') === null)).toBe(true);
    const launcherBox = await launcher.boundingBox();
    expect(launcherBox).not.toBeNull();
    // 卡片居中、完整落在视口里(宿主 Modal 自己留 24px 安全边距)。
    expect(launcherBox!.x).toBeGreaterThan(0);
    expect(launcherBox!.y).toBeGreaterThan(0);
    expect(launcherBox!.x + launcherBox!.width).toBeLessThanOrEqual(viewport.width);
    expect(launcherBox!.y + launcherBox!.height).toBeLessThanOrEqual(viewport.height);
    // Modal 有淡入动画:截图前等它落定,否则截到半透明的中间帧。
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('us6-session-launcher-675.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(launcher).toBeHidden({ timeout: 15_000 });
    await expect(sessionButton).toBeFocused();

    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
