/**
 * provider 故事:东方财富 ETF(`eastmoney`)。
 *
 * 搜到它的一只标的 → 点中 → 图上画出 K 线,每一步一张截图(在
 * `artifacts/e2e/results-<executorSessionId>/` 下)。判据与截图说明见 `./helpers.ts`。
 */
import { test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from './helpers.ts';

const story: ProviderStory = {
  id: 'eastmoney.sh.etf',
  name: '东方财富 ETF',
  query: '510050',
  acceptBarsFrom: ['eastmoney.sh.etf', 'sse', 'szse'],
  ticker: '510050',
};

test.describe('provider / eastmoney', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});
