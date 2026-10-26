/**
 * Pine 批量执行的共享实现 —— host 半与 client 半都走这里,所以「怎么把
 * `IndicatorBar` 变成 pinets 的 K 线」「怎么把 `context.plots` 映射回契约」只有一份。
 *
 * pinets 的 `context.plots` 除了指标线还带 `__labels__` / `__lines__` 之类的绘图
 * 容器(键以 `__` 开头),它们不是数值序列,必须跳过。
 *
 * @module dsh-invest-pine/shared/run
 */

import type {
  IndicatorBar,
  IndicatorOutput,
  IndicatorPlot,
  IndicatorWarning,
} from 'dsh-invest';

/** pinets 需要的 OHLCV 行(它自己的 `Kline`;比 `IndicatorBar` 多几个字段)。 */
interface PineBar {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  quoteAssetVolume: number;
  numberOfTrades: number;
  takerBuyBaseAssetVolume: number;
  takerBuyQuoteAssetVolume: number;
  ignore: number;
}

/** 执行脚本的最小切面:真 `PineTS` 与用例替身都满足。 */
export interface PineRunner {
  run(script: string): Promise<{ plots?: unknown; warnings?: unknown }>;
}

/** 构造 runner。默认是真 pinets;测试可以换掉。可以异步(懒加载 peer)。 */
export type PineFactory = (bars: PineBar[]) => PineRunner | Promise<PineRunner>;

/** 一次批量运行的选项(与 `IndicatorEngine.run` 的 opts 兼容)。 */
export interface RunPineOptions {
  inputs?: Record<string, unknown>;
  signal?: AbortSignal;
  /**
   * 测试缝:替换 `PineTS` 构造。
   *
   * 不把 pinets 的产物形状摊进契约面 —— 这里只承诺「给我一个能 run 的东西」。
   */
  createPine?: PineFactory;
}

/** pinets 的 `plots` 条目(只声明用到的字段)。 */
interface PinePlotPoint {
  value?: number;
  options?: { color?: string };
}

interface PinePlotEntry {
  title?: string;
  options?: { color?: string };
  data?: PinePlotPoint[];
}

/**
 * 把一个 `IndicatorBar` 映射成 pinets 的 K 线。
 *
 * `closeTime` 取 `time + 1`:契约只有开盘时间,而 pinets 的 Kline 要求收盘时间存在;
 * 用 1ms 而不是 `time` 自己,是为了让「收盘时间严格晚于开盘时间」这条不变量成立。
 * @param bar - 契约 K 线。
 * @returns pinets 的 K 线。
 */
function toPineBar(bar: IndicatorBar): PineBar {
  return {
    openTime: bar.time,
    closeTime: bar.time + 1,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    // IndicatorBar.volume 可选;pinets 的 Kline 要求数字,缺失就是没有成交量。
    volume: bar.volume ?? 0,
    quoteAssetVolume: 0,
    numberOfTrades: 0,
    takerBuyBaseAssetVolume: 0,
    takerBuyQuoteAssetVolume: 0,
    ignore: 0,
  };
}

/**
 * 造一个 `AbortError`。
 *
 * 不用 `DOMException`:host 侧(node)没有它,而两半共用这份实现。
 * @returns name 为 `AbortError` 的错误。
 */
function abortError(): Error {
  const error = new Error('Pine 运行已中止');
  error.name = 'AbortError';
  return error;
}

/**
 * 已中止就抛 `AbortError`。
 *
 * 放在 `run` 的入口**和**结束后:入口处拦掉排队中的调用,结束后拦掉「跑完才发现
 * 页面已经切走」的那一次(结果不再有人要)。
 * @param signal - 可选的中止信号。
 */
export function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted === true) throw abortError();
}

/** 只接受有限的数字行号(字符串/NaN 都算没给)。 */
function toLineNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 取错误消息;非 Error 的抛出物退化成 `String(...)`。 */
function messageOf(error: unknown): string {
  if (
    typeof error === 'object'
    && error !== null
    && typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  return String(error);
}

/**
 * 从抛出的东西里找行号。
 *
 * 四来源按可靠性排序:结构化字段(`error.line`、`error.loc.line`)优先,然后才是
 * 消息里的 `line N` 与 pinets 转译器的 `at L:C` 后缀(pinets 0.11 会给出
 * `Failed to transpile … at 3:6`)。都找不到就返回 undefined —— 不猜。
 * @param error - 抛出物。
 * @returns 行号,或 undefined。
 */
function lineOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null) {
    const record = error as { line?: unknown; loc?: { line?: unknown } };
    const direct = toLineNumber(record.line) ?? toLineNumber(record.loc?.line);
    if (direct !== undefined) return direct;
  }
  const message = messageOf(error);
  const named = /\bline[:\s]+(\d+)\b/i.exec(message);
  if (named !== null) return Number(named[1]);
  const transpiler = /\bat (\d+):\d+\s*$/.exec(message);
  return transpiler === null ? undefined : Number(transpiler[1]);
}

