/**
 * 目录搜索的跨源分组与排序。
 *
 * 分组键、相关度与行情标量排序都要在分页之前定下来，否则「同一只标的的不同
 * 交易场所」会分散在不同页里：客户端只能看见先到的那一个源。这里按标的身份
 * 聚好、排好，再由调用方切片。
 *
 * @module dsh-invest/host/catalog/symbols
 */

import type { CatalogHitRow } from '../../shared/invest/catalog.ts';
import {
  compareSymbolSearchRows,
  identityOf,
  leadsBrowseFloor,
  quoteRankOf,
  regionOfEntry,
  type SymbolOrderEntry,
  type SymbolOrderRow,
  type SymbolSearchSource,
} from '../../shared/invest/symbol-search.ts';

interface GroupEntry extends SymbolOrderEntry {
  readonly venue: string;
  readonly eventTitle?: string;
  readonly row: CatalogHitRow;
}

interface Group extends SymbolOrderRow {
  readonly key: string;
  readonly entries: readonly GroupEntry[];
}

/**
 * 把匹配行按标的身份分组并排序；返回已按组分好顺序的扁平行（带 groupKey）。
 *
 * 组内代表条目沿用源声明顺序（再看计价币、代码）；这样同一只股票的首行在
 * 各端一致。返回的数组仍是行级列表，分页按行切片，跨页的组会在客户端合并。
 * @param rows - 一次查询的全部匹配行。
 * @param query - 搜索词；空串是浏览顺序。
 * @param sourceOf - venue → 源元数据（认地区与源顺序）。
 * @param floor - 限定浏览候选时，只返回能确定顺序的前缀。
 * @returns 按组排序后的行，每行带 {@link CatalogHitRow.groupKey}。
 */
export function orderSymbolSearchRows(
  rows: readonly CatalogHitRow[],
  query: string,
  sourceOf: (venue: string) => SymbolSearchSource | undefined,
  floor?: number,
): readonly CatalogHitRow[] {
  const groups = new Map<string, GroupEntry[]>();
  for (const row of rows) {
    const source = sourceOf(row.venue);
    const base = (row.base?.trim() ?? '') === '' ? row.ticker : row.base!.trim();
    const entryLike = {
      venue: row.venue,
      ticker: row.ticker,
      ...(row.market === undefined ? {} : { market: row.market }),
      ...(row.type === undefined ? {} : { type: row.type }),
      base,
      ...(row.eventId === undefined ? {} : { eventId: row.eventId }),
    };
    const key = identityOf(entryLike, source);
    const entry: GroupEntry = {
      venue: row.venue,
      row,
      ticker: row.ticker,
      base,
      venueLabel: source?.label.zh || source?.label.en || row.venue,
      ...(row.quote === undefined ? {} : { quote: row.quote }),
      ...(row.name === undefined && row.description === undefined ? {} : { name: row.name ?? row.description }),
      ...(row.type === undefined ? {} : { type: row.type }),
      ...(source?.assetClass === undefined ? {} : { sourceAssetClass: source.assetClass }),
      region: regionOfEntry(entryLike, source),
      ...(source?.order === undefined ? {} : { sourceOrder: source.order }),
      ...(row.eventId === undefined ? {} : { eventId: row.eventId }),
      ...(row.eventTitle === undefined ? {} : { eventTitle: row.eventTitle }),
      ...(row.marketCap === undefined ? {} : { marketCap: row.marketCap }),
      ...(row.floatMarketCap === undefined ? {} : { floatMarketCap: row.floatMarketCap }),
      ...(row.turnover === undefined ? {} : { turnover: row.turnover }),
      ...(row.volume === undefined ? {} : { volume: row.volume }),
      ...(row.price === undefined ? {} : { price: row.price }),
    };
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [entry]);
    else list.push(entry);
  }

  const ordered: Group[] = [];
  for (const [key, entries] of groups) {
    entries.sort((left, right) => (left.sourceOrder ?? Number.MAX_SAFE_INTEGER)
      - (right.sourceOrder ?? Number.MAX_SAFE_INTEGER)
      || quoteRankOf(left.quote) - quoteRankOf(right.quote)
      || left.ticker.localeCompare(right.ticker));
    const event = entries.find((entry) => entry.eventId !== undefined);
    const name = event?.eventTitle ?? entries.find((entry) => entry.name !== undefined)?.name;
    ordered.push({
      key,
      base: event === undefined ? entries[0]!.base : `event:${event.venue}:${event.eventId}`,
      ...(name === undefined ? {} : { name }),
      ...(event?.eventTitle === undefined ? {} : { eventTitle: event.eventTitle }),
      entries,
    });
  }
  ordered.sort((left, right) => compareSymbolSearchRows(query, left, right));

  const out: CatalogHitRow[] = [];
  for (const group of ordered) {
    if (floor !== undefined && !leadsBrowseFloor(group, floor)) break;
    for (const entry of group.entries) {
      (entry.row as { groupKey?: string }).groupKey = group.key;
      out.push(entry.row);
    }
  }
  return out;
}
