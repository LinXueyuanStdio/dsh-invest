/**
 * 每个工作区一份设置 + 一份行情的运行时。
 *
 * 这一层存在的理由是把「设置」与「依赖它的出站」绑在**同一个根**上:
 *
 * · 设置文件在 `<workspace>/.dsh-invest/settings.json`,工作区按会话解析;
 * · 行情缓存与更新检查都必须用**这个工作区**的代理/数据源配置;
 * · 改完设置后,下一次取行情要拿到按新配置建好的实例(否则代理或 baseUrl 的改动
 *   要重启宿主才生效)。
 *
 * 所以 feed 按根缓存,并用设置的**序列化签名**判断是否要重建。签名而不是「写设置
 * 时通知」:POST 与取行情是两条独立请求,轮询每秒都在发生;比较签名的成本是一次
 * 文件大小级别的字符串比较,而通知机制会在进程里引入一条容易漏掉的边。
 *
 * @module dsh-invest/host/settings/runtime
 */

import { join } from 'node:path';
import type { UpdateCheckResult } from '../../shared/about.ts';
import type { InvestSettings } from '../../shared/settings.ts';
import type { ExchangeVenueFactory, Venue } from '../feed/venues.ts';
import type { FetchImpl, HostFeed } from '../feed/index.ts';
import { createFetchJsonFor, createHostFeedFor } from '../feed/index.ts';
import { createBarsDiskCache, type BarsDiskCache } from '../feed/bars-cache.ts';
import { trafficMeterFor } from '../feed/meter.ts';
import { checkUpdate } from '../update/index.ts';
import type { WorkspaceHints } from '../workspace.ts';
import { createSettingsStore, type SettingsStore } from './store.ts';

/** 构造参数。 */
export interface InvestRuntimeOptions {
  /** 会话/工具 → 工作区根(与 `/chart` 用同一个解析器)。 */
  readonly resolveRoot: (hints: WorkspaceHints) => Promise<string>;
  /** 当前版本(检查更新用)。 */
  readonly currentVersion: string;
  /** 诊断出口。 */
  readonly warn?: (message: string) => void;
  /** 注入的出站读取面(测试);代理生效时不用它。 */
  readonly fetchImpl?: FetchImpl;
  /** 时钟(测试)。 */
  readonly now?: () => number;
  /** 当前注册表里的插件 venue(每次造 feed 时读)。 */
  readonly pluginVenues?: () => readonly Venue[];
  /** 交易所 Key 派生源的 venue 工厂(来自 `ctx.investExchanges`)。 */
  readonly exchangeVenueFor?: ExchangeVenueFactory;
  /** 注册表版本;它变了就必须重建 feed(插件可能比第一次取数晚注册)。 */
  readonly venueSignature?: () => string;
  /**
   * 按工作区根取落盘缓存实例。不给时这里按根自建一个 —— 但同一个根在进程里
   * 只应有**一份**写队列,所以有多个消费者(行情、NAV、盯盘)时由装配侧注入。
   */
  readonly diskCacheFor?: (root: string) => BarsDiskCache;
}

/** 运行时面。 */
export interface InvestRuntime {
  /** 本次请求所属工作区的设置存储。 */
  settings(hints?: WorkspaceHints): Promise<SettingsStore>;
  /** 读当前设置。 */
  read(hints?: WorkspaceHints): Promise<InvestSettings>;
  /** 规整并保存设置。 */
  write(raw: unknown, hints?: WorkspaceHints): Promise<InvestSettings>;
  /** 按当前设置造好的行情缓存(设置变了就重建)。 */
  feed(hints?: WorkspaceHints): Promise<HostFeed>;
  /** 用当前设置的代理检查更新。 */
  updateCheck(hints?: WorkspaceHints): Promise<UpdateCheckResult>;
}

/** 缓存的一条行情实例:签名相同才复用。 */
interface FeedEntry {
  readonly signature: string;
  readonly feed: HostFeed;
}

/**
 * 造一个运行时。
 * @param options - 见 {@link InvestRuntimeOptions}。
 * @returns 运行时。
 */
export function createInvestRuntime(options: InvestRuntimeOptions): InvestRuntime {
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const stores = new Map<string, SettingsStore>();
  const feeds = new Map<string, FeedEntry>();

  /** 根 → 设置存储(同一根必须共用同一个实例,否则内存缓存会互相覆盖)。 */
  const storeFor = (root: string): SettingsStore => {
    let store = stores.get(root);
    if (store === undefined) {
      store = createSettingsStore({ file: join(root, '.dsh-invest', 'settings.json'), warn });
      stores.set(root, store);
    }
    return store;
  };

  const settingsOf = async (hints: WorkspaceHints = {}): Promise<SettingsStore> =>
    storeFor(await options.resolveRoot(hints));

  const read = async (hints: WorkspaceHints = {}): Promise<InvestSettings> =>
    (await settingsOf(hints)).read();

  return {
    settings: settingsOf,
    read,

    async write(raw, hints = {}) {
      return (await settingsOf(hints)).write(raw);
    },

    async feed(hints = {}) {
      const root = await options.resolveRoot(hints);
      const store = storeFor(root);
      const settings = await store.read();
      const pluginVenues = options.pluginVenues?.() ?? [];
      /*
       * 签名带注册表版本:插件可能比第一次取数晚注册。只比较设置会让那次缓存
       * 一直缺一个 venue,直到用户改设置或重启 —— 表现是「装上了但没数据」。
       */
      const signature = `${JSON.stringify(settings)}\u0000${options.venueSignature?.() ?? ''}`;
      const cached = feeds.get(root);
      if (cached !== undefined && cached.signature === signature) return cached.feed;
      // 旧实例没有需要释放的定时器(超时是每次请求的 AbortSignal),直接换掉即可;
      // 它的 LRU 随对象一起回收。
      const feed = createHostFeedFor(settings, {
        ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
        pluginVenues,
        ...(options.exchangeVenueFor === undefined ? {} : { exchangeVenueFor: options.exchangeVenueFor }),
        /*
         * 缓存按**根**造,和 feed 同生命周期:换设置会换 feed,但缓存文件是工作区
         * 的资产,重建实例不该把它丢掉 —— 它只是个读写门面,不带内存状态。
         *
         * 注入优先:同一个根可能还有别的消费者(NAV 的 mark、盯盘的落盘),它们必须
         * 共用**同一个**实例,否则两份写队列会同时 rename 同一份文件。
         */
        diskCache: options.diskCacheFor?.(root)
          ?? createBarsDiskCache({ root: join(root, '.dsh-invest', 'cache'), warn }),
        // 计量按根共享:即使 feed 因为设置变化重建,`/health` 看到的还是同一份窗口。
        meter: trafficMeterFor(root),
        warn,
      });
      feeds.set(root, { signature, feed });
      return feed;
    },

    async updateCheck(hints = {}) {
      const settings = await read(hints);
      return checkUpdate({
        current: options.currentVersion,
        fetchJson: createFetchJsonFor(settings, {
          ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
          warn,
        }),
        ...(options.now === undefined ? {} : { now: options.now }),
      });
    },
  };
}
