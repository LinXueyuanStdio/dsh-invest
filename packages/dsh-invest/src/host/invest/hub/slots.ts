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
  /**
   * `driver.ready` 的上限。
   *
   * 没有它，一条永远不 ready 的连接会让 `subscribe()` 永久 pending：既不报错，
   * 也不进重连链，调用方只能看到「一直 connecting」。超时按一次失败处理，
   * 由 Hub 的退避链接手。
   */
  readonly readyTimeoutMs?: number;
  /** 核心提供的 WebSocket 工厂；原样透传给 `connect(init)`。 */
  readonly openSocket?: (url: string, opts?: { readonly workspace?: string }) => Promise<ConnectionSocket> | ConnectionSocket;
}

/** slot 表。 */
export interface SlotTable {
  subscribe(connKey: string, specs: readonly StreamSpec[], slotKey?: string, venue?: string): Promise<{ stop(): void }>;
  stats(): readonly SlotStats[];
  /** 当前引用数；重连前 Hub 用它判断还有没有人要。 */
  refs(slotKey: string): number;
  /** 这个 slot 目前被订阅的 topic 键；Hub 用它把状态广播收窄到本连接。 */
  topicKeys(slotKey: string): readonly string[];
  /** 断开旧驱动、按当前 spec 集合重连一次（Hub 的退避链调用）。 */
  reconnect(slotKey: string): Promise<ConnectionDriver | undefined>;
  /** 关闭全部 slot（Hub 释放时调用）。 */
  closeAll(): Promise<void>;
  /**
   * 关掉一个 venue 的全部 slot，返回它承载过的 topic 键。
   *
   * provider 卸载后这些连接已经无主：不关的话帧泵还挂在旧 driver 上，
   * `facets` 也还留着一条指向已撤销 manifest 的切面。
   */
  closeVenue(venue: string): Promise<readonly string[]>;
}

/** 一条 slot。 */
interface Slot {
  /** 物理连接键：工作区 + connKey。 */
  readonly key: string;
  /** provider 的 connKey（facet 查找用）。 */
  readonly connKey: string;
  /** 建连时带回的 venue；状态广播与 facet 查找按它区分同名 connKey。 */
  readonly venue: string;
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
  /** in-flight 的建连：同一个 slotKey 的并发订阅必须等同一条 promise。 */
  const opening = new Map<string, Promise<Slot>>();
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS;
  // 0 = 不设上限。生产装配（Hub）会显式给一个值；纯单元测试不需要多一个定时器。
  const readyTimeoutMs = options.readyTimeoutMs ?? 0;

  /** `driver.ready` 带超时；超时或失败都要把半开的连接关掉，否则它会留在上游。 */
  const waitReady = async (driver: ConnectionDriver, controller: AbortController): Promise<void> => {
    if (readyTimeoutMs <= 0) {
      await driver.ready;
      return;
    }
    let cancel: (() => void) | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      cancel = options.schedule(() => {
        reject(new Error(`连接在 ${readyTimeoutMs}ms 内没有 ready`));
      }, readyTimeoutMs);
    });
    try {
      await Promise.race([driver.ready, timeout]);
    } catch (error) {
      controller.abort();
      await driver.close().catch(() => {});
      throw error;
    } finally {
      cancel?.();
    }
  };

  const open = async (venue: string, connKey: string, specs: readonly StreamSpec[], slotKey: string): Promise<Slot> => {
    const controller = new AbortController();
    const driver = await options.connect({
      venue,
      connKey,
      specs,
      port: options.port,
      signal: controller.signal,
      ...(options.openSocket === undefined ? {} : {
        openSocket: (url: string) => options.openSocket!(url, { workspace: specs[0]?.workspace }),
      }),
    });
    await waitReady(driver, controller);
    return { key: slotKey, venue, connKey, driver, controller, specs: new Map(), refs: 0, closing: false };
  };

  return {
    async subscribe(connKey, specs, slotKey = connKey, venue = '') {
      let slot = slots.get(slotKey);
      if (slot !== undefined && slot.closing && slot.cancelClose === undefined) {
        // 宽限已过、close 正在路上：等它收尾，别把订阅挂到一条正在关的连接上。
        await slot.driver.close().catch(() => {});
        if (slots.get(slotKey) === slot) slots.delete(slotKey);
        slot = undefined;
      }
      if (slot === undefined) {
        /*
         * 两个页面同时订阅同一个 connKey 时，两边都会走到这里。没有 in-flight
         * 登记就会各开一条物理连接，后写进 slots 的那条把前一条**覆盖**掉 ——
         * 前一条从此没人能关，pump 还在往里灌帧。所以建连本身要去重。
         */
        let pending = opening.get(slotKey);
        if (pending === undefined) {
          pending = open(venue, connKey, specs, slotKey)
            .then((created) => {
              slots.set(slotKey, created);
              options.onDriver?.(slotKey, created.driver);
              return created;
            })
            .finally(() => opening.delete(slotKey));
          opening.set(slotKey, pending);
        }
        slot = await pending;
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

    topicKeys(slotKey) {
      const slot = slots.get(slotKey);
      return slot === undefined ? [] : [...slot.specs.keys()];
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
      const fresh = await open(slot.venue, slot.connKey, specs, slotKey);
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

    async closeVenue(venue) {
      const targets = [...slots.values()].filter((slot) => slot.venue === venue);
      const keys = targets.flatMap((slot) => [...slot.specs.keys()]);
      for (const slot of targets) {
        slot.cancelClose?.();
        slot.controller.abort();
        slots.delete(slot.key);
      }
      await Promise.all(targets.map((slot) => slot.driver.close().catch(() => {})));
      return keys;
    },
  };
}
