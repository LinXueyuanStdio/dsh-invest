import { test } from '@playwright/test';

interface Failure {
  readonly code?: string;
  readonly message?: string;
}

/** 只记录分类。未知 502、协议变化、空成功响应都不能算作限流。 */
export function restriction(status: number, body: Failure): string | undefined {
  const message = body.message?.trim();
  if (!message) return;
  if (status === 429 && body.code === 'rate-limited') {
    return /退避|冷却|排队/.test(message) ? 'rate-limited（本地退避）' : 'rate-limited';
  }
  if (status !== 502 || body.code !== 'upstream-error') return;
  if (/\b410\b|retired|已下线|已退役/i.test(message)) return;
  const transport = message.match(/HTTP\s*(?:401|403|429|451|5\d\d)\b|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up|timed? ?out|超时|连接被重置|上游主机正在退避|东方财富接口正在退避/i);
  if (transport) return `upstream-error（${transport[0]}）`;
}

/** 非成功响应必须同时证明错误类型与可读的降级说明。 */
export function checkUnavailable(label: string, status: number, body: Failure): never {
  const reason = restriction(status, body);
  if (reason) test.skip(true, `${label} HTTP ${status}，已返回 ${reason}`);
  throw new Error(`${label} HTTP ${status} 未证实上游限制，错误码 ${body.code ?? '缺失'}`);
}
