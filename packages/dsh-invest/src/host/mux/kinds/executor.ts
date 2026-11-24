/**
 * 执行会话两 kind：`exec-view`（latest）与 `exec-journal`（journal）。
 *
 * 两者是**同一份执行日志的两种投影**：view 要「最新一帧整视图」，journal 要
 * 「从某个 `seq` 之后逐条补」。所以它们共用 key 归一（`sessionId` + `fromSeq`）
 * 与同一个「断流自愈」循环，差别只在取哪条 API 与应用哪种投递语义。
 *
 * 上游是 `ExecutorSessionApi.eventStream` / `journal`（HTTP SSE 路由的同一个实现，
 * `src/host/trading/executor-api-host.ts` 只是把它们的产出逐帧写进 `text/event-stream`）。
 * 这里**不再经一层 SSE 文本**：直接消费迭代器，省掉「序列化→分帧→JSON.parse」。
 *
 * `fromSeq` 进身份：它决定第一条 `view/replace` 之后从哪一帧开始补，两个游标不同的
 * 订阅者共用一个上游会让迟到者收到自己已有的 patch（视图倒退）。所以宁可不共享。
 *
 * @module dsh-invest/host/mux/kinds/executor
 */

import type {
  ExecutorJournalFrame,
  ExecutorSessionApi,
  ExecutorViewEvent,
} from 'dsh-invest-executor-api';
import type { KindInfo } from '../../../shared/mux/wire.ts';
import type { MuxPlanner } from '../broker.ts';
import type { MuxHandle, MuxSink } from '../server.ts';

/** 本文件负责的两个 kind。 */
export const EXECUTOR_KIND_IDS = ['exec-view', 'exec-journal'] as const;

/** 执行会话 kind。 */
export type ExecutorKindId = (typeof EXECUTOR_KIND_IDS)[number];

/** 目录项。两者都吃结构化 key。 */
export const EXECUTOR_KIND_INFOS: readonly KindInfo[] = [
  { id: 'exec-view', title: { zh: '执行视图', en: 'Execution view' }, key: 'structured', delivery: 'latest', version: 1 },
  { id: 'exec-journal', title: { zh: '执行日志', en: 'Execution journal' }, key: 'structured', delivery: 'journal', version: 1 },
];

/** 归一后的 key。 */
export interface ExecutorKey {
  readonly sessionId: string;
  /** 从这个序号之后续读（含 `fromSeq` 自己之后）。0 表示只要当前快照。 */
  readonly fromSeq: number;
}

/** 构造参数。 */
export interface ExecutorPlannerOptions {
  /** 按浏览器会话解析执行会话 API（与旧 HTTP 路由同一个解析器）。 */
  readonly apiFor: (sessionId?: string) => Promise<ExecutorSessionApi | undefined>;
  /** 重连调度；缺省 `setTimeout`。测试注入它来免掉真实等待。 */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
  /** 第 n 次重连前的等待；缺省 1s 起、上限 10s。 */
  readonly retryDelayMs?: (attempt: number) => number;
}

/** 造一个 `bad-args`：server 会把它折成一条 `err(bad-args)`。 */
function badArgs(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

/** 从异常里取稳定错误码。 */
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code !== '' ? code : 'upstream-error';
}

/** 失败消息的文本投影。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 这些错误重连也没用：会话不存在、参数不合法。其余一律当断流自愈。
 *
 * 区别体现在界面上：可重试的只发一条 `err`（`retryable`），订阅留着；终结错误
 * 让这条订阅进 `down`，页面据此切到降级轮询。
 */
const TERMINAL_CODES = new Set(['not-found', 'bad-args', 'bad-from-seq', 'internal']);

/**
 * 归一执行会话订阅的 key。
 * @param raw - 客户端给的原始值：会话 id 字符串，或 `{ sessionId, fromSeq? }`。
 * @param fallbackFromSeq - 没给 `fromSeq` 时的起点（view 用 0，journal 用 1）。
 * @returns 规整后的 key；非法时抛 `bad-args`。
 */
export function normalizeExecutorKey(raw: unknown, fallbackFromSeq: number): ExecutorKey {
  const row = typeof raw === 'string' ? { sessionId: raw } : raw;
  if (typeof row !== 'object' || row === null || Array.isArray(row)) badArgs('key 必须是对象或会话 id');
  const record = row as Record<string, unknown>;
  const sessionId = record['sessionId'];
  if (typeof sessionId !== 'string' || sessionId.trim() === '') badArgs('sessionId 必须是非空字符串');
  const fromSeq = record['fromSeq'];
  if (fromSeq !== undefined && (typeof fromSeq !== 'number' || !Number.isSafeInteger(fromSeq) || fromSeq < 0)) {
    badArgs('fromSeq 必须是非负整数');
  }
  return { sessionId: sessionId.trim(), fromSeq: fromSeq ?? fallbackFromSeq };
}

/** 一条「跟随一个上游迭代器」的选项。 */
interface FollowOptions<T> {
  readonly sink: MuxSink;
  /** 造一个新的上游迭代器；断流后会被再调一次。 */
  readonly source: () => AsyncIterable<T>;
  /** 把上游的一项折成帧载荷。 */
  readonly map: (value: T) => unknown;
  /** 重连调度。 */
  readonly schedule: (fn: () => void, ms: number) => () => void;
  /** 第 n 次重连前的等待。 */
  readonly delay: (attempt: number) => number;
  /** 收到 `refresh` 时先改上游起点，再由 follow 重启。 */
  readonly onRefresh?: () => void;
}

