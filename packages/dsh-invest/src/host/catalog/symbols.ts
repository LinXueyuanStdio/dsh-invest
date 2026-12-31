/**
 * 标的目录的 SQLite 分组索引。每个来源行有一个成员，组权重随成员在同一事务更新。
 * 全市场按持久索引浏览，限定查询只对命中成员使用同一条 SQL 聚合规则。
 */
import type { DatabaseSync } from 'node:sqlite';
import type { CatalogLookup } from '../../shared/invest/catalog.ts';
import {
  canonicalCode, foldSearchText, majorRankOfBase, quoteRankOf, regionOfEntry,
  type SymbolSearchSource,
} from '../../shared/invest/symbol-search.ts';
import { COLLATION_ID, createTermKey } from './symbol-terms.ts';

const GROUP_ORDER = `special, crypto, major, cap DESC, float_cap DESC, amount DESC, quantity DESC,
  last_price DESC, code_key, name_key, priority, stable, group_key`;
const MEMBER_ORDER = 'source_rank, quote_rank, ticker_key, venue, ticker, slot';
const GROUP_FIELDS = 'group_key, special, crypto, major, cap, float_cap, amount, quantity, last_price, code_key, name_key, priority, stable';

const DDL = `
CREATE TABLE IF NOT EXISTS symbol_term(path TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS symbol_slot(
  slot TEXT PRIMARY KEY, generation INTEGER NOT NULL, source_spec TEXT NOT NULL, after_ticker TEXT,
  indexed_rows INTEGER NOT NULL CHECK (indexed_rows >= 0)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS symbol_member(
  slot TEXT NOT NULL, ticker TEXT NOT NULL, venue TEXT NOT NULL, group_key TEXT NOT NULL,
  source_rank REAL NOT NULL, quote_rank INTEGER NOT NULL, ticker_key TEXT NOT NULL,
  region TEXT NOT NULL, crypto INTEGER NOT NULL, major INTEGER NOT NULL,
  base TEXT NOT NULL, base_key TEXT NOT NULL, label TEXT NOT NULL,
  name TEXT, name_key TEXT, event_title TEXT, fallback_key TEXT NOT NULL,
  market_cap REAL, float_market_cap REAL, turnover REAL, volume REAL, price REAL,
  PRIMARY KEY(slot, ticker)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS symbol_members ON symbol_member(group_key, ${MEMBER_ORDER});
CREATE TABLE IF NOT EXISTS symbol_group(
  group_key TEXT PRIMARY KEY, special INTEGER NOT NULL, crypto INTEGER NOT NULL, major INTEGER,
  cap REAL, float_cap REAL, amount REAL, quantity REAL, last_price REAL,
  code_key TEXT, name_key TEXT NOT NULL, priority REAL NOT NULL, stable TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS symbol_browse ON symbol_group(${GROUP_ORDER});
CREATE TEMP TABLE IF NOT EXISTS changed_symbol(group_key TEXT PRIMARY KEY) WITHOUT ROWID;
`;

