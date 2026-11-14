/**
 * Hub 的 slot 表：`slotKey`（工作区 + `connKey`）→ 一条物理连接。
 *
 * 引用计数、0→1 建连、1→0 宽限、按连接退订都在这里；provider 的驱动里没有定时器。
 * 时间全部注入（`schedule`），测试可以用假时钟把宽限与关闭钉死。
 *
 * 引用计数分两层：slot 的 `refs` 是订阅者数，`specs` 里还有**每个订阅**自己的
 * refs —— 两个标签页订阅同一标的时，先走的那个不能退订上游还在用的频道。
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
  /** 连接 ready 后回调（Hub 用它启动帧泵）；参数是 slotKey。 */
  onDriver?(slotKey: string, driver: ConnectionDriver): void;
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
  /** 物理连接键：工作区 + connKey。 */
  readonly key: string;
  /** provider 的 connKey（facet 查找用）。 */
  readonly connKey: string;
  driver: ConnectionDriver;
  controller: AbortController;
  /** topic key → 还在用这个频道的订阅数。 */
  readonly specs: Map<string, { readonly spec: StreamSpec; refs: number }>;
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

  const open = async (connKey: string, specs: readonly StreamSpec[], slotKey: string): Promise<Slot> => {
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
    return { key: slotKey, connKey, driver, controller, specs: new Map(), refs: 0, closing: false };
  };

  return {
    async subscribe(connKey, specs, slotKey = connKey) {
      let slot = slots.get(slotKey);
      if (slot !== undefined && slot.closing && slot.cancelClose === undefined) {
        // 宽限已过、close 正在路上：等它收尾，别把订阅挂到一条正在关的连接上。
        await slot.driver.close().catch(() => {});
        if (slots.get(slotKey) === slot) slots.delete(slotKey);
        slot = undefined;
      }
      if (slot === undefined) {
        slot = await open(connKey, specs, slotKey);
        slots.set(slotKey, slot);
        options.onDriver?.(slotKey, slot.driver);
      } else if (slot.cancelClose !== undefined) {
        // 宽限内回来：取消关闭，连接原样复用。
        slot.cancelClose();
        slot.cancelClose = undefined;
        slot.closing = false;
      }

      slot.refs += 1;
      for (const spec of specs) {
        const existing = slot.specs.get(spec.key);
        if (existing === undefined) {
          slot.specs.set(spec.key, { spec, refs: 1 });
          slot.driver.subscribe(spec);
        } else {
          existing.refs += 1;
        }
      }

      const subscribed = slot;
      let active = true;
      return {
        stop() {
          if (!active) return;
          active = false;
          subscribed.refs -= 1;
          for (const spec of specs) {
            const entry = subscribed.specs.get(spec.key);
            if (entry === undefined) continue;
            entry.refs -= 1;
            if (entry.refs > 0) continue;
            subscribed.specs.delete(spec.key);
            subscribed.driver.unsubscribe?.(entry.spec);
          }
          if (subscribed.refs > 0 || subscribed.closing) return;
          subscribed.closing = true;
          subscribed.cancelClose = options.schedule(() => {
            subscribed.cancelClose = undefined;
            if (subscribed.refs > 0 || slots.get(subscribed.key) !== subscribed) return;
            subscribed.controller.abort();
            void subscribed.driver.close().finally(() => {
              if (slots.get(subscribed.key) === subscribed) slots.delete(subscribed.key);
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
      const specs = [...slot.specs.values()].map((entry) => entry.spec);
      const fresh = await open(slot.connKey, specs, slotKey);
      for (const spec of specs) fresh.driver.subscribe(spec);
      slot.driver = fresh.driver;
      slot.controller = fresh.controller;
      options.onDriver?.(slotKey, fresh.driver);
      return fresh.driver;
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
