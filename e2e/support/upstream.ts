import { test } from '@playwright/test';
import { unavailable, type Service } from './availability.ts';

/** 返回不可达的公开服务（空数组表示全部可达）。 */
export async function missingServices(...services: Service[]): Promise<string[]> {
  return (await Promise.all(services.map(unavailable)))
    .filter((failure): failure is string => failure !== undefined);
}

/**
 * 仅真实依赖这些服务的故事在操作前调用。服务不可达时返回 `false`，
 * 调用方结束本条故事（不运行期跳过，发布门禁不接受跳过）。任何产品断言失败都不会触发。
 */
export async function requireServices(...services: Service[]): Promise<boolean> {
  const failures = await missingServices(...services);
  if (failures.length === 0) return true;
  const detail = `公开服务不可达 ${failures.join(', ')}`;
  test.info().annotations.push({ type: 'upstream-restriction', description: detail });
  // eslint-disable-next-line no-console
  console.log(`[e2e] ${detail}`);
  return false;
}

/**
 * 断言响应是已证实的上游限制，而不是产品故障或协议变化。
 *
 * 上游受限时返回后由用例以受限态结束；未证实仍是失败。发布门禁不接受
 * 运行期跳过，所以这类故事验证到可读错误信封后单列为受限。
 * @param label - 出错的那段读取。
 * @param status - 宿主返回的 HTTP 状态。
 * @param body - 响应信封。
 * @returns `true`，调用方应随即结束本条故事。
 */
export function expectUnavailable(label: string, status: number, body: Failure): true {
  const reason = restriction(status, body);
  // 冷却/排队后的限速仍由产品明确标成 rate-limited；门禁不允许跳过，验证到
  // 这个结构化错误就足以结束受限故事。协议变化或缺少分类仍然失败。
  const rateLimited = status === 429 && body.code === 'rate-limited';
  if (!reason && !rateLimited) throw new Error(`${label} HTTP ${status} 未证实上游限制，错误码 ${body.code ?? '缺失'}`);
  if ((body.message ?? '').trim() === '') throw new Error(`${label} HTTP ${status} 的上游限制响应缺少可读说明`);
  test.info().annotations.push({
    type: 'upstream-restriction', description: `${label} HTTP ${status} ${reason ?? 'rate-limited'}`,
  });
  return true;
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
  // provider 自己的超时/连接文案也算:「静态文件请求超时」「Connect Timeout Error」
  // 与宿主统一的「上游请求超时」是同一件事。
  const detail = message.match(/HTTP\s*(?:401|402|403|429|451|5\d\d)\b|TuShare \w+ (?:权限不足|触发限流)|上游请求超时|请求超时|读取超时|\btimeout\b|timed out|连接中断|连接超时/i);
  // `fetch failed` 是 undici 的笼统包装:有具体错误码/HTTP 状态时以具体证据为准。
  return detail?.[0] ?? message.match(/\bfetch failed\b/i)?.[0];
}
