/**
 * 标的目录索引:把各 venue 的 `/symbols` 结果落到一份 SQLite,供自选做服务端搜索。
 *
 * ## 为什么是 SQLite,而不是再读 100 份 JSON
 *
 * 目录本身已经有缓存(宿主内存 1 小时、`cache/symbols/<venue>.json` 24 小时),
 * 但自选弹窗要的是「跨全部源按代码/名称查一行」。逐个源读 JSON 意味着 94 次
 * HTTP + 几 MB 解析 + 前端再 fold 一遍;索引把这件事变成一次带索引的查询。
 *
 * ## 它只是缓存
 *
 * 可丢、可重建、坏库改名后重建。失败只让搜索退回「没有索引」,绝不让读取路径
 * 抛错。`symbol` 存的是**目录行**(ticker/描述/市场),不是行情,也不进用户数据。
 *
 * @module dsh-invest/host/catalog/index
 */

export * from './slots.ts';
export * from './sources.ts';
export * from './arbiter.ts';

import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { VenueSymbol } from '../feed/index.ts';

/**
 * 索引 schema 版本。形状变了就重建(缓存允许丢)。
 *
 * 2:空查询改成按 base 的全局分页,且目录行的 name 来自 provider 目录切面
 *    (湖只有代码)。旧库重建一次,已装的用户才不用等 24 小时 TTL 才看到名字。
 */
const SCHEMA_VERSION = 3;

/** 一次搜索的行数上限(路由还会再夹一次)。 */
export const CATALOG_SEARCH_LIMIT_MAX = 2_000;
/** 默认一次搜索的行数。 */
export const CATALOG_SEARCH_LIMIT_DEFAULT = 500;
/**
 * 分页游标上限。
 *
 * 索引是缓存,行数有界;给一个远大于真实行数的上限,是为了让「翻到没有」变成
 * 「回空页」,而不是让一个坏参数把 SQLite 拖进一次长扫描。
 */
export const CATALOG_SEARCH_OFFSET_MAX = 1_000_000;

const SEARCH_ESCAPE = "\\";

/** 把 ticker + 描述折成 base/quote/name。与自选弹层的旧解析同一条规则。 */
export interface CatalogSymbolParts {
  readonly base: string;
  readonly quote: string;
  readonly name?: string;
}

/**
 * 拆分一行目录。
 *
 * 描述里有 `BASE / QUOTE` 就拆开;没有就把 ticker 原样当 base。这样股票/ETF
 * (`600519` / `贵州茅台`)不会被误拆,而 `BTC / USDT` 能与同一个 base 的其他源聚合。
 * @param ticker - 源给的代码。
 * @param description - 描述(可缺席)。
 * @returns base/quote/name。
 */
export function splitCatalogSymbol(ticker: string, description?: string, type?: string): CatalogSymbolParts {
  const code = ticker.trim();
  const text = description?.trim() ?? '';
  const slash = text.indexOf('/');
  if (slash >= 0) {
    const base = text.slice(0, slash).trim();
    const quote = text.slice(slash + 1).trim();
    return {
      base: base === '' ? code : base,
      quote,
    };
  }
  /*
   * 湖索引只有 symbol、没有描述:币安目录读湖时一行是 `BTCUSDT`。这两个是加密的
   * 同一套写法,拆出 base 才能与其它源的 `BTC / USDT` 聚合。股票/ETF/外汇不拆:
   * `600519`、`EURUSD` 里的 `USD` 是身份的一部分。
   */
  const crypto = type === 'crypto' || type === 'futures';
  if (crypto) {
    const prefix = code.lastIndexOf(':');
    const head = prefix >= 0 ? code.slice(0, prefix + 1) : '';
    const symbol = prefix >= 0 ? code.slice(prefix + 1) : code;
    const match = /^(.*?)(USDT|USDC|BUSD|FDUSD|TUSD|USD|EUR|GBP|JPY|BTC|ETH|BNB|TRY|BRL|ARS|KRW|AUD|CAD|CHF)$/i.exec(symbol);
    if (match !== null && (match[1] ?? '') !== '') {
      return {
        base: match[1]!.replace(/[-/_]$/, ''),
        quote: match[2]!,
        ...(text === '' || text === code ? {} : { name: text }),
      };
    }
    // 带市场前缀的 ticker(`linear-usdt:BTCUSDT`)即使拆不出计价币,base 也该是符号本身。
    if (head !== '') {
      return {
        base: symbol,
        quote: '',
        ...(text === '' || text === code ? {} : { name: text }),
      };
    }
  }
  return {
    base: code,
    quote: '',
    ...(text === '' || text === code ? {} : { name: text }),
  };
}

