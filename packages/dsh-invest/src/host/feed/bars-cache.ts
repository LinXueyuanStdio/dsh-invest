/**
 * 行情落盘缓存:按「源 / 标的 / 周期」分文件的 OHLCV。
 *
 * 布局(在工作区内,与用户数据分开):
 *
 * ```
 * .dsh-invest/cache/<source>/<SYMBOL>/<SYMBOL>_info.json
 * .dsh-invest/cache/<source>/<SYMBOL>/<SYMBOL>_<timeframe>.parquet
 * ```
 *
 * 三条不变量,每条都对应一类真实故障:
 *
 * 1. **缓存不是权威,读写失败不阻断主路径。** 上游才是价格的真源;缓存坏了只该
 *    少一段历史,不该让图表或下单链路一起失败。所以这里所有失败都折成 `warn`
 *    加一个空结果。
 * 2. **每个文件有上限,超限必须裁在最旧的尾巴上。** 无界追加的文件(旧方案的
 *    `marks.jsonl`)会一直长到磁盘写满为止;而「静默截断」又会把「多久以前的数据
 *    还在」这件事变成猜测 —— 所以保留区间写进 `info.json`。
 * 3. **旧数据要能被认出来。** `read()` 带 `updatedAt`,回退取数时由调用方标
 *    `stale`:同一个价格,三小时前和十秒前的含义完全不同,而触发器/准入门会据此
 *    做交易决定。
 *
 * @module dsh-invest/host/feed/bars-cache
 */

import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parquetReadObjects, asyncBufferFromFile } from 'hyparquet';
import { parquetWriteBuffer } from 'hyparquet-writer';
import type { FeedBar } from './index.ts';

/** 一个周期文件的身份。 */
export interface BarsCacheKey {
  /** venue id,如 `binance` / `binance_spot_*` / `tencent`。 */
  readonly source: string;
  /** 上游写法(大小写不敏感,落盘统一大写)。 */
  readonly symbol: string;
  /** Vela 规范周期(`1` / `60` / `D` …),落盘换成 `1m` / `1h` / `1d`。 */
  readonly timeframe: string;
}

/** 一次缓存读取结果。`updatedAt` 是这份文件最后一次写入的时刻。 */
export interface BarsCacheEntry {
  readonly bars: FeedBar[];
  readonly updatedAt: number;
}

/** `info.json` 里一个周期的覆盖区间。 */
export interface BarsCacheCoverage {
  readonly bars: number;
  readonly from: number;
  readonly to: number;
  readonly updatedAt: number;
}

/** `info.json` 的形状:只放「这份缓存知道什么」,不放价格本身。 */
export interface BarsCacheInfo {
  readonly schemaVersion: 1;
  readonly source: string;
  readonly symbol: string;
  readonly updatedAt: number;
  readonly timeframes: Readonly<Record<string, BarsCacheCoverage>>;
}

/** NAV 用的一条 mark 观测(由某根 bar 的收盘价推出)。 */
export interface CacheMark {
  readonly at: number;
  readonly price: number;
}

/** 落盘缓存面。 */
export interface BarsDiskCache {
  /**
   * 读一个周期文件。
   * @returns 缓存命中时的 K 线与写入时刻;没有文件或读不出来时 `undefined`。
   */
  read(key: BarsCacheKey): Promise<BarsCacheEntry | undefined>;
  /**
   * 写入一批 K 线(与已有内容按时间合并,同一时刻以新值为准,只保留最近 `MAX_BARS` 根)。
   * @param at - 这批数据的时刻(缺省用 `now()`),写进 `info.json` 的 `updatedAt`。
   */
  write(key: BarsCacheKey, bars: readonly FeedBar[], at?: number): Promise<void>;
  /**
   * 一个标的跨源、跨周期的收盘价采样,按时间升序。
   * @param symbol - 上游写法(与 {@link BarsCacheKey.symbol} 同义)。
   */
  marks(symbol: string): Promise<CacheMark[]>;
  /** 读 `info.json`(诊断用;没有文件时 `undefined`)。 */
  info(source: string, symbol: string): Promise<BarsCacheInfo | undefined>;
  /** 三个路径(测试与诊断用;不创建任何东西)。 */
  paths(key: BarsCacheKey): { readonly dir: string; readonly file: string; readonly info: string };
}

