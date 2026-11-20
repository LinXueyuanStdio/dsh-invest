// src/index.ts
import { homedir } from "node:os";
import { join } from "node:path";

// src/host/actions.ts
function codedError(code, message, revision) {
  const error = new Error(message);
  error.code = code;
  if (revision !== void 0) error.revision = revision;
  return error;
}
function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}
function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function translate(error) {
  const code = error?.code;
  if (code === "bad-args" || code === "stale-revision") throw error;
  throw codedError("storage-unavailable", `发现页布局读写失败:${describeError(error)}`);
}
function optionalRevision(value) {
  if (value === void 0) return void 0;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw codedError("bad-args", "baseRevision 必须是非负整数");
  }
  return value;
}
function optionalOrder(value) {
  if (value === void 0) return void 0;
  if (!Array.isArray(value)) throw codedError("bad-args", "order 必须是字符串数组");
  return value.map((one) => {
    if (typeof one !== "string" || one === "") {
      throw codedError("bad-args", "order 里的每一项都必须是非空字符串");
    }
    return one;
  });
}
function optionalCards(value) {
  if (value === void 0) return void 0;
  if (!isPlainObject(value)) throw codedError("bad-args", "cards 必须是对象");
  const cards = {};
  for (const [id, change] of Object.entries(value)) {
    if (!isPlainObject(change)) throw codedError("bad-args", `cards['${id}'] 必须是对象`);
    const enabled = change["enabled"];
    const span = change["span"];
    if (enabled !== void 0 && typeof enabled !== "boolean") {
      throw codedError("bad-args", `cards['${id}'].enabled 必须是布尔`);
    }
    if (span !== void 0 && span !== 1 && span !== 2) {
      throw codedError("bad-args", `cards['${id}'].span 只允许 1 或 2`);
    }
    cards[id] = {
      ...enabled === void 0 ? {} : { enabled },
      ...span === void 0 ? {} : { span }
    };
  }
  return cards;
}
function layoutPatchOf(value) {
  if (!isPlainObject(value)) {
    throw codedError("bad-args", "参数必须是对象 { baseRevision?, order?, cards? }");
  }
  const baseRevision = optionalRevision(value["baseRevision"]);
  const order = optionalOrder(value["order"]);
  const cards = optionalCards(value["cards"]);
  return {
    ...baseRevision === void 0 ? {} : { baseRevision },
    ...order === void 0 ? {} : { order },
    ...cards === void 0 ? {} : { cards }
  };
}
function layoutResetArgsOf(value) {
  if (value === void 0) return {};
  if (!isPlainObject(value)) throw codedError("bad-args", "参数必须是对象 { baseRevision? }");
  const baseRevision = optionalRevision(value["baseRevision"]);
  return baseRevision === void 0 ? {} : { baseRevision };
}
function viewOf(snapshot) {
  return {
    revision: snapshot.revision,
    status: snapshot.status,
    persisted: snapshot.persisted,
    surface: "unknown",
    views: snapshot.catalog
  };
}
var DISPLAY_AT = "home";
var SET_ARGS = {
  type: "object",
  properties: {
    baseRevision: {
      type: "integer",
      minimum: 0,
      description: "上一次读到的 revision;给了就做冲突检查(不等于当前值回 stale-revision)"
    },
    order: {
      type: "array",
      items: { type: "string" },
      description: "当前卡片集合(期望目录 + 已注册,含禁用卡)的完整排列,各出现一次"
    },
    cards: {
      type: "object",
      description: "按 id 打补丁:{ '<cardId>': { enabled?: boolean, span?: 1|2 } }"
    }
  }
};
var RESET_ARGS = {
  type: "object",
  properties: {
    baseRevision: {
      type: "integer",
      minimum: 0,
      description: "给了就做冲突检查;不给则无条件重置(可覆盖读不出来的坏库)"
    }
  }
};
var LIST_ARGS = { type: "object", properties: {} };
function registerHomeCardActions(registry, service) {
  const disposers = [];
  const list = {
    name: "home.cards.list",
    side: "host",
    class: "display",
    title: "列出发现页卡片:顺序、启停、跨度与可用性",
    args: LIST_ARGS,
    displayAt: DISPLAY_AT,
    idempotency: "pure",
    timeoutMs: 1e4,
    async run() {
      try {
        return viewOf(await service.readLayout());
      } catch (error) {
        translate(error);
      }
    }
  };
  const set = {
    name: "home.cards.set",
    side: "host",
    class: "display",
    title: "调整发现页卡片:改顺序、启停与跨度(带 baseRevision)",
    args: SET_ARGS,
    displayAt: DISPLAY_AT,
    idempotency: "mutable",
    timeoutMs: 1e4,
    async run(args) {
      const patch = layoutPatchOf(args);
      try {
        return viewOf(await service.setLayout(patch));
      } catch (error) {
        translate(error);
      }
    }
  };
  const reset = {
    name: "home.cards.reset",
    side: "host",
    class: "display",
    title: "恢复发现页卡片的默认布局(可覆盖损坏的布局库)",
    args: RESET_ARGS,
    displayAt: DISPLAY_AT,
    idempotency: "mutable",
    timeoutMs: 1e4,
    async run(args) {
      const { baseRevision } = layoutResetArgsOf(args);
      try {
        return viewOf(await service.resetLayout(baseRevision));
      } catch (error) {
        translate(error);
      }
    }
  };
  const release = () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose();
      } catch {
      }
    }
  };
  try {
    disposers.push(registry.register(list));
    disposers.push(registry.register(set));
    disposers.push(registry.register(reset));
  } catch (error) {
    release();
    throw error;
  }
  return release;
}

// src/host/card-cache.ts
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

