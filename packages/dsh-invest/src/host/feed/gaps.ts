/**
 * 按周期步长找时间轴上的洞。
 *
 * 冷段覆盖与 Router 的区间完整性共用这一份判断：两处要回答的都是「这段里有没有
 * 缺失的 bar」，而不是「行数等不等于期望根数」—— 后者的答案依赖首尾对齐，不同
 * 源之间会天天误报。
 *
 * 容差取 1.5 步，与湖的 `missingSegments` 同一口径：恰好缺一根（收盘延迟、边界
 * 对齐）不该被当成「这段不完整」，缺两根起才算。缺口的两端落在**已有记录的时刻**
 * 上（或请求区间的端点），于是调用方拿到的是「从这根到那根之间没有数据」，不需要
 * 再猜周期。
 *
 * @module dsh-invest/host/feed/gaps
 */

/** 一个缺口（两端闭，单位同 `times`）。 */
export interface BarGap {
  readonly from: number;
  readonly to: number;
}

/** 缺口容差：1.5 个周期。 */
const GAP_FACTOR = 1.5;

/**
 * 找 `[range.from, range.to]` 内按步长算的缺口。
 * @param range - 请求区间（两端闭）。
 * @param times - 已有记录的时刻，升序；空数组表示一根都没有。
 * @param stepMs - 周期步长（毫秒）。
 * @returns 缺失段；空数组表示完整。
 */
export function barGaps(
  range: { readonly from: number; readonly to: number },
  times: readonly number[],
  stepMs: number,
): BarGap[] {
  if (range.to < range.from) return [];
  const tolerance = stepMs * GAP_FACTOR;
  if (times.length === 0) return [{ from: range.from, to: range.to }];
  const first = times[0]!;
  const last = times[times.length - 1]!;
  const gaps: BarGap[] = [];
  if (range.from < first && first - range.from > tolerance) {
    gaps.push({ from: range.from, to: first });
  }
  let previous = first;
  for (const time of times) {
    if (time - previous > tolerance) gaps.push({ from: previous, to: time });
    previous = time;
  }
  if (range.to > last && range.to - last > tolerance) {
    gaps.push({ from: last, to: range.to });
  }
  return gaps;
}
