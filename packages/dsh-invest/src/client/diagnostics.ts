/**
 * 客户端诊断上报。
 *
 * 浏览器里的 `console.warn` 在这套部署里没有读者 —— 通道连不上时，唯一能拿到
 * 的证据是「页面自己说它试过什么」。所以这里把诊断 POST 给宿主，由它落进
 * `<workspace>/.dsh-invest/client.log`，agent 自己读。
 *
 * 三条纪律：
 * - **绝不影响功能**：任何失败都吞掉（诊断不该让页面变坏）。
 * - **不重试**：这是日志，不是业务请求；重试会把它变成噪声源。
 * - **有上限**：一次会话最多发 {@link MAX_REPORTS} 条，避免刷爆文件。
 *
 * @module dsh-invest/client/diagnostics
 */

import { withSessionHeader } from './session.ts';

/** 一次会话最多上报多少条。超了只丢，不排队。 */
const MAX_REPORTS = 300;

let sent = 0;

/**
 * 上报一条客户端诊断。
 * @param event - 事件名，例如 `ws.error`、`display.received`。
 * @param detail - 附加字段，会被平铺进那一行 JSON。
 */
export function reportToHost(event: string, detail: Record<string, unknown> = {}): void {
  if (sent >= MAX_REPORTS) return;
  sent += 1;
  /*
   * 同时打 console：落盘那条链路本身可能不通（鉴权、路由、宿主没接钩子），
   * 而「诊断为什么没写下来」必须能被诊断 —— 否则查不下去。这一行是最后的手电筒。
   */
  try { console.info('[dsh-invest] diag', event, detail); } catch { /* 没有 console 的宿主 */ }
  try {
    if (typeof fetch !== 'function') return;
    void fetch('/dsh-invest/client-log', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...withSessionHeader() },
      body: JSON.stringify({ event, ...detail }),
    }).then((response) => {
      if (!response.ok) console.warn(`[dsh-invest] diag 落盘失败 HTTP ${response.status} (${event})`);
    }).catch((error: unknown) => {
      console.warn(`[dsh-invest] diag 上报失败 (${event}): ${String(error)}`);
    });
  } catch {
    /* 诊断口自己出错不能连累页面 */
  }
}

/** 重置计数（只给测试用）。 */
export function resetDiagnosticsForTest(): void {
  sent = 0;
}
