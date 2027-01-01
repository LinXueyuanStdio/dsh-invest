/**
 * 构建核心、首页、行情和东财后，在仓库根目录运行 node scripts/e2e/run.mjs。
 * DSH_E2E_MARKET_OFFLINE=1 保留全部冷启动订阅，检查后台榜单是否挤掉四张摘要卡。
 * DSH_E2E_MARKET_OFFLINE=429 单独验证东财拒绝、用户重试和恢复后的缓存。
 * 每次运行使用独立临时 profile，不加载 .env 或共享行情缓存。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { readSceneSnapshot, routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

const limited = process.env.DSH_E2E_MARKET_OFFLINE === '429';
test.skip(!limited && process.env.DSH_E2E_MARKET_OFFLINE !== '1', '仅隔离的离线行情宿主提供这组东财响应');

async function breadthRequests(): Promise<{ at: number; status: number }[]> {
  const text = await readFile(join(process.env.DSH_E2E_HOME!, 'offline-market.jsonl'), 'utf8');
  return text.trim().split('\n').map(row => JSON.parse(row)).filter(row => row.dataset === 'breadth');
}

test(limited ? '东财涨跌家数 429 后手动重试恢复，切换分类和重开页面沿用缓存'
  : '东财冷启动从全球切入 A 股，四张概览卡在首轮读取成功', async ({ page, context }, info) => {
  test.setTimeout(160_000);
  const external = (url: URL) => !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  await context.route(external, route => route.abort());
  await context.routeWebSocket(external, socket => socket.close());
  if (limited) {
    // 仅 429 用例隔离背景订阅，避免与上游退避争夺同一令牌桶。冷启动保留全部订阅。
    const targets = new Set(['market:breadth', 'market:a-share-distribution', 'market:a-share-indices', 'market:a-share-size']);
    const held = new Promise<never>(() => {});
    await routeDataset(page, id => targets.has(id) ? undefined : held);
  }
  await openMarket(page);
  const panel = await openMarketTab(page, 'a-share');
  const card = panel.locator('[data-section="breadth"]');
  const alert = card.getByRole('alert');
  if (limited) {
    await expect(alert).toHaveAttribute('data-error-code', 'rate-limited', { timeout: 20_000 });
    await expect(alert).toContainText(/限流|限速|rate-limited/i);
    expect((await breadthRequests()).map(row => row.status)).toEqual([429]);
    expect(await readSceneSnapshot(page, 'market:breadth')).toBeUndefined();
    await card.screenshot({ path: info.outputPath('breadth-limited.png') });
    await alert.getByRole('button', { name: /重试|Retry/ }).click();
  }

  const figures = card.locator('.dsh-invest-market-breadth');
  await expect(figures).toHaveAttribute('aria-label', /2,?671.*2,?140.*85/, { timeout: limited ? 70_000 : 12_000 });
  await expect(figures).toContainText('1.25');
  await expect(alert).toHaveCount(0);
  const calls = await breadthRequests();
  expect(calls.map(row => row.status)).toEqual(limited ? [429, 200] : [200]);
  if (limited) expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(10_000);
  await card.screenshot({ path: info.outputPath(limited ? 'breadth-recovered.png' : 'breadth-cold.png') });
  const saved = () => readSceneSnapshot(page, 'market:breadth');
  await expect.poll(saved).toMatchObject({
    source: 'eastmoney:breadth',
    data: { rising: 2671, falling: 2140, flat: 85 },
  });

  const bars = panel.locator('.dsh-invest-market-distribution-column');
  const checkQuotes = async () => {
    await expect(bars).toHaveCount(13);
    await expect(bars.last()).toHaveText('2');
    await expect(panel.locator('.dsh-invest-market-index-price')).toHaveText([/3,?200/, /3,?201/, /3,?202/, /3,?203/]);
    await expect(panel.locator('.dsh-invest-market-size-price')).toHaveText([/4,?100/, /4,?101/, /4,?102/, /4,?103/]);
  };
  await checkQuotes();
  await expect.poll(() => readSceneSnapshot(page, 'market:a-share-distribution')).toMatchObject({
    source: 'eastmoney:distribution', data: { total: 14, rising: 7, falling: 6, flat: 1 },
  });
  await panel.locator('.dsh-invest-market-distribution').screenshot({ path: info.outputPath('distribution.png') });
  await expect.poll(() => readSceneSnapshot(page, 'market:a-share-indices')).toMatchObject({
    source: 'eastmoney:index-quotes', data: { quotes: expect.arrayContaining([expect.objectContaining({ price: 3200 })]) },
  });
  await expect.poll(() => readSceneSnapshot(page, 'market:a-share-size')).toMatchObject({
    source: 'eastmoney:size-style', data: { quotes: expect.arrayContaining([expect.objectContaining({ price: 4100 })]) },
  });

  await openMarketTab(page, 'global');
  await openMarketTab(page, 'a-share');
  await expect(figures).toBeVisible();
  const snapshot = await saved();
  await page.goto('about:blank');
  await openMarket(page);
  await openMarketTab(page, 'a-share');
  await expect(figures).toHaveAttribute('aria-label', /2,?671.*2,?140.*85/);
  await checkQuotes();
  expect(await saved()).toEqual(snapshot);
  expect(await breadthRequests()).toEqual(calls);
  await card.screenshot({ path: info.outputPath('breadth-reopened.png') });
});
