import type { Stock } from '../shared/heat.ts';

export interface Tile {
  name: string;
  amount: number;
  changePct: number;
  stock?: Stock;
}

/** Weighted mean uses only the same traded rows as the area denominator. */
export function tilesOf(rows: Stock[], industry?: string): Tile[] {
  if (industry !== undefined) {
    return rows.filter(row => row.industry === industry).map(stock => ({ ...stock, stock }))
      .sort((a, b) => b.amount - a.amount);
  }
  const groups = new Map<string, Tile>();
  for (const row of rows) {
    const name = row.industry;
    const group = groups.get(name) ?? { name, amount: 0, changePct: 0 };
    group.amount += row.amount;
    group.changePct += row.amount * row.changePct;
    groups.set(name, group);
  }
  return Array.from(groups.values(), group => ({ ...group, changePct: group.changePct / group.amount }))
    .sort((a, b) => b.amount - a.amount);
}

/** Binary treemap. Split near half the turnover along the longer side. */
export function layout(tiles: Tile[], aspect = 1) {
  const boxes: { tile: Tile; x: number; y: number; w: number; h: number }[] = [];
  function split(items: Tile[], x: number, y: number, w: number, h: number): void {
    if (items.length === 0) return;
    if (items.length === 1) {
      boxes.push({ tile: items[0]!, x, y, w, h });
      return;
    }
    const total = items.reduce((sum, item) => sum + item.amount, 0);
    let left = items[0]!.amount;
    let i = 1;
    while (i < items.length - 1 && 2 * left + items[i]!.amount < total) {
      left += items[i++]!.amount;
    }
    const horizontal = w * aspect >= h;
    const dx = horizontal ? w * left / total : 0;
    const dy = horizontal ? 0 : h * left / total;
    split(items.slice(0, i), x, y, horizontal ? dx : w, horizontal ? h : dy);
    split(items.slice(i), x + dx, y + dy, w - dx, h - dy);
  }
  split(tiles, 0, 0, 100, 100);
  return boxes;
}