/** 构造参数。 */
export interface BarsDiskCacheOptions {
  /** 缓存根目录:调用方给 `<workspace>/.dsh-invest/cache`。 */
  readonly root: string;
  /** 诊断出口。 */
  readonly warn?: (message: string) => void;
  /** 每个周期文件保留的最大根数,缺省 {@link MAX_BARS}。 */
  readonly maxBars?: number;
  /** 时钟(测试注入)。 */
  readonly now?: () => number;
}

/**
 * 每个周期文件保留的根数。
 *
 * 取 20 000 而不是「按天」:1m 上约两周、1h 上约两年,足够 NAV 回看,又不会让
 * 单文件无限增长。超限时从最旧的一端裁,保留区间写进 `info.json`。
 */
export const MAX_BARS = 20_000;

/** Vela 周期 → 文件名里的周期标签。 */
const TIMEFRAME_LABELS: Readonly<Record<string, string>> = {
  '1': '1m',
  '3': '3m',
  '5': '5m',
  '15': '15m',
  '30': '30m',
  '45': '45m',
  '60': '1h',
  '120': '2h',
  '180': '3h',
  '240': '4h',
  '360': '6h',
  '480': '8h',
  '720': '12h',
  D: '1d',
  W: '1w',
  M: '1M',
};

/** 周期标签的单位毫秒。M 用 30 天(与 `feed/index.ts` 的 `UNIT_MS` 同口径)。 */
const LABEL_MS: Readonly<Record<string, number>> = {
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
  M: 2_592_000_000,
};

/**
 * Vela 周期转成文件名里的标签。
 *
 * 未知周期不丢:按分钟数或原串兜底,这样插件 venue 新增的周期也能落盘,而不是
 * 静静地把数据写到同一个 `custom` 文件里互相覆盖。
 * @param timeframe - Vela 周期串。
 * @returns 文件名里的周期标签。
 */
export function timeframeLabel(timeframe: string): string {
  const known = TIMEFRAME_LABELS[timeframe];
  if (known !== undefined) return known;
  const minutes = Number(timeframe);
  if (Number.isFinite(minutes) && minutes > 0) return `${Math.floor(minutes)}m`;
  return safeSegment(timeframe) || 'custom';
}

/** 周期标签代表多长时间;认不出来时按分钟给一个下限值。 */
function labelMs(label: string): number {
  const matched = /^(\d+)([mhdwM])$/.exec(label);
  if (matched === null) return 60_000;
  const unit = LABEL_MS[matched[2] ?? ''];
  return unit === undefined ? 60_000 : Number(matched[1]) * unit;
}

/**
 * 把一段任意字符串压成安全的路径段。
 *
 * 上游 ticker 有 `BTC/USDT`、`600519` 两种写法;前者直接做目录名会多出一层子目录,
 * 而 `<SYMBOL>_info.json` 的命名约定要求它必须是一段。
 * @param value - 原始串。
 * @returns 只含字母数字与 `_`/`-` 的一段;空串时返回 `''`。
 */
function safeSegment(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '');
}

/** 标的目录名:BTC/USDT 与 btcusdt 都归到 BTCUSDT。 */
function symbolSegment(symbol: string): string {
  return safeSegment(symbol).toUpperCase();
}

/** 一次合并:按时间升序、同一时刻以新值为准、只留最近 `maxBars` 根。 */
function mergeBars(existing: readonly FeedBar[], incoming: readonly FeedBar[], maxBars: number): FeedBar[] {
  const byTime = new Map<number, FeedBar>();
  for (const bar of existing) byTime.set(bar.time, bar);
  for (const bar of incoming) byTime.set(bar.time, bar);
  const merged = [...byTime.values()].sort((left, right) => left.time - right.time);
  return merged.length > maxBars ? merged.slice(merged.length - maxBars) : merged;
}

/** 一根 bar 是不是可落盘的值(坏行不写,免得把缓存本身弄坏)。 */
function usableBar(value: unknown): value is FeedBar {
  if (typeof value !== 'object' || value === null) return false;
  const bar = value as Record<string, unknown>;
  for (const field of ['time', 'open', 'high', 'low', 'close']) {
    const number = bar[field];
    if (typeof number !== 'number' || !Number.isFinite(number)) return false;
  }
  return true;
}

/**
 * 造一个落盘缓存。
 * @param options - 见 {@link BarsDiskCacheOptions}。
 * @returns 缓存面。
 */