/** 各标量独立取最大值，名称取组内第一个有名称的来源，事件标题只认代表行。 */
function groupsOf(input: string, searching: boolean): string {
  return `ranked AS (
    SELECT m.*,
      first_value(slot) OVER members AS first_slot, first_value(ticker) OVER members AS first_ticker,
      first_value(name) OVER names AS first_name,
      first_value(name_key) OVER names AS first_name_key,
      min(venue || char(0) || ticker || char(0) || slot) OVER members AS stable,
      max(market_cap) OVER members AS cap, max(float_market_cap) OVER members AS float_cap,
      max(turnover) OVER members AS amount, max(volume) OVER members AS quantity, max(price) OVER members AS last_price
      ${searching ? `, max(instr(label, :needle) > 0) OVER members AS venue_match,
         symbol_fold(base) AS folded_base, symbol_fold(ticker) AS folded_ticker` : ''}
    FROM ${input}
    WINDOW members AS (PARTITION BY m.group_key ORDER BY ${MEMBER_ORDER}
                       ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING),
           names AS (PARTITION BY m.group_key ORDER BY name IS NULL, ${MEMBER_ORDER})
  ), groups AS (
    SELECT r.group_key, symbol_special(r.region, coalesce(r.event_title, r.first_name)) AS special,
      r.crypto, CASE WHEN r.crypto THEN r.major END AS major,
      CASE WHEN NOT r.crypto THEN r.cap END AS cap,
      CASE WHEN NOT r.crypto THEN r.float_cap END AS float_cap,
      CASE WHEN NOT r.crypto THEN r.amount END AS amount,
      CASE WHEN NOT r.crypto THEN r.quantity END AS quantity,
      CASE WHEN NOT r.crypto THEN r.last_price END AS last_price,
      CASE WHEN NOT r.crypto THEN r.base_key END AS code_key,
      CASE WHEN r.event_title IS NOT NULL THEN r.fallback_key
           ELSE coalesce(r.first_name_key, r.fallback_key) END AS name_key,
      r.source_rank AS priority, r.stable
      ${searching ? `, CASE
        WHEN :needle = '' OR r.folded_base = :needle OR r.folded_ticker = :needle THEN 0
        WHEN instr(r.folded_base, :needle) = 1 OR instr(r.folded_ticker, :needle) = 1 THEN 1
        WHEN instr(r.folded_base, :needle) > 0 OR instr(r.folded_ticker, :needle) > 0 THEN 2
        WHEN instr(symbol_fold(coalesce(r.name, r.event_title, r.first_name)), :needle) > 0
          OR instr(symbol_fold(r.event_title), :needle) > 0 THEN 3
        WHEN r.venue_match THEN 4 ELSE 5 END AS tier` : ''}
    FROM ranked r WHERE r.slot = r.first_slot AND r.ticker = r.first_ticker
  )`;
}

const REBUILD_GROUPS = `
  DELETE FROM symbol_group WHERE group_key IN changed_symbol;
  WITH ${groupsOf('changed_symbol c CROSS JOIN symbol_member m ON m.group_key = c.group_key', false)}
  INSERT INTO symbol_group(${GROUP_FIELDS}) SELECT ${GROUP_FIELDS} FROM groups;
  DELETE FROM changed_symbol;
`;

function qualified(alias: string, fields: string): string {
  return fields.split(',').map((field) => alias + '.' + field.trim()).join(', ');
}

/** 分页单位是成员行。只为当前页回表取完整资料，跨页的同组成员保持相邻。 */
function pageOf(browse: boolean, searching: boolean): string {
  const groupOrder = (searching ? 'tier, ' : '') + GROUP_ORDER;
  const fields = qualified('g', groupOrder.replaceAll(' DESC', '')) + ', ' + qualified('m', MEMBER_ORDER);
  return `page AS MATERIALIZED (
    SELECT ${fields}
    FROM ${browse ? 'symbol_group g INDEXED BY symbol_browse' : 'groups g'}
    CROSS JOIN ${browse ? 'symbol_member m INDEXED BY symbol_members' : 'matched m'}
      ON m.group_key = g.group_key
    ORDER BY ${qualified('g', groupOrder)}, ${qualified('m', MEMBER_ORDER)}
    LIMIT ? OFFSET ?
  )
  SELECT a.*, p.group_key${browse ? '' : ', (SELECT count(*) FROM matched) AS total'} FROM page p CROSS JOIN active_instrument a
    ON a.slot = p.slot AND a.ticker = p.ticker
  ORDER BY ${qualified('p', groupOrder)}, ${qualified('p', MEMBER_ORDER)}`;
}

export interface SymbolScope {
  q: string;
  from: string;
  useFts: boolean;
  where: string;
  matchArgs: string[];
  filterArgs: string[];
}

