/**
 * 用户故事 38：交易详情把会话事实读全。
 *
 * 行为轨迹：seed 一条双账户的实盘形状会话 → 打开「交易详情」→ 看到四个组合 KPI、
 * 账户账本和账户市值卡 → 账户市值卡的区间变化从「所有账户都报过快照」那一刻起算
 * （不是从 0 跳上来）→ 展开账户菜单切到永续账户 → 切 1 日区间 → 深色与窄栏。
 *
 * 账户展示用 JSONL 会话。永续下单和盘口操作通过宿主订阅真实深度。
 */
import { requireServices } from '../../support/upstream.ts';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  createExecutorSession, createStrategy, openDockTicket, openSeededExecutorSession, openTrading,
  persistWorkspaceView, seedJsonlSession, startExecutorSession, unique,
} from '../../support/trading.ts';
import { marketPalettes, setMarketColors } from '../../support/market-colors.ts';
import { workspaceDir } from '../../support/env.ts';

const SPOT = { executorId: 'live:binance:spot', accountId: 'binance-live-spot', kind: 'spot', label: 'binance/spot' };
const PERP = { executorId: 'live:binance:linear-usdt', accountId: 'binance-live-perp', kind: 'perp', label: 'binance/perp' };

function sessionFile(id: string): string {
  const root = join(workspaceDir(), '.dsh', 'invest', 'executor-sessions');
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === 'session.jsonl' && path.includes(id)) found.push(path);
    }
  };
  walk(root);
  const file = found[0];
  if (file === undefined) throw new Error(`no session.jsonl for ${id}`);
  return file;
}

/** 两个账户的快照不是同一毫秒到的：spot 先报 10，perp 下一秒才报 31.61。 */
function writeSession(id: string, withOrders = false): void {
  const file = sessionFile(id);
  const header = JSON.parse(readFileSync(file, 'utf8').split('\n')[0]!) as Record<string, unknown>;
  const now = Date.now() - 150_000;
  header['v'] = 4;
  header['kind'] = 'header';
  header['accounts'] = [
    { executorId: SPOT.executorId, pluginId: 'binance', kind: SPOT.kind, mode: 'live', venue: 'binance', accountId: SPOT.accountId, accountRef: SPOT.accountId, instruments: [] },
    { executorId: PERP.executorId, pluginId: 'binance', kind: PERP.kind, mode: 'live', venue: 'binance', accountId: PERP.accountId, accountRef: PERP.accountId, instruments: [] },
  ];
  const position = (ticker: string, qty: number, avg: number, mark: number, notional: number, leverage: number) => ({
    instrument: { venue: 'binance', ticker, market: 'linear-usdt' },
    qty, avg, mark, notional, leverage,
  });
  const perpPositions = [
    position('NVDA/USDT:USDT', 1.47, 128.5638095238, 128.02, 188.1894, 50),
    position('ANT/USDT:USDT', withOrders ? -0.35 : 0.35, 115.41, 120.98, 42.343, 20),
  ];
  const snapshot = (seq: number, at: number, account: typeof SPOT | typeof PERP, equity: number, cash: number, type: 'reconcile/snapshot' | 'book/snapshot'): string => JSON.stringify({
    v: 2, seq, at, type,
    data: {
      executorId: account.executorId,
      accountId: account.accountId,
      source: 'venue',
      ...(type === 'reconcile/snapshot' ? { orders: [] } : {}),
      positions: account === PERP ? perpPositions : [],
      balances: { currency: 'USDT', cash, equity },
    },
  });
  const lines = [
    JSON.stringify(header),
    JSON.stringify({ v: 2, seq: 1, at: now, type: 'session/created', data: { by: 'human' } }),
    JSON.stringify({ v: 2, seq: 2, at: now, type: 'title/title', data: { title: unique('US-38 交易详情') } }),
    JSON.stringify({ v: 2, seq: 3, at: now, type: 'session/started', data: { by: 'human' } }),
  ];
  let seq = 4;
  lines.push(snapshot(seq++, now + 3_000, SPOT, 10, 10, 'reconcile/snapshot'));
  lines.push(snapshot(seq++, now + 4_000, PERP, 31.61246306, 30.46236305, 'reconcile/snapshot'));
  lines.push(snapshot(seq++, now + 4_000, SPOT, 10, 10, 'book/snapshot'));
  lines.push(snapshot(seq++, now + 4_000, PERP, 31.61246306, 30.46236305, 'book/snapshot'));
  for (let step = 1; step <= 6; step += 1) {
    const at = now + 4_000 + step * 20_000;
    const equity = 31.61246306 + step * 0.13;
    lines.push(snapshot(seq++, at, SPOT, 10, 10, 'reconcile/snapshot'));
    lines.push(snapshot(seq++, at, PERP, equity, 30.46236305, 'reconcile/snapshot'));
    if (step === 6) {
      lines.push(snapshot(seq++, at, SPOT, 10, 10, 'book/snapshot'));
      lines.push(snapshot(seq++, at, PERP, equity, 30.46236305, 'book/snapshot'));
    }
  }
  if (withOrders) {
    for (const [index, position] of perpPositions.entries()) {
      const clientOrderId = `dock-limit-order-${index}`;
      const at = now + 125_000 + index * 100;
      lines.push(JSON.stringify({ v: 2, seq: seq++, at, type: 'order/intent', data: {
        clientOrderId, status: 'intent', executorId: PERP.executorId, accountId: PERP.accountId,
        mode: 'live', instrument: position.instrument, side: index ? 'sell' : 'buy', orderType: 'limit',
        qty: index ? 0.35 : 1.5, price: index ? 124.92 : 127.01,
      } }));
      lines.push(JSON.stringify({ v: 2, seq: seq++, at: at + 1, type: 'order/ack',
        data: { clientOrderId, status: 'ack', venueOrderId: `1234567890${index}` } }));
      if (!index) lines.push(JSON.stringify({ v: 2, seq: seq++, at: at + 2, type: 'order/partial',
        data: { clientOrderId, status: 'partial', filledQty: 0.6 } }));
    }
  }
  writeFileSync(file, `${lines.join('\n')}\n`);
}

async function setTheme(page: Page, dark: boolean): Promise<void> {
  await page.evaluate((enabled) => {
    for (const element of [document.documentElement, document.body]) {
      if (enabled) {
        element.setAttribute('data-ds-dark-theme', '');
        element.setAttribute('data-theme', 'dark');
      } else {
        element.removeAttribute('data-ds-dark-theme');
        element.removeAttribute('data-theme');
      }
    }
  }, dark);
  await page.waitForTimeout(200);
}

