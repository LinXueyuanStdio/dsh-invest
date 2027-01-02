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
  return Array.from(byIndustry(rows), ([name, members]) => ({
    ...summary(name, members),
    members: members.sort((a, b) => b.amount - a.amount),
  }))
    .sort((a, b) => b.amount - a.amount);
}

/** 行业统计用全量。内部按成交额从高到低试排，细长的末排也要能放下简称和涨跌幅。 */
export function stockLayout<T extends { amount: number }>(ranked: T[], width: number, height: number) {
  let count = 0;
  let amount = 0;
  for (const stock of ranked) {
    amount += stock.amount;
    if (count > 0 && width * height * stock.amount / amount < 3600) break;
    count++;
  }
  let boxes = layout(ranked.slice(0, count), width / height);
  while (count > 1 && boxes.some(box => box.w * width / 100 < 48 || box.h * height / 100 < 34)) {
    count = Math.floor(count * 0.9);
    boxes = layout(ranked.slice(0, count), width / height);
  }
  return boxes;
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
