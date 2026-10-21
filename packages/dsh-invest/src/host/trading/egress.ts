/**
 * 出口 IP 探测。
 *
 * 单独一个文件，是因为它有两个消费者：`GET /trading/egress-ip`（设置弹窗里
 * 「复制 IP 填进交易所白名单」）与 `network.egress_ip` 动作。agent 建 live 账户时
 * 也需要这个地址 —— 它不能像人一样打开弹窗去抄。
 *
 * 探测地址**写死**，不接受任何入参：这是一个「让服务器替用户访问任意 URL」的接口，
 * 一旦参数化，它就变成 SSRF 的原语。
 *
 * @module dsh-invest/host/trading/egress
 */

import type { EgressFetch } from '../feed/egress.ts';

/** 判断一个字符串像不像公网 IP。 */
export function isIp(value: string): boolean {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) return value.split('.').every((part) => Number(part) <= 255);
  return /^[0-9a-f:]+$/i.test(value) && value.includes(':');
}

/**
 * 探测当前出口 IP。
 * @param fetchImpl - 出站实现（测试注入）。
 * @returns IP 与它来自哪个源；全部失败时 undefined（由调用方报可重试错误）。
 */
export async function probeEgressIp(fetchImpl: EgressFetch): Promise<{ ip: string; source: string } | undefined> {
  const sources = ['https://ifconfig.me/ip', 'https://api.ipify.org?format=json'];
  for (const source of sources) {
    try {
      const response = await fetchImpl(source, { signal: AbortSignal.timeout(3500), headers: { accept: 'application/json, text/plain' } });
      if (!response.ok) continue;
      const text = (await response.text()).trim();
      let ip = text;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (typeof parsed['ip'] === 'string') ip = parsed['ip'];
      } catch {
        // 纯文本源（ifconfig.me/ip）直接就是 IP。
      }
      if (isIp(ip)) return { ip, source };
    } catch {
      // 一个源失败就换下一个；全部失败由调用方报可重试错误。
    }
  }
  return undefined;
}
