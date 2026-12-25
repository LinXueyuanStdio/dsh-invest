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
  // 独立工作区复用初始标签。先验证深交所自己的索引，再验证选择器与图表。
  newTab: false,
  // 整表导出不可用时仍需为分页回退留足时间。
  catalogWaitMs: 120_000,
};

test.describe('provider / szse', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    // 索引等 120s + 命中后搜 180s；Windows 冷启动比这个更长。
    test.setTimeout(420_000);
    await runProviderStory(page, testInfo, story);
  });
});