test.describe('US-38 交易详情', () => {
  test('KPI、账本与账户市值都跟着会话事实走', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, 'US-38 交易详情', 'us38-trade', { synthetic: true });
    writeSession(seeded.executorSessionId);
    // 直接按「上次停在哪条会话」恢复整页，不去赌策略列表的刷新时序。
    await persistWorkspaceView(page, seeded);
    await page.reload();
    await openTrading(page);

    const shell = page.locator('[data-session-shell]');
    // 恢复路径偶尔会停在「管理工作区」；退回到策略列表按行打开一次。
    const ensureOpen = async (): Promise<void> => {
      if (await shell.waitFor({ state: 'visible', timeout: 60_000 }).then(() => true, () => false)) return;
      await openSeededExecutorSession(page, seeded);
      await expect(shell).toBeVisible({ timeout: 25_000 });
    };
    await ensureOpen();
    // 页面刚挂上时可能还有宿主启动层；事件派发不受覆盖层拦截。
    await shell.locator('[data-view-tab="trade"]').dispatchEvent('click');
    const trade = shell.locator('[data-trade]');
    await expect(trade).toBeVisible({ timeout: 20_000 });
    // 权益订阅的首帧不是同步的；等卡片拿到序列再断言。
    const card = trade.locator('[data-testid="session-equity"]');
    await expect(card.getByTestId('session-equity-hero')).toContainText('42.39 USDT', { timeout: 20_000 });
    await expect(card).not.toContainText('$');

    // 四个组合 KPI：权益、未实现盈亏、持仓市值、挂单/审批。
    await expect(trade.locator('[data-kpi="equity"]')).toContainText('42.39');
    await expect(trade.locator('[data-kpi="pnl"]')).toContainText('+1.15');
    await expect(trade.locator('[data-kpi="pnl"]')).toContainText(/2\.71%/);
    await expect(trade.locator('[data-kpi="positions"]')).toContainText('230.53');
    await expect(trade.locator('[data-kpi="open"]')).toContainText(/0/);

    // 市值卡：起点是所有账户都报过快照之后，不是从 0 跳上来。
    await expect(card.locator('[data-testid="session-equity-status"]')).toHaveAttribute('data-state', 'live');
    await expect(card).toContainText(/Live|实时/);
    await expect(card).toContainText(/\+0\.78/);
    await expect(card).toContainText(/\+1\.87%|\+1\.88%/);
    await expect(card).not.toContainText(/\+42\.39/);
    await expect(card).toContainText(/Range start|区间起点/);
    await expect(card).toContainText(/41\.61/);
    await expect(card).toContainText(/Cash|现金/);
    await expect(card).toContainText('40.46');
    await expect(card).toContainText('230.53');
    await expect(card).toContainText(/Range high \/ low|区间高低/);
    // 区间高点来自历史价格回算，会随行情变动；起点才是这条快照序列的定值。
    await expect(card).toContainText(/\d[\d,.]* \/ 41\.61/);
    await expect(card.getByTestId('session-equity-hero')).not.toContainText(/Updated|更新于/);
    // 时间轴按浏览器本地时间显示最后一个采样点。
    const equityCanvas = card.getByTestId('session-equity-canvas');
    await expect(equityCanvas).toBeVisible();
    await expect.poll(() => equityCanvas.evaluate(el => {
      const end = new Date(Number(el.getAttribute('data-domain-to')));
      const localTime = end.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      return el.querySelector('[data-testid="session-equity-time-axis"]')?.textContent?.includes(localTime);
    })).toBe(true);
    // 曲线沿用会话面板 hover SVG 的双轴：左值轴、右相对区间起点的百分比轴，当前值贴着左轴。
    await expect(card.locator('[data-testid="session-equity-svg"]')).toHaveAttribute('data-tone', 'up');
    await expect(card.locator('[data-testid="session-equity-percent-axis"]')).toContainText('%');
    await expect(card.locator('[data-testid="session-equity-value-axis"]')).toContainText('41.61');
    await expect(card.locator('[data-testid="session-equity-time-axis"]')).toContainText(':');
    await expect(card.locator('[data-testid="session-equity-latest-pill"]')).toContainText('42.39');

    // 图例筛选不修改上方组合读数，交易所明细按需展开。
    const dynamics = trade.locator('[data-executor-dynamics]');
    const rows = dynamics.locator('[data-position]');
    const focusBreakdown = async () => {
      await dynamics.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    };
    await expect(rows).toHaveCount(2);
    await expect(dynamics.locator('[data-allocation] svg')).toBeVisible();
    await expect(dynamics.locator('[data-pnl-drivers]')).toContainText('+1.95');
    await expect(dynamics.locator('[data-pnl-drivers]')).toContainText('-0.80');
    await expect(dynamics.locator('[data-allocation] [data-segment]')).toHaveCount(2);
    await focusBreakdown();
    await trade.screenshot({ path: testInfo.outputPath('breakdown.png') });
    await dynamics.locator('[data-segment]').first().click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('NVDA');
    await expect(trade.locator('[data-kpi="equity"]')).toContainText('42.39');
    await dynamics.locator('[data-clear-position-filter]').click();
    await expect(rows).toHaveCount(2);
    await dynamics.locator('[data-sort-positions="pnl"]').click();
    await expect(rows.first()).toContainText('ANT');
    await rows.first().locator('[data-position-details]').click();
    await expect(rows.first().locator('[data-position-details]')).toHaveAttribute('aria-expanded', 'true');
    await expect(rows.first().locator('[data-executor-ui-slot="position"]')).toBeVisible();
    await trade.screenshot({ path: testInfo.outputPath('position-details.png') });
    await rows.first().locator('[data-position-details]').click();
    await dynamics.locator('[data-allocation-mode="equity"]').click();
    await expect(dynamics.locator('[data-allocation]')).toContainText('42.39');
    await expect(dynamics.locator('[data-allocation] [data-segment]')).toHaveCount(2);
    await focusBreakdown();
    await trade.screenshot({ path: testInfo.outputPath('equity-mix.png') });
    await dynamics.locator('[data-allocation-mode="positions"]').click();
    await dynamics.locator('[data-sort-positions="value"]').click();

    // 账户账本：现金、持仓市值、未实现盈亏都是真值，不是破折号。
    const perp = trade.locator('[data-account-slice]').filter({ hasText: /binance\/perp|Binance Perp/i });
    await expect(perp).toContainText('32.39');
    await expect(perp).toContainText('30.46');
    await expect(perp).toContainText('230.53');
    await expect(perp).toContainText('+1.15');
    const spot = trade.locator('[data-account-slice]').filter({ hasText: /binance\/spot|Binance Spot/i });
    await expect(spot).toContainText('10.00');

    // 账户权益表：列头排序、按品种/执行器分组，再回到不分组。
    const ledger = trade.locator('[data-account-ledger]');
    await expect(ledger.locator('[data-account-ledger-table]')).toBeVisible();
    await expect(ledger.locator('[data-ledger-col="cash"]')).toContainText(/Cash|现金/i);
    await expect(ledger.locator('[data-ledger-account-col]').first()).toBeVisible();
    await ledger.locator('[data-ledger-sort="equity"]').click();
    await expect(ledger.locator('[data-ledger-col="equity"]')).toHaveAttribute('aria-sort', 'descending');
    await expect(ledger.locator('[data-account-slice]').first()).toContainText('32.39');
    await ledger.locator('[data-ledger-sort="equity"]').click();
    await expect(ledger.locator('[data-ledger-col="equity"]')).toHaveAttribute('aria-sort', 'ascending');
    await expect(ledger.locator('[data-account-slice]').first()).toContainText('10.00');

    await ledger.locator('[data-ledger-group-trigger]').click();
    await page.locator('[data-ledger-group-option="kind"]').click();
    await expect(ledger.locator('[data-ledger-group-row]')).toHaveCount(2);
    await expect(ledger.locator('[data-ledger-group-row="kind:perp"]')).toContainText(/1 account|1 个账户/i);
    await expect(ledger.locator('[data-ledger-group-row="kind:spot"]')).toBeVisible();
    await ledger.locator('[data-ledger-group-trigger]').click();
    await page.locator('[data-ledger-group-option="executor"]').click();
    await expect(ledger.locator('[data-ledger-group-row^="executor:"]')).toHaveCount(2);
    await trade.screenshot({ path: testInfo.outputPath('us38-trade-detail-ledger-grouped.png') });
    await ledger.locator('[data-ledger-group-trigger]').click();
    await page.locator('[data-ledger-group-option="none"]').click();
    await expect(ledger.locator('[data-ledger-group-row]')).toHaveCount(0);

    await trade.evaluate((pane) => { pane.scrollTop = 0; });
    await trade.screenshot({ path: testInfo.outputPath('us38-trade-detail.png') });

    // 全屏时曲线与组合指标并排，账户表仍在两者下方。
    const overviewLayout = () => trade.evaluate((pane) => {
      const rect = (selector: string) => pane.querySelector(selector)!.getBoundingClientRect();
      const chart = rect('[data-testid="session-equity"]');
      const equity = rect('[data-kpi="equity"]');
      const pnl = rect('[data-kpi="pnl"]');
      const open = rect('[data-kpi="open"]');
      const ledger = rect('[data-account-ledger]');
      const ticks = Array.from(pane.querySelectorAll('[data-testid="session-equity-time-axis"] text'), (node) => node.getBoundingClientRect());
      return {
        columns: equity.left >= chart.right ? 1 : equity.top === open.top ? 4 : equity.top === pnl.top ? 2 : 0,
        chartFirst: equity.left >= chart.right || equity.top >= chart.bottom,
        ledgerBelow: ledger.top >= Math.max(chart.bottom, open.bottom),
        overflow: pane.scrollWidth > pane.clientWidth + 1,
        tickOverlap: ticks.some((tick, i) => i > 0 && ticks[i - 1]!.right > tick.left),
      };
    });
    const expectLayout = (columns: number) => expect.poll(overviewLayout).toEqual({
      columns, chartFirst: true, ledgerBelow: true, overflow: false, tickOverlap: false,
    });
    await expectLayout(4);
    await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
    await expectLayout(1);
    await trade.screenshot({ path: testInfo.outputPath('us38-trade-detail-wide.png') });
    await focusBreakdown();
    await trade.screenshot({ path: testInfo.outputPath('breakdown-wide.png') });
    await trade.evaluate((pane) => { pane.scrollTop = 0; });
    await page.getByRole('button', { name: /^(Exit fullscreen|退出全屏)$/u }).first().click();
    await expectLayout(4);

    // 账户筛选只改曲线：切到永续，大数字从组合权益换成该账户权益。
    await card.locator('[data-testid="session-equity-account"]').click();
    const option = page.locator('[role="menuitem"]').filter({ hasText: /binance\/perp|Binance Perp/i });
    await expect(option).toHaveCount(1);
    await option.click();
    await expect(card).toContainText('32.39 USDT');
    await expect(card).toContainText(/31\.61/);

    // 时间范围按钮在，1 日区间仍能画出这条序列。
    await card.locator('[data-testid="session-equity-range-1d"]').click();
    await expect(card.locator('[data-testid="session-equity-canvas"]')).toBeVisible();
    await expect(card.locator('[data-testid="session-equity-range-1d"]')).toHaveAttribute('aria-pressed', 'true');

    // 曲线是直接画的 SVG（没有 Vela 的 canvas）；悬停有读数、滚轮能缩放、自适应能还原。
    await expect(card.locator('canvas')).toHaveCount(0);
    await expect(card.locator('[data-testid="session-equity-svg"]')).toBeVisible();
    const canvasBox = await card.locator('[data-testid="session-equity-canvas"]').boundingBox();
    expect(canvasBox).not.toBeNull();
    await page.mouse.move(canvasBox!.x + canvasBox!.width * 0.6, canvasBox!.y + canvasBox!.height * 0.5);
    await expect(card.locator('[data-testid="session-equity-hover"]')).toBeVisible();
    await expect(card.locator('[data-testid="session-equity-hover"]')).toContainText('USDT');
    await expect(card.locator('[data-testid="session-equity-hover"]')).toContainText(/%/);
    const hover = card.getByTestId('session-equity-hover');
    const box = await hover.locator('rect').boundingBox();
    const value = await hover.getByTestId('session-equity-hover-value').boundingBox();
    expect(value!.x + value!.width).toBeLessThanOrEqual(box!.x + box!.width - 4);
    await expect(card.locator('[data-testid="session-equity-hover-time"]')).toHaveText(/\d/);
    await expect(card.locator('[data-testid="session-equity-latest-pill"]')).toHaveCount(0);
    await trade.screenshot({ path: testInfo.outputPath('us38-trade-detail-hover.png') });
    // 实时报价会延长时间轴，像素路径即使恢复全图也会变。
    const readRange = () => card.getByTestId('session-equity-canvas').evaluate((element) => ({
      from: Number(element.getAttribute('data-domain-from')),
      to: Number(element.getAttribute('data-domain-to')),
    }));
    const full = await readRange();
    expect(full.to).toBeGreaterThan(full.from);
    await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, canvasBox!.y + canvasBox!.height / 2);
    await page.mouse.wheel(0, -240);
    await expect.poll(async () => {
      const range = await readRange();
      return range.to - range.from;
    }).toBeLessThan(full.to - full.from);
    await card.locator('[data-testid="session-equity-fit"]').click();
    await expect.poll(async () => {
      const range = await readRange();
      return range.from <= full.from && range.to >= full.to;
    }).toBe(true);
    await expect(card.locator('.dsh-invest-session-equity-line')).toHaveAttribute('d', /^M .+ L /);

    // 窄栏：卡片不横向溢出，事实条折成两行。
    await page.setViewportSize({ width: 900, height: 900 });
    await page.waitForTimeout(300);
    const overflow = await card.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await trade.screenshot({ path: testInfo.outputPath('us38-trade-detail-narrow.png') });

    // 390 宽：账户权益表在自己的滚动区里横向滑动，首列账户固定，页面本身不溢出。
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(300);
    await expectLayout(2);
    // 标题、连接状态和工具在同一行。底栏四个入口也不能换行。
    const compact = await shell.evaluate((root) => {
      const rect = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
      const title = rect('[data-session-title] h1');
      const buttons = Array.from(root.querySelectorAll('[data-header-action], [data-dock-fold], [data-testid="session-equity-fit"]'));
      const foot = root.querySelector('[data-session-foot]')!;
      const entries = [...foot.querySelectorAll('[data-foot]')].map((node) => node.getBoundingClientRect());
      return {
        oneTitleLine: ['[data-header-action]', '[data-link-status]'].every((selector) => {
          const box = rect(selector);
          return box.top < title.bottom && box.bottom > title.top;
        }),
        squareButtons: buttons.every((node) => {
          const box = node.getBoundingClientRect();
          const svg = node.querySelector('svg')!.getBoundingClientRect();
          return Math.abs(box.width - box.height) < 1
            && Math.abs(svg.left + svg.width / 2 - box.left - box.width / 2) < 1
            && Math.abs(svg.top + svg.height / 2 - box.top - box.height / 2) < 1;
        }),
        oneFooterLine: entries.length >= 4 && entries.every((entry) => entry.top === entries[0]!.top),
        footerFits: foot.scrollWidth <= foot.clientWidth + 1,
      };
    });
    expect(compact).toEqual({ oneTitleLine: true, squareButtons: true, oneFooterLine: true, footerFits: true });
    const expectCompactEquity = async () => {
      await expect.poll(() => card.evaluate(root => {
        const header = root.querySelector('header')!;
        const hero = root.querySelector('[data-testid="session-equity-hero"]')!;
        const fit = root.querySelector('[data-testid="session-equity-fit"]')!.getBoundingClientRect();
        return fit.right <= root.getBoundingClientRect().right && header.clientHeight <= 44
          && hero.clientHeight <= 40 && hero.scrollWidth <= hero.clientWidth + 1;
      })).toBe(true);
    };
    await expectCompactEquity();
    await card.screenshot({ path: testInfo.outputPath('equity-multiple-390.png') });
    await shell.screenshot({ path: testInfo.outputPath('session-390.png') });
    await trade.screenshot({ path: testInfo.outputPath('us38-trade-detail-390.png') });
    await focusBreakdown();
    await trade.screenshot({ path: testInfo.outputPath('breakdown-390.png') });
    await expectLayout(2);
    await dynamics.locator('[data-holdings]').evaluate((element) => element.scrollIntoView({ block: 'start' }));
    const firstRow = rows.first();
    const details = await firstRow.locator('[data-position-details]').boundingBox();
    const qty = await firstRow.locator('[data-field="qty"]').boundingBox();
    expect(details!.y + details!.height).toBeLessThanOrEqual(qty!.y);
    await firstRow.locator('[data-position-details]').click();
    await expect(firstRow.locator('[data-executor-ui-slot="position"]')).toBeVisible();
    await firstRow.locator('[data-position-details]').click();
    await trade.screenshot({ path: testInfo.outputPath('holdings-390.png') });
    const ledgerScroll = trade.locator('[data-account-ledger-scroll]');
    await expect(ledgerScroll).toBeVisible();
    const ledgerMetrics = await ledgerScroll.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
    expect(ledgerMetrics.scrollWidth).toBeGreaterThan(ledgerMetrics.clientWidth);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await ledgerScroll.evaluate((element) => {
      element.scrollIntoView({ block: 'center' });
      element.scrollLeft = element.scrollWidth;
    });
    const pinnedBox = await ledger.locator('thead th[data-ledger-account-col]').boundingBox();
    const scrollBox = await ledgerScroll.boundingBox();
    expect(pinnedBox).not.toBeNull();
    expect(scrollBox).not.toBeNull();
    expect(pinnedBox!.x - scrollBox!.x).toBeGreaterThanOrEqual(-1);
    expect(pinnedBox!.x - scrollBox!.x).toBeLessThan(4);
    await ledger.screenshot({ path: testInfo.outputPath('us38-trade-detail-ledger-390.png') });
    await page.setViewportSize({ width: 320, height: 780 });
    await card.scrollIntoViewIfNeeded();
    const compactRange = card.getByTestId('session-equity-range-menu');
    await expect(compactRange).toBeVisible();
    await expectCompactEquity();
    await card.screenshot({ path: testInfo.outputPath('equity-multiple-320.png') });
    await compactRange.click();
    await page.getByRole('menuitem', { name: /1W|1 周/i }).click();
    await expect(compactRange).toContainText(/1W|1 周/i);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(card.getByTestId('session-equity-range-1w')).toHaveAttribute('aria-pressed', 'true');

    /*
     * 深色：页面启动时会按保存的偏好写一次 body 属性，所以在首屏之后切；
     * 权益曲线自己监听 body/html 的属性变化，切主题后原地换 Vela 主题，不重开页面。
     */
    await setTheme(page, true);
    await page.waitForTimeout(500);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: testInfo.outputPath('us38-equity-dark.png') });
    await trade.screenshot({ path: testInfo.outputPath('us38-trade-detail-dark.png') });
    await focusBreakdown();
    await trade.screenshot({ path: testInfo.outputPath('breakdown-dark.png') });
    await setTheme(page, false);
    await page.waitForTimeout(200);
  });
});

