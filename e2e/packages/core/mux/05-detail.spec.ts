/**
 * 用户故事 MUX-5：详情面板首屏走 HTTP、后续快照走订阅、关掉就退订（T4 / §7.4）。
 *
 * 这条故事第一次在真页面上证明 **mux 的 detail kind 真的被消费**：
 *  - 打开面板时有一次 HTTP 首屏（`/dsh-invest/detail/...`）——首屏不因为等推送而空转；
 *  - 面板开着时 `/health.mux.logical ≥ 1`（订阅在）；
 *  - 关掉面板之后回到 0（退订，宿主宽限期收上游）。
 *
 * 用 A 股（腾讯 600519）而不是默认的 BTC：详情 section 需要真实源，
 * 币对没有资讯源时面板本来就是空的，测不出东西。
 */

import { expect, test } from '@playwright/test';
import { openDetail, seedTencentSymbol, closeDetail } from '../../../support/detail.ts';
import { passStartupGates } from '../../../support/watchlist.ts';
import { openPanel } from './helpers.ts';

interface MuxFrame {
  readonly ch?: unknown;
  readonly id?: unknown;
  readonly kind?: unknown;
  readonly key?: unknown;
}

/**
 * 这些帧里详情面板的订阅 id。
 *
 * 现在的详情 section 走 `dataset` kind（`dsh-invest:detail-news` 等），
 * `detail` kind 只是老宿主的回退；两种都收。
 */
function detailSubIds(frames: readonly MuxFrame[]): string[] {
  return frames.flatMap((frame) => {
    if (frame.ch !== 'sub' || typeof frame.id !== 'string') return [];
    if (frame.kind === 'detail') return [frame.id];
    const key = frame.key as { readonly dataset?: unknown } | undefined;
    if (frame.kind === 'dataset' && typeof key?.dataset === 'string'
      && key.dataset.startsWith('dsh-invest:detail-')) return [frame.id];
    return [];
  });
}

test.describe('US-MUX-5 详情：首屏 HTTP、后续订阅', () => {
  test('打开详情 → 有订阅；关掉 → 退订归零', async ({ page }) => {
    const detailRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/dsh-invest/detail/')) detailRequests.push(request.url());
    });
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => { pageErrors.push(error.message); });
    /*
     * 只盯 `/health.mux.logical` 会撞上目录预热：它还在陆续开/关 catalog 订阅，
     * 打开前取的基线过一会儿就变了（CI 上 5 → 7）。真正要证的是「详情那条订阅
     * 退掉了」，所以直接看 mux 的 sub/unsub 帧。
     */
    const sent: MuxFrame[] = [];
    page.on('websocket', (socket) => {
      if (!socket.url().includes('/dsh-invest/mux')) return;
      socket.on('framesent', (event) => {
        const text = typeof event.payload === 'string' ? event.payload : String(event.payload);
        try { sent.push(JSON.parse(text) as MuxFrame); } catch { /* 不是 JSON 的帧不关这条故事 */ }
      });
    });

    await openPanel(page);
    await passStartupGates(page);
    await seedTencentSymbol(page, '600519');
    const seenBeforeOpen = sent.length;

    const panel = await openDetail(page);
    await expect(panel).toBeVisible({ timeout: 20_000 });

    // 首屏是 HTTP：打开面板这件事本身必须打一次 detail 路由。
    await expect.poll(() => detailRequests.length, { timeout: 30_000 }).toBeGreaterThan(0);
    // 面板开着时订阅在（detail kind 被真实消费）。
    await expect.poll(() => detailSubIds(sent.slice(seenBeforeOpen)).length, { timeout: 30_000 }).toBeGreaterThan(0);
    const detailIds = detailSubIds(sent.slice(seenBeforeOpen));

    await closeDetail(page);
    // 退订：刚才开着的那些 detail 订阅逐个发了 unsub。
    await expect.poll(() => detailIds.every((id) =>
      sent.some((frame) => frame.ch === 'unsub' && frame.id === id)), { timeout: 30_000 }).toBe(true);
    expect(pageErrors).toEqual([]);
  });
});
