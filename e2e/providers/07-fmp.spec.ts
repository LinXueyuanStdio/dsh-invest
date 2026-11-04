/**
 * provider 故事:FMP 美股(`fmp`)。
 *
 * 搜到它的一只标的 → 点中 → 图上画出 K 线,每一步一张截图(在
 * `artifacts/e2e/results-<runId>/` 下)。判据与截图说明见 `./helpers.ts`。
 */
import { test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from './helpers.ts';

const story: ProviderStory = {
  id: 'fmp',
  name: 'FMP 美股',
  query: 'AAPL',
  ticker: 'AAPL',
    skip: () => (process.env.FMP_API_KEY ?? '') === ''
      ? '没有 FMP_API_KEY:这条走真实公网,没有 Key 就没法证明它取得到数'
      : undefined,
};

test.describe('provider / fmp', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});