export function symbolPage(db: DatabaseSync, scope: SymbolScope, limit: number, offset: number, region?: string, member?: CatalogLookup) {
  const { q, from, where, matchArgs, filterArgs } = scope;
  if (!q && !where && !region && !member) {
    const total = Number(db.prepare('SELECT coalesce(sum(indexed_rows), 0) AS n FROM symbol_slot').get()!['n']);
    const rows = db.prepare(`WITH ${pageOf(true, false)}`).all(limit, offset);
    return { total, rows };
  }
  const args = [...matchArgs, ...filterArgs];
  const filters = [];
  if (region) {
    filters.push('b.region = ?');
    args.push(region);
  }
  if (member) {
    // 先按 venue + ticker 找组，再按 symbol_members 取同组行。缺市场且跨组时不能猜。
    filters.push(`b.group_key = (
      SELECT min(m.group_key) FROM active_instrument i
      JOIN symbol_member m ON m.slot = i.slot AND m.ticker = i.ticker
      WHERE i.venue = ? AND i.ticker = ? ${member.market ? 'AND i.market = ?' : ''}
      HAVING count(DISTINCT m.group_key) = 1
    )`);
    args.push(member.venue, member.ticker);
    if (member.market) args.push(member.market);
  }
  // 没有结构化过滤时直接按全文索引中的主键取成员，跳过 active 的第二次随机读。
  const base = scope.useFts && !where
    ? `FROM instrument_fts f JOIN symbol_member b ON b.slot = f.slot AND b.ticker = f.ticker
        WHERE instrument_fts MATCH ?`
    : `FROM ${from} JOIN symbol_member b ON b.slot = a.slot AND b.ticker = a.ticker ${where}`;
  const hits = filters.length ? base + (where || scope.useFts ? ' AND ' : ' WHERE ') + filters.join(' AND ') : base;
  const sql = `WITH matched AS MATERIALIZED (SELECT b.* ${hits}),
    ${groupsOf('matched m', !!q)}, ${pageOf(false, !!q)}`;
  const rows = db.prepare(sql).all(q ? { ':needle': foldSearchText(q) } : {}, ...args, limit, offset);
  // 越过末页时没有一行可附带 total，才需要单独计数。
  const total = rows.length ? Number(rows[0]!['total'])
    : offset === 0 ? 0 : Number(db.prepare(`SELECT count(*) AS n ${hits}`).get(...args)!['n']);
  return { total, rows };
}

const BATCH = 256;

function insertMembers(staging: boolean): string {
  return `
  WITH input AS MATERIALIZED (
    SELECT a.slot, a.venue, a.ticker, a.quote, a.name, a.description, a.type, a.event_title, a.event_id,
      a.market_cap, a.float_market_cap, a.turnover, a.volume, a.price, symbol_base(a.base, a.ticker) AS code,
      symbol_region(a.ticker, a.market, a.type) AS region
    FROM symbol_delta d CROSS JOIN ${staging ? 'staging_instrument' : 'active_instrument'} a
      ON a.slot = :slot AND a.ticker = d.ticker ${staging ? 'AND a.generation = :gen' : ''}
    ORDER BY random()
  ), keys AS (
    SELECT *, CASE WHEN event_id IS NULL THEN region || ':' || symbol_code(code, region)
                   ELSE 'event:' || venue || ':' || event_id END AS g,
       CASE WHEN event_id IS NULL THEN code ELSE 'event:' || venue || ':' || event_id END AS display
    FROM input
  )
  INSERT INTO ${staging ? 'prepared_member' : 'symbol_member'}
  SELECT slot, ticker, venue, g, :priority, symbol_quote(quote), symbol_key(2, ticker),
         region, symbol_crypto(type), symbol_major(display), display, symbol_key(0, display),
         :label, coalesce(name, description), symbol_key(1, coalesce(name, description)),
         CASE WHEN event_id IS NOT NULL THEN event_title END,
         CASE WHEN event_id IS NOT NULL AND event_title IS NOT NULL THEN symbol_key(1, event_title)
              WHEN coalesce(name, description) IS NULL THEN symbol_key(1, display) ELSE '' END,
         market_cap, float_market_cap, turnover, volume, price
    FROM keys`;
}

const TOUCH = `INSERT OR IGNORE INTO changed_symbol
  SELECT m.group_key FROM symbol_delta d CROSS JOIN symbol_member m
    ON m.slot = ? AND m.ticker = d.ticker`;

// 只在影响组身份、顺序或权重的列变化时更新成员。其它资料在查询最后一步由 active 回表。
const PROJECTION = ['base', 'market', 'type', 'quote', 'name', 'description', 'event_id', 'event_title',
  'market_cap', 'float_market_cap', 'turnover', 'volume', 'price'];

