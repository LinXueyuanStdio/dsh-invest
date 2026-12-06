/**
 * 价格预警目录的可观察 store。
 *
 * 运行时状态不落盘，所以列表在可见时按 10 秒轮询（见设计 §5.2）；写操作成功后
 * 立即重读，不做乐观更新。
 *
 * @module dsh-invest-schedule/client/price-alert-store
 */

import type { InvestAlertsApi } from 'dsh-invest/client/service';
import type { PriceAlertView } from '../shared/price-alert.ts';
import { createPriceAlertApi, type PriceAlertApi } from './price-alert-api.ts';

/** 快照。 */
export interface PriceAlertSnapshot {
  readonly status: 'loading' | 'ready' | 'error';
  readonly alerts: readonly PriceAlertView[];
  readonly error?: string;
  /** 每次成功重读自增；详情用它判断要不要重取。 */
  readonly revision: number;
}

const INITIAL: PriceAlertSnapshot = { status: 'loading', alerts: [], revision: 0 };

/** 轮询间隔。 */
export const PRICE_ALERT_POLL_MS = 10_000;

/** 价格预警目录。 */
export class PriceAlertStore {
  private snapshot: PriceAlertSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight = false;
  private pending = false;
  private disposed = false;
  private stopAlerts: (() => void) | undefined;
  private pushTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly api: PriceAlertApi = createPriceAlertApi()) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): PriceAlertSnapshot => this.snapshot;

  /** 开始首读与轮询。 */
  start(): void {
    if (this.disposed || this.timer !== undefined) return;
    void this.refresh();
    this.timer = setInterval(() => { void this.refresh(); }, PRICE_ALERT_POLL_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }

  /**
   * 接上 mux `alerts` 推送：事件只负责「叫醒」，真正的内容仍走 HTTP 重读。
   * 没有端口时返回 no-op；轮询继续作为兜底。
   * @param alerts - `ctx.invest.alerts`；缺席或没有端口时保持轮询。
   * @returns 断开器。
   */
  connect(alerts: InvestAlertsApi | undefined): () => void {
    this.stopAlerts?.();
    this.stopAlerts = undefined;
    if (alerts === undefined) return () => {};
    const stop = alerts.subscribe({}, {
      onAlert: () => { this.scheduleRefresh(); },
    });
    if (stop === undefined) return () => {};
    this.stopAlerts = stop;
    return () => {
      if (this.stopAlerts !== stop) return;
      this.stopAlerts = undefined;
      stop();
    };
  }

  /** 推送可能连发几帧；合并成一次重读。 */
  private scheduleRefresh(): void {
    if (this.disposed) return;
    if (this.pushTimer !== undefined) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = undefined;
      void this.refresh();
    }, 120);
  }

  /** 重读；并发调用合并。 */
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
            alerts: result.value.alerts,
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
    return run().finally(() => { this.inFlight = false; });
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    if (this.pushTimer !== undefined) clearTimeout(this.pushTimer);
    this.pushTimer = undefined;
    this.stopAlerts?.();
    this.stopAlerts = undefined;
    this.listeners.clear();
  }

  private publish(next: PriceAlertSnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        /* 订阅者抛错不影响目录 */
      }
    }
  }
}
