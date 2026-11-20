// src/index.ts
import { homedir } from "node:os";
import { join } from "node:path";

// src/host/dataset-cache.ts
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

// src/shared/dataset-cache.ts
var MARKET_CACHE_VERSION = 1;
var MARKET_CACHE_MAX_ENTRY_BYTES = 256 * 1024;
var MARKET_CACHE_MAX_ENTRIES = 32;
var MARKET_CACHE_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
var MARKET_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1e3;
var MARKET_CACHE_WRITE_LIMIT = 8;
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

// src/host/dataset-cache.ts
var BadMarketCacheArgsError = class extends Error {
  code = "bad-args";
  constructor(message) {
    super(message);
    this.name = "BadMarketCacheArgsError";
  }
};
var DDL = `CREATE TABLE IF NOT EXISTS dataset_cache (
  dataset   TEXT    NOT NULL,
  params    TEXT    NOT NULL,
  version   INTEGER NOT NULL,
  payload   TEXT    NOT NULL,
  as_of     INTEGER NOT NULL,
  cached_at INTEGER NOT NULL,
  PRIMARY KEY (dataset, params)
)`;
var DDL_INDEX = "CREATE INDEX IF NOT EXISTS dataset_cache_cached_at ON dataset_cache (cached_at)";
var UPSERT = "INSERT INTO dataset_cache (dataset, params, version, payload, as_of, cached_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(dataset, params) DO UPDATE SET version = excluded.version, payload = excluded.payload, as_of = excluded.as_of, cached_at = excluded.cached_at";
var SELECT_ALL = "SELECT dataset, params, payload, as_of, cached_at FROM dataset_cache WHERE version = ? ORDER BY cached_at DESC";
var READ_PRAGMAS = "PRAGMA busy_timeout = 3000;";
var WRITE_PRAGMAS = "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;";
function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}
function isBusy(error) {
  return /locked|busy|SQLITE_BUSY/i.test(describeError(error));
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
    throw new BadMarketCacheArgsError(`entries[${index}] 必须是对象`);
  }
  const record = entry;
  const dataset = record["dataset"];
  if (typeof dataset !== "string" || dataset === "") {
    throw new BadMarketCacheArgsError(`entries[${index}].dataset 必须是非空字符串`);
  }
  const rawParams = record["params"];
  if (rawParams !== void 0 && rawParams !== null && !isPlainParams(rawParams)) {
    throw new BadMarketCacheArgsError(`entries[${index}].params 必须是普通对象`);
  }
  const asOf = record["asOf"];
  if (typeof asOf !== "number" || !Number.isFinite(asOf) || asOf < 0) {
    throw new BadMarketCacheArgsError(`entries[${index}].asOf 必须是非负有限数`);
  }
  const data = record["data"];
  if (data === null || data === void 0) {
    throw new BadMarketCacheArgsError(`entries[${index}].data 不能为空`);
  }
  const bytes = cacheBytesOf(data);
  if (bytes === void 0) {
    throw new BadMarketCacheArgsError(`entries[${index}].data 不能序列化成 JSON`);
  }
  if (bytes > MARKET_CACHE_MAX_ENTRY_BYTES) {
    throw new BadMarketCacheArgsError(
      `entries[${index}].data 超过单条上限 ${MARKET_CACHE_MAX_ENTRY_BYTES} 字节`
    );
  }
  let payload;
  try {
    payload = JSON.stringify(data);
  } catch (error) {
    throw new BadMarketCacheArgsError(`entries[${index}].data 序列化失败(${describeError(error)})`);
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
function createMarketCacheDb(options) {
  const { file } = options;
  const now = options.now ?? (() => Date.now());
  const maxEntries = Math.max(1, options.maxEntries ?? MARKET_CACHE_MAX_ENTRIES);
  const maxAgeMs = Math.max(0, options.maxAgeMs ?? MARKET_CACHE_MAX_AGE_MS);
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
    if (disposed) throw new Error("market dataset cache: DB 已释放");
  }
  return {
    async read() {
      assertOpen();
      if (!existsSync(file)) return { status: "ready", entries: [] };
      try {
        const db = connectionFor("read");
        const table = db.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'dataset_cache'"
        ).get();
        if (table === void 0) return { status: "ready", entries: [] };
        const rows = db.prepare(SELECT_ALL).all(MARKET_CACHE_VERSION);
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
          if (bytes + size > MARKET_CACHE_MAX_TOTAL_BYTES) break;
          bytes += size;
          entries.push(record);
        }
        if (skipped > 0) warn(`market dataset cache: 跳过了 ${skipped} 条坏行`);
        return { status: "ready", entries };
      } catch (error) {
        dropConnection();
        return { status: "unavailable", entries: [], detail: describeError(error) };
      }
    },
    async write(input) {
      assertOpen();
      if (!Array.isArray(input)) throw new BadMarketCacheArgsError("entries 必须是数组");
      if (input.length > MARKET_CACHE_WRITE_LIMIT) {
        throw new BadMarketCacheArgsError(`一次最多写 ${MARKET_CACHE_WRITE_LIMIT} 条`);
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
            MARKET_CACHE_VERSION,
            entry.payload,
            entry.asOf,
            entry.cachedAt
          );
        }
        db.prepare("DELETE FROM dataset_cache WHERE version <> ?").run(MARKET_CACHE_VERSION);
        db.prepare("DELETE FROM dataset_cache WHERE cached_at < ?").run(at - maxAgeMs);
        const count = Number(
          db.prepare("SELECT COUNT(*) AS n FROM dataset_cache").get()?.n ?? 0
        );
        if (count > maxEntries) {
          db.prepare(
            "DELETE FROM dataset_cache WHERE rowid IN (SELECT rowid FROM dataset_cache ORDER BY cached_at ASC LIMIT ?)"
          ).run(count - maxEntries);
        }
        const sized = db.prepare(
          "SELECT rowid AS rid, LENGTH(CAST(payload AS BLOB)) AS bytes FROM dataset_cache ORDER BY cached_at DESC"
        ).all();
        let total = 0;
        const overflow = [];
        for (const row of sized) {
          total += Number(row.bytes ?? 0);
          if (total > MARKET_CACHE_MAX_TOTAL_BYTES && typeof row.rid === "number") overflow.push(row.rid);
        }
        if (overflow.length > 0) {
          db.prepare(
            `DELETE FROM dataset_cache WHERE rowid IN (${overflow.map(() => "?").join(", ")})`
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

// src/shared/scenes.ts
var MARKET_SCENE_VERSION = 1;
var SCENE_A_SHARE_INDICES = "market:a-share-indices";
var SCENE_BREADTH = "market:breadth";
var SCENE_CRYPTO_TOP = "market:crypto-top";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}
function isText(value) {
  return typeof value === "string" && value.trim() !== "";
}
function validateIndexQuotes(data) {
  if (!isRecord(data)) return "载荷不是对象";
  if (!isText(data["marketStatus"])) return "marketStatus 不是字符串";
  if (!Array.isArray(data["quotes"])) return "quotes 不是数组";
  for (const quote of data["quotes"]) {
    if (!isRecord(quote)) return "quotes 的元素不是对象";
    if (!isText(quote["id"])) return "quote.id 不是字符串";
    if (!isText(quote["ticker"])) return "quote.ticker 不是字符串";
    if (!isNumber(quote["price"])) return "quote.price 不是有限数";
    if (!isNumber(quote["changePct"])) return "quote.changePct 不是有限数";
  }
  return true;
}
function validateTopCoins(data) {
  if (!isRecord(data)) return "载荷不是对象";
  if (!Array.isArray(data["rows"])) return "rows 不是数组";
  for (const row of data["rows"]) {
    if (!isRecord(row)) return "rows 的元素不是对象";
    if (!isText(row["id"])) return "row.id 不是字符串";
    if (!isText(row["symbol"])) return "row.symbol 不是字符串";
    if (!isNumber(row["rank"])) return "row.rank 不是有限数";
    if (!isNumber(row["price"])) return "row.price 不是有限数";
    if (!isNumber(row["changePct24h"])) return "row.changePct24h 不是有限数";
  }
  return true;
}
function validateBreadth(data) {
  if (!isRecord(data)) return "载荷不是对象";
  for (const field of ["rising", "falling", "flat"]) {
    if (!isNumber(data[field])) return `${field} 不是有限数`;
  }
  return true;
}
var MARKET_SCENES = [
  {
    id: SCENE_A_SHARE_INDICES,
    version: MARKET_SCENE_VERSION,
    title: { zh: "A 股指数快照", en: "A-share index snapshot" },
    validate: validateIndexQuotes,
    // 腾讯是原有主源；东财是本轮补的第二源，失败时自动接。
    order: ["tencent:index-quotes", "eastmoney:index-quotes"]
  },
  {
    id: SCENE_BREADTH,
    version: MARKET_SCENE_VERSION,
    title: { zh: "涨跌家数", en: "Market breadth" },
    validate: validateBreadth
  },
  {
    id: SCENE_CRYPTO_TOP,
    version: MARKET_SCENE_VERSION,
    title: { zh: "加密市值榜", en: "Crypto market-cap ranking" },
    validate: validateTopCoins
  }
];

// src/host/routes.ts
import { existsSync as existsSync2 } from "node:fs";
var MARKET_ROUTE_PREFIX = "/dsh-invest-market";
var MARKET_CACHE_PATH = "/dsh-invest-market/cache";
var MARKET_CACHE_BODY_LIMIT = 2 * 1024 * 1024;
var KNOWN_PATHS = /* @__PURE__ */ new Set(["/cache", "/health"]);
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
  return path === MARKET_ROUTE_PREFIX || path.startsWith(`${MARKET_ROUTE_PREFIX}/`);
}
function routeOf(raw) {
  const path = pathOf(raw);
  const relative = path === MARKET_ROUTE_PREFIX ? "" : path.startsWith(`${MARKET_ROUTE_PREFIX}/`) ? path.slice(MARKET_ROUTE_PREFIX.length) : path;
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
function fail(req, res, status, code, message) {
  write(req, res, status, { ok: false, code, message });
}
function writeMarketNotFound(req, res) {
  write(req, res, 404, { ok: false, code: "not-found", message: "没有这条 dsh-invest-market 路由。" });
}
function failureOf(error) {
  const coded = error;
  if (coded?.code === "bad-args") return { status: 400, code: "bad-args" };
  return { status: 503, code: "storage-unavailable" };
}
function readBody(req, limit = MARKET_CACHE_BODY_LIMIT) {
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
function parseBody(body) {
  const text = body.text.trim();
  if (text === "") return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
async function handleMarketRoute(req, res, deps) {
  const route = routeOf(req.url);
  const known = KNOWN_PATHS.has(route);
  if (!known && !isUnderPrefix(req.url)) return false;
  if (!isLoopback(req)) {
    fail(req, res, 403, "forbidden", "dsh-invest-market 路由只允许本机访问。");
    return true;
  }
  if (!known) {
    writeMarketNotFound(req, res);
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
    write(req, res, 200, {
      ok: true,
      data: {
        cache: deps.cacheFile === void 0 ? { connected: deps.cache !== void 0, path: MARKET_CACHE_PATH } : { file: deps.cacheFile, exists: existsSync2(deps.cacheFile), path: MARKET_CACHE_PATH }
      }
    });
    return true;
  }
  if (method === "GET" || method === "HEAD") {
    if (deps.cache === void 0) {
      fail(req, res, 503, "storage-unavailable", "行情缓存未接入。");
      return true;
    }
    try {
      const snapshot = await deps.cache.read();
      write(req, res, 200, { ok: true, data: snapshot });
    } catch (error) {
      const failure = failureOf(error);
      fail(req, res, failure.status, failure.code, "读不到行情缓存。");
    }
    return true;
  }
  if (method !== "PUT") {
    allow(["GET", "HEAD", "PUT"]);
    fail(req, res, 405, "method-not-allowed", "读用 GET/HEAD，写用 PUT。");
    return true;
  }
  if (deps.cache === void 0) {
    fail(req, res, 503, "storage-unavailable", "行情缓存未接入。");
    return true;
  }
  const body = await readBody(req);
  if (body.status === "too-large") {
    fail(req, res, 413, "payload-too-large", `缓存写回超过 ${MARKET_CACHE_BODY_LIMIT} 字节。`);
    return true;
  }
  if (body.status !== "ok") {
    deps.warn?.("market routes: PUT /cache 的请求体读不出来(连接中断,或没有 body)");
    fail(req, res, 400, "bad-args", "请求体读不出来(连接中断,或没有 body)。");
    return true;
  }
  const parsed = parseBody(body);
  if (!parsed.ok || typeof parsed.value !== "object" || parsed.value === null || Array.isArray(parsed.value)) {
    fail(req, res, 400, "bad-args", "请求体必须是 JSON 对象 { entries }。");
    return true;
  }
  const entries = parsed.value["entries"];
  if (!Array.isArray(entries)) {
    fail(req, res, 400, "bad-args", "entries 必须是数组。");
    return true;
  }
  try {
    const result = await deps.cache.write(entries);
    write(req, res, 200, { ok: true, data: result });
  } catch (error) {
    const failure = failureOf(error);
    fail(req, res, failure.status, failure.code, errorMessage(error));
  }
  return true;
}

// src/index.ts
var name = "dsh-invest-market";
function describeError2(error) {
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
    error: (message) => {
      if (typeof named?.error === "function") named.error(message);
      else console.error(`[${name}] ${message}`);
    },
    info: (message) => {
      if (typeof named?.info === "function") named.info(message);
      else console.info(`[${name}] ${message}`);
    }
  };
}
function envHome() {
  const env = globalThis.process?.env;
  const value = env?.["DSH_HOME"];
  return typeof value === "string" && value.trim() !== "" ? value : void 0;
}
function homeDirOf(ctx) {
  try {
    const seam = ctx.get?.("invest");
    const homeDir = seam?.homeDir;
    if (typeof homeDir === "string" && homeDir.trim() !== "") return homeDir;
  } catch {
  }
  return envHome() ?? join(homedir(), ".dsh");
}
function apply(ctx) {
  const log = loggerOf(ctx);
  const cacheFile = join(homeDirOf(ctx), "invest", "market", "datasets.sqlite");
  const cache = createMarketCacheDb({ file: cacheFile, warn: (message) => log.warn(message) });
  ctx.effect(() => () => {
    cache.dispose();
  }, "dsh-invest-market: lifecycle");
  if (typeof ctx.inject !== "function") {
    log.warn("ctx.inject 不可用:行情快照缓存路由未注册(页面仍可用,只是重开要等首帧)。");
    return;
  }
  ctx.inject(["invest"], (injected) => {
    const seam = injected.get("invest");
    if (seam === void 0 || typeof seam.provideScene !== "function") {
      log.error("invest 没有 provideScene：行情场景未注册（核心版本不匹配）。");
      return;
    }
    if (seam.features !== void 0 && !seam.features.includes("scenes")) {
      log.error("invest.features 不含 scenes：行情场景未注册（核心版本不匹配）。");
      return;
    }
    const disposers = [];
    for (const scene of MARKET_SCENES) {
      try {
        const dispose = seam.provideScene(scene);
        if (typeof dispose === "function") disposers.push(dispose);
      } catch (error) {
        log.warn(`场景 ${scene.id} 注册失败：${describeError2(error)}`);
      }
    }
    return () => {
      for (const dispose of disposers) dispose();
    };
  });
  ctx.inject(["webServer"], (injected) => {
    const webServer = injected.get("webServer");
    if (webServer === void 0 || typeof webServer.register !== "function") {
      log.warn("webServer 未就绪,行情快照缓存路由未注册(页面仍可用,只是重开要等首帧)。");
      return;
    }
    try {
      const dispose = webServer.register({
        kind: "prefix",
        path: MARKET_ROUTE_PREFIX,
        /*
         * 前缀路由**必须答满**：webServer 不看返回值，谁都不写响应就是挂住连接。
         * `handleMarketRoute` 已经认领整段前缀；这里再兜一次，覆盖「载体把前缀剥掉、
         * 交给我们一条相对路径」的形态（那种路径在它眼里是前缀之外的）。
         */
        handler: async (req, res) => {
          const handled = await handleMarketRoute(req, res, {
            cache,
            cacheFile,
            warn: (message) => log.warn(message)
          });
          if (!handled) writeMarketNotFound(req, res);
          return handled;
        }
      });
      log.info(`已注册 ${MARKET_ROUTE_PREFIX}/*`);
      return typeof dispose === "function" ? dispose : void 0;
    } catch (error) {
      log.warn(`行情快照缓存路由未注册(可能已被注册):${describeError2(error)}`);
      return;
    }
  });
}
export {
  apply,
  name
};
//# sourceMappingURL=index.js.map
