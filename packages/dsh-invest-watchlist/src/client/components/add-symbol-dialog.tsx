/**
 * 自选页的「添加标的」弹窗:核心通用 symbol search 面板的多选模式。
 *
 * 搜索/目录/市场面板已经搬到核心(`dsh-invest/client` 的
 * `SymbolSearchPanel`),首页搜索与自选添加共用。这里只把自选侧的端口、行情、
 * 图标与手动解析接到通用 props 上。
 *
 * @module dsh-invest-watchlist/client/components/add-symbol-dialog
 */

import type { ReactElement } from 'react';
import {
  SymbolSearchPanel,
  loadSymbolQuotes,
  quoteSparkUri,
  type SymbolCatalogPort,
  type SymbolSearchEntry,
  type SymbolSearchWatchlist,
} from 'dsh-invest/client';
import type { WatchlistApi, WatchlistSourceInfo } from '../api.ts';
import type { InstrumentDetailTarget } from 'dsh-invest/client/service';
import type { Translate } from '../i18n.ts';
import { formatPrice } from '../grid.ts';
import { CRYPTO_ICON_SVG } from '../crypto-icons.ts';
import { parseManualInstrument } from '../manual.ts';

/** 自选页「添加标的」弹窗入参。 */
export interface AddSymbolDialogProps {
  readonly t: Translate;
  /** 宽屏弹窗 / 窄屏页面栈整页。 */
  readonly mode: 'dialog' | 'panel';
  /** 核心命名空间的翻译;缺席时退回 `t`(单元测试里文案不参与断言)。 */
  readonly symbolT?: Translate;
  readonly api: WatchlistApi;
  readonly currentInstrument?: InstrumentDetailTarget;
  readonly groupId?: string;
  readonly watchlistIds: ReadonlySet<string>;
  readonly watchlist?: SymbolSearchWatchlist;
  readonly existingIds: ReadonlySet<string>;
  /** 当前语言:数据源 label 是双语的,只在这里折平。 */
  readonly locale?: string;
  /** `/sources` 的投影;`undefined` 表示仍在读取（或读取失败，见 `sourcesFailed`）。 */
  readonly sources?: readonly WatchlistSourceInfo[];
  /** 读 `/sources` 失败：与「还在读」分开，给可重试的错误空态。 */
  readonly sourcesFailed?: boolean;
  /** 重新读 `/sources`(空态里的重试)。 */
  readonly onReloadSources?: () => Promise<unknown>;
  /** 行情卡片只取目录选择，不向自选分组写入。 */
  readonly onPickCards?: (entries: readonly SymbolSearchEntry[]) => void;
  readonly onAdd?: (items: ReadonlyArray<{
    venue: string;
    ticker: string;
    market?: string;
    name?: string;
    groupId: string;
  }>) => Promise<boolean>;
  readonly onClose: () => void;
}

/**
 * 自选页的「添加标的」弹窗。
 * @param props - 自选作用域、行情与添加动作。
 * @returns 通用面板的多选实例。
 */
export function AddSymbolDialog(props: AddSymbolDialogProps): ReactElement {
  return (
    <SymbolSearchPanel
      t={props.symbolT ?? props.t}
      api={props.api as unknown as SymbolCatalogPort}
      {...(props.locale === undefined ? {} : { locale: props.locale })}
      {...(props.sources === undefined ? {} : { sources: props.sources })}
      {...(props.sourcesFailed === undefined ? {} : { sourcesFailed: props.sourcesFailed })}
      {...(props.onReloadSources === undefined ? {} : { onReloadSources: props.onReloadSources })}
      loadQuotes={loadSymbolQuotes}
      selection="multiple"
      currentInstrument={props.currentInstrument}
      mode={props.mode}
      existingIds={props.existingIds}
      watchlistIds={props.watchlistIds}
      {...(props.watchlist === undefined ? {} : { watchlist: props.watchlist })}
      {...(props.onPickCards === undefined
        ? { onAdd: props.onAdd, manual: parseManualInstrument }
        : { initialMarket: 'index' as const, onConfirm: props.onPickCards })}
      {...(props.groupId === undefined ? {} : { groupId: props.groupId })}
      iconFor={(base) => CRYPTO_ICON_SVG[base.toUpperCase()]}
      sparkFor={(quote) => quoteSparkUri(quote)}
      formatPrice={(value) => formatPrice(value)}
      onClose={props.onClose}
    />
  );
}
