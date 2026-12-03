/**
 * Highcharts Grid Lite 的加载点(单独成模块,测试可整体替换)。
 *
 * 为什么不是每个组件各自 `import` vendor:用例要在 jsdom 里挂载主表,而 Grid Lite
 * 依赖真实的尺寸/滚动测量。把"建表"收成一个函数,测试用 `vi.mock` 换掉它,
 * 组件自己的接线(数据、选中、可见范围)仍然可测。
 *
 * 运行时**零 CDN**:库是 `vendor/grid-lite.js` 的本地副本,被 esbuild 打进产物。
 *
 * @module dsh-invest-watchlist/client/grid-vendor
 */

import GridLite from '../../vendor/grid-lite.cjs';
import type { GridColumnOptions, GridDataTable, GridInstance } from '../../vendor/grid-lite.js';

export type { GridColumnOptions, GridDataTable, GridInstance };

/** 建表参数(只声明我们用到的)。 */
export interface CreateGridOptions {
  data: { columns: Record<string, unknown[]> };
  columns: GridColumnOptions[];
  rendering?: Record<string, unknown>;
  credits?: Record<string, unknown>;
  lang?: Record<string, unknown>;
  columnDefaults?: Record<string, unknown>;
}

/**
 * 在容器里建一张 Grid Lite 表。
 * @param container - 容器元素。
 * @param options - 表选项。
 * @returns 表实例。
 */
export function createGrid(container: HTMLElement, options: CreateGridOptions): GridInstance {
  return GridLite.Grid.grid(container, options as unknown as Record<string, unknown>);
}

/** Grid Lite 版本(诊断用)。 */
export const GRID_LITE_VERSION = GridLite.version ?? '3.2.0';

/** 运行时 credit 文案(必须保留)。 */
export const GRID_CREDIT_TEXT = 'Highcharts Grid Lite';
