/**
 * provider 故事:Binance COIN-M(`binance` 的 `inverse-btc` 市场)。
 *
 * 搜索和图表使用规范合约名 BTC/USD:BTC，只有上游 dapi 请求使用 BTCUSD_PERP。
 * 这条故事钉的是 COIN-M 的三处「看起来一样、其实不同」:目录里的合约名、
 * 推送频道名里的下划线、以及币本位的量(推送帧取 `q`=币量,不是 `v`=张数)。
 */
import { test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from '../../../../support/provider-story.ts';

const story: ProviderStory = {
  id: 'binance',
  services: ['inverseData'],
  market: 'inverse-btc',
  name: 'Binance COIN-M',
  query: 'BTC/USD:BTC',
  ticker: 'BTC/USD:BTC',
};

test.describe('provider / binance-coinm', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});