/** 索引里的一行。 */
export interface CatalogRow {
  readonly venue: string;
  readonly market: string;
  readonly ticker: string;
  readonly description?: string;
  readonly type?: string;
  readonly base: string;
  readonly quote: string;
  readonly name?: string;
}

/** 一次搜索的入参。 */
export interface CatalogSearchQuery {
  readonly q: string;
  readonly limit?: number;
  /** 跳过多少行。浏览与搜索走**同一份**稳定顺序,翻页靠它前进。 */
  readonly offset?: number;
  /**
   * 只在这些 venue 里搜。
   *
   * 资产类别 tab 用它把分页范围缩到一类源 —— 否则「股票」这类筛子是客户端在
   * 已加载的几百行里做的,翻到哪只有哪,下面的行永远等不到。
   * `undefined` = 全部 venue;空数组 = 一个都没有(返回空页)。
   */
  readonly venues?: readonly string[];
}

/** 一次搜索的结果。 */
export interface CatalogSearchResult {
  readonly q: string;
  readonly rows: readonly CatalogRow[];
  readonly total: number;
  readonly limit: number;
}

/** 一个 venue 的索引状态。 */
export interface CatalogVenueState {
  readonly venue: string;
  readonly rows: number;
  readonly fetchedAt: number;
}

/** 索引状态。 */
export interface CatalogStatus {
  readonly available: boolean;
  readonly rows: number;
  readonly venues: readonly CatalogVenueState[];
  readonly updatedAt?: number;
  readonly message?: string;
}

/** 索引面。 */
export interface CatalogIndex {
  /** 用一份目录替换某个 venue 的全部行。 */
  replaceVenue(venue: string, symbols: readonly VenueSymbol[], at: number): boolean;
  /** 搜索;q 为空时按 venue 取样。 */
  search(query: CatalogSearchQuery): CatalogSearchResult;
  /** 按 venue + ticker(+ 可选 market)精确取一行;没有时 undefined。 */
  symbol(venue: string, ticker: string, market?: string): CatalogRow | undefined;
  /** 索引状态(诊断/进度)。 */
  status(): CatalogStatus;
  /** 某个 venue 最后一次成功写入的时间;没有时 undefined。 */
  venueFetchedAt(venue: string): number | undefined;
  /** 关闭连接(测试/退出用)。 */
  close(): void;
}

/** 构造参数。 */
export interface CatalogIndexOptions {
  /** 数据库文件路径。 */
  readonly file: string;
  /** 诊断出口。 */
  readonly warn?: (message: string) => void;
}

/** SQLite 行。 */
type Row = Record<string, unknown>;

const DDL = `
CREATE TABLE IF NOT EXISTS symbol(
  venue TEXT NOT NULL, market TEXT NOT NULL, ticker TEXT NOT NULL,
  ticker_upper TEXT NOT NULL, base TEXT NOT NULL, base_upper TEXT NOT NULL,
  quote TEXT NOT NULL, description TEXT, type TEXT, name TEXT,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY(venue, market, ticker)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS symbol_ticker_upper ON symbol(ticker_upper);
CREATE INDEX IF NOT EXISTS symbol_base_upper ON symbol(base_upper);
CREATE TABLE IF NOT EXISTS venue_state(
  venue TEXT PRIMARY KEY, rows INTEGER NOT NULL, fetched_at INTEGER NOT NULL
) WITHOUT ROWID;
`;