/** 在 active 切换前分别找出分组与全文索引受影响的代码，含新增与删除。 */
export function deltaSql(table: 'prepared_delta' | 'fts_delta', columns: readonly string[]): string {
  return `INSERT INTO ${table}
  SELECT a.ticker FROM active_instrument a
    LEFT JOIN staging_instrument s ON s.slot = a.slot AND s.generation = :gen AND s.ticker = a.ticker
    WHERE a.slot = :slot AND (s.ticker IS NULL OR ${columns.map((k) => `a.${k} IS NOT s.${k}`).join(' OR ')})
  UNION ALL SELECT s.ticker FROM staging_instrument s
    WHERE s.slot = :slot AND s.generation = :gen
      AND NOT EXISTS (SELECT 1 FROM active_instrument a WHERE a.slot = s.slot AND a.ticker = s.ticker)`;
}

const DELTA = deltaSql('prepared_delta', PROJECTION);

export function createSymbolIndex(db: DatabaseSync, sourceOf: (venue: string) => SymbolSearchSource | undefined) {
  db.exec(DDL);
  if (db.prepare("SELECT value FROM meta WHERE key = 'symbol_collation'").get()?.['value'] !== COLLATION_ID) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (db.prepare("SELECT value FROM meta WHERE key = 'symbol_collation'").get()?.['value'] !== COLLATION_ID) {
        db.exec('DELETE FROM symbol_slot; DELETE FROM symbol_group; DELETE FROM symbol_member; DELETE FROM symbol_term');
        db.prepare("INSERT OR REPLACE INTO meta VALUES ('symbol_collation', ?)").run(COLLATION_ID);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  db.exec(`
    CREATE TEMP TABLE symbol_delta(ticker TEXT PRIMARY KEY) WITHOUT ROWID;
    CREATE TEMP TABLE prepared_delta(ticker TEXT PRIMARY KEY) WITHOUT ROWID;
    CREATE TEMP TABLE prepared_member AS SELECT * FROM symbol_member WHERE 0;
  `);
  let source: SymbolSearchSource | undefined;
  let term = createTermKey(db);
  db.function('symbol_fold', (s) => foldSearchText(String(s ?? '')));
  db.function('symbol_special', (region, name) =>
    Number(region === 'cn' && /^(?:\*?ST|S\*?ST|PT|退市|退)/u.test(String(name ?? '').trim())));
  db.function('symbol_base', (base, ticker) => String(base).trim() || String(ticker));
  db.function('symbol_code', (code, region) => canonicalCode(String(code), String(region)));
  db.function('symbol_region', (ticker, market, type) => regionOfEntry({
    ticker: String(ticker), market: String(market), type: String(type ?? ''),
  }, source));
  db.function('symbol_quote', (quote) => quoteRankOf(String(quote)));
  db.function('symbol_crypto', (type) => Number(source?.assetClass?.trim().toLowerCase() === 'crypto'
    || String(type).trim().toLowerCase() === 'crypto'));
  db.function('symbol_major', (base) => majorRankOfBase(String(base)));
  db.function('symbol_key', (kind, text) => text === null ? null : term(Number(kind), String(text)));

  const spec = (venue: string) => JSON.stringify(sourceOf(venue) ?? null);
  const state = db.prepare('SELECT * FROM symbol_slot WHERE slot = ?');
  const complete = (slot: string, venue: string, generation: number) => {
    const row = state.get(slot);
    return row?.['generation'] === generation && row['source_spec'] === spec(venue) && row['after_ticker'] === null;
  };

  function project(slot: string, venue: string, spec: string, generation?: number) {
    source = JSON.parse(spec) ?? undefined;
    // 随机遍历增量，避免输入已按代码排序时逐个追加到比较树的最右侧。
    return db.prepare(insertMembers(generation !== undefined)).run({
      ':slot': slot, ':priority': source?.order ?? Number.MAX_SAFE_INTEGER,
      ':label': foldSearchText(source?.label.zh || source?.label.en || venue),
      ...(generation === undefined ? {} : { ':gen': generation }),
    });
  }

  function apply(slot: string, venue: string, generation: number, after: string | null, staged?: string) {
    db.prepare(TOUCH).run(slot);
    const removed = db.prepare('DELETE FROM symbol_member WHERE slot = ? AND ticker IN symbol_delta').run(slot);
    const inserted = staged === undefined
      ? project(slot, venue, spec(venue))
      : db.prepare('INSERT INTO symbol_member SELECT * FROM prepared_member').run();
    if (staged !== undefined) db.exec('DELETE FROM prepared_member');
    db.prepare(TOUCH).run(slot);
    db.exec(REBUILD_GROUPS);
    db.exec('DELETE FROM symbol_delta');
    // 行数随当前批次提交；首页计数只读各 slot 的进度，回填途中也准确。
    const rows = Number(state.get(slot)?.['indexed_rows'] ?? 0) + Number(inserted.changes) - Number(removed.changes);
    db.prepare('INSERT OR REPLACE INTO symbol_slot VALUES (?, ?, ?, ?, ?)')
      .run(slot, generation, staged ?? spec(venue), after, rows);
  }

  return {
    /**
     * 协调器串行提交。耗时的归一与文本键计算在切换 active 之前分批完成。
     * prepared_* 只在写连接内可见；两批之间其它任务可以读完整的上一代。
     */
    async prepare(slot: string, venue: string, previous: number, generation: number) {
      const sourceSpec = spec(venue);
      db.exec('DELETE FROM prepared_delta; DELETE FROM prepared_member');
      if (complete(slot, venue, previous)) {
        db.prepare(DELTA).run({ ':slot': slot, ':gen': generation });
      } else {
        db.prepare(`INSERT INTO prepared_delta SELECT ticker FROM active_instrument WHERE slot = ?
          UNION SELECT ticker FROM staging_instrument WHERE slot = ? AND generation = ?`).run(slot, slot, generation);
      }
      let cursor = '';
      for (;;) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const { changes } = db.prepare(`INSERT INTO symbol_delta SELECT ticker FROM prepared_delta
            WHERE ticker > ? ORDER BY ticker LIMIT ?`).run(cursor, BATCH);
          if (changes) {
            project(slot, venue, sourceSpec, generation);
            cursor = String(db.prepare('SELECT max(ticker) AS last FROM symbol_delta').get()!['last']);
          }
          db.exec('DELETE FROM symbol_delta; COMMIT');
          if (changes < BATCH) break;
        } catch (error) {
          term = createTermKey(db);
          try { db.exec('ROLLBACK'); } catch { /* 已回滚 */ }
          throw error;
        }
        await new Promise<void>((resolve) => { setImmediate(resolve); });
      }
      return sourceSpec;
    },
    commit(slot: string, venue: string, generation: number, sourceSpec: string) {
      db.exec('INSERT INTO symbol_delta SELECT * FROM prepared_delta; DELETE FROM prepared_delta');
      apply(slot, venue, generation, null, sourceSpec);
    },
    complete,
    /** 只在后台执行。按主键分批回填可中断、可恢复，事务内复核 generation 和 manifest。 */
    backfill(slot: string, venue: string): boolean {
      db.exec('BEGIN IMMEDIATE');
      try {
        const generation = Number(db.prepare('SELECT generation FROM slot WHERE id = ?').get(slot)?.['generation'] ?? 0);
        if (generation === 0 || complete(slot, venue, generation)) {
          db.exec('COMMIT');
          return false;
        }
        const row = state.get(slot);
        const cursor = row?.['generation'] === generation && row['source_spec'] === spec(venue)
          ? String(row['after_ticker'] ?? '') : '';
        const result = db.prepare(`INSERT INTO symbol_delta SELECT ticker FROM active_instrument
          WHERE slot = ? AND ticker > ? ORDER BY ticker LIMIT ?`).run(slot, cursor, BATCH);
        const next = result.changes < BATCH ? null
          : String(db.prepare('SELECT max(ticker) AS last FROM symbol_delta').get()!['last']);
        apply(slot, venue, generation, next);
        db.exec("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'revision'");
        db.exec('COMMIT');
        return next !== null;
      } catch (error) {
        term = createTermKey(db);
        try { db.exec('ROLLBACK'); } catch { /* 已回滚 */ }
        throw error;
      }
    },
  };
}
