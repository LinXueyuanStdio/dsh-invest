/**
 * provider 故事:CCXT(coinbase)(`coinbase`)。
 *
 * 搜到它的一只标的 → 点中 → 图上画出 K 线,每一步一张截图(在
 * `artifacts/e2e/results-<runId>/` 下)。判据与截图说明见 `./helpers.ts`。
 */
import { test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from './helpers.ts';

const story: ProviderStory = {
  id: 'coinbase',
  name: 'CCXT(coinbase)',
  query: 'BTC/USDT',
  ticker: 'BTC/USDT',
};

test.describe('provider / coinbase', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});
