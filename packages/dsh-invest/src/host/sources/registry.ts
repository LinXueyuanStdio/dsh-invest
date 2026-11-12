/**
 * 数据源注册表(内置源 + 插件源)。
 *
 * 这一层有两副面孔,刻意分开:
 *
 *  · **元数据**(`list()`):设置页/动态分组看的、可以过 wire 的那一份;
 *  · **venue**(`venues()`):HostFeed 取数用的、带 `request` / `parse` 的那一份。
 *
 * 合成一份会让 `JSON.stringify` 把函数静默丢掉 —— 表现是「看得见源、取不到数」。
 * 所以注册时传的是完整 `Venue`,投影由 {@link venueInfoOf} 做,浏览器永远拿不到函数。
 *
 * 注册表的形状沿用 `shared/registry.ts` 的三条纪律(同 id 拒绝 / disposer 身份检查 /
 * 订阅者隔离),但这里没有订阅者:唯一需要「变化」的消费者是 HostFeed 的缓存签名。
 *
 * @module dsh-invest/host/sources/registry
 */

import { BUILTIN_PROVIDERS } from '../../shared/settings.ts';
import { sanitizePluginIcon, type PluginSourceInfo, type ProviderVenueInfo } from '../../shared/sources.ts';
import { normalizeVenueClock } from '../../shared/venue-clock.ts';
import type { Venue } from '../feed/venues.ts';
import type { VenueStream } from '../feed/streams.ts';

/**
 * 注册一条插件源的入参。
 *
 * `venue` 是 host-only 的:它不仅带元数据,还带 `request` / `parse` / `accepts`。
 * 类型上把 wire 的 `venue` 排除掉,是为了让「把元数据当 venue 传进来」变成编译错误。
 */
export interface SourceRegistration {
  /** 纯数据;wire 直接发它。 */
  readonly descriptor: Omit<PluginSourceInfo, 'venue'>;
  /** host-only 的行为;与描述符同一份 id。 */
  readonly venue?: Venue;
  /**
   * 这个源的 WebSocket 推送描述(可选)。
   *
   * 与 `venue` 同一份 id:没有它时 HostFeed 只走 HTTP 轮询 —— 猜一个频道比慢
   * 一拍更坏,所以推送必须由源的作者明确声明。
   */
  readonly stream?: VenueStream;
  /**
   * 这个源有长连接能力、但**不能**投影成旧 `VenueStream`（M3 的 `connect()` 驱动）。
   * 元数据里的 `capabilities.stream` 读它；`streams()` 仍然只返回旧形状。
   */
  readonly streamCapable?: boolean;
}

/**
 * `ctx.invest` 的只读投影面。
 *
 * 运行时是插件 venue 的权威；注册表只在**读取时**把它的投影并进来，
 * 于是老的 `list()/venues()/streams()` 仍然可用，却不再有第二份写入。
 */
export interface SourceProjector {
  /** 当前所有 manifest 反投影出的旧形状。 */
  sources(): readonly SourceRegistration[];
  /** 当前占用的 id（直接注册侧做撞车检查）。 */
  ids(): readonly string[];
  /** 任何注册/替换/撤销都变；并进 `signature()` 让 HostFeed 的缓存失效。 */
  revision(): number;
}

/** 注册表面;插件通过 `ctx.investSources` 拿到它。 */
export interface InvestSourcesRegistry {
  /**
   * 注册一个数据源;返回幂等 disposer。
   * @param source - 展示信息 + 可选的 venue。
   * @returns 撤销注册。
   */
  register(source: SourceRegistration): () => void;
  /**
   * 当前注册的条目(快照,`venue` 只有元数据)。
   *
   * 顺序是「直接注册的条目在前，`ctx.invest` 的投影在后」；本层不按 `order` 排序
   * （排序是展示层/消费者的决定，且换序会改变 `createVenues` 的去重结果）。
   */
  list(): readonly PluginSourceInfo[];
  /** 当前的插件 venue(host 内部取数用,含函数)。 */
  venues(): readonly Venue[];
  /** 当前的插件推送描述(与 `venues()` 同一批注册)。 */
  streams(): readonly VenueStream[];
  /** 注册表版本;每次注册/注销、以及投影 revision 变化都会变，HostFeed 的缓存签名读它。 */
  signature(): string;
  /**
   * 接上 `ctx.invest` 的投影。
   *
   * 只能接一次；attach 时若投影里的 id 与直接注册的条目撞车，直接抛错
   * （静默去重会让其中一个源永远不出现）。
   */
  attach(projector: SourceProjector): void;
  /** 直接注册的 id（不含投影）；运行时用它做反向撞车检查。 */
  directEntries(): readonly string[];
}

/** 注册表内部的一行:两份投影共用同一份事实。 */
interface Entry {
  readonly info: PluginSourceInfo;
  readonly venue?: Venue;
  readonly stream?: VenueStream;
}

/**
 * `Venue` → 可过 wire 的元数据。
 * @param venue - 插件 venue。
 * @param descriptor - 源描述符（展示名等）。
 * @returns 只含标量与数组的投影。
 */
