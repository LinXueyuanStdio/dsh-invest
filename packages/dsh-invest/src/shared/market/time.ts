/**
 * 时间轴 —— 频率与**知识时间**语义(契约层)。
 *
 * ## 两个独立的维度,不许混
 *
 * 1. **频率**:逐笔 → 快照 → 分钟 → 日/周/月 → 事件;
 * 2. **时间语义**:事件时间(事情何时发生)与**知识时间**(我们何时知道)。
 *
 * 第 2 条是投资领域最容易被跳过、也最贵的一条:复权因子会被追溯修订、财报会被更正、
 * 退市标的会从行情源里消失、指数成分会事后调整。只用事件时间存储的历史数据,
 * **回测必然偷看未来**。
 *
 * 本模块把"以什么时点为准"做成一个**必填参数**({@link AsOf}),而不是一个全局开关 ——
 * 全局开关的表现是"忘了传就默认读最新",而那个默认值在回测里恰好是最坏的一个。
 *
 * @module dsh-invest/shared/market/time
 */

declare const EPOCH_MS: unique symbol;

/**
 * UTC 毫秒时间戳。
 *
 * 全库**只存 UTC**,市场时区只用于日历解析与展示(见 `Venue.timeZone`)。
 * 存本地时间会让"夏令时切换那天的第 25 小时"变成一类无法修复的历史数据。
 */
export type EpochMs = number & { readonly [EPOCH_MS]: true };

/**
 * 构造 `EpochMs`。
 *
 * 校验有限性并向下取整到毫秒。拒绝 `NaN` / `Infinity` 是因为它们会静默污染
 * 后续所有比较(`NaN` 参与的区间判断恒为 false),表现是"数据莫名其妙筛不出来"。
 * @param value - 毫秒时间戳。
 * @returns 带上标记的时间戳。
 */
export function epochMs(value: number): EpochMs {
  if (!Number.isFinite(value)) throw new TypeError('epochMs: 必须是有限数');
  return Math.trunc(value) as EpochMs;
}

/**
 * 频率。
 *
 * 名字用**人类约定**的写法(`1m` = 一分钟,`1M` = 一个月),因为它在 URL 与配置里
 * 直接面向用户;大小写敏感是刻意的 —— 把 `1m` 与 `1M` 归一化会让"一个月"和"一分钟"
 * 在某个忘记加转换的地方互换。
 */
export const RESOLUTIONS = [
  'tick',
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '6h',
  '8h',
  '12h',
  '1d',
  '1w',
  '1M',
  '1q',
  '1y',
] as const;

/** 频率。 */
export type Resolution = (typeof RESOLUTIONS)[number];

/**
 * 旧写法 / Vela 写法 → 规范 `Resolution`。
 *
 * `60m` 与 `1h` 是**同一个频率**的两种写法:保留两套的唯一后果是某处忘记转换,
 * 于是界面上有档位、点了报错。所以只允许规范值进入类型,读旧值时在这里折一次。
 * `1m` / `1M` 的大小写敏感是刻意的 —— 一分钟与一个月不能互相归一化。
 * @param input - 旧文档、路由参数或 Vela 周期。
 * @returns 规范频率;不认识时 undefined。
 */
export function normalizeResolution(input: string): Resolution | undefined {
  const text = input.trim();
  if (text === '') return undefined;
  const direct = RESOLUTION_ALIASES[text];
  if (direct !== undefined) return direct;
  // Vela 的日/周/月是大写单字母;其它大小写不做归一化。
  const upper = text.toUpperCase();
  return upper === 'D' || upper === 'W' || upper === 'M' ? RESOLUTION_ALIASES[upper] : undefined;
}

/** 旧写法与 Vela 写法的别名表;键区分大小写。 */
const RESOLUTION_ALIASES: Readonly<Record<string, Resolution>> = {
  tick: 'tick',
  '1': '1m',
  '1m': '1m',
  '5': '5m',
  '5m': '5m',
  '15': '15m',
  '15m': '15m',
  '30': '30m',
  '30m': '30m',
  '60': '1h',
  '60m': '1h',
  '1h': '1h',
  '120': '2h',
  '2h': '2h',
  '240': '4h',
  '4h': '4h',
  '360': '6h',
  '6h': '6h',
  '480': '8h',
  '8h': '8h',
  '720': '12h',
  '12h': '12h',
  D: '1d',
  '1d': '1d',
  W: '1w',
  '1w': '1w',
  M: '1M',
  '1M': '1M',
  '1q': '1q',
  '1y': '1y',
};

/**
 * 判断一个值是不是已知频率。
 * @param value - 待判定的值。
 * @returns 属于 {@link RESOLUTIONS} 时为 true。
 */
export function isResolution(value: unknown): value is Resolution {
  return typeof value === 'string' && (RESOLUTIONS as readonly string[]).includes(value);
}

/**
 * 固定时长频率对应的毫秒数。
 *
 * **月/季/年刻意不在这里**:它们的时长取决于具体日历(28-31 天、闰年、交易所临时休市),
 * 给一个近似值会让"用毫秒数切时间窗"的代码在月末悄悄偏移一格。
 * 需要它们时走交易日历,而不是乘法。
 */
const FIXED_RESOLUTION_MS: Partial<Record<Resolution, number>> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '2h': 7_200_000,
  '4h': 14_400_000,
  '6h': 21_600_000,
  '8h': 28_800_000,
  '12h': 43_200_000,
  '1d': 86_400_000,
  '1w': 604_800_000,
};

/**
 * 取固定时长频率的毫秒数。
 * @param resolution - 频率。
 * @returns 毫秒数;该频率没有固定时长(逐笔 / 月 / 季 / 年)时返回 `undefined`。
 */
export function resolutionMs(resolution: Resolution): number | undefined {
  return FIXED_RESOLUTION_MS[resolution];
}

/**
 * 读取的时间基准。
 *
 * 每一次读取都必须显式给出它 —— 见文件头。两种取值的取舍写在这里:
 * - `latest`:盯盘用。它**不是**默认值,只是两种选择里的一种;
 * - `at(t)`:复盘与回测用。"截至 t 我知道什么"。
 */
export type AsOf =
  | { readonly kind: 'latest' }
  | { readonly kind: 'at'; readonly t: EpochMs };

/** 读最新。冻结成常量,避免调用方各自造一个同形对象(浅比较就会失效)。 */
export const LATEST: AsOf = Object.freeze({ kind: 'latest' });

/**
 * 构造"截至某时刻"的时间基准。
 * @param t - 知识时间上界。
 * @returns 冻结的 `AsOf`。
 */
export function asOfAt(t: EpochMs): AsOf {
  return Object.freeze({ kind: 'at', t });
}

/**
 * 把 `AsOf` 序列化成稳定的缓存键片段。
 *
 * 缓存键**必须**含它:不含 as-of 的缓存会让一次回测拿到另一代数据 ——
 * 这是最隐蔽的一类错误,因为它只在数据被修订之后才显形。
 * @param asOf - 时间基准。
 * @returns 稳定字符串。
 */
export function asOfKey(asOf: AsOf): string {
  return asOf.kind === 'latest' ? 'latest' : `at:${asOf.t}`;
}
