/**
 * Executor Session 账户市值曲线的纯几何：时间域、时间轴刻度与视口变换。
 *
 * 曲线用 SVG 直接画，不依赖图表库；这里只放不碰 DOM 的换算，组件负责交互与标记。
 * 视口以时间为绝对坐标，回填/追加数据时按 {@link nextEquityViewport} 决定是否跟随。
 *
 * @module dsh-invest/client/chart/equity-chart
 */

/** 曲线只需要「时刻 + 权益」两项；`EquityPoint` 结构上满足它。 */
export interface EquityChartPoint {
  readonly at: number;
  readonly equity: number;
}

/** 图上的水平参考线（初始资金 / 回本线）。 */
export interface EquityGuide {
  readonly price: number;
  readonly label: string;
  readonly color: string;
  /** 缺省虚线：参考线不该比权益曲线更抢眼。 */
  readonly dashed?: boolean;
}

/** 横轴时间域（epoch 毫秒）。 */
export interface EquityTimeDomain {
  readonly from: number;
  readonly to: number;
}

/** 横轴上的一个刻度。 */
export interface EquityTimeTick {
  readonly time: number;
  readonly label: string;
}

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 整齐的时间间隔；从秒到年，按 target 挑最小的够用档位。 */
const TIME_STEPS: readonly number[] = [
  1 * SECOND, 2 * SECOND, 5 * SECOND, 10 * SECOND, 15 * SECOND, 30 * SECOND,
  1 * MINUTE, 2 * MINUTE, 5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE,
  1 * HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR,
  1 * DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 90 * DAY, 180 * DAY, 365 * DAY,
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 一段点集的起止时刻（忽略非有限的时间）。
 * @param points - 权益点。
 * @returns 起止时刻；没有可用点时 undefined。
 */
export function equityTimeDomain(points: readonly EquityChartPoint[]): EquityTimeDomain | undefined {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    if (!Number.isFinite(point.at)) continue;
    if (point.at < from) from = point.at;
    if (point.at > to) to = point.at;
  }
  return Number.isFinite(from) && Number.isFinite(to) ? { from, to } : undefined;
}

/**
 * 把一个视口夹回数据范围内，并尽量保持跨度。
 * @param domain - 想要的视口。
 * @param data - 数据的时间范围。
 * @returns 夹回后的视口；跨度不小于数据跨度时就是数据范围。
 */
export function clampEquityDomain(domain: EquityTimeDomain, data: EquityTimeDomain): EquityTimeDomain {
  const dataSpan = data.to - data.from;
  const span = domain.to - domain.from;
  if (!(dataSpan > 0)) return { from: data.from, to: data.to };
  if (!(span > 0) || span >= dataSpan) return { from: data.from, to: data.to };
  const from = clamp(domain.from, data.from, data.to - span);
  return { from, to: from + span };
}

/**
 * 平移视口；越界时贴住数据边缘，不改变跨度。
 * @param domain - 当前视口。
 * @param shiftMs - 平移量，正数向现在。
 * @param data - 数据的时间范围。
 * @returns 平移后的视口。
 */
export function panEquityDomain(domain: EquityTimeDomain, shiftMs: number, data: EquityTimeDomain): EquityTimeDomain {
  return clampEquityDomain({ from: domain.from + shiftMs, to: domain.to + shiftMs }, data);
}

/**
 * 以光标位置为锚点缩放视口。
 * @param domain - 当前视口。
 * @param ratio - 光标在绘图区里的横向比例（0..1）。
 * @param factor - 跨度倍率；小于 1 放大，大于 1 缩小。
 * @param data - 数据的时间范围。
 * @returns 缩放后的视口。
 */
export function zoomEquityDomain(
  domain: EquityTimeDomain,
  ratio: number,
  factor: number,
  data: EquityTimeDomain,
): EquityTimeDomain {
  const dataSpan = data.to - data.from;
  const span = domain.to - domain.from;
  if (!(dataSpan > 0) || !(span > 0) || !Number.isFinite(factor)) return { from: data.from, to: data.to };
  const minSpan = Math.min(dataSpan, Math.max(SECOND, dataSpan / 2_000));
  const anchor = clamp(ratio, 0, 1);
  const nextSpan = clamp(span * factor, minSpan, dataSpan);
  const time = domain.from + anchor * span;
  const from = time - anchor * nextSpan;
  return clampEquityDomain({ from, to: from + nextSpan }, data);
}

