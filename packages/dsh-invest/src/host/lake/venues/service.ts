/**
 * `investLakeVenues` —— 行情湖驱动的注册面。
 *
 * 微内核不内置任何交易所驱动。插件按**工厂**注册:工厂拿到核心的出站面
 * (`FetchJson`,已按工作区代理/超时/上限配置好),再返回一个 `BarSource`。
 * 工厂是必要的,因为驱动作者不该自己造第二个取数入口。
 *
 * `http` 是**晚绑定**的:插件在 `apply` 时注册,而湖运行时(以及它的出站面)
 * 在 webServer 注入回调里才建好。工厂返回的驱动在真正取数时才调用它。
 *
 * @module dsh-invest/host/lake/venues/service
 */

import type { FetchJson } from '../../feed/index.ts';
import type { VenueRegistry } from './registry.ts';
import type { BarSource } from './types.ts';

/** 驱动工厂:核心给出站面,插件给驱动。 */
export type LakeDriverFactory = (http: FetchJson) => BarSource;

/** 注册表面;插件通过 `ctx.investLakeVenues` 拿到它。 */
export interface InvestLakeVenues {
  /**
   * 注册一个驱动工厂。
   * @param factory - 工厂。
   * @returns 撤销注册。
   */
  register(factory: LakeDriverFactory): () => void;
  /** 当前已注册的驱动(诊断用)。 */
  list(): readonly BarSource[];
}

/**
 * 造注册面。
 * @param registry - 湖运行时真正读的那张驱动表。
 * @param http - 出站面的读取器;湖运行时建好之前是 undefined。
 * @returns 注册面。
 */
export function createLakeVenueService(
  registry: VenueRegistry,
  http: () => FetchJson | undefined,
): InvestLakeVenues {
  const factories: LakeDriverFactory[] = [];
  const disposers = new Map<LakeDriverFactory, () => void>();
  return {
    register(factory) {
      if (factories.includes(factory)) throw new Error('lake: 同一个驱动工厂重复注册');
      const bars = factory(async (url, init) => {
        const fetchJson = http();
        if (fetchJson === undefined) throw new Error('lake: 出站面尚未就绪');
        return fetchJson(url, init);
      });
      /*
       * 临时兼容(Task 3/4 删除):provider 仍在用旧的 `(http) => BarSource` 工厂,
       * 而注册表已经只认 `VenueDriver`。这里把 bar-only 驱动包一层;
       * 服务面的 `list()` 再映射回 `BarSource[]`,旧调用方的类型不用动。
       */
      const disposeDriver = registry.register({
        id: bars.id,
        marketTypes: bars.marketTypes,
        kinds: bars.kinds,
        bars,
      });
      factories.push(factory);
      const dispose = (): void => {
        if (!disposers.has(factory)) return;
        disposers.delete(factory);
        const index = factories.indexOf(factory);
        if (index >= 0) factories.splice(index, 1);
        disposeDriver();
      };
      disposers.set(factory, dispose);
      return dispose;
    },
    list: () => registry.list().map((driver) => driver.bars),
  };
}
