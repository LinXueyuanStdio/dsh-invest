/**
 * 图表 provider 面（纯数据部分）。
 *
 * `create` 是客户端工厂，类型上是 `unknown`：契约层不该把 Vela 的类型面拉进来。
 * 客户端注册表会把它窄化成 `DataProvider`。
 *
 * @module dsh-invest/shared/plugin/chart
 */

import type { Resolution } from '../market/time.ts';
import type { Facet, Identified, Presentable } from './atom.ts';

/** 图表 provider 目录。id 是 venue id。 */
export interface ChartDescriptor extends Identified<'venue'>, Presentable {
  readonly resolutions: readonly Resolution[];
}

/** 图表 provider 的行为。 */
export interface ChartBehavior {
  /** 浏览器直连的工厂；不给表示只登记周期，数据仍走宿主的 `.HOST`。 */
  readonly create?: () => unknown;
}

/** 插件注册的一个图表 provider 面。 */
export type Chart = Facet<ChartDescriptor, ChartBehavior>;