// src/shared/card-cache.ts
var CARD_CACHE_VERSION = 1;
var CARD_CACHE_MAX_ENTRY_BYTES = 256 * 1024;
var CARD_CACHE_MAX_ENTRIES = 128;
var CARD_CACHE_MAX_TOTAL_BYTES = 4 * 1024 * 1024;
var CARD_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1e3;
var CARD_CACHE_WRITE_LIMIT = 8;
function isPlainParams(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function canonicalValue(value) {
  if (value === null || value === void 0) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((one) => canonicalValue(one)).join(",")}]`;
  if (typeof value === "object") {
    const record = value;
    const keys = Object.keys(record).filter((key) => record[key] !== void 0).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalValue(record[key])}`).join(",")}}`;
  }
  return "null";
}
function canonicalCacheParams(params) {
  return canonicalValue(params === void 0 || params === null ? {} : params);
}
function cacheBytesOf(data) {
  try {
    const text = JSON.stringify(data);
    if (text === void 0) return void 0;
    return new TextEncoder().encode(text).byteLength;
  } catch {
    return void 0;
  }
}

// src/host/card-cache.ts
var BadCardCacheArgsError = class extends Error {
  code = "bad-args";
  constructor(message) {
    super(message);
    this.name = "BadCardCacheArgsError";
  }
};
var DDL = `CREATE TABLE IF NOT EXISTS card_cache (
  dataset   TEXT    NOT NULL,
  params    TEXT    NOT NULL,
  version   INTEGER NOT NULL,
  payload   TEXT    NOT NULL,
  as_of     INTEGER NOT NULL,
  cached_at INTEGER NOT NULL,
  PRIMARY KEY (dataset, params)
)`;
var DDL_INDEX = "CREATE INDEX IF NOT EXISTS card_cache_cached_at ON card_cache (cached_at)";
var UPSERT = "INSERT INTO card_cache (dataset, params, version, payload, as_of, cached_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(dataset, params) DO UPDATE SET version = excluded.version, payload = excluded.payload, as_of = excluded.as_of, cached_at = excluded.cached_at";
var SELECT_ALL = "SELECT dataset, params, payload, as_of, cached_at FROM card_cache WHERE version = ? ORDER BY cached_at DESC";
var READ_PRAGMAS = "PRAGMA busy_timeout = 3000;";
var WRITE_PRAGMAS = "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;";
function describeError2(error) {
  return error instanceof Error ? error.message : String(error);
}
function isBusy(error) {
  return /locked|busy|SQLITE_BUSY/i.test(describeError2(error));
}
function moveAside(file) {
  const target = `${file}.corrupt-${Date.now()}`;
  try {
    renameSync(file, target);
  } catch {
    return;
  }
  for (const suffix of ["-wal", "-shm"]) {
    try {
      renameSync(`${file}${suffix}`, `${target}${suffix}`);
    } catch {
    }
  }
}
function closeQuietly(db) {
  try {
    db.close();
  } catch {
  }
}
function prepare(entry, index, now) {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    throw new BadCardCacheArgsError(`entries[${index}] 必须是对象`);
  }
  const record = entry;
  const dataset = record["dataset"];
  if (typeof dataset !== "string" || dataset === "") {
    throw new BadCardCacheArgsError(`entries[${index}].dataset 必须是非空字符串`);
  }
  const rawParams = record["params"];
  if (rawParams !== void 0 && rawParams !== null && !isPlainParams(rawParams)) {
    throw new BadCardCacheArgsError(`entries[${index}].params 必须是普通对象`);
  }
  const asOf = record["asOf"];
  if (typeof asOf !== "number" || !Number.isFinite(asOf) || asOf < 0) {
    throw new BadCardCacheArgsError(`entries[${index}].asOf 必须是非负有限数`);
  }
  const data = record["data"];
  if (data === null || data === void 0) {
    throw new BadCardCacheArgsError(`entries[${index}].data 不能为空`);
  }
  const bytes = cacheBytesOf(data);
  if (bytes === void 0) {
    throw new BadCardCacheArgsError(`entries[${index}].data 不能序列化成 JSON`);
  }
  if (bytes > CARD_CACHE_MAX_ENTRY_BYTES) {
    throw new BadCardCacheArgsError(`entries[${index}].data 超过单条上限 ${CARD_CACHE_MAX_ENTRY_BYTES} 字节`);
  }
  let payload;
  try {
    payload = JSON.stringify(data);
  } catch (error) {
    throw new BadCardCacheArgsError(`entries[${index}].data 序列化失败(${describeError2(error)})`);
  }
  return {
    dataset,
    params: canonicalCacheParams(rawParams),
    payload,
    asOf: Math.trunc(asOf),
    cachedAt: now
  };
}
function recordOf(row) {
  const dataset = row["dataset"];
  const rawParams = row["params"];
  const payload = row["payload"];
  const asOf = Number(row["as_of"]);
  const cachedAt = Number(row["cached_at"]);
  if (typeof dataset !== "string" || dataset === "") return void 0;
  if (typeof rawParams !== "string" || typeof payload !== "string") return void 0;
  if (!Number.isFinite(asOf) || !Number.isFinite(cachedAt)) return void 0;
  let params;
  let data;
  try {
    params = JSON.parse(rawParams);
    data = JSON.parse(payload);
  } catch {
    return void 0;
  }
  if (params === null || typeof params !== "object" || Array.isArray(params)) return void 0;
  if (data === null || data === void 0) return void 0;
  return {
    dataset,
    params,
    data,
    asOf,
    cachedAt
  };
}
function createCardCacheDb(options) {
  const { file } = options;
  const now = options.now ?? (() => Date.now());
  const maxEntries = Math.max(1, options.maxEntries ?? CARD_CACHE_MAX_ENTRIES);
  const maxAgeMs = Math.max(0, options.maxAgeMs ?? CARD_CACHE_MAX_AGE_MS);
  const warn = options.warn ?? (() => {
  });
  let connection;
  let disposed = false;
  function open(mode) {
    if (mode === "write") mkdirSync(dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    try {
      db.exec(mode === "write" ? WRITE_PRAGMAS : READ_PRAGMAS);
      const check = db.prepare("PRAGMA quick_check").get();
      const verdict = String(check?.["quick_check"] ?? "");
      if (verdict !== "ok") throw new Error(`quick_check 未通过(${verdict || "空结果"})`);
      if (mode === "write") {
        db.exec(DDL);
        db.exec(DDL_INDEX);
      }
      return db;
    } catch (error) {
      closeQuietly(db);
      throw error;
    }
  }
  function connectionFor(mode) {
    if (connection !== void 0) {
      if (mode === "write") {
        connection.exec(WRITE_PRAGMAS);
        connection.exec(DDL);
        connection.exec(DDL_INDEX);
      }
      return connection;
    }
    const db = open(mode);
    connection = db;
    return db;
  }
  function dropConnection() {
    if (connection === void 0) return;
    closeQuietly(connection);
    connection = void 0;
  }
  function assertOpen() {
    if (disposed) throw new Error("home card cache: DB 已释放");
  }
  return {
    async read() {
      assertOpen();
      if (!existsSync(file)) return { status: "ready", entries: [] };
      try {
        const db = connectionFor("read");
        const table = db.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'card_cache'"
        ).get();
        if (table === void 0) return { status: "ready", entries: [] };
        const rows = db.prepare(SELECT_ALL).all(CARD_CACHE_VERSION);
        const nowAt = now();
        const entries = [];
        let skipped = 0;
        let bytes = 0;
        const encoder = new TextEncoder();
        for (const row of rows) {
          const record = recordOf(row);
          if (record === void 0) {
            skipped += 1;
            continue;
          }
          if (nowAt - record.cachedAt > maxAgeMs) continue;
          const size = typeof row["payload"] === "string" ? encoder.encode(row["payload"]).byteLength : 0;
          if (bytes + size > CARD_CACHE_MAX_TOTAL_BYTES) break;
          bytes += size;
          entries.push(record);
        }
        if (skipped > 0) warn(`home card cache: 跳过了 ${skipped} 条坏行`);
        return { status: "ready", entries };
      } catch (error) {
        dropConnection();
        return { status: "unavailable", entries: [], detail: describeError2(error) };
      }
    },
    async write(input) {
      assertOpen();
      if (!Array.isArray(input)) throw new BadCardCacheArgsError("entries 必须是数组");
      if (input.length > CARD_CACHE_WRITE_LIMIT) {
        throw new BadCardCacheArgsError(`一次最多写 ${CARD_CACHE_WRITE_LIMIT} 条`);
      }
      const at = now();
      const entries = input.map((entry, index) => prepare(entry, index, at));
      let db;
      try {
        db = connectionFor("write");
      } catch (error) {
        if (isBusy(error)) throw error;
        dropConnection();
        moveAside(file);
        db = connectionFor("write");
      }
      db.exec("BEGIN IMMEDIATE");
      let committed = false;
      try {
        const statement = db.prepare(UPSERT);
        for (const entry of entries) {
          statement.run(
            entry.dataset,
            entry.params,
            CARD_CACHE_VERSION,
            entry.payload,
            entry.asOf,
            entry.cachedAt
          );
        }
        db.prepare("DELETE FROM card_cache WHERE version <> ?").run(CARD_CACHE_VERSION);
        db.prepare("DELETE FROM card_cache WHERE cached_at < ?").run(at - maxAgeMs);
        const count = Number(db.prepare("SELECT COUNT(*) AS n FROM card_cache").get()?.n ?? 0);
        if (count > maxEntries) {
          db.prepare(
            "DELETE FROM card_cache WHERE rowid IN (SELECT rowid FROM card_cache ORDER BY cached_at ASC LIMIT ?)"
          ).run(count - maxEntries);
        }
        const sized = db.prepare(
          "SELECT rowid AS rid, LENGTH(CAST(payload AS BLOB)) AS bytes FROM card_cache ORDER BY cached_at DESC"
        ).all();
        let total = 0;
        const overflow = [];
        for (const row of sized) {
          total += Number(row.bytes ?? 0);
          if (total > CARD_CACHE_MAX_TOTAL_BYTES && typeof row.rid === "number") overflow.push(row.rid);
        }
        if (overflow.length > 0) {
          db.prepare(
            `DELETE FROM card_cache WHERE rowid IN (${overflow.map(() => "?").join(", ")})`
          ).run(...overflow);
        }
        db.exec("COMMIT");
        committed = true;
        return { written: entries.length };
      } finally {
        if (!committed) {
          try {
            db.exec("ROLLBACK");
          } catch {
          }
        }
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      dropConnection();
    }
  };
}

// src/shared/catalog.ts
var HOME_CARD_SEED = Object.freeze([
  {
    id: "eastmoney:today",
    name: { zh: "今天炒什么", en: "What's hot today" },
    description: { zh: "今日要闻与市场热点", en: "Today's headlines and market talking points" },
    defaultOrder: 1,
    defaultSpan: 2,
    dataset: { id: "eastmoney:headlines", params: { limit: 10 } },
    provider: "eastmoney"
  },
  {
    id: "eastmoney:hot-stocks",
    name: { zh: "热门股票", en: "Hot stocks" },
    description: { zh: "按人气排序的 A 股列表", en: "Most-followed A-share stocks" },
    defaultOrder: 2,
    defaultSpan: 2,
    dataset: { id: "eastmoney:hot-stocks", params: { limit: 20 } },
    provider: "eastmoney"
  },
  {
    id: "eastmoney:hot-sectors",
    name: { zh: "热门板块", en: "Hot sectors" },
    description: { zh: "板块涨幅与领涨股", en: "Sector moves and their leaders" },
    defaultOrder: 3,
    defaultSpan: 1,
    dataset: { id: "eastmoney:hot-sectors", params: { limit: 12 } },
    provider: "eastmoney"
  },
  {
    id: "eastmoney:limit-up",
    name: { zh: "涨停聚焦", en: "Limit-up focus" },
    description: { zh: "涨停池与连板梯队", en: "Limit-up pool and streak ladder" },
    defaultOrder: 4,
    defaultSpan: 1,
    dataset: { id: "eastmoney:limit-up", params: { limit: 20 } },
    provider: "eastmoney"
  },
  {
    id: "tencent:turnover",
    name: { zh: "成交趋势", en: "Turnover trend" },
    description: { zh: "两市成交额趋势", en: "Market turnover trend" },
    defaultOrder: 5,
    defaultSpan: 2,
    dataset: { id: "tencent:turnover", params: { limit: 30 } },
    provider: "tencent-finance"
  },
  {
    id: "eastmoney:capital-flow",
    name: { zh: "主力资金", en: "Main funds" },
    description: { zh: "主力资金流向与净流入", en: "Main-fund flows and net inflows" },
    defaultOrder: 6,
    defaultSpan: 2,
    dataset: { id: "eastmoney:capital-flow", params: { limit: 20 } },
    provider: "eastmoney"
  },
  {
    id: "tencent:global",
    name: { zh: "全球机会", en: "Global opportunities" },
    description: { zh: "全球市场与跨境机会", en: "Global markets and cross-border opportunities" },
    defaultOrder: 7,
    defaultSpan: 2,
    dataset: { id: "tencent:global", params: { limit: 20 } },
    provider: "tencent-finance"
  },
  {
    id: "eastmoney:ma",
    name: { zh: "并购重组", en: "M&A and restructuring" },
    description: { zh: "并购重组事件与进展", en: "Merger and restructuring events" },
    defaultOrder: 8,
    defaultSpan: 2,
    dataset: { id: "eastmoney:ma", params: { limit: 20 } },
    provider: "eastmoney"
  },
  {
    id: "eastmoney:calendar",
    name: { zh: "财经日历", en: "Financial calendar" },
    description: { zh: "重要财经事件与数据发布", en: "Key events and data releases" },
    defaultOrder: 9,
    defaultSpan: 2,
    dataset: { id: "eastmoney:calendar", params: { limit: 20 } },
    provider: "eastmoney"
  },
  {
    id: "eastmoney:data-center",
    name: { zh: "数据中心", en: "Data center" },
    description: { zh: "公告、研报与数据入口", en: "Filings, research and data entry points" },
    defaultOrder: 10,
    defaultSpan: 1,
    provider: "eastmoney"
  }
]);

// src/host/catalog.ts
function merge(seed, registration) {
  if (seed === void 0) {
    return registration;
  }
  const base = {
    id: seed.id,
    name: seed.name,
    description: seed.description,
    defaultOrder: seed.defaultOrder,
    defaultSpan: seed.defaultSpan,
    ...seed.dataset === void 0 ? {} : { dataset: seed.dataset }
  };
  if (registration === void 0) return base;
  const dataset = mergeDataset(seed.dataset, registration.dataset);
  return {
    ...base,
    ...registration,
    ...registration.defaultOrder === void 0 ? { defaultOrder: base.defaultOrder } : {},
    ...registration.defaultSpan === void 0 ? { defaultSpan: base.defaultSpan } : {},
    ...dataset === void 0 ? {} : { dataset }
  };
}
function mergeDataset(seeded, registered) {
  if (registered === void 0) return seeded;
  if (registered.params !== void 0) return registered;
  if (seeded === void 0 || seeded.id !== registered.id || seeded.params === void 0) return registered;
  return { ...registered, params: seeded.params };
}
function describeError3(error) {
  return error instanceof Error ? error.message : String(error);
}
function createHomeCardRegistry(options = {}) {
  const seed = options.seed ?? HOME_CARD_SEED;
  const warn = options.warn ?? (() => {
  });
  const seedById = new Map(seed.map((one) => [one.id, one]));
  const registrations = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  let disposed = false;
  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        warn(`home cards: 订阅者抛错,已隔离(${describeError3(error)})`);
      }
    }
  };
  return {
    register(card) {
      if (disposed) throw new Error("home cards: 注册表已释放");
      if (registrations.has(card.id)) {
        throw new Error(`home cards: id '${card.id}' 已经注册过了`);
      }
      registrations.set(card.id, card);
      notify();
      return () => {
        if (registrations.get(card.id) !== card) return;
        registrations.delete(card.id);
        notify();
      };
    },
    views(layout, datasets) {
      const datasetIds = new Set(datasets.map((one) => one.id));
      const intervalById = new Map(datasets.map((one) => [one.id, one.minIntervalMs]));
      const views = [];
      layout.forEach((row, position) => {
        const seeded = seedById.get(row.id);
        const registration = registrations.get(row.id);
        if (seeded === void 0 && registration === void 0) return;
        const merged = merge(seeded, registration);
        const available = registration !== void 0 && (merged.dataset === void 0 || datasetIds.has(merged.dataset.id));
        const reason = available ? void 0 : registration === void 0 ? "no-provider" : "dataset-missing";
        const minIntervalMs = merged.dataset === void 0 ? void 0 : intervalById.get(merged.dataset.id);
        views.push({
          ...merged,
          available,
          ...reason === void 0 ? {} : { reason },
          ...seeded === void 0 ? {} : { provider: seeded.provider },
          ...minIntervalMs === void 0 ? {} : { minIntervalMs },
          enabled: row.enabled,
          position,
          span: row.span
        });
      });
      return views;
    },
    defaults() {
      const rows = [];
      for (const seeded of seed) {
        const merged = merge(seeded, registrations.get(seeded.id));
        rows.push({ id: seeded.id, enabled: true, span: merged.defaultSpan ?? seeded.defaultSpan });
      }
      for (const registration of registrations.values()) {
        if (seedById.has(registration.id)) continue;
        rows.push({ id: registration.id, enabled: true, span: registration.defaultSpan ?? 1 });
      }
      return rows;
    },
    subscribe(listener) {
      if (disposed) return () => {
      };
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      registrations.clear();
      notify();
      listeners.clear();
    }
  };
}

// src/host/layout-dataset.ts
var LAYOUT_DATASET_ID = "dsh-invest-home:layout";
function createLayoutDataset(service) {
  return {
    id: LAYOUT_DATASET_ID,
    title: { zh: "发现页布局", en: "Discover layout" },
    description: {
      zh: "卡片的顺序、启停与跨度;控制数据,随写路径推送",
      en: "Card order, enabled state and spans; control data pushed on every write"
    },
    control: true,
    minIntervalMs: 0,
    cacheTtlMs: 0,
    async read() {
      return service.readLayout();
    },
    subscribe(ctx, emit) {
      let stopped = false;
      let queued = false;
      let chain = Promise.resolve();
      const pump = () => {
        if (stopped || queued) return;
        queued = true;
        chain = chain.then(async () => {
          queued = false;
          if (stopped) return;
          const snapshot = await service.readLayout().catch(() => void 0);
          if (stopped || snapshot === void 0) return;
          emit(snapshot);
        }).catch(() => {
          queued = false;
        });
      };
      const unsubscribe = service.subscribeLayout(pump);
      const stop = () => {
        if (stopped) return;
        stopped = true;
        unsubscribe();
        ctx.signal.removeEventListener("abort", stop);
      };
      ctx.signal.addEventListener("abort", stop, { once: true });
      if (ctx.signal.aborted) {
        stop();
        return { stop };
      }
      pump();
      return { stop };
    }
  };
}

// src/host/layout-db.ts
import { existsSync as existsSync2, mkdirSync as mkdirSync2, renameSync as renameSync2 } from "node:fs";
import { dirname as dirname2 } from "node:path";
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";
var StaleLayoutRevisionError = class extends Error {
  code = "stale-revision";
  /** 事务里读到的当前 revision,便于调用方重读后重试或原样回报。 */
  revision;
  constructor(revision) {
    super(`布局已被别处修改(当前 revision ${revision})`);
    this.name = "StaleLayoutRevisionError";
    this.revision = revision;
  }
};
var DDL2 = `CREATE TABLE IF NOT EXISTS home_layout (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  revision   INTEGER NOT NULL,
  cards      TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
)`;
var UPSERT2 = "INSERT INTO home_layout (id, revision, cards, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, cards = excluded.cards, updated_at = excluded.updated_at";
var SELECT_TABLE = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'home_layout'";
var SELECT_CARDS = "SELECT revision, cards FROM home_layout WHERE id = 1";
var SELECT_REVISION = "SELECT revision FROM home_layout WHERE id = 1";
var READ_PRAGMAS2 = "PRAGMA busy_timeout = 3000;";
var WRITE_PRAGMAS2 = "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;";
function describeError4(error) {
  return error instanceof Error ? error.message : String(error);
}
function closeQuietly2(db) {
  try {
    db.close();
  } catch {
  }
}
function isBusy2(error) {
  return /locked|busy|SQLITE_BUSY/i.test(describeError4(error));
}
function rowOf(value, index) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`cards[${index}] 不是对象`);
  }
  const record = value;
  const { id, enabled, span } = record;
  if (typeof id !== "string" || id === "") throw new Error(`cards[${index}].id 不是非空字符串`);
  if (typeof enabled !== "boolean") throw new Error(`cards[${index}].enabled 不是布尔`);
  if (span !== 1 && span !== 2) throw new Error(`cards[${index}].span 不是 1/2`);
  return { id, enabled, span };
}
function parseCards(raw) {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("cards 不是数组");
  return parsed.map(rowOf);
}
function rowsOf(cards) {
  return cards.map((one, index) => rowOf(one, index));
}
function revisionOf(row) {
  if (row === void 0) return 0;
  const revision = Number(row["revision"]);
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new Error(`revision 非法(${String(row["revision"])})`);
  }
  return revision;
}
function createLayoutDb(options) {
  const { file } = options;
  const defaultCards = options.defaultCards;
  const warn = options.warn ?? (() => {
  });
  let connection;
  const listeners = /* @__PURE__ */ new Set();
  let disposed = false;
  function open(mode) {
    if (mode === "write") mkdirSync2(dirname2(file), { recursive: true });
    const db = new DatabaseSync2(file);
    try {
      db.exec(mode === "write" ? WRITE_PRAGMAS2 : READ_PRAGMAS2);
      const check = db.prepare("PRAGMA quick_check").get();
      const verdict = String(check?.["quick_check"] ?? "");
      if (verdict !== "ok") throw new Error(`quick_check 未通过(${verdict || "空结果"})`);
      if (mode === "write") db.exec(DDL2);
      return db;
    } catch (error) {
      closeQuietly2(db);
      throw error;
    }
  }
  function connectionFor(mode) {
    if (connection !== void 0) {
      if (mode === "write") {
        connection.exec(WRITE_PRAGMAS2);
        connection.exec(DDL2);
      }
      return connection;
    }
    const db = open(mode);
    connection = db;
    return db;
  }
  function dropConnection() {
    if (connection === void 0) return;
    closeQuietly2(connection);
    connection = void 0;
  }
  function moveAside2() {
    const target = `${file}.corrupt-${Date.now()}`;
    try {
      renameSync2(file, target);
    } catch {
      return;
    }
    for (const suffix of ["-wal", "-shm"]) {
      try {
        renameSync2(`${file}${suffix}`, `${target}${suffix}`);
      } catch {
      }
    }
  }
  function commitOn(db, cards, baseRevision) {
    db.exec("BEGIN IMMEDIATE");
    let committed = false;
    try {
      const current = revisionOf(db.prepare(SELECT_REVISION).get());
      if (baseRevision !== void 0 && baseRevision !== current) {
        throw new StaleLayoutRevisionError(current);
      }
      const revision = current + 1;
      db.prepare(UPSERT2).run(revision, JSON.stringify(cards), Date.now());
      db.exec("COMMIT");
      committed = true;
      return { revision, persisted: true, status: "ready", cards };
    } finally {
      if (!committed) {
        try {
          db.exec("ROLLBACK");
        } catch {
        }
      }
    }
  }
  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        warn(`home layout: 订阅者抛错,已隔离(${describeError4(error)})`);
      }
    }
  }
  function assertOpen() {
    if (disposed) throw new Error("home layout: DB 已释放");
  }
  return {
    async read() {
      assertOpen();
      if (!existsSync2(file)) {
        return { revision: 0, persisted: false, status: "ready", cards: defaultCards() };
      }
      try {
        const db = connectionFor("read");
        const table = db.prepare(SELECT_TABLE).get();
        if (table === void 0) {
          return { revision: 0, persisted: false, status: "ready", cards: defaultCards() };
        }
        const row = db.prepare(SELECT_CARDS).get();
        if (row === void 0) {
          return { revision: 0, persisted: false, status: "ready", cards: defaultCards() };
        }
        return {
          revision: revisionOf(row),
          persisted: true,
          status: "ready",
          cards: parseCards(String(row["cards"]))
        };
      } catch (error) {
        dropConnection();
        return {
          revision: 0,
          persisted: false,
          status: "unavailable",
          cards: defaultCards(),
          detail: describeError4(error)
        };
      }
    },
    async write(input) {
      assertOpen();
      const cards = rowsOf(input.cards);
      const snapshot = commitOn(connectionFor("write"), cards, input.baseRevision);
      notify();
      return snapshot;
    },
    async reset(baseRevision) {
      assertOpen();
      const cards = rowsOf(defaultCards());
      let db;
      try {
        db = connectionFor("write");
      } catch (error) {
        if (isBusy2(error)) throw error;
        dropConnection();
        moveAside2();
        db = connectionFor("write");
      }
      const snapshot = commitOn(db, cards, baseRevision);
      notify();
      return snapshot;
    },
    subscribe(listener) {
      if (disposed) return () => {
      };
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      dropConnection();
    }
  };
}

// src/host/registry.ts
var FEATURES = Object.freeze(["cards", "layout", "actions", "catalog"]);
var BadLayoutArgsError = class extends Error {
  code = "bad-args";
  constructor(message) {
    super(message);
    this.name = "BadLayoutArgsError";
  }
};
function describeError5(error) {
  return error instanceof Error ? error.message : String(error);
}
function isPlainObject2(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function assertPlainObject(value, what) {
  if (!isPlainObject2(value)) throw new BadLayoutArgsError(`${what} 必须是对象`);
}
function assertBaseRevision(value) {
  if (value === void 0) return;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new BadLayoutArgsError("baseRevision 必须是非负整数");
  }
}
function withMissingCards(rows, defaults) {
  const merged = rows.map((row) => ({ ...row }));
  const known = new Set(rows.map((row) => row.id));
  for (const row of defaults) {
    if (known.has(row.id)) continue;
    known.add(row.id);
    merged.push({ id: row.id, enabled: row.enabled, span: row.span });
  }
  return merged;
}
function sameRows(left, right) {
  if (left.length !== right.length) return false;
  return left.every((row, index) => {
    const other = right[index];
    return other !== void 0 && row.id === other.id && row.enabled === other.enabled && row.span === other.span;
  });
}
function applyPatch(current, catalogIds, input) {
  const catalog = new Set(catalogIds);
  const candidates = current.map((row) => ({ ...row }));
  const byId = new Map(candidates.map((row) => [row.id, row]));
  const order = input["order"];
  if (order !== void 0) {
    if (!Array.isArray(order)) throw new BadLayoutArgsError("order 必须是数组");
    const seen = /* @__PURE__ */ new Set();
    const ordered = [];
    for (const value of order) {
      if (typeof value !== "string" || value === "") {
        throw new BadLayoutArgsError("order 里的每一项都必须是非空字符串");
      }
      const row = byId.get(value);
      if (row === void 0) throw new BadLayoutArgsError(`order 里的 '${value}' 不在当前卡片集合里`);
      if (seen.has(value)) throw new BadLayoutArgsError(`order 里的 '${value}' 出现了两次`);
      seen.add(value);
      ordered.push(row);
    }
    const missing = catalogIds.filter((id) => !seen.has(id));
    if (missing.length > 0) {
      throw new BadLayoutArgsError(
        `order 不是当前目录的完整排列(缺少 '${missing[0]}',需要 ${catalogIds.length} 张目录卡片)`
      );
    }
    candidates.length = 0;
    candidates.push(...ordered);
    for (const row of current) {
      if (catalog.has(row.id) || seen.has(row.id)) continue;
      seen.add(row.id);
      const stored = byId.get(row.id);
      if (stored !== void 0) candidates.push(stored);
    }
  }
  const patches = input["cards"];
  if (patches !== void 0) {
    assertPlainObject(patches, "cards");
    for (const [id, change] of Object.entries(patches)) {
      if (!catalog.has(id)) throw new BadLayoutArgsError(`cards 里的 '${id}' 不是目录卡片`);
      const row = byId.get(id);
      if (row === void 0) throw new BadLayoutArgsError(`cards 里的 '${id}' 不在当前卡片集合里`);
      assertPlainObject(change, `cards['${id}']`);
      const enabled = change["enabled"];
      const span = change["span"];
      if (enabled !== void 0 && typeof enabled !== "boolean") {
        throw new BadLayoutArgsError(`cards['${id}'].enabled 必须是布尔`);
      }
      if (span !== void 0 && span !== 1 && span !== 2) {
        throw new BadLayoutArgsError(`cards['${id}'].span 只允许 1 或 2`);
      }
      if (enabled !== void 0) row.enabled = enabled;
      if (span !== void 0) row.span = span;
    }
  }
  return candidates;
}
function createHomeCardsService(options) {
  const { db, registry } = options;
  const datasets = options.datasets;
  const warn = options.warn ?? (() => {
  });
  const catalogListeners = /* @__PURE__ */ new Set();
  const layoutListeners = /* @__PURE__ */ new Set();
  const notify = (listeners, what) => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        warn(`home cards: ${what}订阅者抛错,已隔离(${describeError5(error)})`);
      }
    }
  };
  void db.subscribe(() => notify(layoutListeners, "布局"));
  void registry.subscribe(() => {
    notify(catalogListeners, "目录");
    notify(layoutListeners, "布局");
  });
  const snapshotOf = (base) => {
    const rows = withMissingCards(base.cards, registry.defaults());
    return {
      revision: base.revision,
      persisted: base.persisted,
      status: base.status,
      cards: rows,
      catalog: registry.views(rows, datasets()),
      ...base.detail === void 0 ? {} : { detail: base.detail }
    };
  };
  return {
    features: FEATURES,
    register: (card) => registry.register(card),
    cards: () => registry.views(registry.defaults(), datasets()),
    async readLayout() {
      return snapshotOf(await db.read());
    },
    async setLayout(input) {
      assertPlainObject(input, "布局补丁");
      assertBaseRevision(input.baseRevision);
      const defaults = registry.defaults();
      const base = await db.read();
      const current = withMissingCards(base.cards, defaults);
      const patch = applyPatch(current, defaults.map((row) => row.id), input);
      if (input.order === void 0 && sameRows(current, patch)) {
        if (input.baseRevision !== void 0 && input.baseRevision !== base.revision) {
          throw new StaleLayoutRevisionError(base.revision);
        }
        return snapshotOf(base);
      }
      const written = await db.write({
        ...input.baseRevision === void 0 ? {} : { baseRevision: input.baseRevision },
        cards: patch
      });
      return snapshotOf(written);
    },
    async resetLayout(baseRevision) {
      assertBaseRevision(baseRevision);
      const written = await db.reset(baseRevision);
      return snapshotOf(written);
    },
    subscribe(listener) {
      catalogListeners.add(listener);
      return () => {
        catalogListeners.delete(listener);
      };
    },
    subscribeLayout(listener) {
      layoutListeners.add(listener);
      return () => {
        layoutListeners.delete(listener);
      };
    }
  };
}

// src/host/routes.ts
import { existsSync as existsSync3 } from "node:fs";
var HOME_ROUTE_PREFIX = "/dsh-invest-home";
var HOME_BODY_LIMIT = 64 * 1024;
var HOME_CACHE_BODY_LIMIT = 2 * 1024 * 1024;
var KNOWN_PATHS = /* @__PURE__ */ new Set(["/layout", "/layout/reset", "/reset", "/health", "/cards/cache"]);
function isLoopback(req) {
  const address = req.socket?.remoteAddress ?? "";
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1" || address === "::ffff:7f00:1";
}
function pathOf(raw) {
  const path = (raw ?? "/").split("?")[0] ?? "";
  return path === "" ? "/" : path;
}
function isUnderPrefix(raw) {
  const path = pathOf(raw);
  return path === HOME_ROUTE_PREFIX || path.startsWith(`${HOME_ROUTE_PREFIX}/`);
}
function routeOf(raw) {
  const path = pathOf(raw);
  const relative = path === HOME_ROUTE_PREFIX ? "" : path.startsWith(`${HOME_ROUTE_PREFIX}/`) ? path.slice(HOME_ROUTE_PREFIX.length) : path;
  return relative === "" ? "/" : relative;
}
function write(req, res, status, payload) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  if ((req.method ?? "GET").toUpperCase() === "HEAD") {
    res.end();
    return;
  }
  res.end(JSON.stringify(payload));
}
function fail(req, res, status, code, message, revision) {
  write(req, res, status, {
    ok: false,
    code,
    message,
    ...revision === void 0 ? {} : { revision }
  });
}
function writeHomeNotFound(req, res) {
  write(req, res, 404, { ok: false, code: "not-found", message: "没有这条 dsh-invest-home 路由。" });
}
function failureOf(error) {
  const coded = error;
  const revision = coded?.revision;
  if (coded?.code === "stale-revision") {
    return {
      status: 409,
      code: "stale-revision",
      ...typeof revision === "number" ? { revision } : {}
    };
  }
  if (coded?.code === "bad-args") return { status: 400, code: "bad-args" };
  return { status: 503, code: "storage-unavailable" };
}
function readBody(req, limit = HOME_BODY_LIMIT) {
  if (typeof req.on !== "function") return Promise.resolve({ status: "none" });
  const on = req.on.bind(req);
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    on("data", (chunk) => {
      if (settled) return;
      const bytes = chunk instanceof Uint8Array ? chunk : new TextEncoder().encode(typeof chunk === "string" ? chunk : String(chunk));
      size += bytes.byteLength;
      if (size > limit) {
        settle({ status: "too-large" });
        return;
      }
      chunks.push(bytes);
    });
    on("end", () => {
      const merged = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      settle({ status: "ok", text: new TextDecoder().decode(merged) });
    });
    on("error", () => {
      settle({ status: "unreadable" });
    });
    on("aborted", () => {
      settle({ status: "unreadable" });
    });
  });
}
function parseBody(body, allowEmpty) {
  const text = body.text.trim();
  if (text === "") return allowEmpty ? { ok: true, value: {} } : { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
function diagnosticOf(snapshot) {
  return {
    revision: snapshot.revision,
    persisted: snapshot.persisted,
    status: snapshot.status,
    cards: snapshot.cards,
    catalog: snapshot.catalog
  };
}
async function handleHomeRoute(req, res, deps) {
  const route = routeOf(req.url);
  const known = KNOWN_PATHS.has(route);
  if (!known && !isUnderPrefix(req.url)) return false;
  if (!isLoopback(req)) {
    fail(req, res, 403, "forbidden", "dsh-invest-home 路由只允许本机访问。");
    return true;
  }
  if (!known) {
    writeHomeNotFound(req, res);
    return true;
  }
  const method = (req.method ?? "GET").toUpperCase();
  const allow = (methods) => {
    res.setHeader("allow", methods.join(", "));
  };
  if (route === "/health") {
    if (method !== "GET" && method !== "HEAD") {
      allow(["GET", "HEAD"]);
      fail(req, res, 405, "method-not-allowed", "只支持 GET / HEAD。");
      return true;
    }
    try {
      const snapshot = await deps.service.readLayout();
      const unavailable = snapshot.status === "unavailable" ? snapshot.detail ?? "布局库不可用" : void 0;
      write(req, res, 200, {
        ok: true,
        data: {
          db: deps.dbFile,
          exists: existsSync3(deps.dbFile),
          revision: snapshot.revision,
          // 行本身在 `GET /layout` 里;健康面只要一个低基数计数。
          cards: snapshot.cards.length,
          controlDataset: deps.controlDataset,
          ...deps.cardCacheFile === void 0 ? {} : { cardCache: { file: deps.cardCacheFile, exists: existsSync3(deps.cardCacheFile) } },
          ...unavailable === void 0 ? {} : { unavailable }
        }
      });
    } catch (error) {
      const failure = failureOf(error);
      fail(req, res, failure.status, failure.code, "读不到布局状态。");
    }
    return true;
  }
  if (route === "/layout") {
    if (method === "GET" || method === "HEAD") {
      try {
        write(req, res, 200, { ok: true, data: diagnosticOf(await deps.service.readLayout()) });
      } catch (error) {
        const failure = failureOf(error);
        fail(req, res, failure.status, failure.code, "读不到布局。");
      }
      return true;
    }
    if (method !== "PUT") {
      allow(["GET", "HEAD", "PUT"]);
      fail(req, res, 405, "method-not-allowed", "读用 GET/HEAD,写用 PUT。");
      return true;
    }
    const body2 = await readBody(req);
    if (body2.status === "too-large") {
      fail(req, res, 413, "payload-too-large", "请求体超过 64 KiB。");
      return true;
    }
    if (body2.status !== "ok") {
      deps.warn?.("home routes: PUT /layout 的请求体读不出来(连接中断,或没有 body)");
      fail(req, res, 400, "bad-args", "请求体读不出来(连接中断,或没有 body)。");
      return true;
    }
    const parsed2 = parseBody(body2, false);
    if (!parsed2.ok) {
      fail(req, res, 400, "bad-args", "请求体必须是一个 JSON 对象。");
      return true;
    }
    try {
      const patch = layoutPatchOf(parsed2.value);
      const snapshot = await deps.service.setLayout(patch);
      write(req, res, 200, { ok: true, data: diagnosticOf(snapshot) });
    } catch (error) {
      const failure = failureOf(error);
      fail(req, res, failure.status, failure.code, errorMessage(error), failure.revision);
    }
    return true;
  }
  if (route === "/cards/cache") {
    if (method === "GET" || method === "HEAD") {
      if (deps.cache === void 0) {
        fail(req, res, 503, "storage-unavailable", "卡片缓存未接入。");
        return true;
      }
      try {
        const snapshot = await deps.cache.read();
        write(req, res, 200, { ok: true, data: snapshot });
      } catch (error) {
        const failure = failureOf(error);
        fail(req, res, failure.status, failure.code, "读不到卡片缓存。");
      }
      return true;
    }
    if (method !== "PUT") {
      allow(["GET", "HEAD", "PUT"]);
      fail(req, res, 405, "method-not-allowed", "读用 GET/HEAD,写用 PUT。");
      return true;
    }
    if (deps.cache === void 0) {
      fail(req, res, 503, "storage-unavailable", "卡片缓存未接入。");
      return true;
    }
    const body2 = await readBody(req, HOME_CACHE_BODY_LIMIT);
    if (body2.status === "too-large") {
      fail(req, res, 413, "payload-too-large", "缓存写回超过 2 MiB。");
      return true;
    }
    if (body2.status !== "ok") {
      deps.warn?.("home routes: PUT /cards/cache 的请求体读不出来(连接中断,或没有 body)");
      fail(req, res, 400, "bad-args", "请求体读不出来(连接中断,或没有 body)。");
      return true;
    }
    const parsed2 = parseBody(body2, false);
    if (!parsed2.ok || typeof parsed2.value !== "object" || parsed2.value === null || Array.isArray(parsed2.value)) {
      fail(req, res, 400, "bad-args", "请求体必须是 JSON 对象 { entries }。");
      return true;
    }
    const entries = parsed2.value["entries"];
    if (!Array.isArray(entries)) {
      fail(req, res, 400, "bad-args", "entries 必须是数组。");
      return true;
    }
    try {
      const result = await deps.cache.write(entries);
      write(req, res, 200, { ok: true, data: result });
    } catch (error) {
      const failure = failureOf(error);
      fail(req, res, failure.status, failure.code, errorMessage(error), failure.revision);
    }
    return true;
  }
  if (method !== "POST") {
    allow(["POST"]);
    fail(req, res, 405, "method-not-allowed", "只接受 POST。");
    return true;
  }
  const body = await readBody(req);
  if (body.status === "too-large") {
    fail(req, res, 413, "payload-too-large", "请求体超过 64 KiB。");
    return true;
  }
  if (body.status === "unreadable") {
    deps.warn?.("home routes: POST reset 的请求体读不出来(连接中断)");
    fail(req, res, 400, "bad-args", "请求体读不出来(连接中断)。");
    return true;
  }
  const parsed = body.status === "none" ? { ok: true, value: {} } : parseBody(body, true);
  if (!parsed.ok) {
    fail(req, res, 400, "bad-args", "请求体必须是 JSON 对象 { baseRevision? }。");
    return true;
  }
  try {
    const { baseRevision } = layoutResetArgsOf(parsed.value);
    const snapshot = await deps.service.resetLayout(baseRevision);
    write(req, res, 200, { ok: true, data: diagnosticOf(snapshot) });
  } catch (error) {
    const failure = failureOf(error);
    fail(req, res, failure.status, failure.code, errorMessage(error), failure.revision);
  }
  return true;
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/index.ts
var name = "dsh-invest-home";
function describeError6(error) {
  return error instanceof Error ? error.message : String(error);
}
function loggerOf(ctx) {
  let named;
  if (typeof ctx.logger === "function") {
    try {
      named = ctx.logger(
        name
      );
    } catch {
      named = void 0;
    }
  } else if (typeof ctx.logger === "object" && ctx.logger !== null) {
    named = ctx.logger;
  }
  return {
    warn: (message) => {
      if (typeof named?.warn === "function") named.warn(message);
      else console.warn(`[${name}] ${message}`);
    },
    info: (message) => {
      if (typeof named?.info === "function") named.info(message);
      else console.info(`[${name}] ${message}`);
    }
  };
}
function asInvestSeam(value) {
  if (typeof value !== "object" || value === null) return void 0;
  return value;
}
function envHome() {
  const env = globalThis.process?.env;
  const value = env?.["DSH_HOME"];
  return typeof value === "string" && value.trim() !== "" ? value : void 0;
}
function homeDirOf(ctx) {
  try {
    const seam = asInvestSeam(ctx.get?.("invest"));
    const homeDir = seam?.homeDir;
    if (typeof homeDir === "string" && homeDir.trim() !== "") return homeDir;
  } catch {
  }
  return envHome() ?? join(homedir(), ".dsh");
}
function apply(ctx) {
  const log = loggerOf(ctx);
  const registry = createHomeCardRegistry({ warn: (message) => log.warn(message) });
  const dbFile = join(homeDirOf(ctx), "invest", "home", "home.sqlite");
  const db = createLayoutDb({
    file: dbFile,
    defaultCards: () => registry.defaults(),
    warn: (message) => log.warn(message)
  });
  const cacheFile = join(homeDirOf(ctx), "invest", "home", "card-cache.sqlite");
  const cache = createCardCacheDb({
    file: cacheFile,
    warn: (message) => log.warn(message)
  });
  let controlDataset = false;
  let liveSeam;
  const datasetsOf = () => {
    try {
      const seam = asInvestSeam(ctx.get?.("invest")) ?? liveSeam;
      const list = seam?.datasets?.();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  const service = createHomeCardsService({
    db,
    registry,
    datasets: datasetsOf,
    warn: (message) => log.warn(message)
  });
  ctx.effect(() => () => {
    liveSeam = void 0;
    controlDataset = false;
    registry.dispose();
    db.dispose();
    cache.dispose();
  }, "dsh-invest-home: lifecycle");
  if (typeof ctx.provide !== "function") {
    log.warn("ctx.provide 不可用,investHomeCards 未提供(其它 host 插件拿不到卡片服务)。");
  } else {
    try {
      ctx.provide("investHomeCards", service);
    } catch (error) {
      log.warn(`investHomeCards 未提供(可能已被提供):${describeError6(error)}`);
    }
  }
  if (typeof ctx.inject !== "function") {
    log.warn("ctx.inject 不可用:布局控制 dataset / 写路由 / 卡片动作都未注册(首页可用默认布局)。");
    return;
  }
  ctx.inject(["invest"], (injected) => {
    const seam = asInvestSeam(injected.get("invest"));
    if (seam === void 0) {
      log.warn("invest 未就绪,布局控制 dataset 未注册(页面退回默认布局)。");
      return;
    }
    liveSeam = seam;
    if (typeof seam.provideDataset !== "function") {
      log.warn("invest 没有 provideDataset,布局控制 dataset 未注册(页面退回默认布局)。");
      return;
    }
    try {
      const dispose = seam.provideDataset(createLayoutDataset(service));
      controlDataset = true;
      log.info("已注册控制 dataset dsh-invest-home:layout");
      return () => {
        controlDataset = false;
        if (typeof dispose === "function") dispose();
      };
    } catch (error) {
      log.warn(`布局控制 dataset 未注册(可能已被注册):${describeError6(error)}`);
      return;
    }
  });
  ctx.inject(["webServer"], (injected) => {
    const webServer = injected.get("webServer");
    if (webServer === void 0 || typeof webServer.register !== "function") {
      log.warn("webServer 未就绪,布局写路由未注册(界面只能读,不能保存)。");
      return;
    }
    try {
      const dispose = webServer.register({
        kind: "prefix",
        path: HOME_ROUTE_PREFIX,
        /*
         * 前缀路由**必须答满**:webServer 不看返回值,谁都不写响应就是挂住连接。
         * `handleHomeRoute` 已经认领整段前缀;这里再兜一次,覆盖「载体把前缀剥掉、
         * 交给我们一条相对路径」的形态(那种路径在它眼里是前缀之外的)。
         */
        handler: async (req, res) => {
          const handled = await handleHomeRoute(req, res, {
            service,
            dbFile,
            controlDataset,
            cache,
            cardCacheFile: cacheFile,
            warn: (message) => log.warn(message)
          });
          if (!handled) writeHomeNotFound(req, res);
          return handled;
        }
      });
      log.info(`已注册 ${HOME_ROUTE_PREFIX}/*`);
      return typeof dispose === "function" ? dispose : void 0;
    } catch (error) {
      log.warn(`布局写路由未注册(可能已被注册):${describeError6(error)}`);
      return;
    }
  });
  ctx.inject(["investActions"], (injected) => {
    const actionsRegistry = injected.get("investActions");
    if (actionsRegistry === void 0 || typeof actionsRegistry.register !== "function") {
      log.warn("investActions 未就绪,home.cards.* 动作未注册(界面不受影响)。");
      return;
    }
    try {
      const dispose = registerHomeCardActions(actionsRegistry, service);
      log.info("已注册 home.cards.list / set / reset 宿主动作");
      return dispose;
    } catch (error) {
      log.warn(`home.cards.* 动作注册失败(可能已被注册):${describeError6(error)}`);
      return;
    }
  });
  if (typeof ctx.get === "function") {
    for (const [dep, what] of [
      ["invest", "布局控制 dataset"],
      ["webServer", "布局写路由"],
      ["investActions", "home.cards.* 动作"]
    ]) {
      let present;
      try {
        present = ctx.get(dep);
      } catch {
        present = void 0;
      }
      if (present === void 0 || present === null) {
        log.warn(`${dep} 尚未就绪,${what}会在它到位后自动注册。`);
      }
    }
  }
}
export {
  apply,
  name
};
//# sourceMappingURL=index.js.map
