import type { DatasetReadContext, EgressPort } from 'dsh-invest';

type Task = {
  deadline: number;
  start(): void;
  reject(error: unknown): void;
  signal?: AbortSignal;
};

export class ThrottleError extends Error {
  readonly code = 'rate-limited';
  constructor() {
    super('同花顺请求过于频繁，请稍后重试。');
  }
}

export function throttled(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'rate-limited';
}

/** 秒窗、在途数及 FIFO 队列共用一份状态，响应判断在释放并发名额之前完成。 */
export class RequestWindow {
  private readonly sent: number[] = [];
  private readonly queue: Task[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private active = 0;
  private blockedUntil = 0;

  constructor(
    private readonly now: () => number,
    private readonly perSecond: number,
    private readonly concurrency: number,
  ) {}

  block(until: number) {
    this.blockedUntil = Math.max(this.blockedUntil, until);
  }

  expired(now: number) {
    return !this.active && !this.queue.length && now >= this.blockedUntil && now >= (this.sent.at(-1) ?? -Infinity) + 1_000;
  }

  run<T>(signal: AbortSignal | undefined, send: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      signal?.throwIfAborted();
      if (this.queue.length >= 16 || this.blockedUntil > this.now()) return reject(new ThrottleError());
      const abort = () => {
        const index = this.queue.indexOf(task);
        if (index < 0) return;
        this.queue.splice(index, 1);
        reject(signal?.reason);
        this.drain();
      };
      const cleanup = () => signal?.removeEventListener('abort', abort);
      const task: Task = {
        deadline: this.now() + 2_500,
        signal,
        reject: error => { cleanup(); reject(error); },
        start: () => {
          cleanup();
          this.active++;
          const release = () => { this.active--; this.drain(); };
          try {
            void send().then(resolve, reject).finally(release);
          } catch (error) {
            reject(error);
            release();
          }
        },
      };
      this.queue.push(task);
      signal?.addEventListener('abort', abort, { once: true });
      this.drain();
    });
  }

  private drain() {
    clearTimeout(this.timer);
    while (this.queue.length) {
      const current = this.queue[0]!;
      const now = this.now();
      while (this.sent.length && this.sent[0]! + 1_000 <= now) this.sent.shift();
      if (current.signal?.aborted || this.blockedUntil > now || current.deadline <= now) {
        this.queue.shift();
        current.reject(current.signal?.reason ?? new ThrottleError());
        continue;
      }
      if (this.active >= this.concurrency || this.sent.length >= this.perSecond) {
        const due = this.active >= this.concurrency ? current.deadline : Math.min(current.deadline, this.sent[0]! + 1_000);
        this.timer = setTimeout(() => this.drain(), due - now);
        return;
      }
      this.queue.shift();
      this.sent.push(now);
      current.start();
    }
  }
}

export function publicRequests(now: () => number, fetch?: EgressPort['fetchJson']) {
  const window = new RequestWindow(now, 4, 2);
  return (ctx: Pick<DatasetReadContext, 'port' | 'signal'>, url: string, init: Parameters<EgressPort['fetchJson']>[1]) =>
    window.run(ctx.signal, async () => {
      try {
        const response = await (fetch ? fetch(url, init) : ctx.port.fetchJson(url, init));
        if (response.status === 429) throw new ThrottleError();
        ctx.signal?.throwIfAborted();
        return response;
      } catch (error) {
        if (throttled(error)) window.block(now() + 60_000);
        throw error;
      }
    });
}
