/**
 * 用户故事 MUX-7：执行会话断流 8s 之后，日志按 `seq` 续上、页面不闪（E8）。
 *
 * 判据（都能断言，且不依赖具体文案）：
 *  1. 会话页开着时有 mux 订阅（`exec-view` + `exec-journal` 至少各一条）；
 *  2. 掐网 8s 期间页面还在（没有掉进错误边界）；
 *  3. 恢复后订阅回来（`logical ≥ 1`），页面仍然可用、没有未捕获异常；
 *  4. 全程只加载过一次文档 —— 日志是**续**上的，不是靠刷新。
 *
 * 「缺口 → 恰好一次快照」由客户端 `journal-window` 的修复逻辑保证（`repairTo`），
 * 单测覆盖；这条故事证的是真页面上的续读与不闪。
 */

import { expect, test } from '@playwright/test';
import { openSeededExecutorSession, seedJsonlSession } from '../../../support/trading.ts';
import { openPanel } from './helpers.ts';

async function logical(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(async () => {
    const response = await fetch('/dsh-invest/health');
    if (!response.ok) return -1;
    const body = await response.json() as { mux?: { logical?: number } };
    return body.mux?.logical ?? -1;
  });
}

test.describe('US-MUX-7 执行会话断流续读', () => {
  test('掐网 8 秒：页面不闪，恢复后订阅回来，不刷新页面', async ({ page, context }, testInfo) => {
    test.setTimeout(300_000);
    await page.addInitScript(() => {
      const scope = window as unknown as { __loads?: number; __muxEvents?: string[] };
      scope.__loads = (scope.__loads ?? 0) + 1;
      scope.__muxEvents = [];
      const Real = window.WebSocket;
      class Traced extends Real {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          if (!String(url).includes('/dsh-invest/mux')) return;
          const at = (): number => Math.round(performance.now());
          const push = (what: string): void => { scope.__muxEvents!.push(`${String(at())} ${what}`); };
          push('open');
          this.addEventListener('close', (event) => { push(`close ${String((event as CloseEvent).code)}`); });
          this.addEventListener('error', () => { push('error'); });
          this.addEventListener('message', (event) => {
            // 记**帧类型**而不是只记"来了一条"：判断"链路活着但订阅被清了"靠的就是它。
            const text = String((event as MessageEvent).data);
            const ch = /"ch":"([a-z]+)"/.exec(text)?.[1] ?? '?';
            const state = /"state":"([a-z]+)"/.exec(text)?.[1];
            const code = /"code":"([a-z-]+)"/.exec(text)?.[1];
            push(`msg ${ch}${state === undefined ? '' : `/${state}`}${code === undefined ? '' : `/${code}`}`);
          });
        }
      }
      Object.defineProperty(window, 'WebSocket', { value: Traced, configurable: true });
      // 整页栈的在场情况 + 会话键的变化：用来判断「页面是被谁关掉的」。
      let lastStack = -1;
      const sample = (): void => {
        const depth = document.querySelectorAll('[data-dsh-invest-page-stack]').length;
        if (depth === lastStack) return;
        lastStack = depth;
        scope.__muxEvents!.push(`${String(Math.round(performance.now()))} stack=${String(depth)}`);
      };
      const start = (): void => {
        sample();
        new MutationObserver(sample).observe(document.documentElement, { childList: true, subtree: true });
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
      else start();
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function patched(key: string, value: string) {
        if (key.startsWith('dsh-invest:session-workspace:')) {
          scope.__muxEvents!.push(`${String(Math.round(performance.now()))} session=${value.slice(0, 12)}`);
        }
        return setItem.call(this, key, value);
      };
    });
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => { pageErrors.push(error.message); });

    await openPanel(page);

    /*
     * 种子必须走 **JSONL 会话**（`session.create` 动作），不能用 UI 表单：
     * 列表页按 `jsonlSessionIds` 分流 —— 只有 JSONL 会话才走 `openJsonlExecutorSession`
     * 压成新的执行会话整页（`[data-executor-session-page]`）；表单建的那条落在旧局部视图里，
     * 页面根节点永远不会出现（这就是前八次尝试卡住的原因）。
     */
    const seeded = await seedJsonlSession(page, 'Mux Journal Gap', 'e2e-mux-journal');
    /*
     * 让日志里**有事件**：执行会话页在 `asOfSeq === 0` 时故意不订阅（「空日志不连」）。
     * 先 start；start 不产生事件时（没有可用行情源/账户）再 pause + resume —— 状态迁移
     * 本身就会写 `status` 事件。
     */
    const log = await page.evaluate(async ({ executorSessionId }) => {
      const key = Object.keys(localStorage).find((entry) => entry.startsWith('dsh-invest:session-workspace:'));
      const sessionId = key === undefined ? '' : key.slice('dsh-invest:session-workspace:'.length);
      const headers = { 'content-type': 'application/json', ...(sessionId === '' ? {} : { 'x-dsh-invest-session': sessionId }) };
      const response = await fetch(`/dsh-invest/executor-sessions/${encodeURIComponent(executorSessionId)}`, { headers });
      if (!response.ok) return { seq: -1, status: `http-${String(response.status)}` };
      const body = await response.json() as { asOfSeq?: number; status?: string };
      return { seq: body.asOfSeq ?? -1, status: body.status ?? '?' };
    }, { executorSessionId: seeded.executorSessionId });
    // eslint-disable-next-line no-console
    console.log('[e8-diag]', JSON.stringify(log));
    expect(log.seq, `会话没有事件:${JSON.stringify(log)}`).toBeGreaterThan(0);

    await openSeededExecutorSession(page, seeded);
    const session = page.locator(`[data-executor-session-id="${seeded.executorSessionId}"][data-executor-session-page]`);
    const documentId = await page.evaluate(() => performance.timeOrigin);
    // 先确认它**站得住**（不再几秒后被弹掉），再谈断流。
    await page.waitForTimeout(6_000);
    await expect(page.locator('[data-dsh-invest-page-stack]')).toHaveCount(1);

    // 会话页开着：mux 上有订阅（exec-view + exec-journal）。
    await expect.poll(() => logical(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
    const before = await logical(page);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const setOffline = async (offline: boolean): Promise<void> => {
      await cdp.send('Network.emulateNetworkConditions', {
        offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
      });
    };

    await setOffline(true);
    await page.waitForTimeout(8_000);
    await expect(session).toBeVisible();

    await setOffline(false);
    /*
     * 先给看门狗与重连留足时间，**先打印再断言** —— 之前把日志放在断言之后，
     * 一次失败就什么都看不到（那是最贵的教训）。
     */
    await page.waitForTimeout(60_000);
    const events = await page.evaluate(() => (window as unknown as { __muxEvents?: string[] }).__muxEvents ?? []);
    const beforeAssert = await logical(page);
    // eslint-disable-next-line no-console
    console.log('[e8-events]', JSON.stringify(events.slice(-40)));
    // eslint-disable-next-line no-console
    console.log('[e8-logical]', beforeAssert);
    expect(beforeAssert).toBeGreaterThanOrEqual(1);
    await expect.poll(() => logical(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(before);

    const loads = await page.evaluate(() => (window as unknown as { __loads?: number }).__loads ?? 0);
    await expect(session).toBeVisible();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
    await testInfo.attach('executor-session-after-gap', {
      body: JSON.stringify({ before, after: await logical(page), loads, pageErrors }, null, 2),
      contentType: 'application/json',
    });
    expect(pageErrors).toEqual([]);
  });
});
