/**
 * 浏览器侧诊断上报。
 *
 * 浏览器里的 `console.warn` 在这套部署里没有读者 —— 通道连不上时,唯一能拿到的
 * 证据是「页面自己说它试过什么」。所以这里把诊断 POST 给宿主,由它落进
 * `<workspace>/.dsh/invest/client.log`,agent 自己读。
 *
 * 两种来源共用一条出口:
 *  · **logger exporter**:`ctx.logger` 上的 warn/error 被批量转发(页面里的诊断
 *    从此不用各写一遍);
 *  · **`reportToHost`**:显式的结构化事件(ws.open / display.received 这类),
 *    即时发送,不排队。
 *
 * 三条纪律:
 * - **绝不影响功能**:任何失败都吞掉(诊断不该让页面变坏)。
 * - **不重试**:这是日志,不是业务请求;重试会把它变成噪声源。
 * - **有上限**:一次会话最多发 {@link MAX_REPORTS} 条,避免刷爆文件。
 *
 * 调度器与 fetch 都**注入**:测试不依赖真实定时器,也不会真的发网络请求。
 * @module dsh-invest/client/diagnostics
 */

import { createLogger, formatArgs, loggerSourceOf, redactValue } from '../shared/log.ts';
import { withSessionHeader } from './session.ts';

/**
 * 一次会话最多发多少条。
 *
 * 诊断与浏览行为共用这个预算:`ui.*` 是点击级事件,重度使用一个会话几百条是
 * 正常量,旧值 300 会把后半段静默截断。文件本身按 5 MiB 轮转,1000 条仍然可控。
 */
const MAX_REPORTS = 1000;

/** 默认每 250ms 冲一批。 */
const DEFAULT_FLUSH_MS = 250;

/** 每个 tick 最多发几条。 */
const DEFAULT_BATCH_SIZE = 10;

/** 单条记录序列化后的上限;超过就只保留消息。 */
const MAX_RECORD_BYTES = 16 * 1024;

/** 队列最多积压多少条。 */
const MAX_QUEUE = 100;

/** 安装选项(测试注入调度器与 fetch)。 */
export interface DiagnosticsOptions {
  readonly fetch?: typeof fetch;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  readonly flushMs?: number;
  readonly batchSize?: number;
  readonly maxReports?: number;
}

/** 当前页面的桥;一次只允许一条(`apply` 重挂时旧的先撤)。 */
let active: { report(event: string, detail: Record<string, unknown>): void; dispose(): void } | undefined;

/** 本次页面已经发了多少条。 */
let sent = 0;

/** 没有安装桥时的后备 logger(console 后备)。 */
const fallbackLog = createLogger(undefined, 'dsh-invest/client');

/**
 * 安装浏览器诊断桥。
 *
 * 没有 logger 服务时仍然安装:`reportToHost` 还能用即时 POST,只是收不到
 * `ctx.logger` 的 warn/error。
 * @param source - `ctx.logger`。
 * @param options - 调度器与 fetch 注入。
 * @returns 撤销函数。
 */
