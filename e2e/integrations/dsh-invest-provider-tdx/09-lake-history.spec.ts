/**
 * TDX venue 的真实落地：从官网逐日盘后包拼出单标日线，走湖下载与结算。
 *
 * tdx 没有执行面，管理页里没有它的执行器行，所以从 HTTP 入口建 Intent（与
 * `download.create` 同一个路由）；其余读接口与页面故事共用。
 *
 * @module e2e/integrations/dsh-invest-provider-tdx/09-lake-history
 */

import { test, expect } from '@playwright/test';
import {
  dayAgo,
  expectIntentDone,
  expectSeriesComplete,
  expectSeriesData,
  intentFacts,
  intentSeries,
  lakeJson,
  lakePost,
  waitForMarket,
  waitIntentsSettled,
  type IntentFacts,
} from '../../packages/download/helpers.ts';
import { upstreamEvidence } from '../../support/upstream.ts';

test('tdx:stock 600519 最近两周的日线全部下完', async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  /*
   * 测试进程自己的 fetch 只在页面先走一次带 token 的入口后才有会话 cookie；
   * 宿主只把 `?token=` 换成本页的认证 cookie，不认 API 请求 URL 上的 token。
   * 别的湖故事都是先 openManager 再 waitForMarket，这里少了这一步会立刻 401。
   */
  const base = process.env.DSH_E2E_URL;
  if (base === undefined || base === '') throw new Error('DSH_E2E_URL is not set');
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const market = await waitForMarket(page, 'tdx:stock');

  const created = await lakePost(page, '/dsh-invest/lake/downloads/static', {
    venue: 'tdx',
    marketType: 'stock',
    from: Date.parse(`${dayAgo(14)}T00:00:00Z`),
    to: Date.parse(`${dayAgo(1)}T00:00:00Z`),
    kinds: ['trade'],
    tfs: ['1d'],
    selector: { kind: 'list', symbols: ['600519'] },
    requestId: 'tdx-e2e-recent-days',
  });
  const id = String((created['intent'] as Record<string, unknown>)['id']);

  let settled: Map<string, IntentFacts> | undefined;
  try {
    settled = await waitIntentsSettled(page, [id], 600_000);
  } catch (error) {
    /*
     * 盘后包来自通达信官网静态站；整站超时时宿主按主机退避，Intent 会一直留在
     * queued 等下一轮重试。可重试错误只写诊断日志、不写 attempt 事实（见
     * lake/scheduler.ts 的 transient 分支），所以先在 Intent 上看有没有失败原因，
     * 没有再去宿主诊断环里找这条 Intent 的上游超时记录；证实后按受限结束。
     */
    const facts = await intentFacts(page, id);
    let message = [facts.lastAttempt?.message, facts.detail]
      .filter((one): one is string => typeof one === 'string' && one !== '').join(' ');
    if (upstreamEvidence(message) === undefined) {
      const telemetry = await lakeJson(page, '/dsh-invest/telemetry?limit=500');
      const records = Array.isArray(telemetry['records']) ? telemetry['records'] as readonly Record<string, unknown>[] : [];
      const hit = records.map((record) => typeof record['message'] === 'string' ? record['message'] : '')
        .find((one) => one.includes(`tdx:stock:600519`) && /取数失败|盘后包/.test(one) && upstreamEvidence(one) !== undefined);
      if (hit !== undefined) message = hit;
    }
    const proof = upstreamEvidence(message);
    if (proof === undefined) throw error;
    testInfo.annotations.push({
      type: 'upstream-restriction',
      description: `TDX 盘后包上游超时(${proof}):${message}`,
    });
    return;
  }
  if (settled === undefined) throw new Error('Intent 没有在等待窗口内结算');
  const done = settled.get(id)!;
  expectIntentDone(done);

  const rows = await intentSeries(page, id);
  expectSeriesComplete(rows, 1, 1);
  const window = {
    from: done.target.from,
    ...(done.target.to === undefined ? {} : { to: done.target.to }),
  };
  for (const row of rows) await expectSeriesData('tdx:stock', row, window, market);

  /*
   * 14 天的交易日完整性由 expectSeriesData 的日历校验给出；tailRows 只数未压实的
   * 热尾，共享湖缓存里这段早被压实进 part，tailRows 会是 0，不能当数据量判据。
   */
  // 湖里可能留有更早日线的压实段；只排除明显陈旧的历史，不把周界/时区差当失败。
  expect(rows[0]!.firstTs).toBeGreaterThanOrEqual(done.target.from - 14 * 86_400_000);
});
