/**
 * 用户故事：首页搜索的结果行带价格与迷你走势。
 *
 * 轨迹：首页「发现」→ 头部搜索 → 输 `600000` → 等目录里出现 A 股 → 结果行显示
 * 价格与分时线（右栏的交易所行同一条）。走的是自选走势列同一条数据链：
 * `/watchlist/quotes` → 宿主的 `bar-quotes`（1 分钟线，读不到退小时线；沪深只留
 * 最后一个交易日），渲染用同一套画法（首尾价定涨跌、关面积层）。
 *
 * 断言只看形状：价格列不再是占位符、至少一行 spark 拿到了 SVG data URI。不绑定
 * 某一刻的价格。需要公网（新浪 A 股目录与分时）。
 */
import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openDiscover } from '../../../support/home.ts';
import { shot } from '../../../support/shot.ts';
import { upstreamEvidence } from '../../../support/upstream.ts';

test('首页搜索行的价格与迷你走势', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const root = await openDiscover(page);

  /*
   * 等目录索引里出现**新浪**的 sh600000。目录预热是各源并行落库的，先冒出来的
   * 可能是 Yahoo A 股；而 Yahoo 的 `interval + period1/period2` chart 请求会回
   * HTTP 429（本机与 CI 的 mac 上都能复现），那行的价格就只剩占位符 —— 那是上游
   * 限速，不是搜索行的缺陷。新浪是这个标的有分时的那条源。
   */
  const venue = await page.evaluate(async () => {
    try {
      /* `/catalog/warm` 只回报后台刷新进度，不排队；要让这个源立刻可搜得用 refresh。 */
      await fetch('/dsh-invest/catalog/refresh?venue=sina.cn', { method: 'POST' });
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const response = await fetch('/dsh-invest/catalog/search?q=600000&limit=20');
        if (response.ok) {
          const body = await response.json();
          const rows = Array.isArray(body?.rows) ? body.rows : [];
          const sina = rows.find((row: { venue?: unknown; ticker?: unknown }) =>
            row.venue === 'sina.cn' && row.ticker === 'sh600000');
          if (sina !== undefined) return 'sina.cn';
        }
        await new Promise((resolve) => { setTimeout(resolve, 1_000); });
      }
      return '';
    } catch {
      return '';
    }
  });
  testInfo.annotations.push({ type: 'catalog-venue', description: venue });
  expect(venue).not.toBe('');

  await root.getByRole('button', { name: /^搜索$|^Search$/ }).click();
  const dialog = page.locator('.dsh-invest-watchlist-adddialog');
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  const quoteFailures: Promise<string | undefined>[] = [];
  page.on('response', (response) => {
    const request = response.request();
    if (request.method() !== 'POST' || !request.url().endsWith('/dsh-invest/watchlist/quotes') || response.ok()) return;
    quoteFailures.push((async () => {
      const body = await response.text().catch(() => '');
      let payload: { code?: unknown; message?: unknown } = {};
      try { payload = JSON.parse(body) as typeof payload; } catch { /* 没有正文就只能按状态判断 */ }
      const message = typeof payload.message === 'string' ? payload.message : '';
      const proof = upstreamEvidence(message);
      if (response.status() !== 502 || payload.code !== 'quote-failed' || proof === undefined) return undefined;
      return `HTTP 502 quote-failed（${proof}）`;
    })());
  });
  await dialog.getByTestId('batch-input').fill('600000');

  const rows = dialog.locator('.dsh-invest-watchlist-add-row');
  await expect(rows.first()).toBeVisible({ timeout: 60_000 });

  // 价格：不再是占位符。
  let quoteRestriction: string | undefined;
  await expect.poll(async () => {
    const texts = await dialog.locator('.dsh-invest-watchlist-add-price strong').allTextContents();
    if (texts.some((text) => /\d/.test(text))) return 1;
    // 报价整批失败时行里只剩占位符；宿主已把它折成 502 quote-failed，证实是上游才收口。
    const failures = (await Promise.all(quoteFailures)).filter((text): text is string => text !== undefined);
    if (failures.length > 0) {
      quoteRestriction = failures[0];
      return 1;
    }
    return 0;
  }, { timeout: 60_000 }).toBeGreaterThan(0);
  if (quoteRestriction !== undefined) {
    testInfo.annotations.push({ type: 'upstream-restriction', description: `搜索行报价 ${quoteRestriction}` });
    await shot(page, testInfo, 'symbol-search-prices-restricted');
    return;
  }

  // 走势：至少一行拿到了 SVG data URI 背景（没有分时的行是 none）。
  const sparkNodes = dialog.locator('.dsh-invest-watchlist-add-spark');
  await expect(sparkNodes.first()).toBeVisible({ timeout: 30_000 });
  const rendered = await expect.poll(async () => sparkNodes.evaluateAll((nodes) =>
    nodes.filter((node) => (getComputedStyle(node).backgroundImage ?? '').includes('data:image/svg+xml')).length,
  ), { timeout: 60_000 }).toBeGreaterThan(0).then(() => true, () => false);
  if (!rendered) {
    /*
     * A 股刚开盘时 5 分钟分时只有 1 根还没走完的 bar，quoteSparkUri 按设计在点数
     * <2 时返回空：这不是没画，而是没有可画的线。点数够却仍没有 SVG 才是缺陷。
     */
    const points = await sparkNodes.evaluateAll((nodes) =>
      nodes.map((node) => Number(node.getAttribute('data-spark-points') ?? '0')));
    const max = points.length === 0 ? 0 : Math.max(...points);
    if (max >= 2) throw new Error(`已有 ${max} 个走势点，但没有画出 SVG 迷你走势`);
    testInfo.annotations.push({ type: 'upstream-restriction', description: `A 股刚开盘，搜索行的分时最多只有 ${max} 个走势点` });
  }

  const rowShot = await dialog.screenshot();
  await writeFile(testInfo.outputPath('symbol-search-row.png'), rowShot);
  await testInfo.attach('symbol-search-row', { body: rowShot, contentType: 'image/png' });
  await shot(page, testInfo, 'symbol-search-page');
});
