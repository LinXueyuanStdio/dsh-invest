/**
 * 令牌闸：Massive 的限流是**每个资产类别**各自一份（股票 / 期权 / 指数 / 货币 / 期货），
 * 所以每个 bucket 有自己的一条滑窗，不能一个全局额度互相挤占。
 *
 * 免费 Basic 档每个 bucket 5 次/分钟；付费档不限。被上游回过 429 的 bucket 会再锁
 * 一个窗口 —— 其它进程 / 别的客户端共享同一把 Key 时，本地计数并不知道。
 */

import { MassiveError } from './http.ts';

export type MassiveBucket = 'stocks' | 'options' | 'indices' | 'currencies' | 'futures' | 'reference';

export interface TokenGate {
  /**
   * 取一个请求名额，响应分类完成后调用返回的释放函数。
   * @param bucket - 资产类别。
   * @param kind - 目录翻页时给交互流量留一枪，并允许等一个完整窗口。
   */
  take(bucket: MassiveBucket, kind?: 'catalog', signal?: AbortSignal): Promise<() => void>;
  /** 记住上游刚回过 429；这个 bucket 在下一个窗口里不再发请求。 */
  penalize?(bucket: MassiveBucket): void;
}

export function createTokenGate(input: {
  /** 每个 bucket 每个窗口的请求上限；`Infinity` 表示不限（付费档）。 */
  readonly limit: number;
  readonly windowMs: number;
  readonly waitMs: number;
  readonly catalogWaitMs?: number;
  readonly maxConcurrent?: number;
  readonly maxQueued?: number;
  readonly now: () => number;
}): TokenGate {
  const calls = new Map<MassiveBucket, number[]>();
  const blocked = new Map<MassiveBucket, number>();
  const inFlight = new Map<MassiveBucket, number>();
  const queues = new Map<MassiveBucket, Set<() => void>>();
  const maxConcurrent = input.maxConcurrent ?? 4;
  const maxQueued = input.maxQueued ?? 16;
  const busy = () => new MassiveError('rate-limited', 'Massive 请求过于频繁，请稍后再试。');

  const prune = (bucket: MassiveBucket, at: number): number[] => {
    const log = calls.get(bucket) ?? [];
    while (log.length > 0 && at - log[0]! >= input.windowMs) log.shift();
    calls.set(bucket, log);
    return log;
  };

  return {
    async take(bucket, kind, signal) {
      const queue = queues.get(bucket) ?? new Set<() => void>();
      queues.set(bucket, queue);
      const unlimited = !Number.isFinite(input.limit);
      const catalog = kind === 'catalog';
      // 目录逐页读取，给交互行情留一枪。目录可以等一个完整窗口。
      const cap = catalog ? Math.max(1, input.limit - 1) : input.limit;
      const deadline = input.now() + (catalog ? (input.catalogWaitMs ?? input.windowMs) : input.waitMs);
      for (;;) {
        signal?.throwIfAborted();
        const at = input.now();
        if (at > deadline) throw busy();
        const log = prune(bucket, at);
        const blockedUntil = blocked.get(bucket) ?? 0;
        const wait = Math.max(
          log.length >= cap ? log[0]! + input.windowMs - at : 0,
          blockedUntil - at,
        );
        const count = inFlight.get(bucket) ?? 0;
        if (wait <= 0 && count < maxConcurrent) {
          if (!unlimited) log.push(at);
          inFlight.set(bucket, count + 1);
          return () => {
            inFlight.set(bucket, inFlight.get(bucket)! - 1);
            // 等目录额度的任务不能挡住仍有额度的交互请求。
            for (const wake of queue) wake();
          };
        }
        if (at >= deadline || at + wait > deadline || queue.size >= maxQueued) throw busy();
        await new Promise<void>((resolve) => {
          function resume() {
            queue.delete(resume);
            signal?.removeEventListener('abort', resume);
            clearTimeout(timer);
            resolve();
          }
          const timer = setTimeout(resume, wait || deadline - at);
          queue.add(resume);
          signal?.addEventListener('abort', resume, { once: true });
        });
      }
    },
    penalize(bucket) {
      blocked.set(bucket, Math.max(blocked.get(bucket) ?? 0, input.now() + input.windowMs));
      for (const wake of queues.get(bucket) ?? []) wake();
    },
  };
}
