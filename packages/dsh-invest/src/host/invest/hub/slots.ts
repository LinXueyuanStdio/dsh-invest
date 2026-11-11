/**
 * Hub 的 slot 表：`connKey` → 一条物理连接。
 *
 * 引用计数、0→1 建连、1→0 宽限、按连接退订都在这里；provider 的驱动里没有定时器。
 * 时间全部注入（`schedule`），测试可以用假时钟把宽限与关闭钉死。
 *
 * @module dsh-invest/host/invest/hub/slots
 */

import type { EgressPort } from '../../../shared/invest/manifest.ts';
import type { ConnectionDriver, ConnectionInit, ConnectionSocket, StreamSpec } from '../../../shared/invest/stream.ts';

/** 一条 slot 的公开统计。 */
export interface SlotStats {
  readonly connKey: string;
  readonly refs: number;
  readonly closing: boolean;
}

/** 造 slot 表的入参。 */
export interface SlotOptions {
  connect(init: ConnectionInit): Promise<ConnectionDriver>;
  port: EgressPort;
  schedule(fn: () => void, ms: number): () => void;
  /** 1→0 后多久关连接；缺省 30 秒。 */
  readonly graceMs?: number;
  /** 连接 ready 后回调（Hub 用它启动帧泵）。 */
  onDriver?(connKey: string, driver: ConnectionDriver): void;
  /** 核心提供的 WebSocket 工厂；原样透传给 `connect(init)`。 */
  readonly openSocket?: (url: string, opts?: { readonly workspace?: string }) => Promise<ConnectionSocket> | ConnectionSocket;
}

/** slot 表。 */
export interface SlotTable {
  subscribe(connKey: string, specs: readonly StreamSpec[], slotKey?: string): Promise<{ stop(): void }>;
  stats(): readonly SlotStats[];
  /** 当前引用数；重连前 Hub 用它判断还有没有人要。 */
  refs(slotKey: string): number;
  /** 断开旧驱动、按当前 spec 集合重连一次（Hub 的退避链调用）。 */
  reconnect(slotKey: string): Promise<ConnectionDriver | undefined>;
  /** 关闭全部 slot（Hub 释放时调用）。 */
  closeAll(): Promise<void>;
}

/** 一条 slot。 */
interface Slot {
  /** 物理连接键；不同工作区可不同。 */
  readonly key: string;
  /** provider 的 connKey（facet 查找用）。 */
  readonly connKey: string;
  driver: ConnectionDriver;
  controller: AbortController;
  readonly specs: Map<string, StreamSpec>;
  refs: number;
  closing: boolean;
  cancelClose?: () => void;
}

const DEFAULT_GRACE_MS = 30_000;

/**
 * 造一个 slot 表。
 * @param options - 连接工厂、端口、定时器与宽限。
 * @returns slot 表。
 */
export function createSlotTable(options: SlotOptions): SlotTable {
  const slots = new Map<string, Slot>();
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS;

  return {
    async subscribe(connKey, specs, slotKey = connKey) {
      let slot = slots.get(slotKey);
      if (slot === undefined) {
        const controller = new AbortController();
        const driver = await options.connect({
          connKey,
          specs,
          port: options.port,
          signal: controller.signal,
          ...(options.openSocket === undefined ? {} : {
            openSocket: (url: string) => options.openSocket!(url, { workspace: specs[0]?.workspace }),
          }),
        });
        await driver.ready;
        slot = { key: slotKey, connKey, driver, controller, specs: new Map(), refs: 0, closing: false };
        slots.set(slotKey, slot);
        options.onDriver?.(slotKey, driver);
      } else if (slot.cancelClose !== undefined) {
        // 宽限内回来：取消关闭，连接原样复用。
        slot.cancelClose();
        slot.cancelClose = undefined;
        slot.closing = false;
      }

      slot.refs += 1;
      for (const spec of specs) {
        slot.specs.set(spec.key, spec);
        slot.driver.subscribe(spec);
      }

      const subscribed = slot;
      let active = true;
      return {
        stop() {
          if (!active) return;
          active = false;
          subscribed.refs -= 1;
          for (const spec of specs) {
            subscribed.specs.delete(spec.key);
            subscribed.driver.unsubscribe?.(spec);
          }
          if (subscribed.refs > 0 || subscribed.closing) return;
          subscribed.closing = true;
          subscribed.cancelClose = options.schedule(() => {
            subscribed.cancelClose = undefined;
            if (subscribed.refs > 0 || slots.get(connKey) !== subscribed) return;
            subscribed.controller.abort();
            void subscribed.driver.close().finally(() => {
              if (slots.get(connKey) === subscribed) slots.delete(connKey);
            });
          }, graceMs);
        },
      };
    },

    stats() {
      return [...slots.values()].map((slot) => ({
        connKey: slot.connKey,
        refs: slot.refs,
        closing: slot.closing,
      }));
    },

    refs(slotKey) {
      return slots.get(slotKey)?.refs ?? 0;
    },

    async reconnect(slotKey) {
      const slot = slots.get(slotKey);
      if (slot === undefined) return undefined;
      slot.cancelClose?.();
      slot.cancelClose = undefined;
      slot.closing = false;
      slot.controller.abort();
      await slot.driver.close().catch(() => {});
      if (slots.get(slotKey) !== slot) return undefined;
      const controller = new AbortController();
      const specs = [...slot.specs.values()];
      const driver = await options.connect({
        connKey: slot.connKey,
        specs,
        port: options.port,
        signal: controller.signal,
        ...(options.openSocket === undefined ? {} : {
          openSocket: (url: string) => options.openSocket!(url, { workspace: specs[0]?.workspace }),
        }),
      });
      await driver.ready;
      for (const spec of slot.specs.values()) driver.subscribe(spec);
      slot.driver = driver;
      slot.controller = controller;
      options.onDriver?.(slotKey, driver);
      return driver;
    },

    async closeAll() {
      const all = [...slots.values()];
      slots.clear();
      await Promise.all(all.map(async (slot) => {
        slot.cancelClose?.();
        slot.controller.abort();
        await slot.driver.close();
      }));
    },
  };
}