/** 把 LIKE 的通配符转义成字面量。 */
function likePattern(value: string, prefix: boolean): string {
  const escaped = value.replace(/[\\%_]/g, (match) => `${SEARCH_ESCAPE}${match}`);
  return prefix ? `${escaped}%` : `%${escaped}%`;
}

/** 夹一个整数参数。 */
function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** 从一行 SQLite 结果构造对外行。 */
function rowOf(raw: Row): CatalogRow {
  return {
    venue: String(raw['venue']),
    market: String(raw['market'] ?? ''),
    ticker: String(raw['ticker']),
    ...(typeof raw['description'] === 'string' ? { description: raw['description'] } : {}),
    ...(typeof raw['type'] === 'string' ? { type: raw['type'] } : {}),
    base: String(raw['base']),
    quote: String(raw['quote'] ?? ''),
    ...(typeof raw['name'] === 'string' ? { name: raw['name'] } : {}),
  };
}

/**
 * 造一个目录索引。
 * @param options - 文件与诊断出口。
 * @returns 索引面;数据库打不开时退化成「永远空结果」。
 */
export function createCatalogIndex(options: CatalogIndexOptions): CatalogIndex {
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  let db: DatabaseSync | undefined;
  let failed = false;
  let closed = false;

  /**
   * 旧库改名保留,再重建。
   *
   * schema 升级不是「坏了」,文件名要能区分:`stale` 一眼看出是版本不符,
   * `corrupt` 才需要看诊断。
   */
  const moveAside = (suffix: 'corrupt' | 'stale' = 'corrupt'): void => {
    try {
      renameSync(options.file, `${options.file}.${suffix}-${Date.now()}`);
    } catch {
      // 文件不存在/没权限:下一次重试会再报一次。
    }
    for (const suffix of ['-wal', '-shm']) {
      try {
        rmSync(`${options.file}${suffix}`, { force: true });
      } catch {
        // 清理失败不阻断重建。
      }
    }
  };

  /** 开库 + 建表 + 自检;失败抛给调用方决定是否重建。 */
  function openFresh(): DatabaseSync {
    const database = new DatabaseSync(options.file);
    try {
      database.exec(
        'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;'
        + ' PRAGMA auto_vacuum=INCREMENTAL;',
      );
      const versionRow = database.prepare('PRAGMA user_version').get() as Row | undefined;
      const version = Number(versionRow?.['user_version'] ?? 0);
      if (version === 0) {
        database.exec(DDL);
        database.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      } else if (version !== SCHEMA_VERSION) {
        throw new Error(`schema 版本是 ${version},期望 ${SCHEMA_VERSION}`);
      }
      const check = database.prepare('PRAGMA quick_check').get() as Row | undefined;
      if (String(check?.['quick_check'] ?? '') !== 'ok') throw new Error('quick_check 未通过');
      return database;
    } catch (error) {
      try {
        database.close();
      } catch {
        // 关不上不影响结论。
      }
      throw error;
    }
  }

  /** 另一个实例握着写锁:等下一轮,绝不把好库当坏库改名。 */
  function isBusy(error: unknown): boolean {
    const text = String((error as { message?: unknown } | undefined)?.message ?? error);
    return /locked|busy|SQLITE_BUSY/i.test(text);
  }

  /** 懒开库;失败返回 undefined。 */
  function openDb(): DatabaseSync | undefined {
    if (db !== undefined) return db;
    if (closed || failed) return undefined;
    try {
      mkdirSync(dirname(options.file), { recursive: true });
      db = openFresh();
      return db;
    } catch (error) {
      if (isBusy(error)) {
        warn(`[dsh-invest] 标的目录索引被占用,本次跳过(${options.file}):${String(error)}`);
        return undefined;
      }
      warn(`[dsh-invest] 打开标的目录索引失败,准备重建(${options.file}):${String(error)}`);
      moveAside(/schema 版本/.test(String((error as { message?: unknown })?.message ?? error)) ? 'stale' : 'corrupt');
      try {
        db = openFresh();
        return db;
      } catch (second) {
        failed = true;
        warn(`[dsh-invest] 重建标的目录索引失败(${options.file}):${String(second)}`);
        return undefined;
      }
    }
  }

  return {
    replaceVenue(venue, symbols, at) {
      const database = openDb();
      if (database === undefined) return false;
      const rows = symbols
        .map((symbol) => {
          const ticker = symbol.ticker.trim();
          if (ticker === '') return undefined;
          const parts = splitCatalogSymbol(ticker, symbol.description, symbol.type);
          return {
            market: symbol.market?.trim() ?? '',
            ticker,
            tickerUpper: ticker.toUpperCase(),
            base: parts.base,
            baseUpper: parts.base.toUpperCase(),
            quote: parts.quote,
            description: symbol.description?.trim() ?? null,
            type: symbol.type?.trim() ?? null,
            name: parts.name ?? null,
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== undefined);
      try {
        database.exec('BEGIN IMMEDIATE');
        database.prepare('DELETE FROM symbol WHERE venue = ?').run(venue);
        const insert = database.prepare(
          `INSERT OR REPLACE INTO symbol
            (venue, market, ticker, ticker_upper, base, base_upper, quote, description, type, name, fetched_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const row of rows) {
          insert.run(
            venue, row.market, row.ticker, row.tickerUpper, row.base, row.baseUpper,
            row.quote, row.description, row.type, row.name, at,
          );
        }
        database.prepare(
          `INSERT INTO venue_state(venue, rows, fetched_at) VALUES (?, ?, ?)
           ON CONFLICT(venue) DO UPDATE SET rows = excluded.rows, fetched_at = excluded.fetched_at`,
        ).run(venue, rows.length, at);
        database.exec('COMMIT');
        return true;
      } catch (error) {
        try {
          database.exec('ROLLBACK');
        } catch {
          // 事务已经不在。
        }
        warn(`[dsh-invest] 写标的目录索引失败(${venue}):${String(error)}`);
        return false;
      }
    },

    search(query) {
      const q = query.q.trim();
      const limit = clampInt(query.limit, CATALOG_SEARCH_LIMIT_DEFAULT, 1, CATALOG_SEARCH_LIMIT_MAX);
      const offset = clampInt(query.offset, 0, 0, CATALOG_SEARCH_OFFSET_MAX);
      const database = openDb();
      if (database === undefined) return { q, rows: [], total: 0, limit };
      try {
        const venues = query.venues === undefined
          ? undefined
          : [...new Set(query.venues.map((venue) => venue.trim()).filter((venue) => venue !== ''))];
        if (venues !== undefined && venues.length === 0) return { q, rows: [], total: 0, limit };
        const venueWhere = venues === undefined
          ? ''
          : `venue IN (${venues.map(() => '?').join(',')})`;
        const venueArgs = venues ?? [];
        if (q === '') {
          /*
           * 浏览列表按 base 全局排序,而不是「每个 venue 取几行」:翻页必须落在
           * **同一份**顺序上,否则第二页会把 base 更小的行插到用户已经看过的
           * 位置前面,列表在滚动时整体跳一次。按 base 排也仍然覆盖多个源 ——
           * 同一个字母区间里各 venue 的行是交错的,不会让第一个源刷满一页。
           */
          const where = venueWhere === '' ? '' : `WHERE ${venueWhere}`;
          const rows = database.prepare(
            `SELECT venue, market, ticker, description, type, base, quote, name FROM symbol
             ${where}
             ORDER BY base_upper, venue, market, ticker
             LIMIT ? OFFSET ?`,
          ).all(...venueArgs, limit, offset) as Row[];
          const totalRow = database.prepare(
            `SELECT COUNT(*) AS n FROM symbol ${where}`,
          ).get(...venueArgs) as Row | undefined;
          return { q, rows: rows.map(rowOf), total: Number(totalRow?.['n'] ?? 0), limit };
        }
        const needle = q.toUpperCase();
        const contains = likePattern(needle, false);
        const prefix = likePattern(needle, true);
        const description = likePattern(q, false);
        const match = `(ticker_upper LIKE ? ESCAPE '${SEARCH_ESCAPE}'
          OR base_upper LIKE ? ESCAPE '${SEARCH_ESCAPE}'
          OR description LIKE ? ESCAPE '${SEARCH_ESCAPE}'
          OR name LIKE ? ESCAPE '${SEARCH_ESCAPE}')`;
        const where = venueWhere === '' ? match : `${match} AND ${venueWhere}`;
        const rows = database.prepare(
          `SELECT venue, market, ticker, description, type, base, quote, name FROM symbol
           WHERE ${where}
           ORDER BY CASE
             WHEN ticker_upper = ? THEN 0
             WHEN base_upper = ? THEN 1
             WHEN ticker_upper LIKE ? ESCAPE '${SEARCH_ESCAPE}' THEN 2
             WHEN base_upper LIKE ? ESCAPE '${SEARCH_ESCAPE}' THEN 3
             ELSE 4 END,
             venue, ticker_upper, market, ticker
           LIMIT ? OFFSET ?`,
        ).all(contains, contains, description, description, ...venueArgs, needle, needle, prefix, prefix, limit, offset) as Row[];
        const totalRow = database.prepare(
          `SELECT COUNT(*) AS n FROM symbol WHERE ${where}`,
        ).get(contains, contains, description, description, ...venueArgs) as Row | undefined;
        return { q, rows: rows.map(rowOf), total: Number(totalRow?.['n'] ?? 0), limit };
      } catch (error) {
        warn(`[dsh-invest] 搜索标的目录索引失败:${String(error)}`);
        return { q, rows: [], total: 0, limit };
      }
    },

    symbol(venue, ticker, market) {
      const database = openDb();
      if (database === undefined) return undefined;
      const tickerUpper = ticker.trim().toUpperCase();
      if (tickerUpper === '') return undefined;
      try {
        const raw = market === undefined || market.trim() === ''
          ? database.prepare(
            'SELECT venue, market, ticker, description, type, base, quote, name FROM symbol WHERE venue = ? AND ticker_upper = ? ORDER BY market LIMIT 1',
          ).get(venue, tickerUpper)
          : database.prepare(
            'SELECT venue, market, ticker, description, type, base, quote, name FROM symbol WHERE venue = ? AND ticker_upper = ? AND market = ? LIMIT 1',
          ).get(venue, tickerUpper, market.trim());
        return raw === undefined ? undefined : rowOf(raw as Row);
      } catch (error) {
        warn(`[dsh-invest] 读取标的目录行失败(${venue}:${ticker}):${String(error)}`);
        return undefined;
      }
    },
    status() {
      const database = openDb();
      if (database === undefined) {
        return { available: false, rows: 0, venues: [], message: '目录索引不可用' };
      }
      try {
        const totalRow = database.prepare('SELECT COUNT(*) AS n FROM symbol').get() as Row | undefined;
        const venues = (database.prepare(
          'SELECT venue, rows, fetched_at FROM venue_state ORDER BY venue',
        ).all() as Row[]).map((row): CatalogVenueState => ({
          venue: String(row['venue']),
          rows: Number(row['rows'] ?? 0),
          fetchedAt: Number(row['fetched_at'] ?? 0),
        }));
        const updatedAt = venues.reduce<number | undefined>(
          (max, venue) => (max === undefined || venue.fetchedAt > max ? venue.fetchedAt : max),
          undefined,
        );
        return {
          available: true,
          rows: Number(totalRow?.['n'] ?? 0),
          venues,
          ...(updatedAt === undefined ? {} : { updatedAt }),
        };
      } catch (error) {
        warn(`[dsh-invest] 读标的目录索引状态失败:${String(error)}`);
        return { available: false, rows: 0, venues: [], message: '目录索引读取失败' };
      }
    },

    venueFetchedAt(venue) {
      const database = openDb();
      if (database === undefined) return undefined;
      try {
        const row = database.prepare('SELECT fetched_at FROM venue_state WHERE venue = ?').get(venue) as Row | undefined;
        return row === undefined ? undefined : Number(row['fetched_at']);
      } catch {
        return undefined;
      }
    },

    close() {
      if (closed) return;
      closed = true;
      try {
        db?.close();
      } catch {
        // 已关闭/已坏:释放失败不影响调用方。
      }
      db = undefined;
    },
  };
}
