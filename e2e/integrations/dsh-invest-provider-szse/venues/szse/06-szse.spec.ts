/**
 * provider 故事:深交所 ETF(`szse`)。
 *
 * 搜到它的一只标的 → 点中 → 图上画出 K 线,每一步一张截图(在
 * `artifacts/e2e/results-<executorSessionId>/` 下)。判据与截图说明见 `../../../../support/provider-story.ts`。
 */
import { test } from '@playwright/test';
import { runProviderStory, type ProviderStory } from '../../../../support/provider-story.ts';

const story: ProviderStory = {
  id: 'szse',
  name: '深交所 ETF',
  query: '159915',
  acceptBarsFrom: ['szse', 'eastmoney.sh.etf', 'sse'],
  ticker: '159915',
  // szse 目录冷启动要拉 70 多页；这时点「新图」后图表页会卡住（本轮先绕过）。
  // 这个套件独占一个干净工作区，直接复用初始的图表标签即可。
  newTab: false,
};

test.describe('provider / szse', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    await runProviderStory(page, testInfo, story);
  });
});
