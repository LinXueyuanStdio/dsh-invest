/**
 * 任务目录的可观察 store。
 *
 * ## 为什么不是页面里的 useEffect + 乐观更新
 *
 * 宿主的 `domain/changed` 是唯一的“写已落地”信号。页面订阅 SSE,收到后**重读**
 * 整份目录;写被拒时没有事件,界面自然保留旧值。这样不存在“先画成功、失败再回滚”
 * 的中间态,也不需要每个动作各写一份回滚逻辑。
 *
 * @module dsh-invest-schedule/client/store
 */

import { SCHEDULE_ROUTE_PREFIX } from '../shared/constants.ts';
import type { ScheduleHandlerInfo, ScheduleTaskView } from '../shared/schedule.ts';
import type { EventSourceInfo } from '../shared/event-alert.ts';
import type { DeclaredScheduleSummary } from '../shared/declared.ts';
import { createScheduleApi, type ScheduleApi } from './api.ts';

/** 目录快照。 */
export interface ScheduleSnapshot {
  readonly status: 'loading' | 'ready' | 'error';
  readonly tasks: readonly ScheduleTaskView[];
  readonly handlers: readonly ScheduleHandlerInfo[];
  /** 事件提醒可用的源。 */
  readonly sources: readonly EventSourceInfo[];
  /** 应用内置的周期任务。 */
  readonly declared: readonly DeclaredScheduleSummary[];
  /** 任务存储是否就绪；false 时任务区只显示说明。 */
  readonly storage: boolean;
  /** 读失败时的说明;成功时为 undefined。 */
  readonly error?: string;
  /** 每次成功重读自增;详情用它判断要不要重取 runs。 */
  readonly revision: number;
}

const INITIAL: ScheduleSnapshot = {
  status: 'loading',
  tasks: [],
  handlers: [],
  sources: [],
  declared: [],
  storage: true,
  revision: 0,
};

/** 一个可观察的任务目录。 */
export class ScheduleStore {
  private snapshot: ScheduleSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly api: ScheduleApi;
  private source: EventSource | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private inFlight = false;
  private pending = false;
  private disposed = false;

  /**
   * @param api - HTTP 客户端;测试可替换。
   */
  constructor(api: ScheduleApi = createScheduleApi()) {
    this.api = api;
  }

  /** 订阅快照变化。 */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** 当前快照。 */
  getSnapshot = (): ScheduleSnapshot => this.snapshot;

  /** 开始订阅变更并拉第一份目录。 */
  start(): void {
    if (this.disposed) return;
    this.openEvents();
    void this.refresh();
  }

  /** 重读目录;并发调用合并成一次,后到的请求排一次重跑。 */
  refresh(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.inFlight) {
      this.pending = true;
      return Promise.resolve();
    }
    this.inFlight = true;
    const run = async (): Promise<void> => {
      do {
        this.pending = false;
        const result = await this.api.list('all');
        if (this.disposed) return;
        if (result.ok) {
          this.publish({
            status: 'ready',
            tasks: result.value.tasks,
            handlers: result.value.handlers,
            sources: result.value.sources ?? [],
            declared: result.value.declared,
            storage: result.value.storage !== false,
            revision: this.snapshot.revision + 1,
          });
        } else {
          this.publish({
            ...this.snapshot,
            status: 'error',
            error: result.message,
            revision: this.snapshot.revision + 1,
          });
        }
      } while (this.pending && !this.disposed);
    };
    return run().finally(() => {
      this.inFlight = false;
    });
  }

  /** 停止事件订阅;页面卸载时调用。 */
  dispose(): void {
    this.disposed = true;
    this.source?.close();
    this.source = undefined;
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.listeners.clear();
  }

  private publish(next: ScheduleSnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* 订阅者抛错不影响目录 */
      }
    }
  }

  private openEvents(): void {
    if (this.source !== undefined) return;
    if (typeof EventSource === 'undefined') return;
    try {
      const source = new EventSource(`${SCHEDULE_ROUTE_PREFIX}/events`);
      source.addEventListener('changed', () => { void this.refresh(); });
      source.onerror = () => {
        // 404/网关未就绪时 EventSource 不会重试;关掉后按固定间隔重开。
        source.close();
        if (this.source === source) this.source = undefined;
        if (this.disposed) return;
        if (this.retryTimer !== undefined) return;
        this.retryTimer = setTimeout(() => {
          this.retryTimer = undefined;
          if (!this.disposed) {
            this.openEvents();
            void this.refresh();
          }
        }, 5_000);
        (this.retryTimer as { unref?: () => void }).unref?.();
      };
      this.source = source;
    } catch {
      this.source = undefined;
    }
  }
}
