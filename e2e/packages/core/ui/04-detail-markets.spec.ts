import { expect, test } from '@playwright/test';
import { instrumentRefKey } from '../../../../packages/dsh-invest/src/shared/invest/identity.ts';
import { openHome } from '../../../support/home.ts';

test('从首页搜索进详情，展开名称才加载同组市场，选择后更新详情', async ({ page }, testInfo) => {
  const rows = ['spot', 'linear-usdt'].map((market) => ({
    venue: 'binance', market, ticker: 'BTCUSDT', base: 'BTC', quote: 'USDT',
    name: market === 'spot' ? 'Bitcoin' : 'Bitcoin / TetherUS Perpetual Contract',
    assetClass: 'crypto', groupKey: 'crypto:BTC',
  }));
  const requests: URLSearchParams[] = [];
  let failNext = false;
  await page.route('**/dsh-invest/catalog/search?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('memberVenue')) requests.push(params);
    if (params.has('memberVenue') && failNext) {
      failNext = false;
      await route.fulfill({ status: 503, json: { code: 'unavailable' } });
      return;
    }
    const markets = params.get('memberMarket') === 'linear-usdt'
      ? rows.concat(['USD', 'USDC', 'EUR', 'GBP', 'JPY', 'AUD', 'BRL', 'TRY'].map((quote) => ({
        ...rows[0]!, ticker: 'BTC' + quote, quote,
      }))) : rows;
    const offset = Number(params.get('offset'));
    const limit = Number(params.get('limit')) || markets.length;
    await route.fulfill({ json: { ok: true, q: params.get('q'), rows: markets.slice(offset, offset + limit), total: markets.length } });
  });
  await page.route('**/dsh-invest/watchlist/quotes', async (route) => {
    await route.fulfill({ json: { quotes: rows.map((row, i) => ({
      key: instrumentRefKey(row), price: 60000 + i, pct: 1 - i * 2, spark: [59997, 60001, 60000],
    })) } });
  });
  const home = await openHome(page);
  await home.getByRole('button', { name: /^搜索$|^Search$/ }).click();
  const search = page.locator('.dsh-invest-watchlist-adddialog');
  await search.getByTestId('batch-input').fill('BTCUSDT');
  await search.locator('.dsh-invest-watchlist-add-venue.is-pick').first().click();
  const header = page.locator('[data-variant="page"] > [data-testid="instrument-detail-header"]').last();
  const name = header.getByRole('button', { name: /Bitcoin/ });
  await expect(name).toBeVisible();
  expect(requests).toHaveLength(0);
  const arrows = header.locator('.dsh-invest-instrument-arrow');
  const [prev, button, next] = await Promise.all([arrows.first().boundingBox(), name.boundingBox(), arrows.last().boundingBox()]);
  expect(button!.height).toBeGreaterThanOrEqual(40);
  expect(Math.abs(prev!.x + prev!.width - button!.x)).toBeLessThan(1);
  expect(Math.abs(button!.x + button!.width - next!.x)).toBeLessThan(1);
  await header.locator('.dsh-invest-instrument-venue').click();
  const menu = page.locator('.dsh-invest-instrument-markets');
  const expectCentered = async () => {
    await expect.poll(async () => {
      const [button, list] = await Promise.all([name.boundingBox(), menu.boundingBox()]);
      if (!button || !list) return Infinity;
      const left = button.x + (button.width - list.width) / 2;
      const rightLimit = page.viewportSize()!.width - list.width - 12;
      return Math.abs(list.x - Math.max(12, Math.min(left, rightLimit)));
    }).toBeLessThan(1);
  };
  await expect(menu.getByRole('menuitem')).toHaveCount(2);
  await expectCentered();
  await expect(menu).toContainText('60001.00');
  await expect(menu.locator('[aria-current="page"]')).toContainText('60000.00');
  expect(requests[0]?.get('memberMarket')).toBe('spot');
  await page.screenshot({ path: testInfo.outputPath('markets.png') });
  const switched = page.waitForRequest((req) => {
    const url = new URL(req.url());
    return url.pathname === '/dsh-invest/router/history' && url.searchParams.get('market') === 'linear-usdt'
      && url.searchParams.get('ticker') === 'BTCUSDT';
  });
  await Promise.all([switched, menu.getByRole('menuitem').last().click()]);
  await expect(menu).toBeHidden();
  await expect(header.locator('.dsh-invest-instrument-contract')).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  failNext = true;
  await name.click({ position: { x: 2, y: 2 } });
  await menu.getByRole('menuitem', { name: /重试|Retry/ }).click();
  await expect(menu.locator('.dsh-invest-instrument-market-row')).toHaveCount(8);
  await expectCentered();
  expect(requests.at(-1)?.get('memberMarket')).toBe('linear-usdt');
  await page.screenshot({ path: testInfo.outputPath('markets-narrow.png') });
  await menu.getByRole('menuitem').last().scrollIntoViewIfNeeded();
  await expect(menu).toContainText('BTCTRY');
  expect(requests.at(-1)?.get('offset')).toBe('8');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(name).toBeFocused();
});

