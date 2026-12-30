import { createHash } from 'node:crypto';

export interface TokenGate {
  run<T extends { status: number }>(key: string, send: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}

interface Bucket {
  calls: number[];
  pending: Set<() => void>;
  active: number;
  blockedUntil: number;
}

function limited(): Error {
  return Object.assign(new Error('rate-limited: Finnhub 配额不足，请稍后重试。'), { code: 'rate-limited' });
}

function waitForSlot(bucket: Bucket, delay: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      bucket.pending.delete(done);
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    const abort = () => {
      clearTimeout(timer);
      bucket.pending.delete(done);
      reject(signal?.reason);
    };
    const timer = setTimeout(done, delay);
    bucket.pending.add(done);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function quotaResponse(response: { status: number }): boolean {
  if (!('body' in response)) return false;
  const body = response.body;
  return !!body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
    && /(?:rate|api) limit (?:reached|exceeded)/i.test(body.error);
}

/** 一把 Key 的配额跨工作区、接口和下载共享。只在实际出站前记账。 */
export function createTokenGate(input: {
  readonly limit: number;
  readonly windowMs: number;
  readonly now: () => number;
  readonly waitMs: number;
  readonly maxActive?: number;
  readonly maxPending?: number;
}): TokenGate {
  const byKey = new Map<string, Bucket>();
  const maxActive = input.maxActive ?? 6;
  const maxPending = input.maxPending ?? 32;
  return {
    async run(key, send, signal) {
      signal?.throwIfAborted();
      const started = input.now();
      for (const [k, bucket] of byKey) {
        if (!bucket.active && !bucket.pending.size && bucket.blockedUntil <= started
          && (bucket.calls.at(-1) ?? -Infinity) + input.windowMs <= started) byKey.delete(k);
      }
      const id = createHash('sha256').update(key).digest('hex');
      const bucket: Bucket = byKey.get(id) ?? { calls: [], pending: new Set(), active: 0, blockedUntil: 0 };
      byKey.set(id, bucket);
      for (;;) {
        signal?.throwIfAborted();
        const at = input.now();
        const remaining = started + input.waitMs - at;
        if (at < bucket.blockedUntil) throw limited();
        const calls = bucket.calls;
        while (calls.length && calls[0]! + input.windowMs <= at) calls.shift();
        const minute = calls.length >= input.limit ? calls[0]! + input.windowMs : 0;
        const burst = calls.length >= 30 ? calls.at(-30)! + 1_000 : 0;
        const wait = Math.max(minute, burst) - at;
        if (wait <= 0 && bucket.active < maxActive) {
          calls.push(at);
          bucket.active++;
          break;
        }
        if (bucket.pending.size >= maxPending || remaining <= 0 || wait > remaining) throw limited();
        await waitForSlot(bucket, wait > 0 ? wait : remaining, signal);
        if (input.now() > started + input.waitMs) throw limited();
      }
      try {
        const response = await send();
        if (response.status === 429) bucket.blockedUntil = input.now() + input.windowMs;
        else if (quotaResponse(response)) throw limited();
        return response;
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'rate-limited') {
          bucket.blockedUntil = input.now() + input.windowMs;
          throw limited();
        }
        throw error;
      } finally {
        bucket.active--;
        for (const notify of bucket.pending) notify();
      }
    },
  };
}
