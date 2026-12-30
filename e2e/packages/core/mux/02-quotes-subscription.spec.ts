/**
 * 用户故事 MUX-2：自选页不再轮询 `/watchlist/quotes`。
 *
 * 判据是**两条同时成立**：
 *  1. 报价真的显示出来了（否则「0 次请求」只是「什么都没做」）；
 *  2. 60 秒里一次 `GET /watchlist/quotes` 都没有。
 *
 * 改造前这条必红：自选每 5 秒发一次报价请求。
 */

import { requireServices } from '../../../support/upstream.ts';
import { expect, test } from '@playwright/test';
import { enterInvest, traceRequests } from './helpers.ts';
import { addSymbol, resetWatchlist, rowOf } from '../../../support/watchlist.ts';

/** E6 的观察窗口；与规格里写的一致。 */
const WINDOW_MS = 60_000;

test.describe('US-MUX-2 自选报价走订阅，不再轮询', () => {
  test('60 秒窗口内 0 次 GET /watchlist/quotes，而价格仍在表里', async ({ page }) => {
    if (!(await requireServices('spotData', 'spotStream'))) return;
    await enterInvest(page);
    // 一条真实的自选行：报价必须真的画出来，否则「0 次请求」只是「什么都没做」。
    await resetWatchlist(page);
    await addSymbol(page, 'BTC/USDT');
    const row = rowOf(page, 'BTC/USDT');
    await expect(row).toContainText(/[\d,]+\.[\d]{2}/);

    /*
     * **准备动作之后**才开始计数：加标的弹窗会给候选行取一次报价，那是用户点出来的
     * 一次性请求，不是轮询。E6 判的是「60 秒里不再有周期请求」。
     */
    const quoteRequests = traceRequests(page, '/dsh-invest/watchlist/quotes');

    // 观察窗口：期间页面保持可见（可见性会触发订阅，隐藏会退订）。
    await page.waitForTimeout(WINDOW_MS);

    expect(quoteRequests, `watchlist quotes requests: ${JSON.stringify(quoteRequests.slice(0, 5))}`)
      .toHaveLength(0);
  });
});
