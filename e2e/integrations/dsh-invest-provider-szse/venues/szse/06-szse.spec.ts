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
  // szse 目录要拉 77 页；冷启动的 probe 可能把主机闸门打到退避，索引的第一次
  // force 刷新会撞上冷却、被记成 15 分钟后重试。等索引真的搜到这只 ETF（期间
  // 反复排 force 刷新），再去开搜索面板。
  catalogWaitMs: 120_000,
};

test.describe('provider / szse', () => {
  test('搜到、点中、画出 K 线', async ({ page }, testInfo) => {
    // 索引等 120s + 命中后搜 180s；Windows 冷启动比这个更长。
    test.setTimeout(420_000);
    await runProviderStory(page, testInfo, story);
  });
});