/**
 * 数据变化后该用什么视口。
 * @param viewport - 当前显式视口；undefined 表示自动框住全部点。
 * @param previousData - 变化前的数据范围。
 * @param nextData - 变化后的数据范围。
 * @returns 新的显式视口；undefined 表示继续自动框住全部点。
 */
export function nextEquityViewport(
  viewport: EquityTimeDomain | undefined,
  previousData: EquityTimeDomain,
  nextData: EquityTimeDomain,
): EquityTimeDomain | undefined {
  if (viewport === undefined) return undefined;
  if (previousData.from === nextData.from && previousData.to === nextData.to) return viewport;
  const span = viewport.to - viewport.from;
  if (!(span > 0)) return undefined;
  const slack = span * 0.02;
  const appended = nextData.to > previousData.to;
  const coversStart = viewport.from <= previousData.from + slack;
  const coversEnd = viewport.to >= previousData.to - slack;
  if (coversStart && coversEnd) return undefined;
  if (appended && coversEnd) {
    return clampEquityDomain({ from: nextData.to - span, to: nextData.to }, nextData);
  }
  return viewport;
}

/**
 * 视口是否已经贴在数据的最左缘：拖到这里就该向宿主翻一页更早的历史。
 * @param domain - 当前视口。
 * @param data - 数据的时间范围。
 * @returns 是否贴着最左缘（12% 视口跨度内）。
 */
export function shouldLoadOlder(domain: EquityTimeDomain, data: EquityTimeDomain): boolean {
  const span = domain.to - domain.from;
  if (!(span > 0)) return false;
  return domain.from <= data.from + span * 0.12;
}

/**
 * 时间点在该跨度下的显示文案；横轴刻度与 hover 共用。
 * @param time - 时刻。
 * @param span - 当前视口跨度（毫秒）。
 * @param locale - 界面语言。
 * @returns 时间标签。
 */
export function equityTimeText(time: number, span: number, locale: 'zh' | 'en'): string {
  const tag = locale === 'zh' ? 'zh-CN' : 'en-US';
  const options: Intl.DateTimeFormatOptions = span <= 10 * MINUTE
    ? { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }
    : span <= DAY
      ? { hour: '2-digit', minute: '2-digit', hour12: false }
      : span <= 30 * DAY
        ? { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
        : span <= 365 * DAY
          ? { month: '2-digit', day: '2-digit' }
          : { year: 'numeric', month: '2-digit' };
  try {
    const parts = new Intl.DateTimeFormat(tag, options).formatToParts(time);
    const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((entry) => entry.type === type)?.value ?? '';
    if (span <= 10 * MINUTE) return `${part('hour')}:${part('minute')}:${part('second')}`;
    if (span <= DAY) return `${part('hour')}:${part('minute')}`;
    if (span <= 30 * DAY) return `${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`;
    if (span <= 365 * DAY) return `${part('month')}-${part('day')}`;
    return `${part('year')}-${part('month')}`;
  } catch {
    return '';
  }
}

/**
 * 按整齐时间间隔生成横轴刻度；跨天时对齐到本地午夜，短时间范围显示到秒。
 * @param domain - 时间域。
 * @param target - 期望的刻度数量。
 * @param locale - 界面语言。
 * @returns 升序的刻度。
 */
export function equityTimeTicks(domain: EquityTimeDomain, target: number, locale: 'zh' | 'en'): EquityTimeTick[] {
  const { from, to } = domain;
  if (!Number.isFinite(from) || !Number.isFinite(to) || !(to > from)) return [];
  const span = to - from;
  const rough = span / Math.max(1, target);
  const step = TIME_STEPS.find((entry) => entry >= rough) ?? TIME_STEPS[TIME_STEPS.length - 1]!;
  const times: number[] = [];
  if (step >= DAY) {
    const days = Math.max(1, Math.round(step / DAY));
    const cursor = new Date(from);
    cursor.setHours(0, 0, 0, 0);
    if (cursor.getTime() < from) cursor.setDate(cursor.getDate() + days);
    for (let guard = 0; cursor.getTime() <= to && guard < 1_000; guard += 1) {
      times.push(cursor.getTime());
      cursor.setDate(cursor.getDate() + days);
    }
  } else {
    const offset = -new Date(from).getTimezoneOffset() * MINUTE;
    const first = Math.ceil((from + offset) / step) * step - offset;
    for (let time = first; time <= to; time += step) times.push(time);
  }
  return times.map((time) => ({ time, label: equityTimeText(time, span, locale) }));
}
