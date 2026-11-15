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

import { FeedError } from '../../feed/index.ts';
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
   * 没有它，一条永远不 ready 的连接会让 `subscribe()` 永久 pending。超时按**这次
   * 订阅的失败**处理：关掉半开的连接并把它 reject 给调用方；Hub 的退避链只覆盖
   * 「ready 之后帧流断掉」的情况，不会接手 ready 之前的失败。调用方收到错误后自行
   * 决定退路（浏览器 `market-stream` 回退轮询，服务端盯盘同样回退轮询）。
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
  const opening = new Map<string, { readonly venue: string; readonly promise: Promise<Slot> }>();
  /**
   * slotKey 的代次：`closeVenue` / `closeAll` 让在途建连作废。
   *
   * 没有它，releaseVenue 之后才 resolve 的 connect 会把 slot 重新写回表里 —— 一条
   * 已卸载 venue 的连接就此复活，Hub 还会为它建一个指向撤销 manifest 的 topic。
   */
  const generations = new Map<string, number>();
  const generationOf = (slotKey: string): number => generations.get(slotKey) ?? 0;
  const bumpGeneration = (slotKey: string): void => { generations.set(slotKey, generationOf(slotKey) + 1); };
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
          const generation = generationOf(slotKey);
          const created = open(venue, connKey, specs, slotKey).then((fresh) => {
            /*
             * 代次在 `await` 期间变了：这条连接是在旧 manifest 下建的，不能写回
             * slots（那会让 closeVenue 之后 resolve 的建连「复活」），也不能把
             * driver 交给 Hub 启动帧泵。关掉它，把这次订阅折成 not-covered。
             */
            if (generationOf(slotKey) !== generation) {
              fresh.controller.abort();
              void fresh.driver.close().catch(() => {});
              throw new FeedError('not-covered', `venue ${venue} 已卸载，取消它在途的建连`);
            }
            slots.set(slotKey, fresh);
            options.onDriver?.(slotKey, fresh.driver);
            return fresh;
          });
          const promise = created.finally(() => {
            // 只清自己这一条：closeVenue 之后可能已经有一条新的 in-flight。
            if (opening.get(slotKey)?.promise === promise) opening.delete(slotKey);
          });
          pending = { venue, promise };
          opening.set(slotKey, pending);
        }
        slot = await pending.promise;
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
      const generation = generationOf(slotKey);
      const fresh = await open(slot.venue, slot.connKey, specs, slotKey);
      /*
       * 重连的 await 期间 venue 被卸载了：不要把它写回这条 slot。
       *
       * 两道判据都要：`closeVenue` 会把 slot 从表里删掉（`slots.get` 变 undefined），
       * 而 `closeAll`/在途代次只改代次。只查代次会漏掉「删除」，只查存在性会漏掉
       * 「同一个 key 又被新 slot 顶上」。
       */
      if (generationOf(slotKey) !== generation || slots.get(slotKey) !== slot) {
        fresh.controller.abort();
        await fresh.driver.close().catch(() => {});
        return undefined;
      }
      for (const spec of specs) fresh.driver.subscribe(spec);
      slot.driver = fresh.driver;
      slot.controller = fresh.controller;
      options.onDriver?.(slotKey, fresh.driver);
      return fresh.driver;
    },

    async closeAll() {
      /*
       * 在途建连**和**在表里的 slot 都要作废：只清 opening 时，正在 reconnect 的
       * 那条会拿着旧代次穿过检查，把刚清空的 slot 又接回去。
       */
      for (const slotKey of opening.keys()) bumpGeneration(slotKey);
      for (const slot of slots.values()) bumpGeneration(slot.key);
      opening.clear();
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
      /*
       * 先作废这个 venue 的在途建连，再关已经在表里的。两件事的判据是 venue 而不是
       * slotKey：在途的 slot 还没写进 `slots`，只能从 `opening` 的登记里认。
       */
      for (const [slotKey, entry] of [...opening]) {
        if (entry.venue !== venue) continue;
        bumpGeneration(slotKey);
        // 清掉登记：卸载后同一 venue 再订阅要另起一条，不能加入这条注定被关的连接。
        opening.delete(slotKey);
      }
      /*
       * 已经在表里的 key 也要 bump：`reconnect` 的 `await open` 期间 `slots` 里
       * 还留着旧 slot（它要等 open 回来才换 driver），不 bump 的话代次检查永远
       * 相等 —— 卸载后重连成功，一条已撤销 venue 的连接就被写回去了。
       */
      for (const slot of targets) bumpGeneration(slot.key);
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
