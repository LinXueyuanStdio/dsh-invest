import type { Stock } from '../shared/heat.ts';

export interface Tile {
  name: string;
  amount: number;
  changePct: number;
  stock?: Stock;
  members?: Stock[];
}

function byIndustry(rows: Stock[]) {
  const groups = new Map<string, Stock[]>();
  for (const stock of rows) {
    const group = groups.get(stock.industry);
    if (group) group.push(stock);
    else groups.set(stock.industry, [stock]);
  }
  return groups;
}

function summary(name: string, stocks: Stock[]): Tile {
  let amount = 0, weighted = 0;
  for (const stock of stocks) {
    amount += stock.amount;
    weighted += stock.amount * stock.changePct;
  }
  return { name, amount, changePct: weighted / amount };
}

export function tilesOf(rows: Stock[], industry?: string): Tile[] {
  if (industry !== undefined) {
    return rows.filter(row => row.industry === industry).map(stock => ({ ...stock, stock }))
      .sort((a, b) => b.amount - a.amount);
  }
  return Array.from(byIndustry(rows), ([name, members]) => ({ ...summary(name, members), members }))
    .sort((a, b) => b.amount - a.amount);
}

/** Keep the long tail in the turnover denominator without mounting thousands of subpixel buttons. */
export function stockTiles(group: Tile, area: number, other: (count: number) => string): Tile[] {
  const tiles: Tile[] = [];
  const tail: Stock[] = [];
  for (const stock of group.members ?? []) {
    if (stock.amount / group.amount * area < 240) tail.push(stock);
    else tiles.push({ ...stock, stock });
  }
  if (tail.length === 1) tiles.push({ ...tail[0]!, stock: tail[0]! });
  else if (tail.length) tiles.push(summary(other(tail.length), tail));
  return tiles;
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Squarify against the physical short edge, returning percentages in input (keyboard) order. */
export function layout<T extends { amount: number }>(tiles: T[], aspect = 1) {
  const total = tiles.reduce((sum, tile) => sum + tile.amount, 0);
  const sorted = tiles.map((tile, index) => ({ tile, index, area: tile.amount / total * aspect }))
    .sort((a, b) => b.area - a.area);
  const boxes: (Rect & { tile: T })[] = [];
  let x = 0, y = 0, w = aspect, h = 1;
  for (let start = 0; start < sorted.length;) {
    const column = w >= h;
    const edge = column ? h : w;
    const largest = sorted[start]!.area;
    let end = start, sum = 0, worst = Infinity;
    // Extend the strip only while its most elongated rectangle improves.
    while (end < sorted.length) {
      const smallest = sorted[end]!.area;
      const next = sum + smallest;
      const thickness = next / edge;
      const score = Math.max(largest / thickness ** 2, thickness ** 2 / smallest);
      if (score > worst) break;
      worst = score;
      sum = next;
      end++;
    }
    const depth = end === sorted.length ? (column ? w : h) : sum / edge;
    let offset = 0;
    for (; start < end; start++) {
      const { tile, index, area } = sorted[start]!;
      const length = start === end - 1 ? edge - offset : edge * area / sum;
      boxes[index] = {
        tile, x: (x + (column ? 0 : offset)) * 100 / aspect, y: (y + (column ? offset : 0)) * 100,
        w: (column ? depth : length) * 100 / aspect, h: (column ? length : depth) * 100,
      };
      offset += length;
    }
    if (column) { x += depth; w -= depth; }
    else { y += depth; h -= depth; }
  }
  return boxes;
}
