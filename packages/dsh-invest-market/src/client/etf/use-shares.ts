/** 只请求选中区间的两个沪市截面。深市无历史接口，只并入当前份额。 */
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { shanghaiClock } from '../market-phase.ts';
import type { MarketTabProps } from '../types.ts';
import { SCENE_SH_SHARES, SCENE_SZ_SHARES, SCENE_CALENDAR, type Calendar, type Shares } from '../../shared/etf-scenes.ts';

function earlier(date: string, days: number): string {
  return new Date(Date.parse(date) - days * 86400000).toISOString().slice(0, 10);
}

function openDate(calendar: DatasetState<Calendar>, target: string): string | undefined {
  if (calendar.status === 'loading') return undefined;
  if (calendar.status === 'ready') {
    const day = calendar.value.days.filter((item) => item.date <= target && item.isOpen).at(-1);
    if (day) return day.date;
  }
  // 月初跨月或未安装日历时，由上交所验证最近工作日。非交易日不补零。
  const weekday = new Date(target).getUTCDay();
  return earlier(target, weekday === 0 ? 2 : weekday === 6 ? 1 : 0);
}

export function useShares(props: MarketTabProps, days: number, enabled: boolean) {
  const { data, nonce } = props;
  const latest = useDataset<Shares>(data, SCENE_SH_SHARES, {}, nonce, { scene: true, enabled });
  const sz = useDataset<Shares>(data, SCENE_SZ_SHARES, { date: 'latest' }, nonce, { scene: true, enabled });
  // 当日尚未发布时，回看已披露的一天。始终展示实际比较日期。
  const missing = latest.status === 'error' && latest.code === 'not-covered';
  const yesterday = earlier(shanghaiClock(props.now?.() ?? Date.now()).date, 1);
  const fallbackCalendar = useDataset<Calendar>(data, SCENE_CALENDAR, { month: yesterday.slice(0, 7) }, nonce, {
    scene: true, enabled: enabled && missing,
  });
  const previous = openDate(fallbackCalendar, yesterday);
  const fallback = useDataset<Shares>(data, SCENE_SH_SHARES, { date: previous }, nonce, {
    scene: true, enabled: enabled && missing && !!previous,
  });
  const sh = missing ? fallback : latest;
  const target = sh.status === 'ready' ? earlier(sh.value.date, days) : undefined;
  const calendar = useDataset<Calendar>(data, SCENE_CALENDAR, { month: target?.slice(0, 7) }, nonce, {
    scene: true, enabled: enabled && !!target,
  });
  const date = target && openDate(calendar, target);
  const base = useDataset<Shares>(data, SCENE_SH_SHARES, { date }, nonce, { scene: true, enabled: enabled && !!date });
  return { sh, sz, base, date };
}
