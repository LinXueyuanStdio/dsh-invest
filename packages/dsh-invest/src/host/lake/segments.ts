/**
 * 覆盖段代数。段是 `[from, to]` 的**闭区间**（两端都算），与 `MissingSegment` 同口径。
 *
 * 每个函数都返回「已排序、互不重叠」的段，这样区间减法与求交可以直接接在后面。
 *
 * `mergeSegments` **不吸收容差**：只有 `next.from <= cur.to` 才合并。若把相邻 bar 的间距
 * 当容差（`<= cur.to + tfMs`），恰好缺一根 bar 的两个 part 会被并成一段，那个洞就永远
 * 补不上了 —— 而补洞正是下载要做的事。
 *
 * @module dsh-invest/host/lake/segments
 */

/** 一段覆盖（两端闭）。 */
export type Segment = readonly [from: number, to: number];

/** 按 `from` 排序；`from` 相同再按 `to`，保证输出顺序稳定。 */
function byFrom(a: Segment, b: Segment): number {
  return a[0] - b[0] || a[1] - b[1];
}

/**
 * 把离散时间点切成覆盖段：相邻两点间距 `<= tfMs` 算连续。
 * @param times - bar 的时间戳（可乱序、可重复）。
 * @param tfMs - 相邻 bar 的期望间距。
 * @returns 排序后的覆盖段。
 */
export function segmentsOf(times: readonly number[], tfMs: number): Segment[] {
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (const time of sorted) {
    const current = out[out.length - 1];
    if (current !== undefined && time - current[1] <= tfMs) {
      out[out.length - 1] = [current[0], time];
    } else {
      out.push([time, time]);
    }
  }
  return out;
}

/**
 * 合并重叠或相接的段。
 * @param segments - 任意顺序的段。
 * @returns 排序后的不相交段。
 */
export function mergeSegments(segments: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const segment of [...segments].sort(byFrom)) {
    const current = out[out.length - 1];
    if (current !== undefined && segment[0] <= current[1]) {
      if (segment[1] > current[1]) out[out.length - 1] = [current[0], segment[1]];
    } else {
      out.push([segment[0], segment[1]]);
    }
  }
  return out;
}

/**
 * 从 `base` 里减掉 `cut`。
 * @param base - 被减的段。
 * @param cut - 要挖掉的段。
 * @returns `base \ cut`，排序后不相交。
 */
export function subtractSegments(base: readonly Segment[], cut: readonly Segment[]): Segment[] {
  const cuts = mergeSegments(cut);
  const out: Segment[] = [];
  for (const [from, to] of mergeSegments(base)) {
    let cursor = from;
    let alive = true;
    for (const [cutFrom, cutTo] of cuts) {
      if (cutTo < cursor) continue;
      if (cutFrom > to) break;
      if (cutFrom > cursor) out.push([cursor, cutFrom]);
      if (cutTo >= to) {
        alive = false;
        break;
      }
      cursor = cutTo;
    }
    if (alive && cursor <= to) out.push([cursor, to]);
  }
  // 闭区间表示不了「只在一根 bar 上留白」：零长切口会留下两段仅共享该点的段。并回一段 ——
  // 该点本身就在 cut 里（已覆盖），并回不丢数据；代价只是下载端可能重取边界那根 bar。
  return mergeSegments(out);
}

/**
 * 求段与区间的交集。
 * @param segments - 任意顺序的段。
 * @param range - 裁剪区间（两端闭）。
 * @returns 交集，排序后不相交。
 */
export function clipSegments(segments: readonly Segment[], range: { from: number; to: number }): Segment[] {
  const out: Segment[] = [];
  for (const [from, to] of mergeSegments(segments)) {
    const clippedFrom = Math.max(from, range.from);
    const clippedTo = Math.min(to, range.to);
    if (clippedFrom <= clippedTo) out.push([clippedFrom, clippedTo]);
  }
  return out;
}
