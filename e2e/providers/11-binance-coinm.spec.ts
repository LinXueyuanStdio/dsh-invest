/**
 * provider 故事:Binance COIN-M(`binance` 的 `inverse-btc` 市场)。
 *
 * 与 `01-binance` 的差别只在标的:它走 dapi、ticker 带下划线(`BTCUSD_PERP`)。
 * 这条故事钉的正是「下划线没被吞」:目录里那一行、推送频道名与 K 线请求都靠它。
 */
import { test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from './helpers.ts';

const story: ProviderStory = {
  id: 'binance',
  name: 'Binance COIN-M',
  query: 'BTCUSD_PERP',
  ticker: 'BTCUSD_PERP',
};

test.describe('provider / binance-coinm', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});
