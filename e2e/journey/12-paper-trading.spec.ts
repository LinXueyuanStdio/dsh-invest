/**
 * 用户故事 J12：一个人把 paper 交易完整地走一遍。
 *
 * 轨迹：策略列表 → 新建策略（提示词 / 名字 / 允许 BTC/USDT）→ 策略行的
 * 「执行会话」→ 选 Binance 现货模拟盘、起始资金 10000、完全权限 → 启动 → 在下单
 * 票据里按市价买入 0.001 BTC/USDT → 看成交后的持仓、权益与敞口 → 用持仓的
 * 「平仓」直接市价卖出 → 看持仓归零 → 复盘订单与成交 → 停止会话。
 *
 * 最后读工作区里的 `sessions.sqlite`：账户必须是 paper、两笔 `fill/fill` 真的落盘。
 * 断言只钉形状与数量，不钉某一刻的 BTC 价格。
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
async function openDockTab(page: Page, tab: 'order' | 'positions'): Promise<void> {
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
  const venueRow = dialog.locator('[data-instrument-id]').filter({ hasText: ticker }).first();
  await expect(venueRow).toBeVisible({ timeout: 40_000 });
  await venueRow.click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect(page.locator('[data-ticket]')).toContainText(ticker);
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
  test('建策略、起 paper 会话、市价买卖、复盘并核对会话落盘', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    /*
     * 图表页自己还在后台读图表列表；如果不等它落定就切去策略/会话，迟到的
     * 完成会把投资 tab 切回图表，页面栈里的会话也就没了。这是真实用户会先
     * 等页面加载完再做下一步的同一件事。
     */
    await openChart(page);
    await expect(page.locator('.dsh-invest-chart-tabs-loading')).toHaveCount(0, { timeout: 90_000 });
    await openTrading(page);
    const legacyBack = page.locator('.dsh-invest-workspace-legacy-bar button');
    if (await legacyBack.isVisible().catch(() => false)) await legacyBack.click();
    await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 30_000 });

    const name = `Journey Paper Trade ${unique('j12')}`;
    await createStrategyViaWizard(page, name);

    // 新策略默认是 human-approval；这条故事要看订单直接执行，所以显式选完全权限。
    const shell = await startPaperRun(page, name, { riskRuleId: 'full-access' });
    const sessionPage = page.locator('[data-executor-session-page]');
    await expect(sessionPage).toBeVisible({ timeout: 30_000 });
    const executorSessionId = await sessionPage.getAttribute('data-executor-session-id');
    expect(executorSessionId, '执行会话页要带 id').toBeTruthy();
    await expect(shell).toContainText(/Session started running|会话开始运行/);

    // 1) 下单：先看真实盘口，再按市价买入（成交价由 paper 撮合给，不由页面猜）。
    const ticket = await openDockTicket(page);
    await pickTicketSymbol(page, 'BTC/USDT');
    await expect(ticket).toHaveAttribute('data-book', 'ready', { timeout: 25_000 });
    expect(await bestBookPrice(ticket, 'ask')).toBeGreaterThan(0);
    await ticket.locator('[data-ticket-type-option="market"]').click();
    await page.locator('[data-ticket-qty]').fill('0.001');
    await submitTicket(page);

    // 2) 持仓：成交之后现货账上真的多了 0.001 BTC。
    await openDockTab(page, 'positions');
    const position = page.locator('[data-pos-row]').filter({ hasText: 'BTC/USDT' });
    await expect(position).toBeVisible({ timeout: 20_000 });
    await expect(position).toContainText('0.001');
    await expect(position.locator('[data-pos-action="close"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us52-holding.png'), fullPage: true });

    // 3) 权益与敞口：起始资金 10000，买入后敞口不再是 0。
    await page.locator('[data-view-tab="trade"]').click();
    const equity = page.locator('[data-kpi="equity"]');
    await expect(equity).not.toContainText(/unread|尚未读取|—/);
    const equityValue = Number((await equity.locator('.dsh-invest-executor-session-trade-kpi-value').innerText()).replaceAll(/[^0-9.]/gu, ''));
    expect(equityValue).toBeGreaterThan(9_000);
    expect(equityValue).toBeLessThan(11_000);
    await expect(page.locator('[data-kpi="exposure"]')).toContainText(/%/u);
    await page.screenshot({ path: testInfo.outputPath('us52-equity.png'), fullPage: true });

    // 4) 平仓：从持仓点「平仓」拿到预填的市价卖单，直接提交。
    await openDockTab(page, 'positions');
    await position.locator('[data-pos-action="close"]').click();
    const closeTicket = page.locator('[data-ticket]');
    await expect(closeTicket).toHaveAttribute('data-side', 'sell', { timeout: 15_000 });
    await expect(page.locator('[data-ticket-qty]')).toHaveValue('0.001');
    await expect(closeTicket).toHaveAttribute('data-book', 'ready', { timeout: 25_000 });
    await submitTicket(page);

    // 5) 归零：卖光之后持仓面板回到空态。
    await openDockTab(page, 'positions');
    await expect(page.locator('[data-pos-empty]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-pos-row]').filter({ hasText: 'BTC/USDT' })).toHaveCount(0);

    // 6) 复盘：订单与成交各两条，敞口回到 0。
    await page.locator('[data-view-tab="history"]').click();
    const orders = page.locator('[data-records="orders"] [data-record-row]');
    await expect(orders).toHaveCount(2, { timeout: 20_000 });
    await expect(orders.first()).toContainText('BTC/USDT');
    await page.screenshot({ path: testInfo.outputPath('us52-orders.png'), fullPage: true });

    await page.locator('[data-view-tab="fills"]').click();
    await expect(page.locator('[data-records="fills"] [data-record-row]')).toHaveCount(2, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('us52-fills.png'), fullPage: true });

    await page.locator('[data-view-tab="trade"]').click();
    await expect(page.locator('[data-kpi="exposure"]')).toContainText('0.00%');

    // 7) 停止会话：运行中的 Stop 消失，page 还在。
    await page.locator('[data-session-stop]').click();
    await expect(page.locator('[data-session-stop]')).toHaveCount(0, { timeout: 20_000 });
    await expect(sessionPage).toBeVisible();

    // 8) 落盘：会话头是 paper，两笔成交真的写进了会话库。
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

    await page.screenshot({ path: testInfo.outputPath('us52-stopped.png'), fullPage: true });
  });
});