export function installDiagnostics(source: unknown, options: DiagnosticsOptions = {}): () => void {
  active?.dispose();
  sent = 0;
  const fetchImpl = options.fetch ?? (typeof fetch === 'function' ? fetch : undefined);
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle: unknown) => { clearTimeout(handle as ReturnType<typeof setTimeout>); });
  const flushMs = options.flushMs ?? DEFAULT_FLUSH_MS;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const maxReports = options.maxReports ?? MAX_REPORTS;
  const queue: Record<string, unknown>[] = [];
  let timer: unknown;
  let disposed = false;
  let detachExporter: (() => void) | undefined;

  /** 发一条;失败吞掉。 */
  const post = (payload: Record<string, unknown>): void => {
    if (fetchImpl === undefined) return;
    let body: string;
    try {
      body = JSON.stringify(payload);
    } catch {
      return;
    }
    if (body.length > MAX_RECORD_BYTES) return;
    try {
      void fetchImpl('/dsh-invest/client-log', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...withSessionHeader() },
        body,
      }).catch(() => { /* 日志不是业务请求:失败就丢 */ });
    } catch {
      /* 没有 fetch / 被策略拒绝 */
    }
  };

  /** 冲一批队列。 */
  const flush = (): void => {
    timer = undefined;
    if (disposed) return;
    const room = Math.max(0, maxReports - sent);
    const batch = queue.splice(0, Math.min(batchSize, room));
    sent += batch.length;
    for (const line of batch) post(line);
    if (queue.length > 0) timer = setTimer(flush, flushMs);
  };

  /** 排一条 logger 记录。 */
  const enqueue = (record: Record<string, unknown>): void => {
    if (disposed || sent + queue.length >= maxReports) return;
    queue.push(record);
    if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
    if (timer === undefined) timer = setTimer(flush, flushMs);
  };

  const log = createLogger(source, 'dsh-invest/client');
  const holder = loggerSourceOf(source) as { exporter?: (exporter: unknown) => unknown } | undefined;
  if (holder !== undefined && typeof holder.exporter === 'function') {
    try {
      const dispose = holder.exporter({
        levels: { default: 1 },
        export: (message: { ts?: number; name?: string; type?: string; args?: unknown[] }) => {
          const level = message.type;
          if (level !== 'warn' && level !== 'error') return;
          if (typeof message.name !== 'string' || !message.name.startsWith('dsh-invest')) return;
          const args = redactValue(message.args ?? []);
          enqueue({
            kind: 'log',
            at: typeof message.ts === 'number' ? message.ts : Date.now(),
            level,
            name: message.name,
            message: formatArgs(message.args ?? []),
            ...(Array.isArray(args) ? { args } : {}),
          });
        },
      });
      detachExporter = disposerOf(dispose);
    } catch {
      /* 宿主 logger 拒绝注册 exporter:诊断退回即时事件 */
    }
  }

  const bridge = {
    report(event: string, detail: Record<string, unknown>): void {
      log.info(event, detail);
      if (sent >= maxReports) return;
      sent += 1;
      post({ kind: 'diag', at: Date.now(), event, ...detail });
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (timer !== undefined) {
        clearTimer(timer);
        timer = undefined;
      }
      try {
        detachExporter?.();
      } catch {
        /* exporter 已被宿主撤销 */
      }
      detachExporter = undefined;
      // 最后一批尽力发出去;失败也不重试。
      for (const line of queue.splice(0, queue.length)) post(line);
    },
  };
  active = bridge;
  return () => {
    if (active === bridge) active = undefined;
    bridge.dispose();
  };
}

/**
 * 上报一条客户端诊断。
 *
 * 已安装桥时走桥(记录 + 即时 POST);没有桥时退回 console 后备 + 一次性 POST,
 * 所以 `apply` 之前的早退路径也能留下证据。
 * @param event - 事件名,例如 `ws.error`、`display.received`。
 * @param detail - 附加字段,会被平铺进那一行 JSON。
 */
export function reportToHost(event: string, detail: Record<string, unknown> = {}): void {
  if (active !== undefined) {
    active.report(event, detail);
    return;
  }
  fallbackLog.info(event, detail);
  if (typeof fetch !== 'function') return;
  try {
    void fetch('/dsh-invest/client-log', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...withSessionHeader() },
      body: JSON.stringify({ kind: 'diag', at: Date.now(), event, ...detail }),
    }).catch(() => { /* 落盘链路不通时没有第二次机会 */ });
  } catch {
    /* 诊断口自己出错不能连累页面 */
  }
}


/** cordis 的 `effect()` 返回 `Disposable`;测试替身可能返回函数。两种都接。 */
function disposerOf(value: unknown): (() => void) | undefined {
  if (typeof value === 'function') return value as () => void;
  if (typeof value === 'object' && value !== null) {
    const dispose = (value as { dispose?: unknown }).dispose;
    if (typeof dispose === 'function') {
      return () => { void (dispose as () => unknown).call(value); };
    }
  }
  return undefined;
}