/** 把任意抛出物归一化成带 `line N:` 前缀的 Error。 */
function normalizeError(error: unknown): Error {
  const message = messageOf(error);
  const line = lineOf(error);
  if (line === undefined) return new Error(message, { cause: error });
  const prefix = `line ${line}:`;
  // 消息本身已经带前缀时不再叠一层(pinets 的运行期错误会自己写成 `line N: …`)。
  return new Error(
    message.startsWith(prefix) ? message : `${prefix} ${message}`,
    { cause: error },
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** 已经带错误码的错误(如 `engine-missing`)原样往上走,不再裹成 `line N:`。 */
function isCodedError(error: unknown): boolean {
  return error instanceof Error && typeof (error as { code?: unknown }).code === 'string';
}

/**
 * 把 pinets 的 `plots` 映射成契约形状。
 *
 * `values` 与输入 bars 等长是**契约**:pinets 只返回它有值的点,而下游按 bar 下标
 * 画线。所以这里按 `barCount` 定长补齐/截断 —— 少一个点就让整条线错位一格。
 * pinets 在脚本引用未来值时给的是 NaN,统一成 `null`,让下游只面对一种「缺失」。
 * @param raw - `context.plots`(未经验证)。
 * @param barCount - 输入 bars 的根数(`values` 的目标长度)。
 * @returns 指标线数组。
 */
function mapPlots(raw: unknown, barCount: number): IndicatorPlot[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const plots: IndicatorPlot[] = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    // 绘图容器(`__labels__` / `__lines__` / …)不是数值序列。
    if (key.startsWith('__')) continue;
    // pinets 版本漂移时条目可能不是对象:退化成一整条 null,而不是让整次运行失败。
    const entry = (typeof value === 'object' && value !== null ? value : {}) as PinePlotEntry;
    const data = Array.isArray(entry.data) ? entry.data : [];
    const color = entry.options?.color ?? data[0]?.options?.color;
    const values = Array.from({ length: barCount }, (_, index) => {
      const point = data[index];
      const value = point?.value;
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    });
    const title = entry.title ?? key;
    plots.push(color === undefined ? { title, values } : { title, color, values });
  }
  return plots;
}

/** pinets 的告警用 `bar`(0 基),契约用 `line`(1 基);优先保留显式的 `line`。 */
function warningLine(entry: { line?: unknown; bar?: unknown }): number | undefined {
  const line = toLineNumber(entry.line);
  if (line !== undefined) return line;
  const bar = toLineNumber(entry.bar);
  return bar === undefined ? undefined : bar + 1;
}

/**
 * 把 pinets 的运行时告警投影成契约形状。
 * @param raw - `context.warnings`(未经验证)。
 * @returns 告警数组;形状不对时是空数组。
 */
function mapWarnings(raw: unknown): IndicatorWarning[] {
  if (!Array.isArray(raw)) return [];
  const warnings: IndicatorWarning[] = [];
  for (const entry of raw) {
    if (
      typeof entry === 'object'
      && entry !== null
      && typeof (entry as { message?: unknown }).message === 'string'
    ) {
      const record = entry as { message: string; line?: unknown; bar?: unknown };
      const line = warningLine(record);
      warnings.push(line === undefined
        ? { message: record.message }
        : { message: record.message, line });
    }
  }
  return warnings;
}

/**
 * pinets 缺失时的编码错误。
 *
 * `code` 是宿主动作层的错误码(`engine-missing` 已经在核心的错误码表里)——
 * 装了这个包却没装 peer,症状应该是一句「请安装 pinets」,而不是模块解析栈。
 * @param cause - 动态 import 的原始错误。
 * @returns 带 `code: 'engine-missing'` 的 Error。
 */
function engineMissingError(cause: unknown): Error {
  const error = new Error(
    '缺少 pinets:host 半需要它来执行 Pine 脚本(安装:pnpm add pinets)。',
    { cause },
  );
  (error as Error & { code?: string }).code = 'engine-missing';
  return error;
}

/**
 * 默认 runner:真的 pinets,且**懒加载**。
 *
 * 顶层 import 会让 host 半在 pinets peer 缺席时直接加载失败 —— 连 `apply` 都到不了,
 * 注册表里就不会有 `pine`。动态 import 把失败推迟到第一次真正运行脚本,并且能给出
 * 可识别的 `engine-missing`。
 * @param bars - pinets 的 K 线。
 * @returns 能 run 的 runner。
 */
async function defaultPine(bars: PineBar[]): Promise<PineRunner> {
  let pinets: typeof import('pinets');
  try {
    pinets = await import('pinets');
  } catch (error) {
    throw engineMissingError(error);
  }
  return new pinets.PineTS(bars);
}

/**
 * 用 pinets 跑一次 Pine 脚本。
 * @param script - Pine 源码。
 * @param bars - 契约 K 线(按时间升序)。
 * @param opts - 中止信号与测试缝。
 * @returns 契约产出。
 */
export async function runPine(
  script: string,
  bars: readonly IndicatorBar[],
  opts: RunPineOptions = {},
): Promise<IndicatorOutput> {
  assertNotAborted(opts.signal);
  const createPine = opts.createPine ?? defaultPine;
  try {
    const runner = await createPine(bars.map(toPineBar));
    const context = await runner.run(script);
    assertNotAborted(opts.signal);
    return {
      plots: mapPlots(context.plots, bars.length),
      warnings: mapWarnings(context.warnings),
    };
  } catch (error) {
    // AbortError 是「用户/页面要求停」,不是脚本错误;不能裹成 `line N:`。
    // 带 code 的错误(engine-missing)同理:动作层靠 code 翻译,不能丢。
    if (isAbortError(error) || isCodedError(error)) throw error;
    throw normalizeError(error);
  }
}
