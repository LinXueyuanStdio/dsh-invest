/**
 * provider 故事:Binance(`binance`)。
 *
 * 搜到它的一只标的 → 点中 → 图上画出 K 线,每一步一张截图(在
 * `artifacts/e2e/results-<executorSessionId>/` 下)。判据与截图说明见 `../../../helpers.ts`。
 */
import { test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from '../../../helpers.ts';

const story: ProviderStory = {
  id: 'binance',
  name: 'Binance',
  query: 'ETHUSDT',
  ticker: 'ETHUSDT',
};

test.describe('provider / binance', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});