test.describe('执行会话触屏布局', () => {
  test.use({ hasTouch: true, locale: 'zh-CN' });

  test('窄屏持仓与挂单的操作和明细', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, 'US-38 Dock', 'us38-dock', { synthetic: true });
    writeSession(seeded.executorSessionId, true);
    // 回放会话没有可用的操作目录。仅为该快照补齐按钮，测试不提交操作。
    await page.route(url => url.pathname === `/dsh-invest/executor-sessions/${seeded.executorSessionId}`, async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const view = await response.json();
      const actions = ['order.place', 'order.cancel'].map(name => ({
        name, available: true, mode: 'live', kind: PERP.kind, pluginId: 'binance',
        target: { kind: 'executor', executorId: PERP.executorId, accountId: PERP.accountId },
      }));
      return route.fulfill({ response, json: { ...view, actions, asOfSeq: 0 } });
    });
    await persistWorkspaceView(page, seeded);
    await page.reload();
    await openTrading(page);
    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 30_000 });
    await shell.locator('[data-view-tab="trade"]').dispatchEvent('click');
    await page.setViewportSize({ width: 390, height: 850 });
    const dock = shell.locator('[data-dock]');
    if (await dock.getAttribute('data-collapsed') === 'true') await dock.locator('[data-dock-fold]').tap();
    for (const tab of ['positions', 'orders']) {
      await dock.locator(`[data-dock-tab="${tab}"]`).tap();
      const rows = dock.locator(tab === 'positions' ? '[data-pos-row]' : '[data-dock-order-row]');
      await expect(rows).toHaveCount(2);
      await expect(dock.locator('[data-dock-account] [data-dock-account-equity]:first-child')).toHaveCount(2);
      await expect(dock.locator('[data-dock-account-name] + [data-dock-account-mode]')).toHaveCount(2);
      await expect(dock.locator('.dsh-invest-executor-session-venue')).toHaveCount(0);
      if (tab === 'orders') await expect(rows.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
      for (const [scheme, up, down] of marketPalettes) {
        await setTheme(page, scheme === 'intl');
        await setMarketColors(page, up, down);
        if (tab === 'positions') {
          for (const [side, held, close] of [['long', up, down], ['short', down, up]] as const) {
            const row = dock.locator(`[data-pos-row][data-pos-side="${side}"]`);
            await expect(row.locator('span[data-pos-side]')).toHaveCSS('color', held);
            await expect(row.locator('[data-pos-action="close"]')).toHaveCSS('color', close);
          }
        } else {
          for (const [side, color] of [['buy', up], ['sell', down]] as const) {
            const row = dock.locator(`[data-dock-order-row][data-order-side="${side}"]`);
            await expect(row.locator('.dsh-invest-executor-order-side')).toHaveCSS('color', color);
            await expect(row.locator('[data-order-action="cancel"]')).toHaveCSS('color', color);
          }
        }
        const name = scheme === 'intl' ? `dock-${tab}-dark.png` : `dock-${tab}-390.png`;
        await dock.screenshot({ animations: 'disabled', path: testInfo.outputPath(name) });
      }
      const toggle = rows.first().locator('[data-dock-details]');
      await toggle.tap();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await page.setViewportSize({ width: 320, height: 760 });
      await expect(rows.first().locator('.dsh-invest-executor-row-extra')).toBeVisible();
      await expect.poll(() => dock.evaluate(el => [...el.querySelectorAll('[data-dock-body], [data-pos-row], [data-dock-order-row]')]
        .every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
      await expect.poll(() => rows.locator('.dsh-invest-executor-row-grid b:visible').evaluateAll(nodes =>
        nodes.every(node => node.getBoundingClientRect().height < 2 * parseFloat(getComputedStyle(node).lineHeight)))).toBe(true);
      await expect.poll(() => dock.locator('[data-dock-account-name], [data-dock-account-equity]').evaluateAll(nodes =>
        nodes.every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
      await dock.screenshot({ animations: 'disabled', path: testInfo.outputPath(`dock-${tab}-320.png`) });
      await toggle.tap();
      await page.setViewportSize({ width: 390, height: 850 });
    }
  });

  test('窄屏下数量加减键居中，摘要不遮住输入框', async ({ page }, testInfo) => {
    test.setTimeout(160_000);
    await openTrading(page);
    // 冷工作区没有预热证券目录，只补这个标的的名称，盘口与表单仍由原有数据源提供。
    await page.route('**/catalog/symbol?*', async route => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get('venue') !== 'tencent' || query.get('ticker') !== '600022') return route.continue();
      await route.fulfill({ json: { ok: true, venue: 'tencent', market: 'stock', ticker: '600022', name: '山东钢铁' } });
    });
    const strategy = await createStrategy(page, unique('e2e-mobile'), 'A-share paper', '600022', '10000', 'tencent');
    await createExecutorSession(page, 'A-share paper', 'human-approval', { executorId: 'paper:tencent:stock', cash: '320000' }, strategy);
    await startExecutorSession(page);
    const ticket = await openDockTicket(page);
    const shell = page.locator('[data-session-shell]');
    const dock = shell.locator('[data-dock]');
    await expect(ticket.locator('[data-ticket-footer]')).toHaveCSS('position', 'static');
    await expect(dock.locator('[data-executor-ui-header]')).toBeHidden();
    await expect(ticket.locator('[data-ticket-account-meta]:visible')).toHaveCount(0);
    await expect(dock.locator('[data-dock-accounts="single"]')).toBeVisible();
    await expect(dock.locator('[data-dock-accounts="single"]')).not.toContainText('下单账户');
    await expect(dock.locator('.dsh-invest-executor-session-venue')).toHaveCount(0);
    await expect(dock.locator('[data-dock-account] [data-dock-account-equity]:first-child')).toContainText('CNY');
    await expect(dock.locator('[data-dock-account-mode="paper"]')).toHaveText('模拟');
    await expect(ticket.locator('[data-ticket-header]')).toHaveCSS('border-bottom-width', '0px');
    await expect(ticket.locator('[data-ticket-submit]')).toHaveText('买入');
    for (const [scheme, up, down] of marketPalettes) {
      await setTheme(page, scheme === 'intl');
      await setMarketColors(page, up, down);
      for (const [side, color] of [['sell', down], ['buy', up]] as const) {
        const button = ticket.locator(`[data-ticket-side-${side}]`);
        await button.tap();
        await expect(button).toHaveCSS('color', color);
        await expect(ticket.locator('[data-ticket-submit]')).toHaveCSS('background-color', color);
      }
      await dock.screenshot({ animations: 'disabled', path: testInfo.outputPath(`dock-ticket-${scheme}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 850 });
    const qty = ticket.locator('[data-ticket-qty]');
    await qty.fill('100');
    const increase = ticket.locator('[data-ticket-qty-inc]');
    const decrease = ticket.locator('[data-ticket-qty-dec]');
    await increase.tap();
    await expect(qty).toHaveValue('200');
    await decrease.tap();
    await expect(qty).toHaveValue('100');
    // 窄屏换行/入场动画可能晚一帧到位；等加减键与输入框的垂直中线稳定对齐。
    await expect.poll(async () => {
      const input = await qty.boundingBox();
      const boxes = await Promise.all([decrease.boundingBox(), increase.boundingBox()]);
      if (input === null || boxes.some((box) => box === null)) return Number.POSITIVE_INFINITY;
      return Math.max(...boxes.map((box) => Math.abs(
        box!.y + box!.height / 2 - input.y - input.height / 2,
      )));
    }, { timeout: 15_000 }).toBeLessThan(1);
    for (const step of [decrease, increase]) {
      const box = await step.boundingBox();
      expect(box!.height).toBe(box!.width);
    }
    const input = await qty.boundingBox();
    const summary = await ticket.locator('[data-ticket-summary]').boundingBox();
    expect(input!.y + input!.height).toBeLessThanOrEqual(summary!.y);
    const card = ticket.locator('[data-ticket-ticker]');
    await expect(card.locator('[data-ticket-product]')).toContainText('CNY');
    await expect(card).toContainText('T+1');
    await expect(card).not.toContainText(/涨停|跌停/);
    await expect(ticket.locator('[data-limit-field]')).toContainText(/涨停.*跌停/);
    await expect(ticket.locator('.dsh-invest-ticket-symbol-name')).toHaveText('山东钢铁');
    await expect(ticket.locator('.dsh-invest-ticket-symbol-code')).toHaveText('600022');
    await expect.poll(() => card.evaluate(node => node.getBoundingClientRect().height)).toBeLessThanOrEqual(40);
    await expect(ticket.locator('[data-ob-mid]')).toHaveCSS('display', 'grid');
    /*
     * 先在双栏确认盘口已出档，再单独验证 320px 下的收起、展开和点价。
     * 收市后（或涨跌停时）腾讯盘口可能只给买侧，卖侧为空是市场状态而不是故障；
     * 卖一优先，卖侧没有档位就用买侧验证同一套点价交互。
     */
    const askRows = ticket.locator('[data-ob-asks] [data-ob-price]');
    const bidRows = ticket.locator('[data-ob-bids] [data-ob-price]');
    await expect.poll(async () => (await askRows.count()) + (await bidRows.count()), { timeout: 30_000 })
      .toBeGreaterThan(0);
    let level = askRows.last();
    if (await askRows.count() === 0) {
      testInfo.annotations.push({ type: 'market-state', description: '腾讯盘口卖侧为空（收市/涨跌停等），改用买侧档位验证点价' });
      level = bidRows.last();
    }
    await expect(level).toHaveText(/[1-9]/);
    await expect(card).not.toContainText(/买一|卖一/);
    await expect(ticket.locator('[data-ticket-header] .dsh-invest-ticket-symbol')).toBeVisible();
    await expect(ticket.locator('[data-ticket-header] [data-ticket-ticker]')).toBeVisible();
    const limit = ticket.locator('[data-ticket-price]');
    await page.setViewportSize({ width: 320, height: 760 });
    const shortcuts = ticket.locator('[data-ticket-limit]');
    await expect(shortcuts).toHaveCount(2);
    await expect.poll(() => shortcuts.evaluateAll(nodes => {
      const [up, down] = nodes.map(node => node.getBoundingClientRect());
      return Math.max(Math.abs(up.y - down.y), Math.abs(up.width - down.width), Math.abs(up.height - down.height));
    })).toBeLessThan(1);
    for (const shortcut of await shortcuts.all()) {
      await shortcut.tap();
      await expect(limit).toHaveValue(await shortcut.locator('b').innerText());
      await expect(qty).toHaveValue('100');
      await expect(ticket.locator('[data-ticket-side-buy]')).toHaveAttribute('aria-pressed', 'true');
    }
    await ticket.locator('[data-limit-field]').screenshot({ path: testInfo.outputPath('limit-320.png') });
    const depthToggle = ticket.getByRole('button', { name: /查看盘口|收起盘口/ });
    await expect(depthToggle).toHaveAttribute('aria-expanded', 'false');
    await depthToggle.tap();
    await expect(depthToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(level).toBeVisible();
    const price = (await level.innerText()).replaceAll(',', '');
    await level.tap();
    await expect(depthToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(level).toBeHidden();
    await expect(limit).toHaveValue(price);
    await expect(qty).toHaveValue('100');
    await page.setViewportSize({ width: 390, height: 850 });
    await expect(depthToggle).toBeHidden();
    await limit.fill('');
    await level.tap();
    await expect(limit).toHaveValue(/^\d+(?:\.\d+)?$/);
    await expect(ticket.locator('[data-ticket-side-buy]')).toHaveAttribute('aria-pressed', 'true');
    const gaps = await ticket.evaluate(root => {
      const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
      const tabs = box('[data-ticket-type]');
      const side = box('.dsh-invest-ticket-side');
      const buy = box('[data-ticket-side-buy]');
      return [tabs.top - box('[data-ticket-header]').bottom, side.top - tabs.bottom,
        buy.top - side.top, side.bottom - buy.bottom, buy.left - side.left];
    });
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(3);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(6);
    await shell.screenshot({ path: testInfo.outputPath('session-ticket-390.png') });

    // 低高度下覆盖标题和页签，首尾可滚动到，状态栏始终在面板外。
    await page.setViewportSize({ width: 390, height: 370 });
    const body = dock.locator('[data-dock-body]');
    await body.evaluate(el => { el.scrollTop = 0; });
    await expect.poll(() => shell.evaluate(root => {
      const rect = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
      const panel = rect('[data-dock]');
      const title = rect('[data-session-title]');
      const hit = document.elementFromPoint(panel.left + panel.width / 2, title.bottom - 2);
      return panel.top >= root.getBoundingClientRect().top && panel.bottom <= rect('[data-session-foot]').top
        && hit !== null && hit.closest('[data-dock]') !== null && panel.top < title.bottom - 2;
    })).toBe(true);
    await expect(ticket.locator('[data-ticket-instrument-picker]')).toBeInViewport();
    await shell.screenshot({ path: testInfo.outputPath('session-ticket-short.png') });
    // 摘要和底部控件可能晚一帧撑开滚动高度；每轮滚到底再确认提交按钮完整入视口。
    await expect(async () => {
      await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await expect(ticket.locator('[data-ticket-submit]')).toBeInViewport({ ratio: 0.99, timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [400, 800] });
    await expect(qty).toHaveValue('100');
    await shell.screenshot({ path: testInfo.outputPath('session-ticket-short-summary.png') });
    await dock.locator('[data-dock-fold]').tap();
    await expect(dock).toHaveAttribute('data-collapsed', 'true');
    await page.setViewportSize({ width: 390, height: 850 });
    const equity = shell.getByTestId('session-equity');
    await expect(equity.getByTestId('session-equity-range-1d')).toBeVisible();
    await expect(equity.getByTestId('session-equity-hero')).toContainText('320,000.00');
    const heights = await equity.evaluate(root => ['header', '[data-testid="session-equity-hero"]'].map(selector => {
      const row = root.querySelector(selector)!;
      return [row.clientHeight, row.scrollWidth - row.clientWidth];
    }));
    expect(heights[0]![0]).toBeLessThanOrEqual(44);
    expect(heights[1]![0]).toBeLessThanOrEqual(40);
    for (const [, overflow] of heights) expect(overflow).toBeLessThanOrEqual(1);
    await equity.screenshot({ path: testInfo.outputPath('equity-390.png') });
    await shell.locator('[data-view-tab="chat"]').tap();
    await expect(shell.locator('[data-view-tab="chat"]')).toHaveAttribute('aria-selected', 'true');
  });

  test('币本位永续按张换算，并提交独立触发来源的保护单', async ({ page }, testInfo) => {
    test.setTimeout(140_000);
    if (!(await requireServices('inverseData', 'inverseBook'))) return;
    await openTrading(page);
    const strategy = await createStrategy(page, unique('e2e-coinm-layout'), 'Coin paper', 'BTC/USD:BTC');
    const [formResponse, ticket] = await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/order-form') && url.searchParams.get('ticker') === 'BTC/USD:BTC';
      }, { timeout: 120_000 }),
      (async () => {
        await createExecutorSession(page, 'Coin paper', 'human-approval', { executorId: 'paper:binance:inverse-btc', cash: '1' }, strategy);
        await startExecutorSession(page);
        return openDockTicket(page);
      })(),
    ]);
    await page.setViewportSize({ width: 390, height: 850 });
    await expect(ticket.locator('[data-ticket-product]')).toContainText('BTC');
    await expect(ticket.locator('[data-ob-price]').first()).toBeVisible();
    expect(formResponse.ok()).toBe(true);
    const { form } = await formResponse.json();
    const tick = Number(form.price.tick);
    expect(tick).toBeGreaterThan(0);
    await expect(ticket.locator('[data-ticket-face-value]')).toContainText('100 USD');
    const qty = ticket.locator('[data-ticket-qty]');
    const units = ticket.locator('[data-ticket-unit]');
    await ticket.locator('[data-ticket-price]').fill('50000');
    await ticket.locator('[data-ticket-leverage-select]').selectOption('5');
    await qty.fill('2');
    await expect(ticket.locator('[data-ticket-margin-value]')).toHaveText('0.0008 BTC');

    // 在同一张已填好的票据上切换宿主涨跌色，盘口与开仓按钮应同步变化。
    for (const [scheme, up, down] of marketPalettes) {
      await setMarketColors(page, up, down);
      await expect(ticket.locator('[data-ticket-submit-long]')).toHaveCSS('background-color', up);
      await expect(ticket.locator('[data-ticket-submit-short]')).toHaveCSS('background-color', down);
      await expect(ticket.locator('[data-ob-price][data-side="bid"]').first()).toHaveCSS('color', up);
      await expect(ticket.locator('[data-ob-price][data-side="ask"]').first()).toHaveCSS('color', down);
      await ticket.locator('[data-ticket-footer]').scrollIntoViewIfNeeded();
      await page.locator('[data-session-shell]').screenshot({ path: testInfo.outputPath(`perp-colors-${scheme}.png`) });
    }
    await units.selectOption('quote');
    await expect(qty).toHaveValue('200');
    await units.selectOption('coin');
    await expect(qty).toHaveValue('2');
    await ticket.locator('[data-ticket-type-select]').selectOption('market');
    await ticket.locator('[data-ticket-slippage-toggle]').check();
    await ticket.locator('[data-ticket-slippage]').fill('0.5');
    await expect(ticket.locator('[data-ticket-slippage-bounds]')).toContainText('买入');
    const entry = Number((await ticket.locator('[data-ob-bids] [data-ob-price]').first().innerText()).replaceAll(',', ''));
    await ticket.locator('[data-ticket-tpsl-toggle]').check();
    const tp = Math.ceil(entry * 1.1);
    const sl = Math.floor(entry * 0.9);
    await ticket.locator('[data-ticket-exit="takeProfit"]').fill(String(tp));
    await ticket.locator('[data-ticket-exit="stopLoss"]').fill(String(sl));
    await ticket.locator('[data-ticket-source="stopLossSource"]').click();
    await page.getByRole('dialog').locator('[data-ticket-source-choice="mark"]').click();
    await expect(ticket.locator('[data-ticket-submit-short]')).toBeDisabled();
    const submit = ticket.locator('[data-ticket-submit-long]');
    await expect(submit).toBeEnabled();
    const body = page.locator('[data-dock-body]');
    await body.evaluate(el => { el.scrollTop = 0; });
    await page.locator('[data-session-shell]').screenshot({ path: testInfo.outputPath('coinm-ticket.png') });
    await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.locator('[data-session-shell]').screenshot({ path: testInfo.outputPath('coinm-protection.png') });
    // 只读记录点击当帧的卖一，避免网络往返期间盘口变化。
    const reference = await submit.evaluateHandle(button => {
      const snapshot = { ask: 0 };
      button.addEventListener('click', () => {
        const rows = button.closest('[data-ticket]')!.querySelectorAll('[data-ob-asks] [data-ob-price]');
        snapshot.ask = Number(rows[rows.length - 1]!.textContent!.replaceAll(',', ''));
      }, { capture: true, once: true });
      return snapshot;
    });
    const action = page.waitForRequest(req => req.method() === 'POST' && req.url().includes('/actions'));
    await submit.click();
    const { ask } = await reference.jsonValue();
    await reference.dispose();
    expect(ask).toBeGreaterThan(0);
    const price = String(Number((Math.floor(Math.round(ask / tick) * 1005 / 1000) * tick).toPrecision(15)));
    expect((await action).postDataJSON().args).toMatchObject({
      qty: '2', side: 'buy', type: 'limit', price, timeInForce: 'IOC',
      protection: {
        slippage: { unit: 'percent', value: 0.5, reference: ask },
        takeProfit: { price: tp, source: 'last' }, stopLoss: { price: sl, source: 'mark' },
      },
    });
  });

  test('横屏下永续票据的双向下单区随表单滚动', async ({ page }, testInfo) => {
    test.setTimeout(160_000);
    if (!(await requireServices('linearData', 'linearBook'))) return;
    await openTrading(page);
    const strategy = await createStrategy(page, unique('e2e-perp-layout'), 'Perp paper', 'BTC/USDT:USDT');
    await createExecutorSession(page, 'Perp paper', 'human-approval', { executorId: 'paper:binance:linear-usdt', cash: '10000' }, strategy);
    await startExecutorSession(page);
    const ticket = await openDockTicket(page);
    await expect(ticket.locator('[data-ticket-footer]')).toHaveCSS('position', 'static');
    const limit = ticket.locator('[data-ticket-price]');
    await limit.fill('');
    await ticket.locator('[data-ob-bids] [data-ob-price]').first().tap();
    await expect(limit).toHaveValue(/^\d+(?:\.\d+)?$/);
    const type = ticket.locator('[data-ticket-type-select]');
    const shell = page.locator('[data-session-shell]');
    const body = page.locator('[data-dock-body]');
    async function captureTicket(name: string) {
      await body.evaluate(el => { el.scrollTop = 0; });
      await shell.screenshot({ animations: 'disabled', path: testInfo.outputPath(name) });
    }
    await captureTicket('perp-wide.png');
    await page.setViewportSize({ width: 390, height: 850 });
    await ticket.locator('.dsh-invest-binance-perp-type-info').tap();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('[data-ticket-type-choice]')).toHaveCount(7);
    await captureTicket('perp-order-types.png');
    await sheet.locator('[data-ticket-type-choice="market"]').tap();
    await expect(sheet).toBeHidden();
    await expect(limit).toHaveCount(0);
    await ticket.locator('[data-ticket-slippage-toggle]').check();
    await ticket.locator('[data-ticket-slippage]').fill('0.5');
    await expect(ticket.locator('[data-ticket-slippage-bounds]')).toContainText('买入 ≤');
    await expect(ticket.locator('[data-ticket-slippage-bounds]')).toContainText('卖出 ≥');
    await ticket.locator('[data-ticket-tpsl-toggle]').check();
    await ticket.locator('[data-ticket-source="stopLossSource"]').click();
    await captureTicket('perp-source.png');
    await sheet.locator('[data-ticket-source-choice="mark"]').tap();
    await expect(ticket.locator('[data-ticket-source="stopLossSource"]')).toContainText('标记');
    await expect(ticket.locator('[data-ticket-source="takeProfitSource"]')).toContainText('最新');
    const entry = Number((await ticket.locator('[data-ob-bids] [data-ob-price]').first().innerText()).replaceAll(',', ''));
    await ticket.locator('[data-ticket-exit="takeProfit"]').fill(String(Math.ceil(entry * 1.1)));
    await ticket.locator('[data-ticket-exit="stopLoss"]').fill(String(Math.floor(entry * 0.9)));
    await ticket.locator('[data-ticket-size-slider]').fill('14');
    await expect(ticket.locator('[data-ticket-submit-long]')).toBeEnabled();
    await expect(ticket.locator('[data-ticket-submit-short]')).toBeDisabled();
    await captureTicket('perp-protection.png');
    await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(ticket.locator('[data-ticket-submit-long]')).toBeInViewport();
    await shell.screenshot({ animations: 'disabled', path: testInfo.outputPath('perp-protection-review.png') });
    await ticket.locator('[data-ticket-size-slider]').fill('0');
    await ticket.locator('[data-ticket-tpsl-toggle]').uncheck();
    await type.selectOption('limit');
    const slider = ticket.locator('[data-ticket-size-slider]');
    await ticket.locator('[data-ticket-increase]').tap();
    await expect(ticket.locator('[data-ticket-qty]')).not.toHaveValue('');
    await ticket.locator('[data-ticket-decrease]').tap();
    await expect(ticket.locator('[data-ticket-qty]')).toHaveValue('');
    await slider.fill('14');
    const qty = ticket.locator('[data-ticket-qty]');
    await expect(qty).not.toHaveValue('');
    // 交易所按币的步长向下取整，实际占用比例可能略小于拖动值。
    expect(Number(await slider.inputValue())).toBeGreaterThan(0);
    expect(Number(await slider.inputValue())).toBeLessThanOrEqual(14);
    await captureTicket('perp-slider.png');
    await slider.fill('0');
    await expect(qty).toHaveValue('');
    const symbolSize = await ticket.locator('[data-ticket-header] .dsh-invest-ticket-symbol-name').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(symbolSize).toBeGreaterThanOrEqual(14);
    await expect(ticket.locator('[data-ticket-header] [data-ticket-product]')).toContainText('USDT');
    const leverage = ticket.locator('[data-ticket-leverage-select]');
    await leverage.selectOption('10');
    await expect(ticket.locator('.dsh-invest-binance-perp-chip-leverage span')).toHaveText('10x');
    await ticket.locator('[data-ticket-percent-stop="25"]').tap();
    await expect(ticket.locator('[data-ticket-order-qty]')).toHaveText(/[0-9]/);
    await captureTicket('perp-mobile.png');
    await expect(ticket.locator('[data-ticket-submit-short]')).toBeInViewport({ ratio: 0.99 });
    await ticket.locator('[data-ticket-post-only]').check();
    await expect(ticket.locator('[data-ticket-tif]')).toBeDisabled();
    for (const [name, price, trigger, trailing] of [
      ['stop-limit', 1, 1, 0], ['stop-market', 0, 1, 0],
      ['take-profit-limit', 1, 1, 0], ['take-profit-market', 0, 1, 0],
      ['trailing-stop', 0, 0, 1], ['market', 0, 0, 0], ['limit', 1, 0, 0],
    ] as const) {
      await type.selectOption(name);
      await expect(limit).toHaveCount(price);
      await expect(ticket.locator('[data-ticket-trigger]')).toHaveCount(trigger);
      await expect(ticket.locator('[data-ticket-trailing]')).toHaveCount(trailing);
      await expect(ticket.locator('[data-ticket-source="triggerSource"]')).toHaveCount(trigger || trailing);
      await expect(ticket.locator('[data-ticket-post-only]')).toHaveCount(name === 'limit' ? 1 : 0);
      if (name === 'stop-limit' || name === 'trailing-stop') {
        await captureTicket(`perp-${name}.png`);
      }
    }
    await expect(ticket.locator('[data-ticket-post-only]')).not.toBeChecked();
    await expect(ticket.locator('[data-ticket-tif]')).toBeEnabled();
    await body.evaluate(el => { el.scrollTop = 0; });
    await page.setViewportSize({ width: 760, height: 360 });
    const submit = ticket.locator('[data-ticket-submit-short]');
    await expect(submit).not.toBeInViewport();
    await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(submit).toBeInViewport({ ratio: 0.99 });
    // 等宿主侧栏收起，确认左侧操作区可点击。
    await expect.poll(() => page.locator('[data-dock-fold]').evaluate(button => {
      const { left, top, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    })).toBe(true);
    await page.locator('[data-session-shell]').screenshot({ animations: 'disabled', path: testInfo.outputPath('session-ticket-perp.png') });
  });
});
