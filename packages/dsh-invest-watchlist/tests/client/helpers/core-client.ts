/**
 * 核心 `dsh-invest/client` 的测试替身:只暴露通用 symbol search 面板。
 *
 * 真身是一个大 barrel(图表/页面/宿主原语),在自选包的 isolated node_modules 里
 * 解析不到那些依赖;自选只 value-import 面板本身,测试也只顶替这一面。
 *
 * @module dsh-invest-watchlist/tests/client/helpers/core-client
 */

export { SymbolSearchPanel } from '../../../../dsh-invest/src/client/components/symbol-search-panel.tsx';
export { loadSymbolQuotes } from '../../../../dsh-invest/src/client/symbol-catalog.ts';
export { quoteSparkUri, sparkDataUri } from '../../../../dsh-invest/src/client/spark.ts';
export {
  loadSources,
  peekSources,
  resetSourcesStore,
  SOURCES_STORAGE_KEY as INVEST_SOURCES_STORAGE_KEY,
  subscribeSources,
} from '../../../../dsh-invest/src/client/sources-store.ts';
export type {
  InvestSourceInfo,
  SourcesLoad,
} from '../../../../dsh-invest/src/client/sources-store.ts';
export type {
  SymbolCatalogPort,
  SymbolQuoteTarget,
  SymbolSearchEntry,
  SymbolSearchPanelProps,
} from '../../../../dsh-invest/src/client/components/symbol-search-panel.tsx';