/**
 * 跟随一个长期异步迭代器：帧按序推进，断流自愈，`stop()` 之后不再有任何投递。
 *
 * 为什么要自愈：旧路径靠页面在 `onError` 之后重连；在一条共享 socket 上，宿主
 * 侧重启上游对客户端是透明的，页面不重建订阅也就不必重新对齐游标。
 * @param options - 上游与投递。
 * @returns 订阅句柄。
 */
function follow<T>(options: FollowOptions<T>): MuxHandle {
  let stopped = false;
  /** 终结错误之后置真：broker 据此不再把这条上游复用给新订阅。 */
  let dead = false;
  let generation = 0;
  let iterator: AsyncIterator<T> | undefined;
  let cancelRetry: (() => void) | undefined;
  let state: 'live' | 'retrying' | undefined;
  let attempt = 0;

  const setState = (next: 'live' | 'retrying'): void => {
    if (state === next) return;
    state = next;
    options.sink.status(next);
  };

  const stopIterator = (): void => {
    const current = iterator;
    iterator = undefined;
    try {
      void current?.return?.();
    } catch {
      // 上游已经结束；`return()` 抛错没有意义。
    }
  };

  const scheduleRetry = (): void => {
    if (stopped) return;
    attempt += 1;
    setState('retrying');
    cancelRetry = options.schedule(() => {
      cancelRetry = undefined;
      pump();
    }, options.delay(attempt));
  };

  const pump = (): void => {
    if (stopped) return;
    generation += 1;
    const mine = generation;
    let current: AsyncIterator<T>;
    try {
      current = options.source()[Symbol.asyncIterator]();
    } catch (error) {
      options.sink.error(codeOf(error), messageOf(error));
      scheduleRetry();
      return;
    }
    iterator = current;
    void (async () => {
      try {
        for (;;) {
          const next = await current.next();
          if (stopped || mine !== generation) return;
          if (next.done === true) break;
          attempt = 0;
          setState('live');
          options.sink.push(options.map(next.value));
        }
        // 上游自然结束也按断流处理：它会再开一次，读者感觉不到。
        if (mine === generation) scheduleRetry();
      } catch (error) {
        if (stopped || mine !== generation) return;
        options.sink.error(codeOf(error), messageOf(error));
        if (TERMINAL_CODES.has(codeOf(error))) {
          dead = true;
          options.sink.status('down');
          return;
        }
        scheduleRetry();
      }
    })();
  };

  pump();

  return {
    mode: 'stream',
    get dead() { return dead; },
    stop: () => {
      if (stopped) return;
      stopped = true;
      cancelRetry?.();
      cancelRetry = undefined;
      stopIterator();
    },
    refresh: () => {
      if (stopped) return;
      cancelRetry?.();
      cancelRetry = undefined;
      stopIterator();
      options.onRefresh?.();
      attempt = 0;
      pump();
    },
  };
}

/** 默认重连等待：1s、2s、4s…上限 10s。 */
function defaultDelay(attempt: number): number {
  return Math.min(10_000, 1_000 * 2 ** (Math.max(1, attempt) - 1));
}

/** 默认调度器。 */
function defaultSchedule(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);
  (timer as { unref?: () => void }).unref?.();
  return () => { clearTimeout(timer); };
}

/**
 * 造两个执行会话规划器。
 * @param options - API 解析与重连节奏。
 * @returns kind id → 规划器。
 */
export function createExecutorPlanners(
  options: ExecutorPlannerOptions,
): ReadonlyMap<ExecutorKindId, MuxPlanner> {
  const schedule = options.schedule ?? defaultSchedule;
  const delay = options.retryDelayMs ?? defaultDelay;

  /** 每种 kind 共用的前半段：解析 API、判空、身份。 */
  const prepare = async (
    kind: ExecutorKindId,
    request: Parameters<MuxPlanner>[0],
    fallbackFromSeq: number,
  ): Promise<{ api: ExecutorSessionApi; key: ExecutorKey; identity: string }> => {
    const key = normalizeExecutorKey(request.key, fallbackFromSeq);
    const api = await options.apiFor(request.sessionId);
    if (api === undefined) {
      throw Object.assign(new Error('这个部署没有接执行会话'), { code: 'not-implemented' });
    }
    // `request.sessionId` 进身份：它决定工作区，而工作区决定读哪本日志。
    const identity = [kind, request.sessionId ?? '', key.sessionId, String(key.fromSeq)].join('\u0000');
    return { api, key, identity };
  };

  const view: MuxPlanner = async (request) => {
    const base = await prepare('exec-view', request, 0);
    return {
      identity: base.identity,
      open: async (sink: MuxSink) => {
        /*
         * `refresh` = 重开一次「只要快照」的上游：`fromSeq: 0` 会先给一条
         * `view/replace`（尾窗口），随后没有补丁。视图因此重新对齐，
         * 而不用客户端自己读一次 HTTP。
         */
        let cursor = base.key.fromSeq;
        return follow<ExecutorViewEvent>({
          sink,
          source: () => base.api.eventStream(base.key.sessionId, cursor),
          map: (event) => event,
          schedule,
          delay,
          onRefresh: () => { cursor = 0; },
        });
      },
    };
  };

  const journal: MuxPlanner = async (request) => {
    const base = await prepare('exec-journal', request, 1);
    return {
      identity: base.identity,
      open: async (sink: MuxSink) => follow<ExecutorJournalFrame>({
        sink,
        source: () => base.api.journal(base.key.sessionId, base.key.fromSeq),
        map: (frame) => frame,
        schedule,
        delay,
      }),
    };
  };

  return new Map<ExecutorKindId, MuxPlanner>([
    ['exec-view', view],
    ['exec-journal', journal],
  ]);
}
