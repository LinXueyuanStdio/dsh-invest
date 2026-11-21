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
import { openTrading, unique } from './helpers.ts';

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
  instrument: 'BTC/USDT',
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
  };
}

const DEPTH = {
  ok: true,
  data: {
    asks: [
      { price: 68425, volume: 0.12 },
      { price: 68424, volume: 0.34 },
      { price: 68423, volume: 0.08 },
      { price: 68422, volume: 0.51 },
      { price: 68421, volume: 0.19 },
    ],
    bids: [
      { price: 68420, volume: 0.26 },
      { price: 68419, volume: 0.15 },
      { price: 68418, volume: 0.42 },
      { price: 68417, volume: 0.09 },
      { price: 68416, volume: 0.33 },
    ],
  },
};

/** 快照 / 目录 / 盘口三条替身；只匹配需要的路径，其它请求照常走。 */
async function mockDock(page: Page): Promise<void> {
  let mocked: SessionViewLike | undefined;
  await page.route((url) => {
    const parts = url.pathname.split('/').filter((part) => part !== '');
    return parts.length === 3 && parts[0] === 'dsh-invest' && parts[1] === 'executor-sessions';
  }, async (route) => {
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

  const rows = [{ ticker: 'BTC/USDT', description: 'BTC / USDT' }, { ticker: 'ETH/USDT', description: 'ETH / USDT' }];
  await page.route('**/dsh-invest/catalog/search**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, rows }),
  }));
  await page.route('**/dsh-invest/data/binance/symbols**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ symbols: rows }),
  }));
  await page.route('**/dsh-invest/detail/binance/*/depth**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(DEPTH),
  }));
}