export function createBarsDiskCache(options: BarsDiskCacheOptions): BarsDiskCache {
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const now = options.now ?? (() => Date.now());
  const maxBars = options.maxBars ?? MAX_BARS;
  /** 同一份文件的写入必须串行:tmp + rename 并发时后写的会被前写的 rename 覆盖。 */
  const queues = new Map<string, Promise<void>>();

  const pathsOf = (key: BarsCacheKey): { dir: string; file: string; info: string } => {
    const symbol = symbolSegment(key.symbol) || 'UNKNOWN';
    const dir = join(options.root, safeSegment(key.source) || 'unknown', symbol);
    return {
      dir,
      file: join(dir, `${symbol}_${timeframeLabel(key.timeframe)}.parquet`),
      info: join(dir, `${symbol}_info.json`),
    };
  };

  /** 原子写:同目录 tmp + rename(整份替换,不会留下半份文件)。 */
  const replaceFile = async (path: string, data: Uint8Array | string): Promise<void> => {
    const temporary = `${path}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      await writeFile(temporary, data);
      await rename(temporary, path);
    } catch (error) {
      await unlink(temporary).catch(() => { /* 清理失败不该盖住原始错误 */ });
      throw error;
    }
  };

  const readInfoFile = async (path: string): Promise<BarsCacheInfo | undefined> => {
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch {
      return undefined;
    }
    try {
      const raw: unknown = JSON.parse(text);
      if (typeof raw !== 'object' || raw === null) return undefined;
      const record = raw as Record<string, unknown>;
      if (record['schemaVersion'] !== 1) return undefined;
      if (typeof record['source'] !== 'string' || typeof record['symbol'] !== 'string') return undefined;
      if (typeof record['updatedAt'] !== 'number') return undefined;
      const timeframes: Record<string, BarsCacheCoverage> = {};
      const rawTimeframes = record['timeframes'];
      if (typeof rawTimeframes === 'object' && rawTimeframes !== null) {
        for (const [label, value] of Object.entries(rawTimeframes as Record<string, unknown>)) {
          if (typeof value !== 'object' || value === null) continue;
          const entry = value as Record<string, unknown>;
          const bars = entry['bars'];
          const from = entry['from'];
          const to = entry['to'];
          const updatedAt = entry['updatedAt'];
          if (typeof bars !== 'number' || !Number.isFinite(bars)) continue;
          if (typeof from !== 'number' || !Number.isFinite(from)) continue;
          if (typeof to !== 'number' || !Number.isFinite(to)) continue;
          if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) continue;
          timeframes[label] = { bars, from, to, updatedAt };
        }
      }
      return {
        schemaVersion: 1,
        source: record['source'],
        symbol: record['symbol'],
        updatedAt: record['updatedAt'],
        timeframes,
      };
    } catch {
      return undefined;
    }
  };

  const readBarsFile = async (path: string): Promise<BarsCacheEntry | undefined> => {
    let info;
    try {
      info = await stat(path);
    } catch {
      return undefined;
    }
    try {
      const file = await asyncBufferFromFile(path);
      const rows = await parquetReadObjects({ file, columns: ['time', 'open', 'high', 'low', 'close', 'volume'] });
      const bars: FeedBar[] = [];
      for (const row of rows) {
        if (!usableBar(row)) continue;
        const volume = row.volume;
        bars.push({
          time: row.time,
          open: row.open,
          high: row.high,
          low: row.low,
          close: row.close,
          ...(typeof volume === 'number' && Number.isFinite(volume) ? { volume } : {}),
        });
      }
      bars.sort((left, right) => left.time - right.time);
      return { bars, updatedAt: info.mtimeMs };
    } catch (error) {
      warn(`[dsh-invest] 读行情缓存失败(${path}):${String(error)}`);
      return undefined;
    }
  };

  /** 把一个周期的覆盖区间并进 `info.json`(其它周期的记录原样保留)。 */
  const writeInfo = async (
    key: BarsCacheKey,
    path: string,
    bars: readonly FeedBar[],
    at: number,
  ): Promise<void> => {
    const existing = await readInfoFile(path);
    const label = timeframeLabel(key.timeframe);
    const timeframes: Record<string, BarsCacheCoverage> = { ...(existing?.timeframes ?? {}) };
    const first = bars[0];
    const last = bars.at(-1);
    if (first !== undefined && last !== undefined) {
      timeframes[label] = { bars: bars.length, from: first.time, to: last.time, updatedAt: at };
    }
    const document: BarsCacheInfo = {
      schemaVersion: 1,
      source: safeSegment(key.source) || 'unknown',
      symbol: symbolSegment(key.symbol) || 'UNKNOWN',
      updatedAt: at,
      timeframes,
    };
    await replaceFile(path, `${JSON.stringify(document, null, 2)}\n`);
  };

  /** 串行化同一份文件的写入。 */
  const enqueue = (path: string, task: () => Promise<void>): Promise<void> => {
    const previous = queues.get(path) ?? Promise.resolve();
    const next = previous.then(task, task);
    // 队列里只留最后一个 promise:前面的都已完成,留着只是内存。
    queues.set(path, next.catch(() => { /* 错误已经由 task 自己吞掉 */ }));
    return next;
  };

  return {
    paths: pathsOf,

    async read(key) {
      const paths = pathsOf(key);
      const entry = await readBarsFile(paths.file);
      if (entry === undefined) return undefined;
      /*
       * `updatedAt` 取 `info.json` 里这个周期记的写入时刻,而不是文件 mtime:mtime
       * 表达的是"最后一次动过这个文件",而回退取数要说的是"这份数据是什么时候的"。
       * 两者在合并写入后通常一致,但 mtime 会被触摸、复制、解压改写。
       */
      const info = await readInfoFile(paths.info);
      const stamp = info?.timeframes[timeframeLabel(key.timeframe)]?.updatedAt;
      return { bars: entry.bars, updatedAt: stamp ?? entry.updatedAt };
    },

    async write(key, bars, at) {
      const usable = bars.filter(usableBar);
      if (usable.length === 0) return;
      const paths = pathsOf(key);
      const stamp = at ?? now();
      await enqueue(paths.file, async () => {
        try {
          await mkdir(paths.dir, { recursive: true });
          const existing = await readBarsFile(paths.file);
          const merged = mergeBars(existing?.bars ?? [], usable, maxBars);
          const buffer = parquetWriteBuffer({
            columnData: [
              { name: 'time', data: merged.map((bar) => bar.time), type: 'DOUBLE' },
              { name: 'open', data: merged.map((bar) => bar.open), type: 'DOUBLE' },
              { name: 'high', data: merged.map((bar) => bar.high), type: 'DOUBLE' },
              { name: 'low', data: merged.map((bar) => bar.low), type: 'DOUBLE' },
              { name: 'close', data: merged.map((bar) => bar.close), type: 'DOUBLE' },
              { name: 'volume', data: merged.map((bar) => bar.volume ?? 0), type: 'DOUBLE' },
            ],
          });
          await replaceFile(paths.file, new Uint8Array(buffer));
          await writeInfo(key, paths.info, merged, stamp);
        } catch (error) {
          warn(`[dsh-invest] 写行情缓存失败(${paths.file}):${String(error)}`);
        }
      });
    },

    async marks(symbol) {
      const wanted = symbolSegment(symbol);
      if (wanted === '') return [];
      let sources: string[];
      try {
        sources = await readdir(options.root);
      } catch {
        return [];
      }
      const marks: CacheMark[] = [];
      for (const source of sources) {
        const dir = join(options.root, source, wanted);
        let files: string[];
        try {
          files = await readdir(dir);
        } catch {
          continue;
        }
        for (const file of files) {
          if (!file.startsWith(`${wanted}_`) || !file.endsWith('.parquet')) continue;
          const label = file.slice(wanted.length + 1, -'.parquet'.length);
          const entry = await readBarsFile(join(dir, file));
          if (entry === undefined) continue;
          const duration = labelMs(label);
          for (const bar of entry.bars) {
            // 收盘价属于这根 bar 的**收盘**时刻,不是开盘时刻;两者差一个周期。
            marks.push({ at: bar.time + duration, price: bar.close });
          }
        }
      }
      marks.sort((left, right) => left.at - right.at);
      return marks;
    },

    async info(source, symbol) {
      const sym = symbolSegment(symbol) || 'UNKNOWN';
      return readInfoFile(join(
        options.root,
        safeSegment(source) || 'unknown',
        sym,
        `${sym}_info.json`,
      ));
    },
  };
}