test('详情右上角搜索可取消，也能在当前页切换标的', async ({ page }, testInfo) => {
  const members: URLSearchParams[] = [];
  await page.route('**/dsh-invest/catalog/search?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const q = params.get('q') ?? '';
    const member = params.get('memberTicker');
    if (member) members.push(params);
    const base = (member ?? q).startsWith('ETH') ? 'ETH' : 'BTC';
    const row = {
      venue: 'binance', market: 'spot', ticker: base + 'USDT', base, quote: 'USDT',
      name: base === 'ETH' ? 'Ethereum' : 'Bitcoin', assetClass: 'crypto', groupKey: 'crypto:' + base,
    };
    const rows = member ? [{ ...row, market: 'linear-usdt' }, row] : [row];
    await route.fulfill({ json: { ok: true, q, rows, total: rows.length } });
  });
  await page.route('**/dsh-invest/watchlist/quotes', route => {
    const { targets } = route.request().postDataJSON();
    return route.fulfill({ json: { quotes: targets.map((row: { venue: string; market: string; ticker: string }) => ({
      key: instrumentRefKey(row), price: (row.ticker === 'BTCUSDT' ? 60000 : 3000) + (row.market === 'spot' ? 0 : 1),
      pct: 1, spark: [1, 3, 2],
    })) } });
  });
  const home = await openHome(page);
  await home.getByRole('button', { name: /^搜索$|^Search$/ }).click();
  const search = page.getByTestId('batch-dialog');
  const choose = async (ticker: string) => {
    await search.getByTestId('batch-input').fill(ticker);
    await search.locator('.dsh-invest-watchlist-add-venue.is-pick').filter({ hasText: ticker }).click();
    await expect(search).toBeHidden();
  };
  await choose('BTCUSDT');
  const header = page.locator('[data-variant="page"] > [data-testid="instrument-detail-header"]').last();
  const trigger = header.getByTestId('instrument-detail-search');
  await expect(trigger).toBeVisible();
  expect(members).toHaveLength(0);
  const expectCurrent = async (base: string, price: number) => {
    await expect(search.getByTestId('batch-input')).toHaveValue('');
    await expect(search.locator('.dsh-invest-watchlist-add-row.is-focused')).toContainText(base);
    const rows = search.locator('.dsh-invest-watchlist-add-venue.is-pick');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toHaveAttribute('aria-current', 'true');
    await expect(rows.first()).toContainText(/Spot|现货/i);
    await expect(rows.last()).toContainText(/perpetual|永续|linear-usdt/i);
    await expect(rows.first()).toContainText(String(price));
    await expect(rows.last()).toContainText(String(price + 1));
    expect(members.at(-1)?.get('memberTicker')).toBe(base + 'USDT');
    expect(members.at(-1)?.get('memberMarket')).toBe('spot');
  };
  await header.screenshot({ path: testInfo.outputPath('detail-header.png') });
  await trigger.click();
  await expect(search).toBeVisible();
  await expect(search.getByTestId('batch-input')).toBeFocused();
  await expectCurrent('BTC', 60000);
  await page.screenshot({ path: testInfo.outputPath('detail-picker.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(search).toBeHidden();
  await expect(trigger).toBeFocused({ timeout: 3000 });
  await expect(header).toContainText('Bitcoin');
  await trigger.click();
  await choose('ETHUSDT');
  await expect(header).toContainText('Ethereum');
  await page.setViewportSize({ width: 390, height: 844 });
  await trigger.click();
  await expectCurrent('ETH', 3000);
  await search.getByTestId('batch-input').click({ timeout: 5000 });
  await page.screenshot({ path: testInfo.outputPath('detail-picker-narrow.png'), animations: 'disabled' });
  await choose('BTCUSDT');
  await expect(header).toContainText('Bitcoin');
  await header.getByTestId('instrument-detail-back').click();
  await expect(home).toBeVisible();
  await expect(header).toBeHidden();
});
