import { useEffect, useRef, useState } from 'react';
import { instrumentRefKey } from '../../shared/invest/identity.ts';
import type { OrderInstrumentRef } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { InvestPagesApi } from '../invest/pages.ts';
import { openSymbolSearchSurface, type SymbolSearchSurfaceHandle } from '../symbol-search/surface.tsx';
import type { TradingApi } from '../trading-api.ts';
import { SymbolSearchPanel, type SymbolCatalogRow, type SymbolScopedSearch } from './symbol-search-panel.tsx';

export interface MarketScope {
  readonly sourceId: string;
  readonly market?: string;
}

type Selection =
  | { readonly onPick: (entry: OrderInstrumentRef) => void }
  | { readonly initial: readonly OrderInstrumentRef[]; readonly onConfirm: (entries: readonly OrderInstrumentRef[]) => void };

function instrumentOf({ venue, ticker, market }: OrderInstrumentRef): OrderInstrumentRef {
  return { venue, ticker, ...(market === undefined ? {} : { market }) };
}

/** 目录每次只能查询一个市场。仅合并市场相同的源，避免把两组选择扩成笛卡尔积。 */
function scopedSearch(api: TradingApi, t: Translate, scope: readonly MarketScope[]): SymbolScopedSearch {
  return async ({ q, venues, limit, offset }) => {
    if (!api.searchSymbols) throw new Error(t('trading.session.symbolSearch.unavailable'));
    const groups = new Map<string | undefined, string[]>();
    for (const { sourceId, market } of scope) {
      if (!venues.includes(sourceId)) continue;
      const ids = groups.get(market) ?? [];
      if (!ids.includes(sourceId)) ids.push(sourceId);
      groups.set(market, ids);
    }
    let total = 0;
    const rows: SymbolCatalogRow[] = [];
    for (const [market, ids] of groups) {
      const page = await api.searchSymbols({
        venues: ids, ...(market === undefined ? {} : { market }), ...(q === '' ? {} : { q }),
        offset: Math.max(0, offset - total), limit: Math.max(1, limit - rows.length),
      });
      total += page.total;
      for (const row of page.rows) {
        if (rows.length >= limit) break;
        if (!ids.includes(row.venue) || (market !== undefined && row.market !== undefined && row.market !== market)) continue;
        const entry = { ...row, market: row.market ?? market };
        // 同代码的现货、合约和不同场馆要能分别勾选。
        rows.push({ ...entry, groupKey: instrumentRefKey(entry) });
      }
    }
    return { rows, total };
  };
}

export function useTradingSymbolPicker(
  api: TradingApi, t: Translate, pages?: InvestPagesApi, sourceLabels?: Readonly<Record<string, string>>,
) {
  const surface = useRef<SymbolSearchSurfaceHandle | null>(null);
  const [pickerShowing, setPickerShowing] = useState(false);
  useEffect(() => () => {
    const current = surface.current;
    surface.current = null;
    current?.close();
  }, []);

  function openPicker(scope: readonly MarketScope[], selection: Selection): void {
    if (!scope.length) return;
    surface.current?.close();
    const venues = [...new Set(scope.map(({ sourceId }) => sourceId))];
    const search = scopedSearch(api, t, scope);
    const handle = openSymbolSearchSurface({
      title: t('pick.title'), pages,
      onClose: () => {
        if (surface.current === null) return;
        surface.current = null;
        setPickerShowing(false);
      },
      render: ({ mode, close, pick }) => (
        <SymbolSearchPanel
          t={t} locale={t.locale} mode={mode} venues={venues} venueLabels={sourceLabels} search={search}
          selection={'onPick' in selection ? 'single' : 'multiple'}
          onPick={'onPick' in selection ? pick((entry) => { selection.onPick(instrumentOf(entry)); }) : undefined}
          initialSelected={'initial' in selection ? selection.initial : undefined}
          confirmLabel={t('trading.session.symbolSearch.confirm')}
          onConfirm={'onConfirm' in selection ? (entries) => { selection.onConfirm(entries.map(instrumentOf)); } : undefined}
          onClose={close}
        />
      ),
    });
    surface.current = handle;
    // 整页搜索在 Modal 遮罩下，需暂时收起向导；桌面弹窗由宿主管理层级。
    setPickerShowing(handle.mode === 'panel');
  }

  return { openPicker, pickerShowing };
}
