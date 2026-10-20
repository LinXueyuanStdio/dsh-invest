/**
 * `host/charts` 的公开面。
 *
 * 其余模块（slug/index-store/migrate/store）只被本目录与路由 import；路由与回测
 * 只从这里拿 `createChartsStore`，这样「图库怎么存」不会散进 `src/index.ts`。
 *
 * @module dsh-invest/host/charts
 */

export {
  ChartsError,
  createChartsStore,
  type ChartsList,
  type ChartsStore,
  type ChartSummary,
  type CreateChartInput,
} from './store.ts';
export { chartDir, isValidSlug, slugify, uniqueSlug } from './slug.ts';
export { chartsRoot, legacyDir, legacyFile, migrateLegacy, type Migration } from './migrate.ts';
export { parseIndex, readIndex, writeIndex, type ChartIndex } from './index-store.ts';
