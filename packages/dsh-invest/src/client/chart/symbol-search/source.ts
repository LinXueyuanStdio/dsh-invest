/**
 * 把 Vela 的公开数据面收窄成本弹窗要的两件事:标的目录与行图标。
 *
 * 这里刻意**不 import Vela**:只声明结构切面,真正的实例由控制器从
 * `chart.data` 传进来。于是这份适配可以在 jsdom 里直接跑,也挡住了"图库版本一升级,
 * 弹窗就跟着编译不过"。
 *
 * 数据是**同一个索引**:Vela 的 picker 读 `feed.symbols()`,我们读
 * `chart.data.symbols()`(0.10.8 的公开面,聚合时已经给每行盖上 `provider`),所以
 * 打开弹窗不会再发一次目录请求。
 *
 * @module dsh-invest/client/chart/symbol-search/source
 */

import type { SymbolRow } from './model.ts';

/** `chart.data` 里我们用到的那一面。 */
export interface SymbolCatalogLike {
  symbols(): readonly SymbolRow[];
}

/** 一个 provider 的图标解析面(Vela `DataProvider` 的可选方法)。 */
export interface SymbolIconResolverLike {
  resolveSymbolIcon?(row: SymbolRow): string | undefined;
}

/**
 * 取当前目录(同一个数组,不复制:Vela 的索引是活的)。
 * @param catalog - `chart.data`。
 * @returns 行列表。
 */
export function catalogRows(catalog: SymbolCatalogLike): readonly SymbolRow[] {
  return catalog.symbols();
}

/**
 * 造一个按行路由的图标解析器。
 *
 * 行上的 `provider` 决定问哪个 provider;没有 provider、没有解析器、解析器抛错都
 * 返回 `undefined`(弹窗退回首字母)。坏插件不该让整张结果表失去图标。
 * @param instanceOf - 按 provider 注册名取实例。
 * @returns 行到图标 URL 的函数。
 */
export function catalogIcons(
  instanceOf: (name: string) => SymbolIconResolverLike | undefined,
): (row: SymbolRow) => string | undefined {
  return (row) => {
    const provider = row.provider;
    if (provider === undefined || provider === '') return undefined;
    const instance = instanceOf(provider);
    const resolve = instance?.resolveSymbolIcon;
    if (resolve === undefined || instance === undefined) return undefined;
    try {
      return resolve.call(instance, row);
    } catch {
      return undefined;
    }
  };
}
