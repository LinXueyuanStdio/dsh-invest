/**
 * 用户故事 J12：一个人把 paper 交易完整地走一遍。
 *
 * 轨迹：策略页新建策略 → 策略行的「执行会话」→ 核对 Binance 现货模拟盘、起始资金
 * 10000、BTC/USDT、完全权限 → 启动 → 等图表页加载完 → 底部「下单」看盘口、切市价、
 * 买 0.001 BTC/USDT → 时间线确认受理与余额更新 → 看持仓、挂单空态、权益与敞口 →
 * 从持仓「平仓」市价卖出 → 复盘订单与成交 → 停止会话 → 核对 `sessions.sqlite`。
 *
 * 断言只钉形状与数量，不钉某一刻的 BTC 价格；成交价由 paper 撮合给。
 */
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { workspaceDir } from '../support/env.ts';
import { openChart, openDockTicket, openTrading } from '../support/trading.ts';
import { createStrategyViaWizard, startPaperRun, unique } from './helpers.ts';

/** 盘口行里的价格文本（可能带千分位）→ 数字。 */
function priceOf(text: string): number {
  return Number(text.replaceAll(',', '').trim());
}

/** 展开 dock 并切到某一页。 */
async function openDockTab(page: Page, tab: 'order' | 'positions' | 'orders'): Promise<void> {
  const dock = page.locator('[data-dock]');
  if ((await dock.getAttribute('data-collapsed')) === 'true') {
    await page.locator('[data-dock-fold]').click();
  }
  await page.locator(`[data-dock-tab="${tab}"]`).click();
}

/**
 * 读票据盘口的最优档。卖盘按价格降序画，买一/卖一都在行尾。
 * @param ticket - 票据根节点。
 * @param side - 取卖一（ask）还是买一（bid）。
 * @returns 这一档的价格。
 */
async function bestBookPrice(ticket: Locator, side: 'ask' | 'bid'): Promise<number> {
  const rows = ticket.locator(side === 'ask' ? '[data-ob-asks] [data-ob-row]' : '[data-ob-bids] [data-ob-row]');
  await expect(rows.first()).toBeVisible({ timeout: 25_000 });
  const price = priceOf(await rows.last().locator('.dsh-invest-ticket-ob-price').innerText());
  expect(Number.isFinite(price) && price > 0, `${side} 应该是正数，实际是 ${String(price)}`).toBe(true);
  return price;
}

/** 在票据的标的按钮里换成某个 ticker（会话首屏默认是目录第一行，不一定是白名单里的标的）。 */
async function pickTicketSymbol(page: Page, ticker: string): Promise<void> {
  const ticket = page.locator('[data-ticket]');
  const picker = ticket.locator('[data-ticket-instrument-picker]');
  if (await picker.count() === 0) {
    await ticket.locator('[data-ticket-instrument]').selectOption(ticker);
    return;
  }
  await picker.click();
  const dialog = page.getByRole('dialog', { name: /Search symbol|搜索标的/i });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.getByTestId('batch-input').fill(ticker);
  /*
   * 面板左列是按 base 分组的市场行（点它只聚焦），右列才是具体场馆的候选行
   * （`data-instrument-id`）；单选模式下点右列直接交回调用方。
   */
  const venueRow = dialog.locator(`[data-instrument-id*="${ticker}"]`).first();
  await expect(venueRow).toBeVisible({ timeout: 40_000 });
  await venueRow.click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  // 只看标的按钮，避免盘口标题还停留在旧标的时被整张票的文本误判。
  await expect(ticket.locator('[data-ticket-instrument-picker]')).toContainText(ticker, { timeout: 15_000 });
}

/** 等一次下单请求并断言它被宿主接受。 */
async function submitTicket(page: Page): Promise<void> {
  const submit = page.locator('[data-ticket-submit]');
  await expect(submit).toBeEnabled({ timeout: 15_000 });
  const accepted = page.waitForResponse((response) => response.request().method() === 'POST'
    && /\/dsh-invest\/executor-sessions\/[^/]+\/actions$/u.test(new URL(response.url()).pathname));
  await submit.click();
  const response = await accepted;
  expect(response.ok(), `下单被拒绝：HTTP ${String(response.status())}`).toBe(true);
}

/** 会话日志里的一行；只读用到的字段。 */
interface SessionEvent {
  readonly type?: string;
  readonly data?: Record<string, unknown>;
}