test.describe('US-EXEC-DOCK 下单与持仓面板', () => {
  test('下单表单带盘口，持仓卡片可以把平仓带进下单面板', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openTrading(page);
    const seeded = await page.evaluate(async (name) => {
      const keys = Object.keys(localStorage);
      const prefix = 'dsh-invest:session-workspace:';
      const key = keys.find((entry) => entry.startsWith(prefix));
      const agentSessionId = key === undefined ? '' : key.slice(prefix.length);
      const headers = { 'content-type': 'application/json', ...(agentSessionId === '' ? {} : { 'x-dsh-invest-session': agentSessionId }) };
      const state = await (await fetch('/dsh-invest/trading/state', { headers })).json() as { strategies: { revision: number } };
      const suffix = Math.random().toString(36).slice(2, 8);
      const strategyId = `e2e-dock-${suffix}`;
      const created = await fetch('/dsh-invest/trading/strategies', {
        method: 'POST', headers,
        body: JSON.stringify({ id: strategyId, slug: strategyId, name, createdAt: Date.now(), updatedAt: Date.now(), riskRuleId: 'full-access', baseRevision: state.strategies.revision }),
      });
      if (!created.ok) throw new Error(`strategy ${created.status}: ${await created.text()}`);
      const sessionResponse = await fetch('/dsh-invest/trading/sessions', {
        method: 'POST', headers,
        body: JSON.stringify({
          strategyId, name, slug: `e2e-dock-${suffix}`,
          execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 10000 }] },
          riskRuleId: 'full-access',
        }),
      });
      if (!sessionResponse.ok) throw new Error(`session ${sessionResponse.status}: ${await sessionResponse.text()}`);
      const executorSessionId = (await sessionResponse.json() as { executorSession: { id: string } }).executorSession.id;
      const started = await fetch(`/dsh-invest/trading/sessions/${encodeURIComponent(executorSessionId)}/start`, {
        method: 'POST', headers, body: '{}',
      });
      if (!started.ok) throw new Error(`start ${started.status}: ${await started.text()}`);
      localStorage.setItem(`dsh-invest:workspace-view:${agentSessionId}`, JSON.stringify({ kind: 'session', strategyId, executorSessionId }));
      return { strategyId, executorSessionId };
    }, unique('e2e-dock'));
    expect(seeded.executorSessionId).not.toBe('');

    await mockDock(page);
    await page.reload();
    await openTrading(page);

    const shell = page.locator('[data-executor-session-page]');
    await expect(shell).toBeVisible({ timeout: 25_000 });
    await expect(shell.locator('[data-session-status="running"]')).toBeVisible({ timeout: 20_000 });

    // 下单：展开 dock，确认价格在数量上方、快捷金额、只减仓与当前仓位。
    await shell.locator('[data-dock-tab="order"]').click();
    const ticket = shell.locator('[data-ticket]');
    await expect(ticket).toBeVisible({ timeout: 20_000 });
    // 快捷金额与订单价值都以限价为准；先把表单填成参考图里的样子。
    await ticket.locator('[data-ticket-price]').fill('68420.5');
    await ticket.locator('[data-ticket-qty]').fill('0.05');
    await expect(ticket.locator('[data-ticket-quick] button').first()).toHaveText('$25');
    // 标的选择按钮必须和表单同宽（width:100% + 内边距不能撑出表单）。
    const triggerBox = await ticket.locator('[data-ticket-instrument-picker]').boundingBox();
    const formBox = await ticket.locator('.dsh-invest-ticket-form').boundingBox();
    expect(triggerBox).not.toBeNull();
    expect(formBox).not.toBeNull();
    expect(Math.abs(triggerBox!.width - formBox!.width)).toBeLessThan(1);
    // 底部抽屉限高，主行动按钮必须始终在可视区内（sticky footer）。
    await expect(ticket.locator('[data-ticket-submit]')).toBeInViewport();
    await expect(ticket.locator('[data-ticket-position]')).toContainText(/0\.05 · (多头|Long)/i);
    await expect(ticket.locator('[data-ticket-submit]')).toHaveText(/买入 \/ 做多|Buy \/ Long/i);
    const priceTop = await ticket.locator('[data-ticket-price]').evaluate((element) => element.getBoundingClientRect().top);
    const qtyTop = await ticket.locator('[data-ticket-qty]').evaluate((element) => element.getBoundingClientRect().top);
    expect(priceTop).toBeLessThan(qtyTop);
    await expect(ticket.locator('[data-ob-row]').first()).toBeVisible({ timeout: 15_000 });
    const askRows = ticket.locator('[data-ob-asks] [data-ob-row]');
    await expect(askRows).toHaveCount(5);
    const boxes = await askRows.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
    for (let index = 1; index < boxes.length; index += 1) {
      // 柱子按行等高铺满，相邻两根之间不应有空白。
      expect(Math.abs(boxes[index - 1]!.bottom - boxes[index]!.top)).toBeLessThan(0.5);
    }
    const transition = await ticket.locator('[data-ob-asks] [data-ob-row] i').first()
      .evaluate((element) => getComputedStyle(element).transitionDuration);
    // 两次盘口更新之间由宽度过渡衔接，而不是瞬间跳变。
    expect(transition).toContain('0.36s');
    await page.screenshot({ path: testInfo.outputPath('us-dock-order.png'), fullPage: true });

    // 点标的行打开核心的 symbol search（按 executor 的 market 作用域），选中后回到票面。
    await ticket.locator('[data-ticket-instrument-picker]').click();
    const picker = page.locator('.dsh-invest-symbol-search-card');
    await expect(picker).toBeVisible({ timeout: 10_000 });
    const ethRow = picker.locator('.dsh-invest-symbol-search-row').filter({ hasText: 'ETH/USDT' });
    await expect(ethRow).toBeVisible({ timeout: 10_000 });
    await ethRow.click();
    await expect(ticket.locator('[data-ticket-instrument-picker]')).toContainText('ETH/USDT');
    await ticket.locator('[data-ticket-instrument-picker]').click();
    await expect(page.locator('.dsh-invest-symbol-search-card')).toBeVisible();
    await page.locator('.dsh-invest-symbol-search-row').filter({ hasText: 'BTC/USDT' }).click();
    await expect(ticket.locator('[data-ticket-instrument-picker]')).toContainText('BTC/USDT');

    // 持仓：账户条 + 五格数据 + 平仓/保护单。
    await shell.locator('[data-dock-tab="positions"]').click();
    const positions = shell.locator('[data-pos-group]');
    await expect(positions.first()).toContainText(/永续|Perp/i);
    await expect(positions.first()).toContainText(/权益|Equity/i);
    await expect(positions.first()).toContainText(/持仓市值|Position value|Notional|Market value/i);
    for (const label of [/均价|Avg price/i, /标记|Mark/i, /市值|Value/i, /盈亏|PnL/i, /占仓|Share/i]) {
      await expect(positions.first()).toContainText(label);
    }
    await expect(positions.first().locator('[data-pos-row]')).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath('us-dock-positions.png'), fullPage: true });

    // 平仓把同一个 dock 带到下单，并预填只减仓市价单。
    await positions.first().locator('[data-pos-action="close"]').click();
    await expect(shell.locator('[data-ticket]')).toBeVisible();
    const seededTicket = shell.locator('[data-ticket]');
    await expect(seededTicket.locator('[data-ticket-qty]')).toHaveValue('0.05');
    await expect(seededTicket.locator('[data-ticket-price]')).toHaveCount(0);
    await expect(seededTicket.locator('[data-ticket-submit]')).toHaveText(/卖出 \/ 做空|Sell \/ Short/i);
    await expect(seededTicket.locator('[data-ticket-submit]')).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('us-dock-close-seeded.png'), fullPage: true });
  });
});
