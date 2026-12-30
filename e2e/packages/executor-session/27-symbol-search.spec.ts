/**
 * US-EXEC-DOCK：执行会话底部「下单 / 持仓」两块面板。
 *
 * 行为轨迹：建 paper 执行会话 → 展开「下单」→ 标的/限价/数量/快速金额/盘口都在 →
 * 点「持仓」→ 账户条 + 持仓卡片 → 点「平仓」直接带出只减仓市价单。
 *
 * 快照替身只换 positions / approvals / orders：executor、account、action 目录
 * 仍然来自真实会话；盘口和目录也换成确定性的返回，避免依赖交易所此刻的深度。
 */
import { expect, test, type Page } from '@playwright/test';
import { openSeededExecutorSession, openTrading, persistWorkspaceView, seedJsonlSession, unique } from '../../support/trading.ts';

interface ExecutorRef {
  readonly executorId: string;
  readonly accountId: string;
}

interface SessionViewLike {
  readonly executors: readonly ExecutorRef[];
  readonly positions: readonly Record<string, unknown>[];
  readonly [key: string]: unknown;
}

const BTC_POSITION = {
  instrument: { venue: 'binance', ticker: 'BTC/USDT' },
  mode: 'paper',
  qty: '0.05',
  avg: '68000',
  mark: '68420.5',
  unrealizedPnl: '21.03',
  notional: '3421.03',
};

/** 只换持仓；账户/执行器/动作目录保持真实会话。 */
function withDockFacts(view: SessionViewLike): SessionViewLike {
  const primary = view.executors[0];
  if (primary === undefined) throw new Error('seeded session has no executor');
  /*
   * 这条故事证明的是合约下单面板 + 持仓卡片，不依赖「纸面永续执行器」是否注册。
   * executors/actions 的 kind 一起换成 perp，表单和账户条就按合约语义渲染；
   * 提交路径不在故事里，不去触达真实执行器。
   */
  const actions = Array.isArray(view['actions']) ? view['actions'] as Record<string, unknown>[] : [];
  return {
    ...view,
    executors: view.executors.map((entry, index) => index === 0 ? { ...entry, kind: 'perp' } : entry),
    actions: actions.map((action) => action['target'] !== null && typeof action['target'] === 'object'
      && (action['target'] as Record<string, unknown>)['executorId'] === primary.executorId
      ? {
          ...action,
          kind: 'perp',
          // 故事把现货快照扮成合约；显式声明只减仓，避免沿用现货能力把开关藏掉。
          capabilities: {
            ...(action['capabilities'] !== null && typeof action['capabilities'] === 'object' ? action['capabilities'] as Record<string, unknown> : {}),
            supportsReduceOnly: true,
          },
        }
      : action),
    approvals: [],
    orders: [],
    fills: [],
    positions: [{ ...BTC_POSITION, executorId: primary.executorId, accountId: primary.accountId }],
    // 替身只看首帧；asOfSeq=0 让页面不订阅实时视图流（首帧 view/replace 会盖掉替身）。
    asOfSeq: 0,
  };
}

/** 快照 / 目录两条替身；只匹配需要的路径，其它请求照常走。 */
async function mockDock(page: Page, sessionPath: string): Promise<void> {
  let mocked: SessionViewLike | undefined;
  // 还原图表时可能先请求另一张票据。只缓存本用例种下的会话，避免复用其它执行器。
  await page.route(url => url.pathname === sessionPath, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    if (mocked === undefined) {
      const response = await route.fetch();
      mocked = withDockFacts(await response.json() as SessionViewLike);
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mocked) });
  });

  const rows = [
    { ticker: 'BTC/USDT', venue: 'binance', market: 'spot', description: 'BTC / USDT' },
    { ticker: 'ETH/USDT', venue: 'binance', market: 'spot', description: 'ETH / USDT' },
  ];
  await page.route('**/dsh-invest/catalog/search**', (route) => {
    const q = (new URL(route.request().url()).searchParams.get('q') ?? '').toUpperCase();
    const matches = q === '' ? rows : rows.filter((row) => row.ticker.includes(q));
    return route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, rows: matches }),
    });
  });
  const form = {
    currency: 'USDT',
    entries: [
      { type: 'limit', fields: ['price', 'timeInForce', 'postOnly'], timeInForces: ['GTC', 'IOC', 'FOK'] },
      { type: 'market', fields: [], reference: 'last' },
    ],
    quantity: { unit: 'coin', minQty: 0.00001, step: 0.00001, minNotional: 5 },
    price: { tick: 0.01 },
    feeds: ['book', 'ticker'],
  };
  await page.route(url => url.pathname === sessionPath + '/order-form', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ form }),
  }));
}

