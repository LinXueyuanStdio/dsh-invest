/**
 * 自选页的「添加标的」弹窗:核心通用 symbol search 面板的多选模式。
 *
 * 真正的搜索/目录/市场面板已经搬到核心(`dsh-invest/client` 的
 * `SymbolSearchPanel`),首页搜索与自选添加共用。这里只把自选侧的端口、行情、
 * 图标与手动解析接到通用 props 上。
 *
 * @module dsh-invest-watchlist/client/components/add-symbol-dialog
 */

import type { ReactElement } from 'react';
import {
  SymbolSearchPanel,
  type SymbolCatalogPort,
} from 'dsh-invest/client';
import type { WatchlistQuote } from 'dsh-invest/client/service';
import type { WatchlistApi, WatchlistScopeKind } from '../api.ts';
import type { Translate } from '../i18n.ts';
import { formatPrice, sparkDataUri } from '../grid.ts';
import { CRYPTO_ICON_SVG } from '../crypto-icons.ts';
import { parseManualInstrument } from '../manual.ts';

/** 自选页「添加标的」弹窗入参。 */
export interface AddSymbolDialogProps {
  readonly t: Translate;
  /** 核心命名空间的翻译;缺席时退回 `t`(单元测试里文案不参与断言)。 */
  readonly symbolT?: Translate;
  readonly api: WatchlistApi;
  readonly scope: WatchlistScopeKind;
  readonly groupId?: string;
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly watchlistIds: ReadonlySet<string>;
  readonly existingIds: ReadonlySet<string>;
  /** 当前语言:数据源 label 是双语的,只在这里折平。 */
  readonly locale?: string;
  /** `/sources` 的投影;`undefined` 表示仍在读取（或读取失败，见 `sourcesFailed`）。 */
  readonly sources?: readonly import('../api.ts').WatchlistSourceInfo[];
  /** 读 `/sources` 失败：与「还在读」分开，给可重试的错误空态。 */
  readonly sourcesFailed?: boolean;
  /** 重新读 `/sources`(空态里的重试)。 */
  readonly onReloadSources?: () => Promise<unknown>;
  readonly onAdd: (items: ReadonlyArray<{
    instrumentId: string;
    provider?: string;
    ticker?: string;
    market?: string;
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
      quotes={props.quotes}
      loadQuotes={(ids) => props.api.quotes(props.scope, ids).then((result) => (result.ok
        ? new Map(result.quotes.map((quote) => [String(quote.instrumentId), quote]))
        : new Map()))}
      selection="multiple"
      mode="dialog"
      existingIds={props.existingIds}
      watchlistIds={props.watchlistIds}
      onAdd={props.onAdd}
      {...(props.groupId === undefined ? {} : { groupId: props.groupId })}
      iconFor={(base) => CRYPTO_ICON_SVG[base.toUpperCase()]}
      sparkFor={(quote) => sparkDataUri(quote?.spark, (quote?.pct ?? 0) >= 0, { width: 96 })}
      formatPrice={(value) => formatPrice(value)}
      manual={parseManualInstrument}
      onClose={props.onClose}
    />
  );
}