function venueInfoOf(
  venue: Venue,
  descriptor: Omit<PluginSourceInfo, 'venue'>,
  hasStream: boolean,
): ProviderVenueInfo {
  const clock = normalizeVenueClock(venue.clock);
  const enumerate = venue.symbols !== undefined
    || (venue.symbolsRequest !== undefined && venue.parseSymbols !== undefined);
  return {
    id: venue.id,
    timeframes: [...venue.timeframes],
    maxLimit: venue.maxLimit,
    displayName: descriptor.label,
    ...(descriptor.marketType === undefined ? {} : { marketType: descriptor.marketType }),
    ...(venue.requiresApiKey === true ? { requiresApiKey: true } : {}),
    ...(clock === undefined ? {} : { clock }),
    ...(venue.symbolIcon === undefined || venue.symbolIcon.trim() === ''
      ? {}
      : { symbolIcon: venue.symbolIcon }),
    /*
     * `symbolInfo` 不能只看目录:长桥没有目录,但 `clockOf` 能回答「这个标的的
     * 时区/时段」,而 Vela 的 session 功能只认 `getSymbolInfo()` 的返回值。
     */
    capabilities: {
      enumerate,
      stream: hasStream,
      symbolInfo: enumerate || clock !== undefined || venue.clockOf !== undefined,
    },
  };
}

/**
 * 注册项 → 可过 wire 的元数据。
 * @param source - 描述符 + 可选 venue。
 * @returns 只含标量与数组的投影。
 */
export function sourceInfoOf(source: SourceRegistration): PluginSourceInfo {
  const { descriptor, venue } = source;
  const { icon: rawIcon, ...rest } = descriptor;
  const icon = sanitizePluginIcon(rawIcon);
  return {
    ...rest,
    id: descriptor.id.trim(),
    ...(icon === undefined ? {} : { icon }),
    ...(venue === undefined
      ? {}
      : { venue: venueInfoOf(venue, descriptor, source.stream !== undefined || source.streamCapable === true) }),
  };
}

/** 造一个注册表。 */
export function createSourceRegistry(): InvestSourcesRegistry {
  const entries = new Map<string, Entry>();
  /** 单调递增。内容相同的重新注册也需要让旧 Feed 失效,所以不用内容 hash。 */
  let revision = 0;
  let projector: SourceProjector | undefined;

  const projected = (): readonly SourceRegistration[] => projector?.sources() ?? [];

  return {
    register(source) {
      const { descriptor, venue, stream } = source;
      const id = descriptor.id.trim();
      if (id === '') throw new Error('数据源 id 不能为空');
      if (entries.has(id)) throw new Error(`数据源 ${id} 已经注册`);
      if (projector?.ids().includes(id) === true) throw new Error(`数据源 ${id} 已经注册`);
      const label = descriptor.label;
      if (label === undefined || typeof label.zh !== 'string' || typeof label.en !== 'string'
        || label.zh.trim() === '' || label.en.trim() === '') {
        throw new Error(`数据源 ${id} 的 label 必须双语且非空`);
      }
      if (stream !== undefined) {
        if (venue === undefined) throw new Error(`数据源 ${id} 注册了推送却没有 venue`);
        if (stream.id !== venue.id) {
          throw new Error(`数据源 ${id} 的推送 id '${stream.id}' 与 venue id '${venue.id}' 不一致`);
        }
      }
      if (venue !== undefined) {
        if (venue.id.trim() === '') throw new Error('venue id 不能为空');
        if (venue.id !== id) throw new Error(`数据源 ${id} 的 venue id '${venue.id}' 与描述符 id 不一致`);
        if (BUILTIN_PROVIDERS.some((preset) => preset.id === venue.id)) {
          throw new Error(`venue id '${venue.id}' 与内置 provider 撞名`);
        }
        for (const entry of entries.values()) {
          if (entry.venue?.id === venue.id) {
            throw new Error(`venue id '${venue.id}' 已经注册`);
          }
        }
      }

      const info = sourceInfoOf(source);
      const entry: Entry = {
        info,
        ...(venue === undefined ? {} : { venue }),
        ...(stream === undefined ? {} : { stream }),
      };
      entries.set(id, entry);
      revision += 1;

      /*
       * 不用额外的 `disposed` 标志:身份检查本身就是幂等的。第二次调用时
       * `entries.get(id)` 已经不是这一项(或已 undefined),直接返回。
       * 这样 A 的 disposer 也绝不会删掉 B 后来注册的同 id 条目。
       */
      return () => {
        if (entries.get(id) !== entry) return;
        entries.delete(id);
        revision += 1;
      };
    },

    list() {
      return [
        ...[...entries.values()].map((entry) => entry.info),
        ...projected().map((source) => sourceInfoOf(source)),
      ];
    },

    venues() {
      return [
        ...[...entries.values()].flatMap((entry) => (entry.venue === undefined ? [] : [entry.venue])),
        ...projected().flatMap((source) => (source.venue === undefined ? [] : [source.venue])),
      ];
    },

    streams() {
      return [
        ...[...entries.values()].flatMap((entry) => (entry.stream === undefined ? [] : [entry.stream])),
        ...projected().flatMap((source) => (source.stream === undefined ? [] : [source.stream])),
      ];
    },

    signature() {
      return `${revision}:${projector?.revision() ?? 0}`;
    },

    attach(next) {
      if (projector !== undefined) throw new Error('数据源注册表已经接上了一个投影');
      for (const source of next.sources()) {
        const id = source.descriptor.id.trim();
        if (entries.has(id)) throw new Error(`数据源 ${id} 已经注册`);
      }
      projector = next;
    },

    directEntries() {
      return [...entries.keys()];
    },
  };
}
