/**
 * 周期与视窗的可恢复性判断(双半共享)。
 *
 * `chart.json.view` 只有跨过足够多根 bar 才值得恢复。Vela 在首次布局或只有一根
 * bar 时会发 `from === to` 或只覆盖一根 bar 的窗口;把它写回文件,下次打开就会
 * 把整张图压成一根。这里给出唯一判据,host 的文档校验和浏览器恢复共用。
 *
 * @module dsh-invest/shared/timeframe
 */

/** 一天/一周/一月的毫秒数。数字周期按分钟解释(Vela 的规范)。 */
const UNIT_MS: Record<string, number> = {
  D: 86_400_000,
  W: 604_800_000,
  M: 2_592_000_000,
};

/** 一个周期大约多长。 */
export function timeframeMs(timeframe: string): number {
  const unit = UNIT_MS[timeframe];
  if (unit !== undefined) return unit;
  const minutes = Number(timeframe);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : 60_000;
}

/** 至少覆盖多少根才值得恢复。 */
export const MIN_VIEW_BARS = 20;

/** 这个视窗能不能安全恢复。 */
export function viewIsUsable(
  view: { readonly from: number; readonly to: number },
  timeframe: string,
): boolean {
  if (!Number.isFinite(view.from) || !Number.isFinite(view.to)) return false;
  return view.to - view.from >= MIN_VIEW_BARS * timeframeMs(timeframe);
}
