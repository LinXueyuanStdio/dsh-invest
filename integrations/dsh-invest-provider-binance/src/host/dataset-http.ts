import { setTimeout as delay } from 'node:timers/promises';
import type { DatasetProvider, EgressPort } from 'dsh-invest';

function limited(status: number, body: unknown): boolean {
  return status === 429 || status === 418
    || (typeof body === 'object' && body !== null && 'code' in body
      && (body.code === -1003 || body.code === '-1003'));
}

function refuse(): never {
  throw Object.assign(new Error('Binance 公开行情限速，请稍后再试。'), { code: 'rate-limited' });
}

// 五秒滑窗为同一出口上的其它调用留余量。资金费率历史与调整周期共用额度。
function quota(path: string): [string, number] {
  if (path.endsWith('/fundingRate') || path.endsWith('/fundingInfo')) return ['funding', 5];
  if (path.endsWith('/globalLongShortAccountRatio')) return ['ratio', 8];
  if (path.endsWith('/ticker/24hr')) return ['all-tickers', 2];
  return ['market', 40];
}

export function createDatasetGate(
  now = Date.now,
  wait: (ms: number, signal: AbortSignal) => Promise<void> = (ms, signal) => delay(ms, undefined, { signal }),
) {
  const windows = new Map<string, number[]>();
  const blocked = new Map<string, number>();
  return (provider: DatasetProvider): DatasetProvider => ({
    ...provider,
    read(ctx) {
      const fetchJson: EgressPort['fetchJson'] = async (url, init) => {
        ctx.signal.throwIfAborted();
        const { origin, pathname } = new URL(url);
        let at = now();
        if ((blocked.get(origin) ?? 0) > at) refuse();
        const [group, limit] = quota(pathname);
        const key = origin + '/' + group;
        const starts = windows.get(key) ?? [];
        while (starts.length && starts[0]! <= at - 5_000) starts.shift();
        // 批量档案的历史结算在本地滑窗满时至多等一轮。上游冷却始终立即拒绝，不重发。
        if (starts.length >= limit && group === 'funding' && provider.id === 'binance:instrument-context') {
          await wait(starts[0]! + 5_000 - at, ctx.signal);
          ctx.signal.throwIfAborted();
          at = now();
          if ((blocked.get(origin) ?? 0) > at) refuse();
          while (starts.length && starts[0]! <= at - 5_000) starts.shift();
        }
        if (starts.length >= limit) refuse();
        starts.push(at);
        windows.set(key, starts);
        const response = await ctx.port.fetchJson(url, init);
        if (limited(response.status, response.body)) {
          const until = now() + (response.status === 418 ? 120_000 : 30_000);
          blocked.set(origin, Math.max(until, blocked.get(origin) ?? 0));
        }
        return response;
      };
      return provider.read({ ...ctx, port: { ...ctx.port, fetchJson } });
    },
  });
}

export async function readJson(port: EgressPort, url: string, init?: { readonly timeoutMs: number }): Promise<unknown> {
  const { status, body } = await port.fetchJson(url, init);
  if (limited(status, body)) refuse();
  if (status < 200 || status >= 300) {
    throw Object.assign(new Error(`Binance 返回 HTTP ${status}。`), { code: 'upstream-error' });
  }
  return body;
}