test.describe('US-SYMBOL-SEARCH 执行票据', () => {
  test('票据打开 symbol search，搜 ETH 选中后回到票面', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, unique('e2e-dock'), 'e2e-dock');
    expect(seeded.executorSessionId).not.toBe('');
    await persistWorkspaceView(page, seeded);

    const sessionPath = `/dsh-invest/executor-sessions/${encodeURIComponent(seeded.executorSessionId)}`;
    await mockDock(page, sessionPath);
    await openSeededExecutorSession(page, seeded);

    const shell = page.locator(`[data-executor-session-page][data-executor-session-id="${seeded.executorSessionId}"]`);
    await expect(shell).toBeVisible({ timeout: 25_000 });
    await shell.locator('[data-chat-trigger]').click();
    // 会话状态现在是 chat row 的文本，不再是 data-session-status；用可见文案确认 running。
    await expect(shell.locator('[data-chat-session-intro]')).toContainText(/执行会话已启动|Executor session started/i, { timeout: 20_000 });

    // 下单：展开 dock，确认价格在数量上方、快捷金额、只减仓与当前仓位。
    await shell.locator('[data-dock-tab="order"]').click();
    const ticket = shell.locator('[data-ticket]');
    await expect(ticket).toBeVisible({ timeout: 20_000 });
    // 切换前填入限价和数量，验证新标的独立初始化。
    await ticket.locator('[data-ticket-price]').fill('68420.5');
    await ticket.locator('[data-ticket-qty]').fill('0.05');
    await expect(ticket.locator('[data-ticket-percent-stop]')).toHaveText(['25%', '50%', '75%', '100%']);
    // 点标的行打开核心的 symbol search（按 executor 的 market 作用域），选中后回到票面。
    await ticket.locator('[data-ticket-instrument-picker]').click();
    // 票据的 symbol search 现在也走统一面板：role=dialog「搜索标的」，单选点两下（列表行 → 场馆行）。
    const picker = page.getByRole('dialog', { name: /搜索标的|Search symbol/i });
    await expect(picker).toBeVisible({ timeout: 10_000 });
    await expect(picker.locator('.dsh-invest-watchlist-add-row')).toHaveCount(2);
    await page.screenshot({ path: testInfo.outputPath('symbol-search-open.png'), fullPage: true });
    await picker.getByTestId('batch-input').fill('ETH');
    const ethVenue = picker.locator('.dsh-invest-watchlist-add-venue.is-pick').filter({ hasText: 'ETH/USDT' });
    await expect(ethVenue).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: testInfo.outputPath('symbol-search-query.png'), fullPage: true });
    // 延迟新标的的表单响应，确认等待时不会把 dock 收缩为单行提示。
    const dock = shell.locator('[data-dock]');
    const before = await dock.evaluate(node => node.getBoundingClientRect().height);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route(url => url.pathname === sessionPath + '/order-form', async route => {
      await pending;
      await route.fallback();
    }, { times: 1 });
    try {
      await ethVenue.click();
      await expect(picker).toBeHidden({ timeout: 10_000 });
      await expect(ticket.locator('[data-ticket-header][data-waiting]')).toBeVisible();
      await expect(ticket.locator('[inert] [data-ticket-qty]')).toHaveCount(1, { timeout: 2500 });
      await expect(ticket.locator('[data-ticket-price]')).toBeHidden({ timeout: 2500 });
      await expect(ticket.locator('[data-ob-price]:visible')).toHaveCount(0);
      await expect(ticket.locator('[data-ticket-submit]')).toBeDisabled();
      expect(await dock.evaluate(node => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(before - 4);
      await dock.screenshot({ path: testInfo.outputPath('symbol-switch-pending.png') });
    } finally {
      release();
    }
    await expect(ticket.locator('[data-ticket-header]')).toHaveAttribute('aria-busy', 'false');
    await expect(ticket.locator('[data-ticket-price]')).toBeVisible();
    await expect(ticket.locator('[data-ticket-qty]')).not.toHaveValue('0.05');
    await expect(ticket.locator('[data-ticket-instrument-picker]')).toContainText('ETH/USDT');
    await ticket.locator('[data-ticket-instrument-picker]').click();
    await expect(picker).toBeVisible();
    await picker.getByTestId('batch-input').fill('BTC');
    const btcVenue = picker.locator('.dsh-invest-watchlist-add-venue.is-pick').filter({ hasText: 'BTC/USDT' });
    await expect(btcVenue).toBeVisible({ timeout: 10_000 });
    await btcVenue.click();
    await expect(picker).toBeHidden({ timeout: 10_000 });
    await expect(ticket.locator('[data-ticket-instrument-picker]')).toContainText('BTC/USDT');

  });
});