/** 长任务观察器只装一次。 */
let longTasksObserved = false;

/** LoAF 的脚本归属(结构类型:内核类型里还没有这一项)。 */
interface LoafScript {
  readonly invoker?: string;
  readonly sourceURL?: string;
  readonly sourceFunctionName?: string;
  readonly duration?: number;
}

/** 当前可见页面的 id(保活的隐藏页也带 `data-page`,取可见的那个)。 */
function visiblePageId(): string | undefined {
  for (const element of document.querySelectorAll('[data-page]')) {
    if (element instanceof HTMLElement && element.offsetWidth > 0) {
      return element.getAttribute('data-page') ?? undefined;
    }
  }
  return document.querySelector('[data-page]')?.getAttribute('data-page') ?? undefined;
}

/** 文件路径取末两段,便于在日志里认人。 */
function shortSource(url: string | undefined): string | undefined {
  if (url === undefined || url === '') return undefined;
  return url.replace(/^https?:\/\/[^/]+/, '').split('/').slice(-2).join('/');
}

/**
 * 观察 ≥1 秒的主线程长任务,各写一条诊断。
 *
 * 长任务只说「卡了多久」;LoAF 把那段阻塞归到具体脚本(invoker + 来源),用来区分
 * 是我们自己的表太重还是别的插件在跑。
 * @param thresholdMs - 低于它不记(默认 1000)。
 */
export function observeLongTasks(thresholdMs = 1000): void {
  if (longTasksObserved || typeof PerformanceObserver !== 'function') return;
  longTasksObserved = true;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration < thresholdMs) continue;
        const page = visiblePageId();
        reportToHost('ui.longtask', {
          ms: Math.round(entry.duration),
          ...(page === undefined ? {} : { page }),
        });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* 没有 longtask 的内核:少一条诊断,不影响页面 */
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & {
        readonly blockingDuration?: number;
        readonly renderStart?: number;
        readonly styleAndLayoutStart?: number;
        readonly scripts?: readonly LoafScript[];
      }>) {
        if (entry.duration < 500) continue;
        /*
         * 8 秒级的长帧在 LoAF 里常常没有脚本归属 —— 那是绘制/布局或 GC。把
         * render/style-layout 的起点记下来,才能分开「脚本跑满」与「排版跑满」。
         */
        const frameEnd = entry.startTime + entry.duration;
        // 没进入渲染阶段时这两个字段是 0,不能直接相减(会得到时间原点起的巨大值)。
        const inFrame = (at: number | undefined): at is number =>
          typeof at === 'number' && at >= entry.startTime && at <= frameEnd;
        const renderMs = inFrame(entry.renderStart) ? Math.round(frameEnd - entry.renderStart) : undefined;
        const layoutMs = inFrame(entry.styleAndLayoutStart) ? Math.round(frameEnd - entry.styleAndLayoutStart) : undefined;
        const scripts = (entry.scripts ?? [])
          .map((script) => ({
            fn: script.sourceFunctionName,
            src: shortSource(script.sourceURL),
            invoker: script.invoker,
            ms: Math.round(script.duration ?? 0),
          }))
          .filter((script) => script.ms > 0)
          .sort((left, right) => right.ms - left.ms)
          .slice(0, 3);
        reportToHost('ui.loaf', {
          ms: Math.round(entry.duration),
          blocking: Math.round(entry.blockingDuration ?? 0),
          ...(renderMs === undefined ? {} : { renderMs }),
          ...(layoutMs === undefined ? {} : { layoutMs }),
          ...(visiblePageId() === undefined ? {} : { page: visiblePageId() }),
          ...(scripts.length === 0 ? {} : { scripts }),
        });
      }
    }).observe({ type: 'long-animation-frame', buffered: true } as unknown as PerformanceObserverInit);
  } catch {
    /* 内核没有 LoAF:退回到只有长任务时长 */
  }
}

/** 重置桥与计数(只给测试用)。 */
export function resetDiagnosticsForTest(): void {
  active?.dispose();
  active = undefined;
  sent = 0;
}
