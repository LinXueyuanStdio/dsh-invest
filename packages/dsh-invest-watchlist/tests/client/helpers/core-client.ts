/**
 * 核心 `dsh-invest/client` 的测试替身:只暴露通用 symbol search 面板。
 *
 * 真身是一个大 barrel(图表/页面/宿主原语),在自选包的 isolated node_modules 里
 * 解析不到那些依赖;自选只 value-import 面板本身,测试也只顶替这一面。
 *
 * @module dsh-invest-watchlist/tests/client/helpers/core-client
 */

export { SymbolSearchPanel } from '../../../../dsh-invest/src/client/components/symbol-search-panel.tsx';
export type {
  SymbolCatalogPort,
  SymbolSearchEntry,
  SymbolSearchPanelProps,
} from '../../../../dsh-invest/src/client/components/symbol-search-panel.tsx';
