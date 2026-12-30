import type { DetailFetchJson } from 'dsh-invest';

// SEC Fair Access 的每秒 10 次由代码表、财报和详情共用，跨 www 与 data 两个域名。
const MAX_PER_SECOND = 10;
const COOLDOWN_MS = 30_000;

export function createSecGate(now = Date.now) {
  const starts: number[] = [];
  let active = 0;
  let blockedUntil = 0;
  return (fetchJson: DetailFetchJson, signal?: AbortSignal): DetailFetchJson => async (url, init) => {
    signal?.throwIfAborted();
    const at = now();
    while (starts.length && starts[0]! <= at - 1000) starts.shift();
    // 不排队，占满额度或并发时立即把限流结果交给上层。
    if (at < blockedUntil || starts.length >= MAX_PER_SECOND || active >= MAX_PER_SECOND) {
      return { status: 429, body: null };
    }
    starts.push(at);
    active += 1;
    try {
      const response = await fetchJson(url, init);
      if (response.status === 429) blockedUntil = now() + COOLDOWN_MS;
      return response;
    } finally {
      active -= 1;
    }
  };
}

export type SecGate = ReturnType<typeof createSecGate>;
