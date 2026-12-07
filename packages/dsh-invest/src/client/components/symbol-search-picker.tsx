/**
 * 在任意“选一个/一批标的”的流程里挂核心的 `SymbolSearchPanel`。
 *
 * 执行器启动器和数据下载都只需要一个 venue 作用域内的目录：
 * 本文件把它们的服务端搜索收窄成面板的 `SymbolCatalogPort`，不把另一套
 * picker 的查询、翻页和选择状态再维护一遍。
 *
 * @module dsh-invest/client/components/symbol-search-picker
 */

import { useMemo, type ReactElement } from 'react';
import { instrumentKeyOf } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import {
  SymbolSearchPanel,
  type SymbolCatalogPort,
  type SymbolCatalogRow,
  type SymbolSourceInfo,
} from './symbol-search-panel.tsx';

/** 搜索结果的一行；`venue` 必填，其余字段面板会原样显示。 */
export interface SymbolSearchPickerRow {
  readonly venue: string;
  readonly ticker: string;
  readonly name?: string;
  readonly description?: string;
  readonly type?: string;
  readonly market?: string;
  readonly assetClass?: string;
  readonly base?: string;
  readonly quote?: string;
  readonly marketType?: string;
}

/** 选中项的结构化身份：venue 与源侧 ticker 分开，市场/品种可选。 */
export interface SymbolSearchPick {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
  readonly assetClass?: string;
}

export interface SymbolSearchPickerQuery {
  readonly q: string;
  readonly venues: readonly string[];
  readonly limit: number;
  readonly offset: number;
}

export interface SymbolSearchPickerPage {
  readonly rows: readonly SymbolSearchPickerRow[];
  readonly total: number;
}

export interface SymbolSearchPickerProps {
  readonly t: Translate;
  readonly venues: readonly string[];
  readonly venueLabels?: Readonly<Record<string, string>>;
  readonly selected: readonly string[];
  readonly multiple: boolean;
  readonly search: (query: SymbolSearchPickerQuery) => Promise<SymbolSearchPickerPage>;
  readonly onCancel: () => void;
  /** 交回结构化标的；`selected` 仍按标的串预选。 */
  readonly onConfirm: (picks: readonly SymbolSearchPick[]) => void;
  readonly confirmLabel?: string;
}


function pickOf(entry: SymbolSearchPickerRow): SymbolSearchPick {
  return {
    venue: entry.venue,
    ticker: entry.ticker,
    ...(entry.market === undefined ? {} : { market: entry.market }),
    ...(entry.assetClass === undefined ? {} : { assetClass: entry.assetClass }),
  };
}

function rowOf(row: SymbolSearchPickerRow): SymbolCatalogRow {
  return {
    venue: row.venue,
    ticker: row.ticker,
    ...(row.name === undefined ? {} : { name: row.name }),
    ...(row.description === undefined ? {} : { description: row.description }),
    ...(row.type === undefined ? {} : { type: row.type }),
    ...(row.assetClass === undefined ? {} : { assetClass: row.assetClass }),
    ...(row.market === undefined ? {} : { market: row.market }),
    ...(row.base === undefined ? {} : { base: row.base }),
    ...(row.quote === undefined ? {} : { quote: row.quote }),
  };
}

/**
 * 把调用方的搜索函数接到 SymbolSearchPanel。
 * @param props - 场馆、已选、搜索与确认。
 * @returns 面板弹窗。
 */
export function SymbolSearchPicker(props: SymbolSearchPickerProps): ReactElement {
  const api = useMemo<SymbolCatalogPort>(() => {
    const sources: readonly SymbolSourceInfo[] = props.venues.map((venue) => ({
      id: venue,
      label: { zh: props.venueLabels?.[venue] ?? venue, en: props.venueLabels?.[venue] ?? venue },
      assetClass: '',
      venue: { id: venue, capabilities: { enumerate: true } },
    }));
    return {
      async sources() { return sources; },
      async symbols() { return []; },
      async catalogSearch(q, limit, offset, venues) {
        const pageLimit = limit ?? 500;
        const pageOffset = offset ?? 0;
        const rows = await props.search({
          q,
          venues: venues === undefined || venues.length === 0 ? props.venues : venues,
          limit: pageLimit,
          offset: pageOffset,
        });
        return {
          ok: true,
          q,
          rows: rows.rows.map(rowOf),
          total: rows.total,
          limit: pageLimit,
        };
      },
      async catalogStatus() { return { ok: true, index: { available: true } }; },
      async catalogWarm() {
        return { ok: true, warming: { running: false, total: sources.length, done: sources.length, failed: 0, pending: 0, active: 0 } };
      },
    };
  }, [props.search, props.venueLabels, props.venues]);

  return (
    <SymbolSearchPanel
      t={props.t}
      api={api}
      mode="dialog"
      selection={props.multiple ? 'multiple' : 'single'}
      initialSelected={props.selected}
      onPick={(entry) => { props.onConfirm([pickOf(entry)]); }}
      onConfirm={props.multiple
        ? (entries) => {
          const seen = new Set<string>();
          const picks: SymbolSearchPick[] = [];
          for (const entry of entries) {
            const key = instrumentKeyOf(entry);
            if (seen.has(key)) continue;
            seen.add(key);
            picks.push(pickOf(entry));
          }
          props.onConfirm(picks);
        }
        : undefined}
      {...(props.confirmLabel === undefined ? {} : { confirmLabel: props.confirmLabel })}
      onClose={props.onCancel}
    />
  );
}