test.describe('US-52 真实用户 paper 交易过程', () => {
  test('从建策略到平仓复盘，纸面盘每一步都留下证据', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const name = `Journey Paper Trade ${unique('j12')}`;

    await test.step('进入策略页并新建策略', async () => {
      // 图表页还在后台读图表列表；等它落定再切页，否则迟到的完成会把 tab 切回图表。
      await openChart(page);
      await expect(page.locator('.dsh-invest-chart-tabs-loading')).toHaveCount(0, { timeout: 90_000 });
      await openTrading(page);
      const legacyBack = page.locator('.dsh-invest-workspace-legacy-bar button');
      if (await legacyBack.isVisible().catch(() => false)) await legacyBack.click();
      await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 30_000 });

      await createStrategyViaWizard(page, name);
      const row = page.locator('tr.dsh-invest-strategy-row').filter({ hasText: name }).first();
      await expect(row).toBeVisible({ timeout: 20_000 });
      await expect(row.getByRole('button', { name: /Executor Session|执行会话/ })).toBeVisible();
    });

    const shell = await test.step('起 paper 会话并核对启动参数', async () => {
      const surface = await startPaperRun(page, name, {
        riskRuleId: 'full-access',
        beforeStart: async (launcher) => {
          await expect(launcher.locator('[data-paper-executor="paper:binance:spot"]'))
            .toHaveAttribute('data-active', 'true');
          await expect(page.getByTestId('session-paper-cash')).toHaveValue('10000');
          await expect(page.getByTestId('session-symbol-chips')).toContainText('BTC/USDT');
          await expect(launcher.locator('.dsh-invest-session-receipt')).toContainText(/完全权限|Full access/);
          await expect(launcher.locator('.dsh-invest-session-receipt')).toContainText(/BTC\/USDT/);
          await expect(launcher.locator('.dsh-invest-session-start')).toBeEnabled();
        },
      });
      await expect(page.locator('[data-executor-session-page]')).toBeVisible({ timeout: 30_000 });
      await expect(surface).toContainText(/Session started running|会话开始运行/);
      await expect(surface).toContainText(/Paper|模拟盘/);
      return surface;
    });

    const executorSessionId = await page.locator('[data-executor-session-page]')
      .getAttribute('data-executor-session-id');
    expect(executorSessionId, '执行会话页要带 id').toBeTruthy();

    await test.step('看盘口、核对票据并市价买入', async () => {
      const ticket = await openDockTicket(page);
      await pickTicketSymbol(page, 'BTC/USDT');
      await expect(ticket).toHaveAttribute('data-ticket-kind', 'spot');
      await expect(ticket).toHaveAttribute('data-book', 'ready', { timeout: 25_000 });
      await expect(ticket).toContainText('BTC/USDT');
      await expect(ticket).toContainText(/Paper|模拟盘/);
      await expect(ticket.locator('[data-ticket-position]')).toHaveText('—');
      expect(await bestBookPrice(ticket, 'ask')).toBeGreaterThan(0);

      await ticket.locator('[data-ticket-type-option="market"]').click();
      await expect(ticket.locator('[data-ticket-price]')).toHaveCount(0);
      await expect(ticket.locator('[data-ticket-submit]')).toContainText(/Buy|买入/);
      await expect(ticket.locator('[data-ticket-submit]')).toContainText('BTC/USDT');
      await page.locator('[data-ticket-qty]').fill('0.001');
      await submitTicket(page);

      // 时间线是用户能看到的受理回执，比只断言「元素消失」更接近真实确认。
      await expect(shell).toContainText(/Place order|下单/);
      await expect(shell).toContainText(/Accepted|已接受/);
      await expect(shell).toContainText(/Account balance updated|账户余额已更新/);
    });

    const position = await test.step('看持仓、挂单空态与账户权益', async () => {
      await openDockTab(page, 'positions');
      const holding = page.locator('[data-pos-row]').filter({ hasText: 'BTC/USDT' });
      await expect(holding).toBeVisible({ timeout: 20_000 });
      await expect(holding).toContainText('0.001');
      await expect(holding).toContainText(/Avg price|均价/);
      await expect(holding).toContainText(/Mark|标记/);
      await expect(holding).toContainText(/Value|市值/);
      await expect(holding).toContainText(/PnL|盈亏/);
      await expect(holding.locator('[data-pos-action="close"]')).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('us52-holding.png'), fullPage: true });

      // 市价单立即成交，所以「挂单」页应当是空的。
      await openDockTab(page, 'orders');
      await expect(page.locator('[data-orders-empty]')).toContainText(/No open orders|暂无挂单/);

      await page.locator('[data-view-tab="trade"]').click();
      const equity = page.locator('[data-kpi="equity"]');
      await expect(equity).not.toContainText(/unread|尚未读取|—/);
      const equityValue = Number((await equity.locator('.dsh-invest-executor-session-trade-kpi-value').innerText())
        .replaceAll(/[^0-9.]/gu, ''));
      expect(equityValue).toBeGreaterThan(9_000);
      expect(equityValue).toBeLessThan(11_000);
      await expect(page.locator('[data-kpi="exposure"]')).toContainText(/%/u);
      await page.screenshot({ path: testInfo.outputPath('us52-equity.png'), fullPage: true });
      return holding;
    });

    await test.step('从持仓平仓', async () => {
      await openDockTab(page, 'positions');
      await position.locator('[data-pos-action="close"]').click();
      const closeTicket = page.locator('[data-ticket]');
      await expect(closeTicket).toHaveAttribute('data-side', 'sell', { timeout: 15_000 });
      await expect(closeTicket.locator('[data-ticket-type="market"]')).toBeVisible();
      await expect(page.locator('[data-ticket-qty]')).toHaveValue('0.001');
      await expect(closeTicket.locator('[data-ticket-submit]')).toContainText(/Sell|卖出/);
      await expect(closeTicket).toHaveAttribute('data-book', 'ready', { timeout: 25_000 });
      await submitTicket(page);

      await openDockTab(page, 'positions');
      await expect(page.locator('[data-pos-empty]')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('[data-pos-row]').filter({ hasText: 'BTC/USDT' })).toHaveCount(0);
    });

    await test.step('复盘订单与成交', async () => {
      await page.locator('[data-view-tab="history"]').click();
      const orders = page.locator('[data-records="orders"] [data-record-row]');
      await expect(orders).toHaveCount(2, { timeout: 20_000 });
      await expect(orders.filter({ hasText: /Buy|买入/ })).toHaveCount(1);
      await expect(orders.filter({ hasText: /Sell|卖出/ })).toHaveCount(1);
      await expect(orders.filter({ hasText: /Filled|已成交/ })).toHaveCount(2);
      await expect(orders.first()).toContainText('BTC/USDT');
      await page.screenshot({ path: testInfo.outputPath('us52-orders.png'), fullPage: true });

      await page.locator('[data-view-tab="fills"]').click();
      const fills = page.locator('[data-records="fills"] [data-record-row]');
      await expect(fills).toHaveCount(2, { timeout: 20_000 });
      await expect(fills.filter({ hasText: /Buy|买入/ })).toHaveCount(1);
      await expect(fills.filter({ hasText: /Sell|卖出/ })).toHaveCount(1);
      await expect(fills.filter({ hasText: /Fee|手续费/ })).toHaveCount(2);
      await page.screenshot({ path: testInfo.outputPath('us52-fills.png'), fullPage: true });

      await page.locator('[data-view-tab="trade"]').click();
      await expect(page.locator('[data-kpi="exposure"]')).toContainText('0.00%');
      const pnl = page.locator('[data-kpi="pnl"]');
      await expect(pnl).not.toContainText(/unread|尚未读取|—/);
      await expect(pnl.locator('.dsh-invest-executor-session-trade-kpi-value')).toContainText(/\d/u);
    });

    await test.step('停止会话', async () => {
      await page.locator('[data-session-stop]').click();
      await expect(page.locator('[data-session-stop]')).toHaveCount(0, { timeout: 20_000 });
      await expect(page.locator('[data-executor-session-page]')).toBeVisible();
    });

    await test.step('核对会话落盘', async () => {
      const database = join(workspaceDir(), '.dsh', 'invest', 'executor-sessions', 'sessions.sqlite');
      const db = new DatabaseSync(database, { readOnly: true });
      const sessionRow = db.prepare('SELECT header, state FROM session WHERE session_id = ?')
        .get(executorSessionId!) as { readonly header?: string; readonly state?: string } | undefined;
      expect(sessionRow?.state, '停会话后状态应落成 stopped').toBe('stopped');
      const header = JSON.parse(sessionRow?.header ?? '{}') as {
        readonly accounts?: readonly Record<string, unknown>[];
      };
      expect(header.accounts?.[0]?.['mode']).toBe('paper');
      expect(header.accounts?.[0]?.['executorId']).toBe('paper:binance:spot');
      expect(header.accounts?.[0]?.['initialCash']).toBe(10_000);

      const rows = db.prepare('SELECT body FROM event WHERE session_id = ? ORDER BY seq')
        .all(executorSessionId!) as readonly { readonly body?: string }[];
      const events = rows.flatMap((row) => {
        const parsed = row.body === undefined ? undefined : JSON.parse(row.body) as SessionEvent;
        return parsed === undefined ? [] : [parsed];
      });
      const filled = events.filter((event) => event.type === 'order/filled');
      const fills = events.filter((event) => event.type === 'fill/fill');
      expect(filled).toHaveLength(2);
      expect(fills).toHaveLength(2);
      expect(filled.map((event) => event.data?.['side']).sort()).toEqual(['buy', 'sell']);
      for (const fill of fills) {
        expect(fill.data?.['instrument']).toBe('BTC/USDT');
        expect(fill.data?.['qty']).toBeCloseTo(0.001, 8);
        expect(Number(fill.data?.['price'])).toBeGreaterThan(0);
      }
      db.close();
    });

    await page.screenshot({ path: testInfo.outputPath('us52-stopped.png'), fullPage: true });
  });
});
