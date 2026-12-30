import { test } from '@playwright/test';
import { unavailable, type Service } from './availability.ts';

/** 仅真实依赖这些服务的故事在操作前调用。任何产品断言失败都不会触发跳过。 */
export async function requireServices(...services: Service[]): Promise<void> {
  const failures = (await Promise.all(services.map(unavailable))).filter(Boolean);
  if (failures.length) test.skip(true, `公开服务不可达 ${failures.join(', ')}`);
}

interface Failure {
  readonly code?: string;
  readonly message?: string;
}

/** 只记录分类。未知 502、协议变化、空成功响应都不能算作限流。 */
export function restriction(status: number, body: Failure): string | undefined {
  const message = body.message?.trim();
  if (!message) return;
  if (!(status === 429 && body.code === 'rate-limited')
      && !(status === 502 && body.code === 'upstream-error')) return;
  const proof = upstreamEvidence(message);
  if (proof) return `${body.code}（${/退避|冷却/.test(message) ? '本地退避，前次' : ''}${proof}）`;
}

/** 宿主 HTTP 状态、排队和本地配额都不能单独证明出站失败。 */
export function upstreamEvidence(message: string): string | undefined {
  if (/\b410\b|retired|已下线|已退役/i.test(message)) return;
  const network = message.match(/\b(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|socket hang up)\b/i);
  if (network) return network[0];
  return message.match(/HTTP\s*(?:401|402|403|429|451|5\d\d)\b|TuShare \w+ (?:权限不足|触发限流)|上游请求超时|连接中断|连接超时/i)?.[0];
}

/** 非成功响应必须同时证明错误类型与可读的降级说明。 */
export function checkUnavailable(label: string, status: number, body: Failure): never {
  const reason = restriction(status, body);
  if (reason) test.skip(true, `${label} HTTP ${status}，已返回 ${reason}`);
  throw new Error(`${label} HTTP ${status} 未证实上游限制，错误码 ${body.code ?? '缺失'}`);
}
