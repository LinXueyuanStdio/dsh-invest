window.__ModuleLoader__.load({ id: "dsh-invest-home", factory: (require) => {
var module = { exports: {} };
var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject,
  name: () => name
});
module.exports = __toCommonJS(index_exports);
var import_react20 = require("react");

// src/client/pages/card-page.tsx
var import_react4 = require("react");

// src/client/constants.ts
var NAMESPACE = "dsh-invest-home";
var HOME_NAV_ID = "home";
var HOME_TABS_SLOT = "dsh-invest-home.tabs";
var HOME_DISCOVER_SLOT = "dsh-invest-home.discover";
var HOME_CARDS_SLOT = "dsh-invest-home.cards";
var HOME_CARD_DETAILS_SLOT = "dsh-invest-home.card-details";
var HOME_SLOT_OWNER_ID = "dsh-invest-home.slots";
var OVERLAY_SLOT = "shell.overlay";

// src/client/slots.ts
var import_react = require("react");
var EMPTY = Object.freeze([]);
function asRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
function numberOf(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function stringOf(value) {
  return typeof value === "string" ? value : "";
}
function readLabel(value, fallback) {
  if (typeof value === "string" && value.trim() !== "") return value;
  if (typeof value === "function") {
    try {
      const text = value();
      if (typeof text === "string" && text.trim() !== "") return text;
    } catch {
    }
  }
  return fallback;
}
function candidatesOf(entries, single) {
  const candidates = [];
  for (const entry of entries) {
    const record = asRecord(entry);
    const options = asRecord(record?.["options"]) ?? {};
    const component = record?.["component"];
    if (typeof component !== "function" && (typeof component !== "object" || component === null)) continue;
    const id = stringOf(options["id"]);
    if (!single && id === "") continue;
    candidates.push({
      key: single ? "" : id,
      id: single && id === "" ? stringOf(options["key"]) : id,
      priority: numberOf(options["priority"], 0),
      options,
      component
    });
  }
  return candidates;
}
function lowestByKey(candidates) {
  const best = /* @__PURE__ */ new Map();
  for (const candidate of candidates) {
    const existing = best.get(candidate.key);
    if (existing !== void 0 && existing.priority <= candidate.priority) continue;
    best.set(candidate.key, candidate);
  }
  return best;
}
function readEntries(slots, name2) {
  try {
    const entries = slots?.entries?.(name2);
    return Array.isArray(entries) ? entries : EMPTY;
  } catch {
    return EMPTY;
  }
}
function readTabs(entries) {
  const tabs = [];
  for (const candidate of lowestByKey(candidatesOf(entries, false)).values()) {
    tabs.push({
      id: candidate.id,
      title: readLabel(candidate.options["label"], candidate.id),
      order: numberOf(candidate.options["order"], 0),
      component: candidate.component
    });
  }
  return tabs.sort((a, b) => a.order - b.order);
}
function readSurface(entries) {
  const winner = lowestByKey(candidatesOf(entries, true)).values().next();
  if (winner.done === true) return void 0;
  return {
    id: winner.value.id,
    component: winner.value.component
  };
}
function readComponents(entries) {
  const components = /* @__PURE__ */ new Map();
  for (const candidate of lowestByKey(candidatesOf(entries, false)).values()) {
    components.set(candidate.id, candidate.component);
  }
  return components;
}
function useSlotEntries(slots, name2) {
  const read = (0, import_react.useCallback)(() => readEntries(slots, name2), [slots, name2]);
  const [entries, setEntries] = (0, import_react.useState)(() => read());
  (0, import_react.useEffect)(() => {
    setEntries(read());
    if (slots?.subscribe === void 0) return void 0;
    try {
      return slots.subscribe(name2, () => {
        setEntries(read());
      });
    } catch {
      return void 0;
    }
  }, [slots, name2, read]);
  return entries;
}
function entrySeated(slots, name2, id) {
  for (const entry of readEntries(slots, name2)) {
    const options = asRecord(asRecord(entry)?.["options"]);
    if (options?.["id"] === id || options?.["key"] === id) return true;
  }
  return false;
}

// src/client/discover/use-card-data.ts
var import_react2 = require("react");

// src/shared/card-cache.ts
var CARD_CACHE_MAX_ENTRY_BYTES = 256 * 1024;
var CARD_CACHE_MAX_TOTAL_BYTES = 4 * 1024 * 1024;
var CARD_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1e3;
var CARD_CACHE_WRITE_LIMIT = 8;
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
function cardCacheKeyOf(dataset, params) {
  return `${dataset}\0${canonicalCacheParams(params)}`;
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
function isUsableRecord(record, now, maxAgeMs = CARD_CACHE_MAX_AGE_MS) {
  if (record.dataset === "") return false;
  if (!Number.isFinite(record.asOf) || !Number.isFinite(record.cachedAt)) return false;
  if (now - record.cachedAt > maxAgeMs) return false;
  if (record.data === null || record.data === void 0) return false;
  return true;
}

// src/client/discover/cache.ts
var CARD_CACHE_PATH = "/dsh-invest-home/cards/cache";
var CARD_CACHE_FLUSH_MS = 800;
function recordsOf(payload, now) {
  if (typeof payload !== "object" || payload === null) return [];
  const data = payload.data;
  if (typeof data !== "object" || data === null) return [];
  const entries = data.entries;
  if (!Array.isArray(entries)) return [];
  const records = [];
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry;
    if (typeof record.dataset !== "string" || record.dataset === "") continue;
    if (typeof record.asOf !== "number" || !Number.isFinite(record.asOf)) continue;
    if (typeof record.cachedAt !== "number" || !Number.isFinite(record.cachedAt)) continue;
    if (record.params === null || typeof record.params !== "object" || Array.isArray(record.params)) continue;
    if (record.data === null || record.data === void 0) continue;
    const full = {
      dataset: record.dataset,
      params: record.params,
      data: record.data,
      asOf: record.asOf,
      cachedAt: record.cachedAt
    };
    if (!isUsableRecord(full, now, CARD_CACHE_MAX_AGE_MS)) continue;
    records.push(full);
  }
  return records;
}
function defaultFetch() {
  const env = globalThis.process?.env;
  if (env?.["VITEST"] === "true") return void 0;
  return typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : void 0;
}
function disabledCache() {
  return {
    async load() {
    },
    read: () => void 0,
    save: () => {
    },
    async flush() {
    },
    dispose() {
    }
  };
}
function createCardCacheClient(options = {}) {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  if (fetchImpl === void 0) return disabledCache();
  const request = fetchImpl;
  const path = options.path ?? CARD_CACHE_PATH;
  const now = options.now ?? (() => Date.now());
  const flushMs = Math.max(0, options.flushMs ?? CARD_CACHE_FLUSH_MS);
  const warn = options.warn ?? (() => {
  });
  const loaded = /* @__PURE__ */ new Map();
  const local = /* @__PURE__ */ new Set();
  const pending = /* @__PURE__ */ new Map();
  let loadPromise;
  let timer;
  let disposed = false;
  let onVisibility;
  let onPageHide;
  const schedule = () => {
    if (disposed || timer !== void 0) return;
    timer = setTimeout(() => {
      timer = void 0;
      void flush(false);
    }, flushMs);
  };
  const removeListeners = () => {
    if (typeof document !== "undefined" && onVisibility !== void 0) {
      document.removeEventListener("visibilitychange", onVisibility);
      onVisibility = void 0;
    }
    if (typeof window !== "undefined" && onPageHide !== void 0) {
      window.removeEventListener("pagehide", onPageHide);
      onPageHide = void 0;
    }
  };
  async function flush(keepalive = false) {
    if (disposed && pending.size === 0) return;
    if (timer !== void 0) {
      clearTimeout(timer);
      timer = void 0;
    }
    if (pending.size === 0) return;
    const batch = [...pending.entries()].slice(0, CARD_CACHE_WRITE_LIMIT);
    for (const [key] of batch) pending.delete(key);
    const entries = batch.map(([, entry]) => entry);
    const body = JSON.stringify({ entries });
    const useKeepalive = keepalive && body.length < 60 * 1024;
    try {
      const response = await request(path, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body,
        cache: "no-store",
        ...useKeepalive ? { keepalive: true } : {}
      });
      if (!response.ok && !disposed) {
        for (const [key, entry] of batch) {
          if (!pending.has(key)) pending.set(key, entry);
        }
        warn(`home card cache: 写回失败(HTTP ${response.status})`);
      }
    } catch (error) {
      if (!disposed) {
        for (const [key, entry] of batch) {
          if (!pending.has(key)) pending.set(key, entry);
        }
      }
      warn(`home card cache: 写回失败(${error instanceof Error ? error.message : String(error)})`);
    }
  }
  if (typeof document !== "undefined") {
    onVisibility = () => {
      if (document.visibilityState === "hidden") void flush(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
  }
  if (typeof window !== "undefined") {
    onPageHide = () => {
      void flush(true);
    };
    window.addEventListener("pagehide", onPageHide);
  }
  return {
    load() {
      if (disposed) return Promise.resolve();
      if (loadPromise !== void 0) return loadPromise;
      loadPromise = (async () => {
        try {
          const response = await request(path, {
            method: "GET",
            headers: { accept: "application/json" },
            cache: "no-store"
          });
          if (!response.ok || disposed) return;
          const payload = await response.json();
          for (const record of recordsOf(payload, now())) {
            const key = cardCacheKeyOf(record.dataset, record.params);
            if (local.has(key) || loaded.has(key)) continue;
            loaded.set(key, { data: record.data, asOf: record.asOf, cachedAt: record.cachedAt });
          }
        } catch (error) {
          warn(`home card cache: 读缓存失败(${error instanceof Error ? error.message : String(error)})`);
        }
      })();
      return loadPromise;
    },
    read(dataset, params) {
      if (disposed) return void 0;
      return loaded.get(cardCacheKeyOf(dataset, params));
    },
    save(entry) {
      if (disposed) return;
      if (entry.data === null || entry.data === void 0) return;
      const bytes = cacheBytesOf(entry.data);
      if (bytes === void 0 || bytes > CARD_CACHE_MAX_ENTRY_BYTES) return;
      const key = cardCacheKeyOf(entry.dataset, entry.params);
      const at = now();
      loaded.set(key, { data: entry.data, asOf: entry.asOf, cachedAt: at });
      local.add(key);
      pending.set(key, entry);
      if (pending.size >= CARD_CACHE_WRITE_LIMIT) void flush(false);
      else schedule();
    },
    flush,
    dispose() {
      if (disposed) return;
      disposed = true;
      removeListeners();
      if (timer !== void 0) {
        clearTimeout(timer);
        timer = void 0;
      }
      pending.clear();
    }
  };
}
var defaultCardCache = createCardCacheClient();

// src/client/discover/use-card-data.ts
var SUBSCRIBE_DEBOUNCE_MS = 300;
var FRAME_TIMEOUT_MS = 1e4;
var STALE_FLOOR_MS = 15e3;
var STALE_INTERVAL_FACTOR = 3;
function staleAfterMs(minIntervalMs) {
  if (minIntervalMs === void 0 || !Number.isFinite(minIntervalMs) || minIntervalMs <= 0) {
    return STALE_FLOOR_MS;
  }
  return Math.max(STALE_FLOOR_MS, STALE_INTERVAL_FACTOR * minIntervalMs);
}
var PREFETCH_ROOT_MARGIN = "0px 0px 100% 0px";
function canonicalDatasetKey(dataset) {
  return cardCacheKeyOf(dataset.id, dataset.params ?? {});
}
function cardDataOf(frame) {
  if (frame === void 0 || frame.data === null || frame.data === void 0) {
    return { status: "empty" };
  }
  const asOf = typeof frame.asOf === "number" && Number.isFinite(frame.asOf) ? frame.asOf : Date.now();
  return {
    status: "ready",
    value: frame.data,
    asOf,
    ...frame.stale === true ? { stale: true } : {}
  };
}
function seedOf(data, dataset) {
  if (dataset === void 0) return { status: "static" };
  let event;
  try {
    event = data.peek(dataset.id, dataset.params ?? {});
  } catch {
    return void 0;
  }
  if (typeof event !== "object" || event === null) return void 0;
  const record = event;
  if (!("data" in record)) return void 0;
  return cardDataOf({
    data: record["data"],
    asOf: typeof record["asOf"] === "number" && Number.isFinite(record["asOf"]) ? record["asOf"] : Date.now(),
    ...record["stale"] === true ? { stale: true } : {}
  });
}
function asErrorDetail(error) {
  if (typeof error === "object" && error !== null) {
    const record = error;
    const code = typeof record["code"] === "string" && record["code"] !== "" ? record["code"] : "unknown";
    const message = typeof record["message"] === "string" && record["message"] !== "" ? record["message"] : error instanceof Error && error.message !== "" ? error.message : code;
    return { code, message };
  }
  if (typeof error === "string" && error !== "") return { code: "unknown", message: error };
  return { code: "unknown", message: String(error) };
}
function messageFor(kind, locale) {
  const en = locale !== void 0 && locale.toLowerCase().startsWith("en");
  if (kind === "no-frame") return en ? "No data arrived within 10 seconds" : "数据在 10 秒内没有到达";
  return en ? "The data source is unavailable" : "数据源不可用";
}
function readDocumentVisibility() {
  try {
    if (typeof document === "undefined") return true;
    return document.visibilityState !== "hidden";
  } catch {
    return true;
  }
}
function observeTarget(targetRef) {
  return targetRef !== void 0 && typeof IntersectionObserver !== "undefined";
}
function useCardData(options) {
  const { data, dataset, active, targetRef, locale, minIntervalMs } = options;
  const cache = options.cache ?? defaultCardCache;
  const key = dataset === void 0 ? "" : canonicalDatasetKey(dataset);
  const staleAfter = staleAfterMs(minIntervalMs);
  const dataRef = (0, import_react2.useRef)(data);
  const datasetRef = (0, import_react2.useRef)(dataset);
  const localeRef = (0, import_react2.useRef)(locale);
  const [state, setState] = (0, import_react2.useState)(() => seedOf(data, dataset) ?? (dataset === void 0 ? { status: "static" } : { status: "loading" }));
  const stateRef = (0, import_react2.useRef)(state);
  const [renderedKey, setRenderedKey] = (0, import_react2.useState)(key);
  if (renderedKey !== key) {
    setRenderedKey(key);
    setState(seedOf(data, dataset) ?? (dataset === void 0 ? { status: "static" } : { status: "loading" }));
  }
  (0, import_react2.useEffect)(() => {
    const current = dataset;
    if (current === void 0 || cache === void 0) return void 0;
    let cancelled = false;
    const apply2 = () => {
      if (cancelled) return;
      const hit = cache.read(current.id, current.params ?? {});
      if (hit === void 0) return;
      const state2 = stateRef.current;
      if (state2.status === "ready" || state2.status === "empty") return;
      const next = {
        status: "ready",
        value: hit.data,
        asOf: hit.asOf,
        stale: true,
        cached: true
      };
      stateRef.current = next;
      setState(next);
    };
    void cache.load().then(apply2, apply2);
    return () => {
      cancelled = true;
    };
  }, [cache, key]);
  (0, import_react2.useEffect)(() => {
    dataRef.current = data;
    datasetRef.current = dataset;
    localeRef.current = locale;
    stateRef.current = state;
  });
  const [visible, setVisible] = (0, import_react2.useState)(() => !observeTarget(targetRef));
  const [docVisible, setDocVisible] = (0, import_react2.useState)(readDocumentVisibility);
  const armRef = (0, import_react2.useRef)(void 0);
  const retry = (0, import_react2.useCallback)(() => {
    const current = datasetRef.current;
    if (current === void 0) return;
    const loading = { status: "loading" };
    stateRef.current = loading;
    setState(loading);
    armRef.current?.();
    try {
      dataRef.current.refresh(current.id, current.params ?? {});
    } catch {
    }
  }, []);
  (0, import_react2.useEffect)(() => {
    if (typeof document === "undefined") return void 0;
    const onChange = () => {
      setDocVisible(readDocumentVisibility());
    };
    document.addEventListener("visibilitychange", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
    };
  }, []);
  (0, import_react2.useEffect)(() => {
    if (state.status !== "ready" || state.stale === true) return void 0;
    const wait = Math.min(2147483647, Math.max(0, state.asOf + staleAfter - Date.now()));
    const timer = setTimeout(() => {
      const current = stateRef.current;
      if (current.status !== "ready" || current.stale === true) return;
      if (Date.now() - current.asOf < staleAfter) return;
      const next = { ...current, stale: true };
      stateRef.current = next;
      setState(next);
    }, wait);
    return () => {
      clearTimeout(timer);
    };
  }, [state, staleAfter]);
  (0, import_react2.useEffect)(() => {
    if (!observeTarget(targetRef)) {
      setVisible(true);
      return void 0;
    }
    const node = targetRef?.current;
    if (node === null || node === void 0) {
      setVisible(true);
      return void 0;
    }
    let observer;
    try {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisible(true);
        observer?.disconnect();
      }, { root: null, rootMargin: PREFETCH_ROOT_MARGIN, threshold: 0 });
      observer.observe(node);
    } catch {
      setVisible(true);
      return void 0;
    }
    return () => {
      observer?.disconnect();
    };
  }, [targetRef]);
  (0, import_react2.useEffect)(() => {
    const current = datasetRef.current;
    if (current === void 0 || !active || !visible || !docVisible) {
      armRef.current = void 0;
      return void 0;
    }
    let off;
    let debounce;
    let watchdog;
    const clearWatchdog = () => {
      if (watchdog !== void 0) {
        clearTimeout(watchdog);
        watchdog = void 0;
      }
    };
    const fail = (code, message) => {
      clearWatchdog();
      const current2 = stateRef.current;
      if (current2.status === "ready") {
        if (current2.stale !== true) {
          const next2 = { ...current2, stale: true };
          stateRef.current = next2;
          setState(next2);
        }
        return;
      }
      const next = { status: "error", code, message, retry };
      stateRef.current = next;
      setState(next);
    };
    const arm = () => {
      clearWatchdog();
      watchdog = setTimeout(() => {
        fail("no-frame", messageFor("no-frame", localeRef.current));
      }, FRAME_TIMEOUT_MS);
    };
    armRef.current = arm;
    if (stateRef.current.status !== "ready" && stateRef.current.status !== "empty") arm();
    debounce = setTimeout(() => {
      try {
        off = data.subscribe(
          current.id,
          current.params ?? {},
          (frame) => {
            clearWatchdog();
            const next = cardDataOf(frame);
            stateRef.current = next;
            setState(next);
            if (next.status === "ready") {
              cache?.save({
                dataset: current.id,
                params: current.params ?? {},
                data: next.value,
                asOf: next.asOf
              });
            }
          },
          (error) => {
            const detail = asErrorDetail(error);
            fail(detail.code, detail.message);
          },
          (status) => {
            const current2 = stateRef.current;
            if (status === "down" && current2.status === "loading") {
              fail("upstream-down", messageFor("upstream-down", localeRef.current));
              return;
            }
            if ((status === "retrying" || status === "down") && current2.status === "ready" && current2.stale !== true) {
              const next = { ...current2, stale: true };
              stateRef.current = next;
              setState(next);
            }
          }
        );
      } catch (error) {
        const detail = asErrorDetail(error);
        fail("subscribe-failed", detail.message);
      }
    }, SUBSCRIBE_DEBOUNCE_MS);
    return () => {
      armRef.current = void 0;
      if (debounce !== void 0) clearTimeout(debounce);
      clearWatchdog();
      off?.();
    };
  }, [data, key, active, visible, docVisible, retry, cache]);
  return state;
}

// src/client/discover/use-layout.ts
var import_react3 = require("react");
var LAYOUT_DATASET_ID = "dsh-invest-home:layout";
var LAYOUT_ROUTE = "/dsh-invest-home/layout";
var RESET_ROUTE = "/dsh-invest-home/reset";
var HomeLayoutError = class extends Error {
  code;
  revision;
  /**
   * @param code - 结构化原因。
   * @param message - 可读句子。
   * @param revision - 宿主的当前 revision(仅 409)。
   */
  constructor(code, message, revision) {
    super(message);
    this.name = "HomeLayoutError";
    this.code = code;
    if (revision !== void 0) this.revision = revision;
  }
};
function asRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
function snapshotOf(value) {
  const record = asRecord2(value);
  if (record === null) return void 0;
  const revision = record["revision"];
  if (typeof revision !== "number" || !Number.isFinite(revision) || revision < 0) return void 0;
  const status = record["status"];
  if (status !== "ready" && status !== "unavailable") return void 0;
  if (!Array.isArray(record["cards"]) || !Array.isArray(record["catalog"])) return void 0;
  return value;
}
async function payloadOf(response) {
  try {
    return asRecord2(await response.json()) ?? void 0;
  } catch {
    return void 0;
  }
}
function saveErrorOf(status, payload) {
  const code = typeof payload?.["code"] === "string" ? payload["code"] : "";
  const rawRevision = payload?.["revision"];
  const revision = typeof rawRevision === "number" && Number.isFinite(rawRevision) ? rawRevision : void 0;
  if (status === 409 || code === "stale-revision") {
    return new HomeLayoutError(
      "stale-revision",
      `布局已被别处修改${revision === void 0 ? "" : `(revision ${revision})`},请稍后重试`,
      revision
    );
  }
  if (status === 400 || code === "bad-args") {
    return new HomeLayoutError("bad-args", "布局参数不合法,这次保存没有生效");
  }
  if (status === 503 || code === "storage-unavailable") {
    return new HomeLayoutError("storage-unavailable", "布局存储暂时不可用,请稍后重试");
  }
  return new HomeLayoutError("unknown", `保存布局失败(HTTP ${status})`);
}
async function writeLayout(method, url, body) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch (error) {
    throw new HomeLayoutError("network", `保存布局失败:${error instanceof Error ? error.message : String(error)}`);
  }
  const payload = await payloadOf(response);
  if (!response.ok) throw saveErrorOf(response.status, payload);
  const snapshot = snapshotOf(payload?.["data"]);
  if (snapshot === void 0) {
    throw new HomeLayoutError("bad-response", "布局服务返回了无法识别的快照");
  }
  return snapshot;
}
async function saveHomeLayout(patch) {
  const body = {};
  if (patch.baseRevision !== void 0) body["baseRevision"] = patch.baseRevision;
  if (patch.order !== void 0) body["order"] = patch.order;
  if (patch.cards !== void 0) body["cards"] = patch.cards;
  return writeLayout("PUT", LAYOUT_ROUTE, body);
}
async function resetHomeLayout(baseRevision) {
  return writeLayout("POST", RESET_ROUTE, baseRevision === void 0 ? {} : { baseRevision });
}
function sameState(left, right) {
  return left.snapshot === right.snapshot && left.status === right.status;
}
function createLayoutFeed(data) {
  let state = { snapshot: void 0, status: "loading" };
  const listeners = /* @__PURE__ */ new Set();
  let off;
  const publish = (next) => {
    if (sameState(state, next)) return;
    state = next;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  };
  const peekedSnapshot = () => {
    try {
      const event = data.peek(LAYOUT_DATASET_ID, {});
      return event === void 0 ? void 0 : snapshotOf(event.data);
    } catch {
      return void 0;
    }
  };
  const start = () => {
    if (off !== void 0) return;
    try {
      off = data.subscribe(LAYOUT_DATASET_ID, {}, (event) => {
        const snapshot = snapshotOf(event?.data);
        publish(snapshot === void 0 ? { snapshot: state.snapshot, status: "unavailable" } : { snapshot, status: snapshot.status });
      }, () => {
        publish({ snapshot: state.snapshot, status: "unavailable" });
      });
    } catch {
      publish({ snapshot: state.snapshot, status: "unavailable" });
      return;
    }
    const cached = peekedSnapshot();
    if (cached !== void 0) publish({ snapshot: cached, status: cached.status });
  };
  const stop = () => {
    off?.();
    off = void 0;
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stop();
      };
    },
    async save(patch) {
      const snapshot = await saveHomeLayout(patch);
      publish({ snapshot, status: snapshot.status });
      return snapshot;
    },
    async reset(baseRevision) {
      const snapshot = await resetHomeLayout(baseRevision);
      publish({ snapshot, status: snapshot.status });
      return snapshot;
    }
  };
}
function useHomeLayout(options) {
  const { data, active } = options;
  const feed = (0, import_react3.useMemo)(() => createLayoutFeed(data), [data]);
  const [state, setState] = (0, import_react3.useState)(() => feed.getState());
  (0, import_react3.useEffect)(() => {
    const next = feed.getState();
    setState((current) => sameState(current, next) ? current : next);
    if (!active) return void 0;
    return feed.subscribe(() => {
      const latest = feed.getState();
      setState((current) => sameState(current, latest) ? current : latest);
    });
  }, [feed, active]);
  return { snapshot: state.snapshot, status: state.status, save: feed.save, reset: feed.reset };
}
function createLayoutHub() {
  let feed;
  const subscribers = /* @__PURE__ */ new Set();
  return {
    attach(data) {
      if (feed !== void 0 || data === void 0) return;
      const attached = createLayoutFeed(data);
      feed = attached;
      for (const subscriber of [...subscribers]) {
        if (!subscriber.active || subscriber.off !== void 0) continue;
        subscriber.off = attached.subscribe(subscriber.listener);
      }
    },
    subscribe(listener) {
      const subscriber = { listener, off: void 0, active: true };
      subscribers.add(subscriber);
      if (feed !== void 0) subscriber.off = feed.subscribe(listener);
      return () => {
        if (!subscriber.active) return;
        subscriber.active = false;
        subscribers.delete(subscriber);
        subscriber.off?.();
        subscriber.off = void 0;
      };
    },
    save: (patch) => feed?.save(patch) ?? saveHomeLayout(patch)
  };
}
function dataFaceOf(value) {
  const face = asRecord2(value);
  if (face === null) return void 0;
  if (typeof face["subscribe"] !== "function") return void 0;
  if (typeof face["refresh"] !== "function") return void 0;
  if (typeof face["peek"] !== "function") return void 0;
  if (typeof face["status"] !== "function") return void 0;
  return value;
}

// src/client/pages/card-page.tsx
var import_client = require("dsh-invest/client");
function createHomeCardPage(deps) {
  return function HomeCardPage({ params, back, t, locale, sessionId, workspace, sharedId }) {
    const layout = useHomeLayout({ data: deps.data, active: true });
    const card = params.card ?? layout.snapshot?.catalog.find((view) => view.id === params.cardId);
    const detailEntries = useSlotEntries(deps.slots, HOME_CARD_DETAILS_SLOT);
    const details = (0, import_react4.useMemo)(
      () => readComponents(detailEntries),
      [detailEntries]
    );
    const Detail = details.get(params.cardId);
    const data = useCardData({
      data: deps.data,
      active: true,
      ...card?.dataset === void 0 ? {} : { dataset: card.dataset },
      ...card?.minIntervalMs === void 0 ? {} : { minIntervalMs: card.minIntervalMs },
      ...locale === void 0 ? {} : { locale }
    });
    if (card === void 0) {
      const text = layout.status === "loading" ? "正在读取详情…" : "暂无详情";
      return (0, import_react4.createElement)("p", { className: "dsh-invest-home-page-empty" }, text);
    }
    if (Detail === void 0) {
      return (0, import_react4.createElement)("p", { className: "dsh-invest-home-page-empty" }, "暂无详情");
    }
    return (0, import_react4.createElement)(
      "div",
      { className: "dsh-invest-home-detail", "data-card-id": params.cardId },
      (0, import_react4.createElement)(import_client.PageHeader, {
        title: card.name[locale === "en" ? "en" : "zh"],
        back,
        t,
        ...sharedId === void 0 ? {} : { layoutId: sharedId }
      }),
      (0, import_react4.createElement)("div", { className: "dsh-invest-home-detail-body" }, (0, import_react4.createElement)(Detail, {
        card,
        data,
        close: back,
        openInstrument: (instrumentId, template) => {
          void deps.openInstrument(instrumentId, template);
        },
        openPage: (pageId) => {
          void deps.openPage(pageId);
        },
        ...locale === void 0 ? {} : { locale },
        ...sessionId === void 0 ? {} : { sessionId },
        ...workspace === void 0 ? {} : { workspace }
      }))
    );
  };
}

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/createLucideIcon.js
var import_react6 = require("react");

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/shared/src/utils.js
var toKebabCase = (string) => string.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
var mergeClasses = (...classes) => classes.filter((className, index, array) => {
  return Boolean(className) && className.trim() !== "" && array.indexOf(className) === index;
}).join(" ").trim();

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/Icon.js
var import_react5 = require("react");

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/defaultAttributes.js
var defaultAttributes = {
  xmlns: "http://www.w3.org/2000/svg",
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round"
};

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/Icon.js
var Icon = (0, import_react5.forwardRef)(
  ({
    color = "currentColor",
    size = 24,
    strokeWidth = 2,
    absoluteStrokeWidth,
    className = "",
    children,
    iconNode,
    ...rest
  }, ref) => {
    return (0, import_react5.createElement)(
      "svg",
      {
        ref,
        ...defaultAttributes,
        width: size,
        height: size,
        stroke: color,
        strokeWidth: absoluteStrokeWidth ? Number(strokeWidth) * 24 / Number(size) : strokeWidth,
        className: mergeClasses("lucide", className),
        ...rest
      },
      [
        ...iconNode.map(([tag, attrs]) => (0, import_react5.createElement)(tag, attrs)),
        ...Array.isArray(children) ? children : [children]
      ]
    );
  }
);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/createLucideIcon.js
var createLucideIcon = (iconName, iconNode) => {
  const Component2 = (0, import_react6.forwardRef)(
    ({ className, ...props }, ref) => (0, import_react6.createElement)(Icon, {
      ref,
      iconNode,
      className: mergeClasses(`lucide-${toKebabCase(iconName)}`, className),
      ...props
    })
  );
  Component2.displayName = `${iconName}`;
  return Component2;
};

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/bell.js
var Bell = createLucideIcon("Bell", [
  ["path", { d: "M10.268 21a2 2 0 0 0 3.464 0", key: "vwvbt9" }],
  [
    "path",
    {
      d: "M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326",
      key: "11g9vi"
    }
  ]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/grip-vertical.js
var GripVertical = createLucideIcon("GripVertical", [
  ["circle", { cx: "9", cy: "12", r: "1", key: "1vctgf" }],
  ["circle", { cx: "9", cy: "5", r: "1", key: "hp0tcf" }],
  ["circle", { cx: "9", cy: "19", r: "1", key: "fkjjf6" }],
  ["circle", { cx: "15", cy: "12", r: "1", key: "1tmaij" }],
  ["circle", { cx: "15", cy: "5", r: "1", key: "19l28e" }],
  ["circle", { cx: "15", cy: "19", r: "1", key: "f4zoj3" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/house.js
var House = createLucideIcon("House", [
  ["path", { d: "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8", key: "5wwlr5" }],
  [
    "path",
    {
      d: "M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
      key: "1d0kgt"
    }
  ]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/log-out.js
var LogOut = createLucideIcon("LogOut", [
  ["path", { d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", key: "1uf3rs" }],
  ["polyline", { points: "16 17 21 12 16 7", key: "1gabdz" }],
  ["line", { x1: "21", x2: "9", y1: "12", y2: "12", key: "1uyos4" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/refresh-cw.js
var RefreshCw = createLucideIcon("RefreshCw", [
  ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
  ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
  ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
  ["path", { d: "M8 16H3v5", key: "1cv678" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/search.js
var Search = createLucideIcon("Search", [
  ["circle", { cx: "11", cy: "11", r: "8", key: "4ej97u" }],
  ["path", { d: "m21 21-4.3-4.3", key: "1qie3q" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/user-round.js
var UserRound = createLucideIcon("UserRound", [
  ["circle", { cx: "12", cy: "8", r: "5", key: "1hypcn" }],
  ["path", { d: "M20 21a8 8 0 0 0-16 0", key: "rfgkzh" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/x.js
var X = createLucideIcon("X", [
  ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
  ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
]);

// src/client/account.ts
function asRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
function createInvestHomeRegistry(warn = () => void 0) {
  let entries = [];
  let cached;
  let defaultTabId;
  const listeners = /* @__PURE__ */ new Set();
  const ordered = () => {
    if (cached !== void 0) return cached;
    cached = [...entries].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return cached;
  };
  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        warn(`登录协议订阅者抛错:${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  return {
    registerAccount(protocol) {
      if (typeof protocol?.id !== "string" || protocol.id.trim() === "") {
        throw new Error("登录协议缺少 id");
      }
      if (typeof protocol.label !== "function" || typeof protocol.getSnapshot !== "function" || typeof protocol.subscribe !== "function") {
        throw new Error(`登录协议 "${protocol.id}" 缺少 label/getSnapshot/subscribe`);
      }
      if (entries.some((entry) => entry.id === protocol.id)) {
        throw new Error(`登录协议 "${protocol.id}" 已经注册过了`);
      }
      entries = [...entries, protocol];
      cached = void 0;
      notify();
      return () => {
        const at = entries.indexOf(protocol);
        if (at < 0) return;
        entries = entries.filter((entry) => entry !== protocol);
        cached = void 0;
        notify();
      };
    },
    account: () => ordered()[0],
    accounts: ordered,
    setDefaultTab(id) {
      const text = typeof id === "string" ? id.trim() : "";
      if (text === "") throw new Error("初始 tab 的 id 不能为空");
      defaultTabId = text;
      notify();
      return () => {
        if (defaultTabId !== text) return;
        defaultTabId = void 0;
        notify();
      };
    },
    defaultTab: () => defaultTabId,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}
function readAccountSnapshot(protocol) {
  if (protocol === void 0) return { status: "anonymous" };
  let raw;
  try {
    raw = protocol.getSnapshot();
  } catch (error) {
    return {
      status: "unavailable",
      detail: error instanceof Error ? error.message : String(error)
    };
  }
  const record = asRecord3(raw);
  const status = record?.["status"];
  if (status === "loading" || status === "anonymous" || status === "unavailable") {
    const detail = record?.["detail"];
    return {
      status,
      ...typeof detail === "string" && detail !== "" ? { detail } : {}
    };
  }
  if (status === "authenticated") {
    const user = asRecord3(record?.["user"]);
    const id = user?.["id"];
    const name2 = user?.["name"];
    if (typeof id === "string" && id !== "" && typeof name2 === "string" && name2 !== "") {
      const handle = user?.["handle"];
      const avatarUrl = user?.["avatarUrl"];
      return {
        status,
        user: {
          id,
          name: name2,
          ...typeof handle === "string" && handle !== "" ? { handle } : {},
          ...typeof avatarUrl === "string" && avatarUrl !== "" ? { avatarUrl } : {}
        }
      };
    }
    return { status: "unavailable", detail: "登录协议说已登录,但没有给出用户" };
  }
  return { status: "unavailable", detail: "登录协议的快照形状不认识" };
}
function subscribeAccount(protocol, listener) {
  if (protocol === void 0) return () => void 0;
  try {
    const dispose = protocol.subscribe(listener);
    return typeof dispose === "function" ? dispose : () => void 0;
  } catch {
    return () => void 0;
  }
}
function accountLabel(protocol) {
  try {
    const text = protocol.label();
    return typeof text === "string" && text !== "" ? text : protocol.id;
  } catch {
    return protocol.id;
  }
}

// src/client/components/home-page.tsx
var import_react12 = require("react");
var import_dsh_client_ui_primitives3 = require("@deepseek-ai/dsh-client-ui-primitives");

// src/client/discover/search-overlay.tsx
var import_react7 = require("react");
var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");

// src/client/i18nEn.ts
var DICT_EN = {
  "nav.title": "Home",
  "nav.description": "Account avatar, search, messages, and a content tab strip injected by downstream plugins.",
  "account.signIn": "Sign in",
  "account.signOut": "Sign out",
  "account.menu": "Account and sign-in",
  "account.loading": "Reading sign-in state…",
  "account.unavailable": "Sign-in unavailable",
  "account.unavailableHint": "The sign-in state could not be read; try again later.",
  "account.noProvider": "No plugin provides a sign-in method yet",
  "account.noProviderHint": "Install a plugin with an account capability (for example dsh-invest-provider-viben) and its sign-in entry appears here.",
  "account.noForm": "This sign-in method has no form",
  "account.noFormHint": "The account provider supplied no sign-in surface, so signing in here is not possible.",
  "account.close": "Close account panel",
  "account.retry": "Retry",
  "account.signedInAs": "Signed in as {name}",
  "search.open": "Search",
  "search.title": "Search instruments",
  "search.close": "Close search",
  "search.placeholder": "Ticker or name",
  "search.clear": "Clear search",
  "search.loading": "Searching…",
  "search.warming": "The instrument library is warming up",
  "search.warmingHint": "The first run needs a little time to build its index; try again shortly.",
  "search.empty": "No results found",
  "search.emptyHint": "Try another ticker or name.",
  "search.error": "Search failed: {message}",
  "search.retry": "Retry",
  "search.resultsLabel": "Search results",
  "search.unavailable": "Search is unavailable",
  "search.unavailableHint": "No search source is available yet.",
  "messages.open": "Messages",
  "messages.title": "Messages",
  "messages.empty": "No new messages",
  "messages.close": "Close messages",
  "tabs.label": "Home content tabs",
  "tabs.empty": "No content source yet",
  "tabs.emptyHint": "Let the guide pick a few names for your markets and walk you through the five pages.",
  "tabs.emptyAction": "Restart the guide",
  "tab.discover": "Discover",
  "cards.label": "Home cards",
  "cards.customize": "Customize home",
  "cards.allHidden": "All home cards are turned off",
  "cards.allHiddenHint": 'Use "Customize home" to turn the cards you want back on.',
  "cards.reorderFailed": "The new order was not saved; the previous order is back.",
  "cards.customize.title": "Customize home",
  "cards.customize.close": "Close customize home",
  "cards.customize.save": "Save",
  "cards.customize.saving": "Saving…",
  "cards.customize.cancel": "Cancel",
  "cards.customize.reset": "Restore defaults",
  "cards.customize.up": "Move {title} up",
  "cards.customize.down": "Move {title} down",
  "cards.customize.span": "Toggle span for {title}",
  "cards.customize.spanOne": "One column",
  "cards.customize.spanTwo": "Two columns",
  "cards.customize.stale": "The layout was changed elsewhere; try again in a moment",
  "cards.customize.syncing": "Syncing the layout; editing is unavailable for now.",
  "cards.customize.unavailable": "Layout sync is unavailable; editing is disabled.",
  "cards.customize.saveFailed": "Save failed: {message}",
  "cards.customize.resetFailed": "Restoring defaults failed: {message}",
  "card.loading": "Loading…",
  "card.empty": "No data",
  "card.error": "Could not load: {message}",
  "card.retry": "Retry",
  "card.stale": "Data may be out of date",
  "card.live": "Live",
  "card.cached": "Cached",
  "card.cachedHint": "Last updated {time}",
  "card.staleShort": "May be stale",
  "card.offline": "Offline",
  "card.placeholder.title": "Data source not installed",
  "card.placeholder.hint": "Install the {provider} data source plugin",
  "card.componentMissing": "Card component not loaded",
  "card.componentMissingHint": "The data source is registered, but this version has no card component.",
  "feed.title": "Market wire",
  "feed.wire": "7×24 news",
  "feed.loading": "Loading the wire…",
  "feed.loadingMore": "Loading more…",
  "feed.end": "End of the wire",
  "feed.empty": "No new stories yet",
  "feed.error": "Could not load the wire",
  "feed.retry": "Retry",
  "feed.open": "Open story",
  "detail.back": "Back"
};

// src/client/i18nZh.ts
var DICT_ZH = {
  "nav.title": "首页",
  "nav.description": "登录头像、搜索、消息,以及可被下游插件注入的内容标签。",
  "account.signIn": "登录",
  "account.signOut": "退出登录",
  "account.menu": "账号与登录",
  "account.loading": "正在读取登录状态…",
  "account.unavailable": "登录不可用",
  "account.unavailableHint": "登录状态读不出来,稍后可以再试一次。",
  "account.noProvider": "还没有插件提供登录方式",
  "account.noProviderHint": "装一个带登录能力的插件(例如 dsh-invest-provider-viben)之后,这里会出现登录入口。",
  "account.noForm": "这个登录方式没有提供表单",
  "account.noFormHint": "账号服务的提供方没有给出登录界面,暂时不能在这里登录。",
  "account.close": "关闭账号面板",
  "account.retry": "重试",
  "account.signedInAs": "已登录:{name}",
  "search.open": "搜索",
  "search.title": "搜索标的",
  "search.close": "关闭搜索",
  "search.placeholder": "输入代码或名称",
  "search.clear": "清除搜索",
  "search.loading": "正在搜索…",
  "search.warming": "标的库正在准备",
  "search.warmingHint": "第一次使用需要一点时间建立索引,稍后再试。",
  "search.empty": "没有找到",
  "search.emptyHint": "换个代码或名称试试。",
  "search.error": "搜索失败:{message}",
  "search.retry": "重试",
  "search.resultsLabel": "搜索结果",
  "search.unavailable": "搜索暂不可用",
  "search.unavailableHint": "还没有可用的搜索来源。",
  "messages.open": "消息",
  "messages.title": "消息",
  "messages.empty": "没有新的消息",
  "messages.close": "关闭消息",
  "tabs.label": "首页内容标签",
  "tabs.empty": "还没有内容来源",
  "tabs.emptyHint": "让引导按你关心的市场挑几只标的，再把五个页面讲一遍。",
  "tabs.emptyAction": "重新开始引导",
  "tab.discover": "发现",
  "cards.label": "首页卡片",
  "cards.customize": "自定义首页",
  "cards.allHidden": "首页卡片都关掉了",
  "cards.allHiddenHint": "用「自定义首页」把想看的卡片打开。",
  "cards.reorderFailed": "排序没有保存,已恢复原顺序。",
  "cards.customize.title": "自定义首页",
  "cards.customize.close": "关闭自定义首页",
  "cards.customize.save": "保存",
  "cards.customize.saving": "正在保存…",
  "cards.customize.cancel": "取消",
  "cards.customize.reset": "恢复默认",
  "cards.customize.up": "上移 {title}",
  "cards.customize.down": "下移 {title}",
  "cards.customize.span": "切换跨度 {title}",
  "cards.customize.spanOne": "单列",
  "cards.customize.spanTwo": "双列",
  "cards.customize.stale": "布局已被别处修改,请稍后重试",
  "cards.customize.syncing": "正在同步布局,暂时不能修改。",
  "cards.customize.unavailable": "布局同步不可用,暂时不能修改。",
  "cards.customize.saveFailed": "保存失败:{message}",
  "cards.customize.resetFailed": "恢复默认失败:{message}",
  "card.loading": "正在读取",
  "card.empty": "暂无数据",
  "card.error": "读取失败:{message}",
  "card.retry": "重试",
  "card.stale": "数据可能已过期",
  "card.live": "实时",
  "card.cached": "缓存",
  "card.cachedHint": "上次更新 {time}",
  "card.staleShort": "可能过期",
  "card.offline": "离线",
  "card.placeholder.title": "待安装数据源",
  "card.placeholder.hint": "需要安装 {provider} 数据源插件",
  "card.componentMissing": "卡片组件未加载",
  "card.componentMissingHint": "数据源已注册,但这个版本没有卡片组件。",
  "feed.title": "市场信息流",
  "feed.wire": "7×24 快讯",
  "feed.loading": "正在读取信息流…",
  "feed.loadingMore": "正在加载更多…",
  "feed.end": "已经到底了",
  "feed.empty": "暂时没有新的快讯",
  "feed.error": "信息流读取失败",
  "feed.retry": "重试",
  "feed.open": "查看原文",
  "detail.back": "返回"
};

// src/client/i18n.ts
var NAMESPACE2 = "dsh-invest-home";
var DEFAULT_LOCALE = "en";
var DICTS = { zh: DICT_ZH, en: DICT_EN };
function interpolate(template, params) {
  if (params === void 0) return template;
  return template.replace(/\{(\w+)\}/g, (match, name2) => Object.hasOwn(params, name2) ? String(params[name2]) : match);
}
function fallbackTranslate(key, params) {
  const template = DICTS[DEFAULT_LOCALE]?.[key] ?? key;
  return interpolate(template, params);
}
function boundTranslate(face, namespace = NAMESPACE2) {
  if (face === void 0) return fallbackTranslate;
  const bound = face.bind(namespace);
  return (key, params) => {
    try {
      const translated = bound(key, params);
      return translated === key ? fallbackTranslate(key, params) : translated;
    } catch {
      return fallbackTranslate(key, params);
    }
  };
}
function createLocaleSource() {
  let face;
  const listeners = /* @__PURE__ */ new Set();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => face,
    set(next) {
      if (next === face) return;
      face = next;
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch {
        }
      }
    }
  };
}
function translateWith(source, key, params) {
  return boundTranslate(source.getSnapshot())(key, params);
}

// src/client/discover/search-overlay.tsx
var SEARCH_DEBOUNCE_MS = 250;
function coarsePointer() {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}
function isWarming(error) {
  return typeof error === "object" && error !== null && error.code === "warming";
}
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
function nextEnabled(results, current, delta) {
  const count = results.length;
  if (count === 0) return -1;
  const start = current < 0 ? delta > 0 ? -1 : 0 : current;
  for (let step = 1; step <= count; step += 1) {
    const index = ((start + delta * step) % count + count) % count;
    if (results[index]?.disabled !== true) return index;
  }
  return -1;
}
function SearchOverlay(props) {
  const t = props.t ?? fallbackTranslate;
  const { open, provider, onClose } = props;
  const base = (0, import_react7.useId)().replace(/:/g, "");
  const listId = `${base}-results`;
  const optionId = (index) => `${base}-option-${index}`;
  const inputRef = (0, import_react7.useRef)(null);
  const abortRef = (0, import_react7.useRef)(null);
  const seqRef = (0, import_react7.useRef)(0);
  const [query, setQuery] = (0, import_react7.useState)("");
  const [phase, setPhase] = (0, import_react7.useState)({ kind: "idle" });
  const [activeIndex, setActiveIndex] = (0, import_react7.useState)(-1);
  const run = (0, import_react7.useCallback)((text) => {
    if (provider === void 0) {
      setPhase({ kind: "unavailable" });
      return;
    }
    seqRef.current += 1;
    const seq = seqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase({ kind: "loading" });
    setActiveIndex(-1);
    void Promise.resolve().then(() => provider.search(text, controller.signal)).then((results) => {
      if (seq !== seqRef.current || controller.signal.aborted) return;
      if (results.length === 0) {
        setPhase({ kind: "empty" });
        return;
      }
      setActiveIndex(results.findIndex((one) => one.disabled !== true));
      setPhase({ kind: "ready", results });
    }, (error) => {
      if (seq !== seqRef.current || controller.signal.aborted) return;
      if (isWarming(error)) {
        setPhase({ kind: "warming" });
        return;
      }
      setPhase({ kind: "error", message: messageOf(error) });
    });
  }, [provider]);
  (0, import_react7.useEffect)(() => {
    if (!open) return void 0;
    setQuery("");
    setPhase({ kind: "idle" });
    setActiveIndex(-1);
    seqRef.current += 1;
    abortRef.current?.abort();
    if (coarsePointer()) return void 0;
    inputRef.current?.focus();
    return void 0;
  }, [open]);
  (0, import_react7.useEffect)(() => {
    if (!open) {
      seqRef.current += 1;
      abortRef.current?.abort();
      return void 0;
    }
    const text = query.trim();
    seqRef.current += 1;
    abortRef.current?.abort();
    if (text === "") {
      setPhase(provider === void 0 ? { kind: "unavailable" } : { kind: "idle" });
      setActiveIndex(-1);
      return void 0;
    }
    if (provider === void 0) {
      setPhase({ kind: "unavailable" });
      return void 0;
    }
    const timer = setTimeout(() => {
      run(text);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [open, provider, query, run]);
  (0, import_react7.useEffect)(() => () => {
    seqRef.current += 1;
    abortRef.current?.abort();
  }, []);
  const choose = (0, import_react7.useCallback)((index) => {
    if (phase.kind !== "ready") return;
    const picked = phase.results[index];
    if (picked === void 0 || picked.disabled === true) return;
    try {
      picked.open();
    } catch {
    }
    onClose();
  }, [onClose, phase]);
  const onKeyDown = (event) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      onClose();
      return;
    }
    if (phase.kind !== "ready") return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => nextEnabled(phase.results, current, event.key === "ArrowDown" ? 1 : -1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      choose(activeIndex);
    }
  };
  const expanded = phase.kind !== "idle" && phase.kind !== "unavailable";
  const activeOption = phase.kind === "ready" && activeIndex >= 0 && activeIndex < phase.results.length ? optionId(activeIndex) : void 0;
  const stateBlock = (() => {
    if (phase.kind === "loading") {
      return (0, import_react7.createElement)("div", {
        className: "dsh-invest-home-search-state",
        role: "status"
      }, t("search.loading"));
    }
    if (phase.kind === "warming") {
      return (0, import_react7.createElement)(
        "div",
        { className: "dsh-invest-home-search-state", role: "status" },
        (0, import_react7.createElement)("div", null, t("search.warming")),
        (0, import_react7.createElement)("div", { className: "dsh-invest-home-search-state-hint" }, t("search.warmingHint"))
      );
    }
    if (phase.kind === "empty") {
      return (0, import_react7.createElement)(
        "div",
        { className: "dsh-invest-home-search-state", role: "status" },
        (0, import_react7.createElement)("div", null, t("search.empty")),
        (0, import_react7.createElement)("div", { className: "dsh-invest-home-search-state-hint" }, t("search.emptyHint"))
      );
    }
    if (phase.kind === "unavailable") {
      return (0, import_react7.createElement)(
        "div",
        { className: "dsh-invest-home-search-state", role: "status" },
        (0, import_react7.createElement)("div", null, t("search.unavailable")),
        (0, import_react7.createElement)("div", { className: "dsh-invest-home-search-state-hint" }, t("search.unavailableHint"))
      );
    }
    if (phase.kind === "error") {
      return (0, import_react7.createElement)(
        "div",
        { className: "dsh-invest-home-search-state", role: "alert" },
        (0, import_react7.createElement)(
          "div",
          { className: "dsh-invest-home-search-error" },
          t("search.error", { message: phase.message })
        ),
        (0, import_react7.createElement)(import_dsh_client_ui_primitives.Button, {
          variant: "ghost",
          size: "sm",
          className: "dsh-invest-home-search-retry",
          onClick: () => {
            const text = query.trim();
            if (text !== "") run(text);
          }
        }, t("search.retry"))
      );
    }
    return null;
  })();
  const list = phase.kind === "ready" ? (0, import_react7.createElement)("ul", {
    id: listId,
    role: "listbox",
    className: "dsh-invest-home-search-results",
    "aria-label": t("search.resultsLabel")
  }, phase.results.map((one, index) => (0, import_react7.createElement)(
    "li",
    {
      key: one.id,
      id: optionId(index),
      role: "option",
      "aria-selected": index === activeIndex,
      ...one.disabled === true ? { "aria-disabled": true } : {},
      "data-active": index === activeIndex ? "true" : "false",
      className: "dsh-invest-home-search-option",
      onMouseEnter: () => {
        setActiveIndex(index);
      },
      onMouseDown: (event) => {
        event.preventDefault();
      },
      onClick: () => {
        choose(index);
      }
    },
    one.icon === void 0 ? null : (0, import_react7.createElement)("span", {
      className: "dsh-invest-home-search-option-icon",
      "aria-hidden": true
    }, one.icon),
    (0, import_react7.createElement)("span", { className: "dsh-invest-home-search-option-title" }, one.title),
    one.subtitle === void 0 ? null : (0, import_react7.createElement)("span", { className: "dsh-invest-home-search-option-subtitle" }, one.subtitle)
  ))) : null;
  return (0, import_react7.createElement)(import_dsh_client_ui_primitives.Modal, {
    open,
    title: t("search.title"),
    closeLabel: t("search.close"),
    onClose,
    className: "dsh-invest-home-search-overlay"
  }, (0, import_react7.createElement)(
    "div",
    { className: "dsh-invest-home-search" },
    (0, import_react7.createElement)(
      "div",
      { className: "dsh-invest-home-search-field" },
      (0, import_react7.createElement)(Search, {
        size: 16,
        strokeWidth: 1.75,
        "aria-hidden": true,
        className: "dsh-invest-home-search-glyph"
      }),
      (0, import_react7.createElement)("input", {
        ref: inputRef,
        type: "text",
        role: "combobox",
        className: "dsh-invest-home-search-input",
        value: query,
        placeholder: t("search.placeholder"),
        "aria-label": t("search.placeholder"),
        "aria-autocomplete": "list",
        "aria-expanded": expanded,
        ...expanded ? { "aria-controls": listId } : {},
        ...activeOption === void 0 ? {} : { "aria-activedescendant": activeOption },
        onChange: (event) => {
          setQuery(event.target.value);
        },
        onKeyDown
      }),
      query === "" ? null : (0, import_react7.createElement)("button", {
        type: "button",
        className: "dsh-invest-home-search-clear",
        "aria-label": t("search.clear"),
        onClick: () => {
          setQuery("");
          inputRef.current?.focus();
        }
      }, (0, import_react7.createElement)(X, { size: 15, "aria-hidden": true }))
    ),
    stateBlock,
    list
  ));
}

// src/client/scroll.ts
var FADE_DISTANCE = 64;
function applyScroll(node, top) {
  const value = Number.isFinite(top) && top > 0 ? top : 0;
  const fade = Math.min(1, value / FADE_DISTANCE);
  node.style.setProperty("--home-scroll", `${value}px`);
  node.style.setProperty("--home-fade", fade.toFixed(3));
  const scrolled = value > 2 ? "true" : "false";
  if (node.dataset["scrolled"] !== scrolled) node.dataset["scrolled"] = scrolled;
}
function scrollTopOf(node) {
  const top = node.scrollTop;
  return Number.isFinite(top) && top > 0 ? top : 0;
}

// src/client/components/account-avatar.tsx
var import_react8 = require("react");
function labelOf(snapshot, t) {
  switch (snapshot.status) {
    case "loading":
      return t("account.loading");
    case "unavailable":
      return t("account.unavailable");
    case "authenticated":
      return t("account.signedInAs", { name: snapshot.user?.name ?? "" });
    default:
      return t("account.signIn");
  }
}
function initialOf(name2) {
  const text = (name2 ?? "").trim();
  return text === "" ? "?" : text.slice(0, 1).toUpperCase();
}
function AccountAvatar(props) {
  const { snapshot, t } = props;
  const authenticated = snapshot.status === "authenticated" && snapshot.user !== void 0;
  const name2 = snapshot.user?.name;
  const avatarUrl = snapshot.user?.avatarUrl;
  const content = snapshot.status === "loading" ? (0, import_react8.createElement)("span", { className: "dsh-invest-home-spinner", "aria-hidden": true }) : authenticated && avatarUrl !== void 0 ? (0, import_react8.createElement)("img", { src: avatarUrl, alt: "", loading: "lazy", referrerPolicy: "no-referrer" }) : authenticated ? (0, import_react8.createElement)("span", { className: "dsh-invest-home-avatar-initials", "aria-hidden": true }, initialOf(name2)) : (0, import_react8.createElement)(UserRound, { size: 18, strokeWidth: 1.75, "aria-hidden": true });
  return (0, import_react8.createElement)("button", {
    type: "button",
    className: "dsh-invest-home-avatar",
    "data-status": snapshot.status,
    "aria-label": labelOf(snapshot, t),
    "aria-haspopup": "dialog",
    "aria-expanded": props.open,
    title: props.hasProvider ? t("account.menu") : t("account.noProvider"),
    onClick: props.onToggle
  }, content);
}

// src/client/components/account-dialog.tsx
var import_react9 = require("react");
var import_dsh_client_ui_primitives2 = require("@deepseek-ai/dsh-client-ui-primitives");
function initialOf2(name2) {
  const text = (name2 ?? "").trim();
  return text === "" ? "?" : text.slice(0, 1).toUpperCase();
}
function AccountDialog(props) {
  const { t, protocol, snapshot } = props;
  const [busy, setBusy] = (0, import_react9.useState)(false);
  const [error, setError] = (0, import_react9.useState)(null);
  const signOut = () => {
    if (protocol?.signOut === void 0 || busy) return;
    setBusy(true);
    setError(null);
    void Promise.resolve().then(() => protocol.signOut?.()).catch((reason) => {
      setError(reason instanceof Error ? reason.message : String(reason));
    }).finally(() => {
      setBusy(false);
    });
  };
  const refresh = () => {
    try {
      protocol?.refresh?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const body = (() => {
    if (protocol === void 0) {
      return (0, import_react9.createElement)(
        "div",
        { className: "dsh-invest-home-account-text" },
        (0, import_react9.createElement)("div", null, t("account.noProvider")),
        (0, import_react9.createElement)("div", { className: "dsh-invest-home-account-hint" }, t("account.noProviderHint"))
      );
    }
    if (snapshot.status === "loading") {
      return (0, import_react9.createElement)(
        "div",
        { className: "dsh-invest-home-account-row" },
        (0, import_react9.createElement)("span", { className: "dsh-invest-home-spinner", "aria-hidden": true }),
        (0, import_react9.createElement)("span", { className: "dsh-invest-home-account-text" }, t("account.loading"))
      );
    }
    if (snapshot.status === "unavailable") {
      return (0, import_react9.createElement)(
        "div",
        null,
        (0, import_react9.createElement)(
          "div",
          { className: "dsh-invest-home-account-text" },
          snapshot.detail ?? t("account.unavailableHint")
        ),
        error === null ? null : (0, import_react9.createElement)("div", { className: "dsh-invest-home-account-hint", role: "alert" }, error),
        protocol.refresh === void 0 ? null : (0, import_react9.createElement)(import_dsh_client_ui_primitives2.Button, {
          variant: "ghost",
          size: "sm",
          className: "dsh-invest-home-account-action",
          icon: (0, import_react9.createElement)(RefreshCw, { size: 14, "aria-hidden": true }),
          onClick: refresh
        }, t("account.retry"))
      );
    }
    if (snapshot.status === "authenticated") {
      const user = snapshot.user;
      return (0, import_react9.createElement)(
        "div",
        null,
        (0, import_react9.createElement)(
          "div",
          { className: "dsh-invest-home-account-row" },
          (0, import_react9.createElement)(
            "span",
            { className: "dsh-invest-home-account-avatar", "aria-hidden": true },
            user?.avatarUrl === void 0 ? initialOf2(user?.name) : (0, import_react9.createElement)("img", {
              src: user.avatarUrl,
              alt: "",
              loading: "lazy",
              referrerPolicy: "no-referrer"
            })
          ),
          (0, import_react9.createElement)(
            "div",
            { style: { minWidth: 0 } },
            (0, import_react9.createElement)("div", { className: "dsh-invest-home-account-name" }, user?.name ?? ""),
            user?.handle === void 0 ? null : (0, import_react9.createElement)("div", { className: "dsh-invest-home-account-handle" }, `@${user.handle}`)
          )
        ),
        error === null ? null : (0, import_react9.createElement)("div", { className: "dsh-invest-home-account-hint", role: "alert" }, error),
        (0, import_react9.createElement)(import_dsh_client_ui_primitives2.Button, {
          variant: "outline",
          size: "sm",
          className: "dsh-invest-home-account-action",
          icon: (0, import_react9.createElement)(LogOut, { size: 14, "aria-hidden": true }),
          disabled: busy,
          onClick: signOut
        }, t("account.signOut"))
      );
    }
    const AuthPanel = protocol.AuthPanel;
    if (AuthPanel === void 0) {
      return (0, import_react9.createElement)(
        "div",
        { className: "dsh-invest-home-account-text" },
        (0, import_react9.createElement)("div", null, t("account.noForm")),
        (0, import_react9.createElement)("div", { className: "dsh-invest-home-account-hint" }, t("account.noFormHint"))
      );
    }
    return (0, import_react9.createElement)(AuthPanel, {
      ...props.locale === void 0 ? {} : { locale: props.locale },
      ...props.sessionId === void 0 ? {} : { sessionId: props.sessionId },
      ...props.workspace === void 0 ? {} : { workspace: props.workspace },
      onSignedIn: props.onSignedIn
    });
  })();
  return (0, import_react9.createElement)(import_dsh_client_ui_primitives2.Modal, {
    open: true,
    title: protocol === void 0 ? t("account.menu") : accountLabel(protocol),
    closeLabel: t("account.close"),
    onClose: props.onClose,
    className: "dsh-invest-home-account-dialog"
  }, (0, import_react9.createElement)("div", { className: "dsh-invest-home-account-body" }, body));
}

// src/client/components/pager.tsx
var import_react10 = require("react");
var MIN_THRESHOLD = 28;
var MAX_THRESHOLD = 72;
var THRESHOLD_RATIO = 0.18;
var VELOCITY_THRESHOLD = 0.5;
var AXIS_LOCK_PX = 8;
var EDGE_RESISTANCE = 0.32;
function decideSwipe(dx, width, velocity) {
  const threshold = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, width * THRESHOLD_RATIO));
  if (dx <= -threshold || velocity <= -VELOCITY_THRESHOLD) return 1;
  if (dx >= threshold || velocity >= VELOCITY_THRESHOLD) return -1;
  return 0;
}
var WHEEL_SHIFT_PX = 48;
var WHEEL_GESTURE_GAP_MS = 250;
function wheelPixels(delta, deltaMode) {
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * 800;
  return delta;
}
function decideWheel(accX, deltaX, deltaY) {
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return 0;
  if (Math.abs(accX) < WHEEL_SHIFT_PX) return 0;
  return accX > 0 ? 1 : -1;
}
function hasHorizontalScroller(target, stop) {
  let node = target instanceof Element ? target : null;
  while (node !== null && node !== stop) {
    const overflowX = getComputedStyle(node).overflowX;
    if ((overflowX === "auto" || overflowX === "scroll") && node.scrollWidth > node.clientWidth + 1) return true;
    node = node.parentElement;
  }
  return false;
}
function tallerOf(a, b) {
  const one = Number.isFinite(a) && a > 0 ? a : 0;
  const two = Number.isFinite(b) && b > 0 ? b : 0;
  return Math.max(one, two);
}
function Pager(props) {
  const trackRef = (0, import_react10.useRef)(null);
  const viewportRef = (0, import_react10.useRef)(null);
  const gesture = (0, import_react10.useRef)(null);
  const [dragging, setDragging] = (0, import_react10.useState)(false);
  const wheelAcc = (0, import_react10.useRef)(0);
  const lastWheelAt = (0, import_react10.useRef)(0);
  const wheelArmed = (0, import_react10.useRef)(true);
  const [transition, setTransition] = (0, import_react10.useState)({ index: props.index, instant: false });
  if (transition.index !== props.index) {
    setTransition({ index: props.index, instant: Math.abs(props.index - transition.index) > 1 });
  }
  const applyTransform = (dragPx, index) => {
    const track = trackRef.current;
    if (track === null) return;
    const drag = dragPx === 0 ? "0px" : `${dragPx.toFixed(1)}px`;
    track.style.transform = `translate3d(${-index * 100}%, 0, 0) translate3d(${drag}, 0, 0)`;
  };
  const setTrackTransition = (enabled) => {
    const track = trackRef.current;
    if (track !== null) track.style.transition = enabled ? "" : "none";
  };
  const heights = (0, import_react10.useRef)([]);
  const viewportWidth = (0, import_react10.useRef)(0);
  const measureChildren = (0, import_react10.useCallback)(() => {
    const track = trackRef.current;
    if (track === null) return;
    const next = [];
    for (const child of Array.from(track.children)) {
      next.push(child.getBoundingClientRect().height);
    }
    heights.current = next;
    const viewport = viewportRef.current;
    if (viewport !== null) viewportWidth.current = viewport.getBoundingClientRect().width;
  }, []);
  const heightAt = (0, import_react10.useCallback)((index) => {
    const cached = heights.current[index];
    return typeof cached === "number" && Number.isFinite(cached) ? cached : 0;
  }, []);
  const onPointerDown = (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (gesture.current !== null) return;
    gesture.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      axis: "none",
      heightFor: 0,
      compensation: 0,
      lastX: event.clientX,
      lastAt: Date.now(),
      velocity: 0
    };
  };
  const onPointerMove = (event) => {
    const current = gesture.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (current.axis === "none") {
      if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
      current.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (current.axis === "x") {
        current.compensation = dx === 0 ? 0 : Math.sign(dx) * AXIS_LOCK_PX;
        setTrackTransition(false);
        setDragging(true);
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
        }
      }
    }
    if (current.axis !== "x") return;
    if (transition.instant) setTransition((previous) => ({ ...previous, instant: false }));
    const direction = dx < 0 ? 1 : -1;
    if (current.heightFor !== direction) {
      current.heightFor = direction;
      const height = tallerOf(heightAt(props.index), heightAt(props.index + direction));
      const viewport = viewportRef.current;
      if (viewport !== null && height > 0) {
        viewport.style.transition = "none";
        viewport.style.height = `${height}px`;
      }
    }
    const now = Date.now();
    const elapsed = now - current.lastAt;
    if (elapsed > 0) current.velocity = (event.clientX - current.lastX) / elapsed;
    current.lastX = event.clientX;
    current.lastAt = now;
    const mx = dx - current.compensation;
    const atStart = props.index <= 0 && mx > 0;
    const atEnd = props.index >= props.count - 1 && mx < 0;
    applyTransform(atStart || atEnd ? mx * EDGE_RESISTANCE : mx, props.index);
  };
  const onWheel = (event) => {
    const now = Date.now();
    if (now - lastWheelAt.current > WHEEL_GESTURE_GAP_MS) {
      wheelAcc.current = 0;
      wheelArmed.current = true;
    }
    lastWheelAt.current = now;
    const dx = wheelPixels(event.deltaX, event.deltaMode);
    const dy = wheelPixels(event.deltaY, event.deltaMode);
    if (Math.abs(dx) <= Math.abs(dy)) {
      wheelAcc.current = 0;
      return;
    }
    if (!wheelArmed.current) return;
    if (hasHorizontalScroller(event.target, viewportRef.current)) return;
    wheelAcc.current += dx;
    const direction = decideWheel(wheelAcc.current, dx, dy);
    if (direction === 0) return;
    wheelAcc.current = 0;
    wheelArmed.current = false;
    const next = props.index + direction;
    if (next >= 0 && next <= props.count - 1) props.onShift(direction);
  };
  const onPointerUp = (event) => {
    const current = gesture.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const horizontal = current.axis === "x";
    const dx = event.clientX - current.x;
    const velocity = current.velocity;
    reset();
    if (!horizontal) return;
    const direction = decideSwipe(dx, viewportWidth.current, velocity);
    const next = props.index + direction;
    if (direction !== 0 && next >= 0 && next <= props.count - 1) props.onShift(direction);
  };
  const measure = (0, import_react10.useCallback)(() => {
    const viewport = viewportRef.current;
    if (viewport === null) return;
    const current = gesture.current;
    const dragging2 = current !== null && current.axis === "x";
    const neighbor = current !== null && current.heightFor !== 0 ? current.heightFor : 1;
    const height = dragging2 ? tallerOf(heightAt(props.index), heightAt(props.index + neighbor)) : heightAt(props.index);
    if (height <= 0) return;
    if (dragging2) viewport.style.transition = "none";
    viewport.style.height = `${height}px`;
  }, [heightAt, props.index]);
  (0, import_react10.useLayoutEffect)(() => {
    measureChildren();
    measure();
    if (typeof ResizeObserver === "undefined") return void 0;
    const track = trackRef.current;
    if (track === null) return void 0;
    const observer = new ResizeObserver(() => {
      measureChildren();
      measure();
    });
    for (const child of Array.from(track.children)) observer.observe(child);
    return () => {
      observer.disconnect();
    };
  }, [measure, measureChildren, props.count]);
  const reset = () => {
    setTrackTransition(true);
    const viewport = viewportRef.current;
    if (viewport !== null) viewport.style.transition = "";
    applyTransform(0, props.index);
    if (gesture.current !== null) gesture.current = null;
    setDragging(false);
    measure();
  };
  (0, import_react10.useLayoutEffect)(() => {
    applyTransform(0, props.index);
  }, [props.index]);
  return (0, import_react10.createElement)("div", {
    ref: viewportRef,
    className: "dsh-invest-home-pager-viewport",
    onPointerDown,
    onWheel,
    onPointerMove,
    onPointerUp,
    onPointerCancel: reset,
    onPointerLeave: (event) => {
      if (gesture.current !== null && gesture.current.axis === "x") {
        const captured = event.currentTarget.hasPointerCapture?.(event.pointerId) === true;
        if (!captured) reset();
      }
    }
  }, (0, import_react10.createElement)("div", {
    ref: trackRef,
    className: "dsh-invest-home-pager",
    "data-dragging": dragging ? "true" : "false",
    "data-instant": transition.instant ? "true" : "false"
  }, props.children));
}

// src/client/components/tab-strip.tsx
var import_react11 = require("react");
function reveal(node) {
  if (node === void 0) return;
  try {
    node.scrollIntoView({ block: "nearest", inline: "nearest" });
  } catch {
  }
}
function TabStrip(props) {
  const buttons = (0, import_react11.useRef)(/* @__PURE__ */ new Map());
  const { tabs, activeId, onSelect } = props;
  (0, import_react11.useEffect)(() => {
    reveal(buttons.current.get(activeId));
  }, [activeId]);
  const onKeyDown = (0, import_react11.useCallback)((event) => {
    if (tabs.length === 0) return;
    const at = tabs.findIndex((tab) => tab.id === activeId);
    const from = at < 0 ? 0 : at;
    let next = from;
    if (event.key === "ArrowRight") next = (from + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (from - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next];
    if (target === void 0) return;
    onSelect(target.id);
    setTimeout(() => {
      reveal(buttons.current.get(target.id));
      buttons.current.get(target.id)?.focus();
    }, 0);
  }, [activeId, onSelect, tabs]);
  return (0, import_react11.createElement)("div", {
    className: "dsh-invest-home-stick",
    role: "tablist",
    "aria-label": props.label,
    "aria-orientation": "horizontal",
    onKeyDown
  }, tabs.map((tab, index) => (0, import_react11.createElement)("button", {
    key: tab.id,
    ref: (node) => {
      if (node === null) buttons.current.delete(tab.id);
      else buttons.current.set(tab.id, node);
    },
    id: props.idOf(index),
    type: "button",
    role: "tab",
    className: "dsh-invest-home-tab",
    "aria-selected": tab.id === activeId,
    "aria-controls": props.panelIdOf(index),
    tabIndex: tab.id === activeId ? 0 : -1,
    onClick: () => onSelect(tab.id)
  }, tab.title)));
}

// src/client/components/home-page.tsx
function sameSnapshot(a, b) {
  if (a.status !== b.status || a.detail !== b.detail) return false;
  if (a.user === void 0 || b.user === void 0) return a.user === b.user;
  return a.user.id === b.user.id && a.user.name === b.user.name && a.user.handle === b.user.handle && a.user.avatarUrl === b.user.avatarUrl;
}
function useAccountSnapshot(protocol) {
  const cache = (0, import_react12.useRef)({ has: false });
  const getSnapshot = (0, import_react12.useCallback)(() => {
    const next = readAccountSnapshot(protocol);
    const previous = cache.current;
    if (previous.has && previous.protocol === protocol && previous.value !== void 0 && sameSnapshot(previous.value, next)) {
      return previous.value;
    }
    cache.current = { has: true, ...protocol === void 0 ? {} : { protocol }, value: next };
    return next;
  }, [protocol]);
  const subscribe = (0, import_react12.useCallback)(
    (listener) => subscribeAccount(protocol, listener),
    [protocol]
  );
  return (0, import_react12.useSyncExternalStore)(subscribe, getSnapshot, getSnapshot);
}
function domId(base, part) {
  return `${base}-${part}`;
}
var NO_SEARCH_SUBSCRIBE = () => () => void 0;
var NO_SEARCH_PROVIDER = () => void 0;
function HomePage(props) {
  const { registry } = props;
  const t = (key, params) => translateWith(props.localeSource, key, params);
  const rootRef = (0, import_react12.useRef)(null);
  const base = (0, import_react12.useId)().replace(/:/g, "");
  const entries = useSlotEntries(props.slots, HOME_TABS_SLOT);
  const tabs = (0, import_react12.useMemo)(() => readTabs(entries), [entries]);
  const protocol = (0, import_react12.useSyncExternalStore)(registry.subscribe, registry.account, registry.account);
  const defaultTabId = (0, import_react12.useSyncExternalStore)(registry.subscribe, registry.defaultTab, registry.defaultTab);
  const snapshot = useAccountSnapshot(protocol);
  const provider = (0, import_react12.useSyncExternalStore)(
    props.searchHub?.subscribe ?? NO_SEARCH_SUBSCRIBE,
    props.searchHub?.active ?? NO_SEARCH_PROVIDER,
    props.searchHub?.active ?? NO_SEARCH_PROVIDER
  );
  const [activeId, setActiveId] = (0, import_react12.useState)(null);
  const [disclosure, setDisclosure] = (0, import_react12.useState)(null);
  const [searchOpen, setSearchOpen] = (0, import_react12.useState)(false);
  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs.find((tab) => tab.id === defaultTabId) ?? tabs[0];
  const activeIndex = activeTab === void 0 ? -1 : tabs.indexOf(activeTab);
  const [visited, setVisited] = (0, import_react12.useState)(() => /* @__PURE__ */ new Set());
  (0, import_react12.useLayoutEffect)(() => {
    if (activeTab === void 0) return;
    const id = activeTab.id;
    setVisited((previous) => previous.has(id) ? previous : new Set(previous).add(id));
  }, [activeTab]);
  const isMounted = (index, id) => Math.abs(index - activeIndex) <= 1 || visited.has(id);
  const idOf = (0, import_react12.useCallback)((index) => domId(base, `tab-${index}`), [base]);
  const panelIdOf = (0, import_react12.useCallback)((index) => domId(base, `panel-${index}`), [base]);
  const resetScroll = (0, import_react12.useCallback)(() => {
    const node = rootRef.current;
    if (node === null) return;
    node.scrollTop = 0;
    applyScroll(node, scrollTopOf(node));
  }, []);
  const selectTab = (0, import_react12.useCallback)((id) => {
    if (id !== activeTab?.id) props.report?.("ui.home.tab", { tab: id });
    setActiveId(id);
    resetScroll();
  }, [activeTab?.id, props.report, resetScroll]);
  const shift = (0, import_react12.useCallback)((direction) => {
    if (activeIndex < 0) return;
    const next = tabs[activeIndex + direction];
    if (next === void 0) return;
    selectTab(next.id);
  }, [activeIndex, selectTab, tabs]);
  const toggle = (0, import_react12.useCallback)((next) => {
    setDisclosure((current) => current === next ? null : next);
  }, []);
  (0, import_react12.useEffect)(() => {
    const node = rootRef.current;
    if (node !== null) applyScroll(node, scrollTopOf(node));
  }, []);
  const onScroll = (0, import_react12.useCallback)((event) => {
    applyScroll(event.currentTarget, scrollTopOf(event.currentTarget));
  }, []);
  const hasTabs = tabs.length > 0;
  return (0, import_react12.createElement)(
    "div",
    {
      ref: rootRef,
      className: "dsh-invest-home-root",
      onScroll,
      "data-scrolled": "false"
    },
    (0, import_react12.createElement)(
      "header",
      { className: "dsh-invest-home-hero" },
      (0, import_react12.createElement)(
        "div",
        { className: "dsh-invest-home-hero-inner" },
        (0, import_react12.createElement)(AccountAvatar, {
          snapshot,
          hasProvider: protocol !== void 0,
          open: disclosure === "account",
          onToggle: () => {
            toggle("account");
          },
          t
        }),
        (0, import_react12.createElement)("div", { className: "dsh-invest-home-hero-spacer" }),
        (0, import_react12.createElement)("button", {
          type: "button",
          className: "dsh-invest-home-icon",
          "aria-label": t("search.open"),
          "aria-expanded": searchOpen,
          onClick: () => {
            setSearchOpen(true);
          }
        }, (0, import_react12.createElement)(Search, { size: 17, strokeWidth: 1.75, "aria-hidden": true })),
        (0, import_react12.createElement)("button", {
          type: "button",
          className: "dsh-invest-home-icon",
          "aria-label": t("messages.open"),
          "aria-expanded": disclosure === "messages",
          onClick: () => {
            toggle("messages");
          }
        }, (0, import_react12.createElement)(Bell, { size: 17, strokeWidth: 1.75, "aria-hidden": true }))
      )
    ),
    /*
     * 搜索是模态浮层(portal 到 body),不再原地替换导航行,也不再改 tab 的 search
     * prop —— 结果跨全部来源,而不是过滤当前 tab 已加载的内容。
     */
    (0, import_react12.createElement)(SearchOverlay, {
      open: searchOpen,
      onClose: () => {
        setSearchOpen(false);
      },
      t,
      ...provider === void 0 ? {} : { provider }
    }),
    disclosure === "account" ? (0, import_react12.createElement)(AccountDialog, {
      t,
      ...protocol === void 0 ? {} : { protocol },
      snapshot,
      ...props.locale === void 0 ? {} : { locale: props.locale },
      ...props.sessionId === void 0 ? {} : { sessionId: props.sessionId },
      ...props.workspace === void 0 ? {} : { workspace: props.workspace },
      onClose: () => {
        setDisclosure(null);
      },
      onSignedIn: () => {
        setDisclosure(null);
      }
    }) : null,
    disclosure === "messages" ? (0, import_react12.createElement)(import_dsh_client_ui_primitives3.Modal, {
      open: true,
      title: t("messages.title"),
      closeLabel: t("messages.close"),
      onClose: () => {
        setDisclosure(null);
      },
      className: "dsh-invest-home-messages-dialog"
    }, (0, import_react12.createElement)("div", { className: "dsh-invest-home-messages-empty" }, t("messages.empty"))) : null,
    hasTabs ? (0, import_react12.createElement)(TabStrip, {
      tabs,
      activeId: activeTab?.id ?? "",
      onSelect: selectTab,
      label: t("tabs.label"),
      idOf,
      panelIdOf
    }) : null,
    hasTabs ? (0, import_react12.createElement)(Pager, {
      index: activeIndex < 0 ? 0 : activeIndex,
      count: tabs.length,
      onShift: shift
    }, tabs.map((tab, index) => (0, import_react12.createElement)("div", {
      key: tab.id,
      id: panelIdOf(index),
      role: "tabpanel",
      "aria-labelledby": idOf(index),
      className: "dsh-invest-home-panel",
      "aria-hidden": tab.id === activeTab?.id ? void 0 : true,
      tabIndex: tab.id === activeTab?.id ? 0 : -1,
      ref: (node) => {
        if (node !== null) node.inert = tab.id !== activeTab?.id;
      }
    }, isMounted(index, tab.id) ? (0, import_react12.createElement)(tab.component, {
      ...props.locale === void 0 ? {} : { locale: props.locale },
      active: tab.id === activeTab?.id,
      ...tab.id === activeTab?.id || Math.abs(index - activeIndex) > 1 ? {} : { warm: true },
      ...props.sessionId === void 0 ? {} : { sessionId: props.sessionId },
      ...props.workspace === void 0 ? {} : { workspace: props.workspace },
      // 兼容旧契约:tab 仍收到 search,但首页不再往这里传非空词(搜索走浮层)。
      search: "",
      onSignIn: () => {
        setDisclosure("account");
      }
    }) : null))) : (0, import_react12.createElement)(
      "div",
      { className: "dsh-invest-home-empty" },
      (0, import_react12.createElement)("div", { className: "dsh-invest-home-empty-title" }, t("tabs.empty")),
      (0, import_react12.createElement)("div", { className: "dsh-invest-home-empty-hint" }, t("tabs.emptyHint")),
      props.onRestartGuide === void 0 ? null : (0, import_react12.createElement)("button", {
        type: "button",
        className: "dsh-invest-home-empty-action",
        onClick: props.onRestartGuide
      }, t("tabs.emptyAction"))
    )
  );
}

// src/client/discover/container.tsx
var import_react18 = require("react");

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

// src/client/discover/card-frame.tsx
var import_react13 = require("react");
var import_client2 = require("dsh-invest/client");
var INTERACTIVE_SELECTOR = [
  "button",
  "a",
  "input",
  "select",
  "textarea",
  '[role="button"]',
  "[data-card-interactive]"
].join(", ");
function titleOf(card, locale) {
  const zh = card.name?.zh ?? card.id;
  const en = card.name?.en ?? zh;
  return locale === "en" ? en : zh;
}
function descriptionOf(card, locale) {
  const zh = card.description?.zh ?? "";
  const en = card.description?.en ?? zh;
  return locale === "en" ? en : zh;
}
function statusLabelOf(available, locale) {
  if (locale === "en") return available ? "Available" : "Unavailable";
  return available ? "可用" : "不可用";
}
function handleLabelOf(title, locale) {
  return locale === "en" ? `Drag ${title}` : `拖动 ${title}`;
}
function dictionaryFor(locale) {
  return locale === "en" ? DICT_EN : DICT_ZH;
}
function clockOf(asOf) {
  if (!Number.isFinite(asOf)) return "";
  const date = new Date(asOf);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function chipOf(data, t) {
  if (data === void 0 || data.status === "static") return void 0;
  if (data.status === "loading") {
    return { label: t("card.loading"), title: t("card.loading"), tone: "loading" };
  }
  if (data.status === "error") {
    return { label: t("card.offline"), title: data.message, tone: "error" };
  }
  if (data.status === "empty") {
    return { label: t("card.empty"), title: t("card.empty"), tone: "empty" };
  }
  const time = clockOf(data.asOf);
  if (data.cached === true) {
    return {
      label: t("card.cached"),
      title: time === "" ? t("card.cached") : interpolate(t("card.cachedHint"), { time }),
      tone: "cached"
    };
  }
  if (data.stale === true) {
    return { label: t("card.staleShort"), title: t("card.stale"), tone: "cached" };
  }
  return { label: t("card.live"), title: t("card.live"), tone: "live" };
}
function CardFrame(props) {
  const { card, openable, onOpen, onDragStart, onHandleActivate, children, locale, data } = props;
  const titleId = (0, import_react13.useId)();
  const title = titleOf(card, locale);
  const description = descriptionOf(card, locale);
  const available = card.available;
  const t = (key) => dictionaryFor(locale)[key];
  const chip = chipOf(data, t);
  const loading = data?.status === "loading";
  const onCardClick = (event) => {
    if (!openable) return;
    const target = event.target;
    if (target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null) return;
    onOpen();
  };
  const titleNode = openable ? (0, import_react13.createElement)(import_client2.motion.button, {
    id: titleId,
    type: "button",
    className: "dsh-invest-home-card-title",
    "data-card-interactive": "true",
    title: description === "" ? void 0 : description,
    layoutId: `card-${card.id}-title`,
    onClick: (event) => {
      event.stopPropagation();
      onOpen();
    }
  }, title) : (0, import_react13.createElement)(import_client2.motion.h3, {
    id: titleId,
    className: "dsh-invest-home-card-title",
    title: description === "" ? void 0 : description,
    layoutId: `card-${card.id}-title`
  }, title);
  return (0, import_react13.createElement)(
    "article",
    {
      className: "dsh-invest-home-card",
      role: "group",
      "aria-labelledby": titleId,
      "aria-busy": loading ? "true" : void 0,
      "data-card-id": card.id,
      "data-available": available ? "true" : "false",
      "data-state": data?.status ?? "none",
      "data-cached": data?.status === "ready" && data.cached === true ? "true" : "false",
      onClick: onCardClick
    },
    (0, import_react13.createElement)(
      "header",
      { className: "dsh-invest-home-card-head" },
      (0, import_react13.createElement)(
        "div",
        { className: "dsh-invest-home-card-head-text" },
        titleNode
      ),
      chip === void 0 ? null : (0, import_react13.createElement)(
        "span",
        {
          className: "dsh-invest-home-card-chip",
          "data-tone": chip.tone,
          title: chip.title
        },
        (0, import_react13.createElement)("span", { className: "dsh-invest-home-card-chip-dot", "aria-hidden": "true" }),
        (0, import_react13.createElement)("span", { className: "dsh-invest-home-card-chip-text" }, chip.label)
      ),
      (0, import_react13.createElement)("span", {
        className: "dsh-invest-home-card-dot",
        "data-status": available ? "available" : "unavailable",
        role: "img",
        "aria-label": statusLabelOf(available, locale)
      }),
      (0, import_react13.createElement)("button", {
        type: "button",
        className: "dsh-invest-home-card-handle",
        "data-card-interactive": "true",
        "aria-label": handleLabelOf(title, locale),
        onPointerDown: onDragStart,
        onKeyDown: (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onHandleActivate?.();
        }
      }, (0, import_react13.createElement)(GripVertical, { size: 14, strokeWidth: 2, "aria-hidden": "true" }))
    ),
    (0, import_react13.createElement)("div", {
      className: "dsh-invest-home-card-body",
      "data-loading": loading ? "true" : "false"
    }, children)
  );
}

// src/client/discover/customize-dialog.tsx
var import_react14 = require("react");
var import_dsh_client_ui_primitives4 = require("@deepseek-ai/dsh-client-ui-primitives");
function dictionaryFor2(locale) {
  return locale !== void 0 && locale.toLowerCase().startsWith("en") ? DICT_EN : DICT_ZH;
}
function titleOf2(row, locale) {
  const zh = row.name.zh;
  return locale !== void 0 && locale.toLowerCase().startsWith("en") ? row.name.en : zh;
}
function rowOf(view) {
  return { id: view.id, name: view.name, enabled: view.enabled, span: view.span };
}
function mergeDraft(current, snapshot) {
  const views = new Map(snapshot.catalog.map((view) => [view.id, view]));
  if (current === void 0) {
    return { rows: snapshot.catalog.map(rowOf), touched: /* @__PURE__ */ new Set() };
  }
  const rows = [];
  const seen = /* @__PURE__ */ new Set();
  for (const row of current.rows) {
    const view = views.get(row.id);
    if (view === void 0 || seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push(current.touched.has(row.id) ? { ...row, name: view.name } : rowOf(view));
  }
  for (const view of snapshot.catalog) {
    if (seen.has(view.id)) continue;
    seen.add(view.id);
    rows.push(rowOf(view));
  }
  return {
    rows,
    touched: new Set([...current.touched].filter((id) => seen.has(id)))
  };
}
function codeOf(error) {
  if (typeof error !== "object" || error === null) return void 0;
  const code = error.code;
  return typeof code === "string" ? code : void 0;
}
function messageOf2(error) {
  return error instanceof Error ? error.message : String(error);
}
function CustomizeDialog(props) {
  const { open, snapshot, locale, onClose, onSave, onReset } = props;
  const t = (key) => dictionaryFor2(locale)[key];
  const [draft, setDraft] = (0, import_react14.useState)(void 0);
  const [error, setError] = (0, import_react14.useState)(void 0);
  const [busy, setBusy] = (0, import_react14.useState)(false);
  (0, import_react14.useEffect)(() => {
    setError(void 0);
    setBusy(false);
    if (!open) setDraft(void 0);
  }, [open]);
  (0, import_react14.useEffect)(() => {
    if (!open || snapshot === void 0) return;
    setDraft((current) => mergeDraft(current, snapshot));
  }, [open, snapshot]);
  const unavailable = snapshot === void 0 || snapshot.status === "unavailable";
  const readOnly = unavailable || busy;
  const setEnabled = (id, enabled) => {
    setDraft((current) => {
      if (current === void 0) return current;
      return {
        rows: current.rows.map((row) => row.id === id ? { ...row, enabled } : row),
        touched: new Set(current.touched).add(id)
      };
    });
  };
  const toggleSpan = (id) => {
    setDraft((current) => {
      if (current === void 0) return current;
      return {
        rows: current.rows.map((row) => row.id === id ? { ...row, span: row.span === 2 ? 1 : 2 } : row),
        touched: new Set(current.touched).add(id)
      };
    });
  };
  const move = (id, delta) => {
    setDraft((current) => {
      if (current === void 0) return current;
      const index = current.rows.findIndex((row) => row.id === id);
      const next = index + delta;
      if (index < 0 || next < 0 || next >= current.rows.length) return current;
      const rows2 = [...current.rows];
      const moved = rows2[index];
      const other = rows2[next];
      if (moved === void 0 || other === void 0) return current;
      rows2[index] = other;
      rows2[next] = moved;
      return { rows: rows2, touched: current.touched };
    });
  };
  function patchOf(current, base) {
    const cards = {};
    for (const row of current.rows) {
      if (!current.touched.has(row.id)) continue;
      const view = base.catalog.find((one) => one.id === row.id);
      if (view === void 0) continue;
      const change = {};
      if (row.enabled !== view.enabled) change.enabled = row.enabled;
      if (row.span !== view.span) change.span = row.span;
      if (change.enabled !== void 0 || change.span !== void 0) cards[row.id] = change;
    }
    return {
      baseRevision: base.revision,
      order: current.rows.map((row) => row.id),
      ...Object.keys(cards).length === 0 ? {} : { cards }
    };
  }
  function errorTextOf(caught, key) {
    return codeOf(caught) === "stale-revision" ? t("cards.customize.stale") : interpolate(t(key), { message: messageOf2(caught) });
  }
  async function submit() {
    if (readOnly || draft === void 0 || snapshot === void 0) return;
    setBusy(true);
    setError(void 0);
    try {
      await onSave(patchOf(draft, snapshot));
      onClose();
    } catch (caught) {
      setBusy(false);
      setError(errorTextOf(caught, "cards.customize.saveFailed"));
    }
  }
  async function restore() {
    if (onReset === void 0 || readOnly || snapshot === void 0) return;
    setBusy(true);
    setError(void 0);
    try {
      await onReset(snapshot.revision);
      onClose();
    } catch (caught) {
      setBusy(false);
      setError(errorTextOf(caught, "cards.customize.resetFailed"));
    }
  }
  const statusText = snapshot === void 0 ? t("cards.customize.syncing") : snapshot.status === "unavailable" ? t("cards.customize.unavailable") : void 0;
  const rows = draft === void 0 || statusText !== void 0 ? (0, import_react14.createElement)("p", { className: "dsh-invest-home-customize-status", role: "status" }, statusText ?? t("cards.customize.syncing")) : (0, import_react14.createElement)(
    "div",
    { className: "dsh-invest-home-customize-list" },
    draft.rows.map((row, index) => {
      const title = titleOf2(row, locale);
      return (0, import_react14.createElement)(
        "div",
        {
          key: row.id,
          className: "dsh-invest-home-customize-row",
          "data-card-id": row.id
        },
        (0, import_react14.createElement)("span", { className: "dsh-invest-home-customize-row-title" }, title),
        (0, import_react14.createElement)(import_dsh_client_ui_primitives4.Switch, {
          checked: row.enabled,
          onChange: (next) => {
            setEnabled(row.id, next);
          },
          label: title,
          disabled: readOnly
        }),
        (0, import_react14.createElement)("button", {
          type: "button",
          className: "dsh-invest-home-customize-row-action",
          "aria-label": interpolate(t("cards.customize.up"), { title }),
          disabled: readOnly || index === 0,
          onClick: () => {
            move(row.id, -1);
          }
        }, "↑"),
        (0, import_react14.createElement)("button", {
          type: "button",
          className: "dsh-invest-home-customize-row-action",
          "aria-label": interpolate(t("cards.customize.down"), { title }),
          disabled: readOnly || index === draft.rows.length - 1,
          onClick: () => {
            move(row.id, 1);
          }
        }, "↓"),
        (0, import_react14.createElement)("button", {
          type: "button",
          className: "dsh-invest-home-customize-row-span",
          "aria-label": interpolate(t("cards.customize.span"), { title }),
          disabled: readOnly,
          onClick: () => {
            toggleSpan(row.id);
          }
        }, row.span === 2 ? t("cards.customize.spanTwo") : t("cards.customize.spanOne"))
      );
    })
  );
  const footer = (0, import_react14.createElement)(
    "div",
    { className: "dsh-invest-home-customize-actions" },
    onReset === void 0 ? null : (0, import_react14.createElement)(import_dsh_client_ui_primitives4.Button, {
      variant: "ghost",
      disabled: readOnly,
      onClick: () => {
        void restore();
      }
    }, t("cards.customize.reset")),
    (0, import_react14.createElement)(import_dsh_client_ui_primitives4.Button, {
      variant: "ghost",
      disabled: busy,
      onClick: onClose
    }, t("cards.customize.cancel")),
    (0, import_react14.createElement)(import_dsh_client_ui_primitives4.Button, {
      variant: "primary",
      disabled: readOnly,
      onClick: () => {
        void submit();
      }
    }, busy ? t("cards.customize.saving") : t("cards.customize.save"))
  );
  return (0, import_react14.createElement)(import_dsh_client_ui_primitives4.Modal, {
    open,
    onClose,
    title: t("cards.customize.title"),
    closeLabel: t("cards.customize.close"),
    className: "dsh-invest-home-customize-dialog",
    footer
  }, (0, import_react14.createElement)(
    "div",
    { className: "dsh-invest-home-customize" },
    rows,
    error === void 0 ? null : (0, import_react14.createElement)("p", { className: "dsh-invest-home-customize-error", role: "alert" }, error),
    readOnly && !unavailable ? (0, import_react14.createElement)(
      "p",
      { className: "dsh-invest-home-customize-hint", role: "status" },
      t("cards.customize.saving")
    ) : null
  ));
}

// src/client/discover/drag.ts
var import_react15 = require("react");
var DRAG_ACTIVATION_MS = 120;
var DRAG_ACTIVATION_PX = 5;
function measuredRect(id) {
  if (typeof document === "undefined") return void 0;
  try {
    const slots = document.querySelectorAll(".dsh-invest-home-masonry-item[data-card-id]");
    for (const slot of slots) {
      if (slot.getAttribute("data-card-id") !== id) continue;
      const rect = slot.getBoundingClientRect();
      return { top: rect.top, height: rect.height };
    }
  } catch {
    return void 0;
  }
  return void 0;
}
function reorder(rows, from, insertion) {
  const next = [...rows];
  const moved = next.splice(from, 1)[0];
  if (moved === void 0) return next;
  const at = insertion > from ? insertion - 1 : insertion;
  next.splice(Math.max(0, Math.min(at, next.length)), 0, moved);
  return next;
}
function useCardDrag(options) {
  const { rows, onCommit } = options;
  const [draggingId, setDraggingId] = (0, import_react15.useState)(void 0);
  const [targetIndex, setTargetIndex] = (0, import_react15.useState)(void 0);
  const gestureRef = (0, import_react15.useRef)(void 0);
  const rowsRef = (0, import_react15.useRef)(rows);
  const commitRef = (0, import_react15.useRef)(onCommit);
  rowsRef.current = rows;
  commitRef.current = onCommit;
  function targetFor(clientY) {
    const current = rowsRef.current;
    for (let index = 0; index < current.length; index += 1) {
      const row = current[index];
      if (row === void 0) continue;
      const geometry = row.top !== void 0 && row.height !== void 0 ? { top: row.top, height: row.height } : measuredRect(row.id);
      if (geometry === void 0) continue;
      if (clientY < geometry.top + geometry.height / 2) return index;
    }
    return current.length;
  }
  function detachGesture() {
    const gesture = gestureRef.current;
    if (gesture === void 0) return;
    if (gesture.timer !== void 0) {
      clearTimeout(gesture.timer);
      gesture.timer = void 0;
    }
    gesture.detach();
    gestureRef.current = void 0;
  }
  function activate(gesture, point) {
    if (gesture.active) return;
    gesture.active = true;
    if (gesture.timer !== void 0) {
      clearTimeout(gesture.timer);
      gesture.timer = void 0;
    }
    const target = point === void 0 ? gesture.index : targetFor(point.clientY);
    gesture.target = target;
    setDraggingId(gesture.id);
    setTargetIndex(target);
  }
  function listen(gesture) {
    const mine = (event) => gesture.pointerId === void 0 || event.pointerId === gesture.pointerId;
    const onMove = (event) => {
      if (!mine(event)) return;
      handleMove(event);
    };
    const onUp = (event) => {
      if (!mine(event)) return;
      handleUp(event);
    };
    const onCancel = () => {
      handleCancel();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    gesture.detach = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }
  function handleMove(point) {
    const gesture = gestureRef.current;
    if (gesture === void 0) return;
    if (!gesture.active) {
      const dx = point.clientX - gesture.startX;
      const dy = point.clientY - gesture.startY;
      if (Math.hypot(dx, dy) < DRAG_ACTIVATION_PX) return;
      activate(gesture, point);
      return;
    }
    const target = targetFor(point.clientY);
    gesture.target = target;
    setTargetIndex(target);
  }
  function handleUp(point) {
    const gesture = gestureRef.current;
    if (gesture === void 0) return;
    const active = gesture.active;
    const target = active ? targetFor(point.clientY) : gesture.target;
    const from = gesture.index;
    detachGesture();
    setDraggingId(void 0);
    setTargetIndex(void 0);
    if (!active) return;
    const next = reorder(rowsRef.current, from, target);
    try {
      void Promise.resolve(commitRef.current(next)).catch(() => void 0);
    } catch {
    }
  }
  function handleCancel() {
    detachGesture();
    setDraggingId(void 0);
    setTargetIndex(void 0);
  }
  (0, import_react15.useEffect)(() => () => {
    detachGesture();
  }, []);
  return {
    draggingId,
    targetIndex,
    onPointerDown(id, event) {
      detachGesture();
      const index = rowsRef.current.findIndex((row) => row.id === id);
      if (index < 0) return;
      const gesture = {
        id,
        index,
        startX: event.clientX,
        startY: event.clientY,
        pointerId: event.pointerId,
        active: false,
        target: index,
        timer: void 0,
        detach: () => void 0
      };
      gestureRef.current = gesture;
      if (event.pointerId !== void 0) {
        const capture = event.currentTarget;
        try {
          capture?.setPointerCapture?.(event.pointerId);
        } catch {
        }
      }
      gesture.timer = setTimeout(() => {
        gesture.timer = void 0;
        if (gestureRef.current === gesture) activate(gesture, void 0);
      }, DRAG_ACTIVATION_MS);
      listen(gesture);
    },
    onPointerMove: handleMove,
    onPointerUp: handleUp,
    onPointerCancel: handleCancel
  };
}

// src/client/discover/feed.tsx
var import_react16 = require("react");
var FEED_DATASET = "eastmoney:flash";
var FEED_PAGE_SIZE = 20;
var FEED_MAX = 100;
function itemsOf(value) {
  if (typeof value !== "object" || value === null) return [];
  const items = value.items;
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const item of items) {
    if (typeof item !== "object" || item === null) continue;
    const record = item;
    const id = typeof record["id"] === "string" ? record["id"] : "";
    const title = typeof record["title"] === "string" ? record["title"].trim() : "";
    const time = typeof record["time"] === "string" ? record["time"] : "";
    if (id === "" || title === "") continue;
    const summary = typeof record["summary"] === "string" && record["summary"].trim() !== "" ? record["summary"].trim() : void 0;
    const url = typeof record["url"] === "string" && /^https?:\/\//.test(record["url"]) ? record["url"] : void 0;
    out.push({ id, title, time, ...summary === void 0 ? {} : { summary }, ...url === void 0 ? {} : { url } });
  }
  return out;
}
function clockOf2(time) {
  const match = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2})/.exec(time);
  return match?.[1] ?? time;
}
function dictOf(locale) {
  return locale === "en" ? DICT_EN : DICT_ZH;
}
function DiscoverFeed(props) {
  const t = (key) => dictOf(props.locale)[key];
  const [limit, setLimit] = (0, import_react16.useState)(FEED_PAGE_SIZE);
  const [attempt, setAttempt] = (0, import_react16.useState)(0);
  const [items, setItems] = (0, import_react16.useState)([]);
  const [status, setStatus] = (0, import_react16.useState)("loading");
  const [error, setError] = (0, import_react16.useState)("");
  const [loadingMore, setLoadingMore] = (0, import_react16.useState)(false);
  const sentinel = (0, import_react16.useRef)(null);
  const done = items.length >= FEED_MAX || status === "ready" && items.length < limit;
  const retry = (0, import_react16.useCallback)(() => {
    setStatus("loading");
    setError("");
    setItems([]);
    setLimit(FEED_PAGE_SIZE);
    setAttempt((value) => value + 1);
  }, []);
  (0, import_react16.useEffect)(() => {
    if (!props.active) return void 0;
    let off;
    let cancelled = false;
    let timer;
    const watchdog = setTimeout(() => {
      if (cancelled || items.length > 0) return;
      setStatus("error");
      setError(t("feed.error"));
    }, 1e4);
    timer = setTimeout(() => {
      try {
        off = props.data.subscribe(
          FEED_DATASET,
          { limit },
          (frame) => {
            if (cancelled) return;
            const next = itemsOf(frame.data);
            clearTimeout(watchdog);
            setItems(next);
            setStatus(next.length === 0 ? "ready" : "ready");
            setLoadingMore(false);
          },
          (failure) => {
            if (cancelled) return;
            clearTimeout(watchdog);
            setLoadingMore(false);
            setStatus("error");
            setError(failure instanceof Error ? failure.message : t("feed.error"));
          },
          (state) => {
            if (state === "down" && items.length === 0) {
              clearTimeout(watchdog);
              setStatus("error");
              setError(t("feed.error"));
            }
          }
        );
      } catch (failure) {
        clearTimeout(watchdog);
        setStatus("error");
        setError(failure instanceof Error ? failure.message : t("feed.error"));
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(watchdog);
      if (timer !== void 0) clearTimeout(timer);
      off?.();
    };
  }, [props.active, props.data, limit, attempt]);
  (0, import_react16.useEffect)(() => {
    if (!props.active || status !== "ready" || done || loadingMore) return void 0;
    const node = sentinel.current;
    if (node === null) return void 0;
    const load = () => {
      setLoadingMore(true);
      setLimit((value) => Math.min(FEED_MAX, value + FEED_PAGE_SIZE));
    };
    const check = () => {
      const rect = node.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 600) load();
    };
    const observer = typeof IntersectionObserver === "undefined" ? void 0 : new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    }, { rootMargin: "600px 0px", threshold: 0 });
    observer?.observe(node);
    check();
    return () => {
      observer?.disconnect();
    };
  }, [props.active, status, done, loadingMore, items.length]);
  return (0, import_react16.createElement)(
    "section",
    {
      className: "dsh-invest-home-feed",
      "aria-label": t("feed.title"),
      "data-feed-status": status
    },
    (0, import_react16.createElement)(
      "div",
      { className: "dsh-invest-home-feed-head" },
      (0, import_react16.createElement)("span", { className: "dsh-invest-home-feed-title" }, t("feed.title")),
      (0, import_react16.createElement)("span", { className: "dsh-invest-home-feed-subtitle" }, t("feed.wire"))
    ),
    status === "loading" && items.length === 0 ? (0, import_react16.createElement)("div", { className: "dsh-invest-home-feed-state", role: "status" }, t("feed.loading")) : null,
    status === "error" && items.length === 0 ? (0, import_react16.createElement)(
      "div",
      { className: "dsh-invest-home-feed-state", role: "alert" },
      (0, import_react16.createElement)("span", null, error || t("feed.error")),
      (0, import_react16.createElement)("button", {
        type: "button",
        className: "dsh-invest-home-feed-retry",
        onClick: retry
      }, t("feed.retry"))
    ) : null,
    items.length === 0 && status === "ready" ? (0, import_react16.createElement)("div", { className: "dsh-invest-home-feed-state", role: "status" }, t("feed.empty")) : null,
    items.length > 0 ? (0, import_react16.createElement)(
      "div",
      { className: "dsh-invest-home-feed-list" },
      items.map((item) => (0, import_react16.createElement)(
        "article",
        {
          key: item.id,
          className: "dsh-invest-home-feed-item",
          "data-feed-id": item.id
        },
        (0, import_react16.createElement)("time", { className: "dsh-invest-home-feed-time", dateTime: item.time }, clockOf2(item.time)),
        (0, import_react16.createElement)(
          "div",
          { className: "dsh-invest-home-feed-body" },
          (0, import_react16.createElement)("h3", { className: "dsh-invest-home-feed-item-title" }, item.title),
          item.summary === void 0 ? null : (0, import_react16.createElement)("p", { className: "dsh-invest-home-feed-summary" }, item.summary),
          item.url === void 0 ? null : (0, import_react16.createElement)("a", {
            className: "dsh-invest-home-feed-link",
            href: item.url,
            target: "_blank",
            rel: "noreferrer noopener"
          }, t("feed.open"))
        )
      ))
    ) : null,
    (0, import_react16.createElement)("div", { ref: sentinel, className: "dsh-invest-home-feed-sentinel", "aria-hidden": "true" }),
    loadingMore ? (0, import_react16.createElement)("div", { className: "dsh-invest-home-feed-state", role: "status" }, t("feed.loadingMore")) : null,
    done && items.length > 0 ? (0, import_react16.createElement)("div", { className: "dsh-invest-home-feed-end", role: "status" }, t("feed.end")) : null
  );
}

// src/client/discover/masonry.ts
var import_react17 = require("react");
var MASONRY_ROW_HEIGHT = 8;
function spanOf(height) {
  if (!Number.isFinite(height) || height <= 0) return 1;
  return Math.max(1, Math.ceil(height / MASONRY_ROW_HEIGHT));
}
function useMasonrySpan(ref, enabled = true) {
  const [span, setSpan] = (0, import_react17.useState)(1);
  (0, import_react17.useLayoutEffect)(() => {
    if (!enabled) {
      setSpan(1);
      return void 0;
    }
    const node = ref.current;
    if (node === null) return void 0;
    const measure = () => {
      let height = 0;
      try {
        height = node.getBoundingClientRect().height;
      } catch {
        height = 0;
      }
      setSpan(spanOf(height));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return void 0;
    let observer;
    try {
      observer = new ResizeObserver(() => {
        measure();
      });
      observer.observe(node);
    } catch {
      return void 0;
    }
    return () => {
      observer.disconnect();
    };
  }, [ref, enabled]);
  return span;
}

// src/client/discover/container.tsx
var NO_COMPONENTS = /* @__PURE__ */ new Map();
function buildDefaultConfig() {
  const cards = HOME_CARD_SEED.map((seed) => ({
    id: seed.id,
    enabled: true,
    span: seed.defaultSpan
  }));
  const catalog = HOME_CARD_SEED.map((seed, position) => ({
    ...seed,
    available: false,
    reason: "no-provider",
    provider: seed.provider,
    enabled: true,
    position,
    span: seed.defaultSpan
  }));
  return {
    revision: 0,
    persisted: false,
    status: "ready",
    cards,
    catalog
  };
}
var DEFAULT_CONFIG = buildDefaultConfig();
function joinedViews(config) {
  const snapshot = config ?? DEFAULT_CONFIG;
  const byId = new Map(snapshot.catalog.map((view) => [view.id, view]));
  const views = [];
  snapshot.cards.forEach((row, position) => {
    if (!row.enabled) return;
    const view = byId.get(row.id);
    if (view === void 0) return;
    views.push({ ...view, enabled: row.enabled, position, span: row.span });
  });
  return views;
}
function dictionaryFor3(locale) {
  return locale !== void 0 && locale.toLowerCase().startsWith("en") ? DICT_EN : DICT_ZH;
}
function CardSlot(props) {
  const {
    view,
    active,
    data,
    component,
    locale,
    sessionId,
    workspace,
    t,
    dragging,
    detailIds,
    onDragStart,
    onHandleActivate,
    openCardDetail,
    openInstrument,
    openPage
  } = props;
  const slotRef = (0, import_react18.useRef)(null);
  const wantsData = view.available && component !== void 0 && view.dataset !== void 0;
  const cardData = useCardData({
    data,
    ...wantsData ? { dataset: view.dataset, targetRef: slotRef } : {},
    // 旧值阈值按 dataset 的有效间隔算(60s 轮询的卡不该 15s 就标旧)。
    ...view.minIntervalMs === void 0 ? {} : { minIntervalMs: view.minIntervalMs },
    active: active && wantsData,
    ...locale === void 0 ? {} : { locale }
  });
  const rowSpan = useMasonrySpan(slotRef, true);
  const target = view.target;
  const hasDetail = detailIds?.has(view.id) === true;
  const openable = view.available && component !== void 0 && (hasDetail || target !== void 0 && target.kind !== "detail");
  const open = () => {
    if (openCardDetail(view.id)) return;
    if (target === void 0) return;
    if (target.kind === "instrument") {
      openInstrument(target.instrumentId, target.template);
      return;
    }
    if (target.kind === "page") openPage(target.pageId);
  };
  let body;
  if (!view.available) {
    body = (0, import_react18.createElement)(
      "div",
      { className: "dsh-invest-home-card-placeholder" },
      (0, import_react18.createElement)(
        "div",
        { className: "dsh-invest-home-card-placeholder-title" },
        t("card.placeholder.title")
      ),
      (0, import_react18.createElement)(
        "div",
        { className: "dsh-invest-home-card-placeholder-hint" },
        interpolate(t("card.placeholder.hint"), { provider: view.provider ?? view.id })
      )
    );
  } else if (component === void 0) {
    body = (0, import_react18.createElement)(
      "div",
      { className: "dsh-invest-home-card-missing" },
      (0, import_react18.createElement)(
        "div",
        { className: "dsh-invest-home-card-missing-title" },
        t("card.componentMissing")
      ),
      (0, import_react18.createElement)(
        "div",
        { className: "dsh-invest-home-card-missing-hint" },
        t("card.componentMissingHint")
      )
    );
  } else {
    body = (0, import_react18.createElement)(component, {
      id: view.id,
      card: view,
      data: cardData,
      active,
      open,
      openInstrument: (instrumentId, template) => {
        openInstrument(instrumentId, template);
      },
      openPage: (pageId) => {
        openPage(pageId);
      },
      ...locale === void 0 ? {} : { locale },
      ...sessionId === void 0 ? {} : { sessionId },
      ...workspace === void 0 ? {} : { workspace }
    });
  }
  return (0, import_react18.createElement)("div", {
    ref: slotRef,
    className: "dsh-invest-home-masonry-item",
    "data-card-id": view.id,
    "data-span": view.span,
    "data-card-state": cardData.status,
    "data-dragging": dragging === true ? "true" : "false",
    style: { gridRowEnd: `span ${rowSpan}` }
  }, (0, import_react18.createElement)(CardFrame, {
    card: view,
    openable,
    data: cardData,
    onOpen: open,
    onDragStart,
    onHandleActivate,
    ...locale === void 0 ? {} : { locale }
  }, body));
}
function mergeVisibleOrder(catalogIds, visibleIds) {
  const visible = new Set(visibleIds);
  const queue = [...visibleIds];
  return catalogIds.map((id) => visible.has(id) ? queue.shift() ?? id : id);
}
function withPendingOrder(views, pending) {
  if (pending === void 0) return [...views];
  const byId = new Map(views.map((view) => [view.id, view]));
  const ordered = [];
  for (const id of pending) {
    const view = byId.get(id);
    if (view !== void 0) ordered.push(view);
  }
  const known = new Set(ordered.map((view) => view.id));
  for (const view of views) {
    if (!known.has(view.id)) ordered.push(view);
  }
  return ordered;
}
function saveUnavailable() {
  return Promise.reject(new Error("布局保存不可用"));
}
function dragLine(key) {
  return (0, import_react18.createElement)("div", {
    key,
    className: "dsh-invest-home-drag-line",
    "aria-hidden": "true"
  });
}
function DiscoverContainer(props) {
  const { config, components, locale } = props;
  const t = (key) => dictionaryFor3(locale)[key];
  const ledger = components ?? NO_COMPONENTS;
  const [pendingVisible, setPendingVisible] = (0, import_react18.useState)(void 0);
  const [reorderFailed, setReorderFailed] = (0, import_react18.useState)(false);
  const [customizeOpen, setCustomizeOpen] = (0, import_react18.useState)(false);
  (0, import_react18.useEffect)(() => {
    setPendingVisible(void 0);
  }, [config]);
  const joined = (0, import_react18.useMemo)(() => joinedViews(config), [config]);
  const views = (0, import_react18.useMemo)(() => withPendingOrder(joined, pendingVisible), [joined, pendingVisible]);
  const saveLayout = props.onSaveLayout;
  const commitOrder = (0, import_react18.useCallback)((next) => {
    if (config === void 0 || saveLayout === void 0) return;
    const visibleIds = next.map((view) => view.id);
    const order = mergeVisibleOrder(config.catalog.map((view) => view.id), visibleIds);
    setPendingVisible(visibleIds);
    setReorderFailed(false);
    void saveLayout({ baseRevision: config.revision, order }).catch(() => {
      setPendingVisible(void 0);
      setReorderFailed(true);
    });
  }, [config, saveLayout]);
  const drag = useCardDrag({ rows: views, onCommit: commitOrder });
  const dragging = drag.draggingId !== void 0 && drag.targetIndex !== void 0;
  const slots = [];
  views.forEach((view, index) => {
    if (dragging && drag.targetIndex === index) slots.push(dragLine(`line-${index}`));
    slots.push((0, import_react18.createElement)(CardSlot, {
      key: view.id,
      view,
      active: props.active,
      data: props.data,
      component: ledger.get(view.id),
      ...locale === void 0 ? {} : { locale },
      ...props.sessionId === void 0 ? {} : { sessionId: props.sessionId },
      ...props.workspace === void 0 ? {} : { workspace: props.workspace },
      ...props.detailIds === void 0 ? {} : { detailIds: props.detailIds },
      dragging: drag.draggingId === view.id,
      ...saveLayout === void 0 ? {} : { onDragStart: (event) => {
        drag.onPointerDown(view.id, event);
      } },
      onHandleActivate: () => {
        setCustomizeOpen(true);
      },
      t,
      openCardDetail: props.openCardDetail,
      openInstrument: props.openInstrument,
      openPage: props.openPage
    }));
  });
  if (dragging && drag.targetIndex === views.length) slots.push(dragLine("line-end"));
  return (0, import_react18.createElement)(
    "section",
    {
      className: "dsh-invest-home-discover-cards",
      "data-active": props.active ? "true" : "false",
      "data-dragging": drag.draggingId === void 0 ? "false" : "true",
      "data-drag-target": drag.targetIndex === void 0 ? "" : String(drag.targetIndex),
      "aria-label": t("cards.label")
    },
    views.length === 0 ? (0, import_react18.createElement)(
      "div",
      { className: "dsh-invest-home-discover-empty", role: "status" },
      (0, import_react18.createElement)("div", { className: "dsh-invest-home-discover-empty-title" }, t("cards.allHidden")),
      (0, import_react18.createElement)("div", { className: "dsh-invest-home-discover-empty-hint" }, t("cards.allHiddenHint"))
    ) : (0, import_react18.createElement)("div", { className: "dsh-invest-home-masonry" }, slots),
    reorderFailed ? (0, import_react18.createElement)("p", {
      className: "dsh-invest-home-discover-reorder-error",
      role: "status"
    }, t("cards.reorderFailed")) : null,
    props.showFeed === true ? (0, import_react18.createElement)(DiscoverFeed, {
      data: props.data,
      active: props.active,
      ...locale === void 0 ? {} : { locale }
    }) : null,
    (0, import_react18.createElement)("button", {
      type: "button",
      className: "dsh-invest-home-discover-customize",
      onClick: () => {
        props.onCustomize?.();
        setCustomizeOpen(true);
      }
    }, t("cards.customize")),
    (0, import_react18.createElement)(CustomizeDialog, {
      open: customizeOpen,
      snapshot: config,
      ...locale === void 0 ? {} : { locale },
      onClose: () => {
        setCustomizeOpen(false);
      },
      onSave: saveLayout ?? saveUnavailable,
      ...props.onResetLayout === void 0 ? {} : { onReset: props.onResetLayout }
    })
  );
}

// src/client/discover/search.ts
var SearchUnavailable = class extends Error {
  code;
  /**
   * @param code - 目前只有 `warming`。
   * @param message - 诊断文案(不直接上界面)。
   */
  constructor(code = "warming", message = "标的库正在准备") {
    super(message);
    this.name = "SearchUnavailable";
    this.code = code;
  }
};
var CATALOG_SEARCH_PROVIDER_ID = "catalog";
var CATALOG_SEARCH_LIMIT = 20;
var DEFAULT_SEARCH_ORDER = 1e3;
function orderOf(provider) {
  const order = provider.order;
  return typeof order === "number" && Number.isFinite(order) ? order : 0;
}
function createSearchHub() {
  const providers = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  };
  const active = () => {
    let picked;
    for (const provider of providers.values()) {
      if (picked === void 0 || orderOf(provider) < orderOf(picked)) picked = provider;
    }
    return picked;
  };
  return {
    register(provider) {
      if (typeof provider?.id !== "string" || provider.id.trim() === "") {
        throw new Error("搜索 provider 缺少 id");
      }
      if (typeof provider.label !== "function" || typeof provider.search !== "function") {
        throw new Error(`搜索 provider "${provider.id}" 缺少 label/search`);
      }
      if (providers.has(provider.id)) {
        throw new Error(`搜索 provider "${provider.id}" 已经注册过了`);
      }
      providers.set(provider.id, provider);
      notify();
      return () => {
        if (providers.get(provider.id) !== provider) return;
        providers.delete(provider.id);
        notify();
      };
    },
    active,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}
function asRecord4(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}
function resultOf(row, openInstrument) {
  const venue = textOf(row["venue"]);
  const ticker = textOf(row["ticker"]);
  if (venue === "" || ticker === "") return void 0;
  const market = textOf(row["market"]);
  const name2 = textOf(row["name"]) || textOf(row["description"]) || textOf(row["base"]) || ticker;
  const instrumentId = `${venue}:${ticker}`;
  const subtitle = [ticker === name2 ? "" : ticker, venue, market].filter((part) => part !== "").join(" · ");
  const disabled = openInstrument === void 0;
  return {
    id: market === "" ? instrumentId : `${instrumentId}@${market}`,
    title: name2,
    ...subtitle === "" ? {} : { subtitle },
    ...disabled ? { disabled: true } : {},
    open() {
      if (disabled) return;
      try {
        openInstrument(instrumentId);
      } catch {
      }
    }
  };
}
function createCatalogSearchProvider(options = {}) {
  return {
    id: CATALOG_SEARCH_PROVIDER_ID,
    label: () => "Catalog",
    async search(query, signal) {
      const text = query.trim();
      if (text === "") return [];
      const fetchImpl = options.fetch ?? globalThis.fetch;
      if (typeof fetchImpl !== "function") throw new Error("fetch 不可用,无法搜索标的目录");
      const params = new URLSearchParams({ q: text, limit: String(CATALOG_SEARCH_LIMIT) });
      const response = await fetchImpl(`/dsh-invest/catalog/search?${params.toString()}`, {
        method: "GET",
        signal,
        headers: { accept: "application/json" }
      });
      if (response.status === 503) throw new SearchUnavailable();
      if (!response.ok) throw new Error(`搜索标的目录失败(HTTP ${response.status})`);
      const payload = asRecord4(await response.json());
      const rows = payload?.["rows"];
      if (!Array.isArray(rows)) throw new Error("核心返回的目录搜索结果形状不对");
      const results = [];
      for (const row of rows) {
        const record = asRecord4(row);
        if (record === null) continue;
        const mapped = resultOf(record, options.openInstrument);
        if (mapped !== void 0) results.push(mapped);
      }
      const warming = asRecord4(payload?.["warming"]);
      if (results.length === 0 && warming?.["running"] === true) throw new SearchUnavailable();
      return results;
    }
  };
}
function registerCatalogSearch(hub, options = {}) {
  return hub.register({ ...createCatalogSearchProvider(options), order: DEFAULT_SEARCH_ORDER });
}

// src/client/discover/shell.tsx
var import_react19 = require("react");

// src/client/services.ts
function asRecord5(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
function slotsOf(ctx) {
  const slots = ctx.slots;
  if (slots === void 0) return void 0;
  if (typeof slots.inject !== "function" || typeof slots.register !== "function") return void 0;
  return slots;
}
function localeFaceOf(value) {
  const face = asRecord5(value);
  if (face === null) return void 0;
  if (typeof face.register !== "function") return void 0;
  if (typeof face.bind !== "function") return void 0;
  if (typeof face.getSnapshot !== "function") return void 0;
  if (typeof face.subscribe !== "function") return void 0;
  return value;
}
function navFaceOf(value) {
  const face = asRecord5(value);
  if (face === null) return void 0;
  if (!Array.isArray(face["features"])) return void 0;
  const nav = asRecord5(face["nav"]);
  if (nav === null) return void 0;
  if (typeof nav["register"] !== "function" || typeof nav["show"] !== "function") return void 0;
  return value;
}
function reportFaceOf(value) {
  const face = asRecord5(value);
  if (face === null) return void 0;
  const report = face["report"];
  if (typeof report !== "function") return void 0;
  return (event, fields) => {
    try {
      report.call(value, event, fields);
    } catch {
    }
  };
}

// src/client/discover/shell.tsx
var DEFAULT_DISCOVER_SURFACE_PRIORITY = 1e3;
var SurfaceBoundary = class extends import_react19.Component {
  state = { failed: false };
  static getDerivedStateFromError(error) {
    return { failed: true, detail: error instanceof Error ? error.message : String(error) };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const detail = this.state.detail === void 0 ? "" : `(${this.state.detail})`;
    return (0, import_react19.createElement)(
      "div",
      { className: "dsh-invest-home-discover-error", role: "alert" },
      (0, import_react19.createElement)(
        "p",
        { className: "dsh-invest-home-discover-error-text" },
        `${this.props.label ?? "发现面出错,已回退默认"}${detail}`
      ),
      this.props.fallback ?? null,
      this.props.onFallback === void 0 ? null : (0, import_react19.createElement)("button", {
        type: "button",
        className: "dsh-invest-home-discover-error-action",
        onClick: () => {
          this.setState({ failed: false, detail: void 0 });
          this.props.onFallback?.();
        }
      }, "使用默认发现面")
    );
  }
};
function priorityOf(entry) {
  const options = asRecord5(asRecord5(entry)?.["options"]);
  const value = options?.["priority"];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function readDefaultSurface(entries) {
  return readSurface(entries.filter((entry) => priorityOf(entry) === DEFAULT_DISCOVER_SURFACE_PRIORITY));
}
function forceDefaultFromUrl() {
  try {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("dsh-invest-home") === "default";
  } catch {
    return false;
  }
}
function layoutStatusText(layout) {
  if (layout.snapshot !== void 0) {
    return layout.status === "unavailable" ? `布局同步不可用(revision ${layout.snapshot.revision})` : `布局已同步(revision ${layout.snapshot.revision})`;
  }
  return layout.status === "unavailable" ? "布局同步不可用,显示占位" : "正在同步布局…";
}
function layoutBannerText(layout) {
  return layout.status === "unavailable" ? "布局同步不可用,显示默认布局" : "正在同步布局,先显示默认布局";
}
function placeholderOf(layout) {
  return (0, import_react19.createElement)(
    "div",
    { className: "dsh-invest-home-discover-placeholder" },
    (0, import_react19.createElement)("div", { className: "dsh-invest-home-discover-placeholder-title" }, "默认卡片容器"),
    (0, import_react19.createElement)("div", {
      className: "dsh-invest-home-discover-placeholder-status",
      role: "status"
    }, layoutStatusText(layout))
  );
}
function DiscoverShell(props) {
  const { data, slots } = props;
  const [urlDefault] = (0, import_react19.useState)(() => forceDefaultFromUrl());
  const [overrideDefault, setOverrideDefault] = (0, import_react19.useState)(false);
  const discoverEntries = useSlotEntries(slots, HOME_DISCOVER_SLOT);
  const cardEntries = useSlotEntries(slots, HOME_CARDS_SLOT);
  const detailEntries = useSlotEntries(slots, HOME_CARD_DETAILS_SLOT);
  const components = (0, import_react19.useMemo)(
    () => readComponents(cardEntries),
    [cardEntries]
  );
  const details = (0, import_react19.useMemo)(
    () => readComponents(detailEntries),
    [detailEntries]
  );
  const layout = useHomeLayout({ data, active: props.active });
  const detailIds = (0, import_react19.useMemo)(() => new Set(details.keys()), [details]);
  const openCardDetail = (0, import_react19.useCallback)((cardId) => {
    const card = layout.snapshot?.catalog.find((view) => view.id === cardId);
    const component = details.get(cardId);
    if (card !== void 0 && component !== void 0) {
      if (props.pages === void 0) return false;
      props.pages.open({
        kind: "home-card",
        // 把外壳手里这一份视图带过去:页面不用再等一次布局快照,也不会在
        // 「快照还没到」的那一帧里把已有详情画成「暂无详情」。
        params: { cardId, card },
        title: card.name[props.locale === "en" ? "en" : "zh"],
        sharedId: `card-${cardId}-title`
      });
      return true;
    }
    const target = card?.target;
    if (target?.kind === "instrument") return props.openInstrument(target.instrumentId, target.template);
    if (target?.kind === "page") return props.openPage(target.pageId);
    return false;
  }, [details, layout.snapshot, props.pages, props.openInstrument, props.openPage]);
  const winner = (0, import_react19.useMemo)(() => readSurface(discoverEntries), [discoverEntries]);
  const defaultSurface = (0, import_react19.useMemo)(
    () => readDefaultSurface(discoverEntries),
    [discoverEntries]
  );
  const winnerIsDefault = winner !== void 0 && defaultSurface !== void 0 && winner.component === defaultSurface.component;
  const forced = urlDefault || overrideDefault;
  const showDefault = forced || winnerIsDefault;
  const surface = forced ? defaultSurface : winner;
  const surfaceProps = {
    active: props.active,
    ...props.locale === void 0 ? {} : { locale: props.locale },
    ...props.sessionId === void 0 ? {} : { sessionId: props.sessionId },
    ...props.workspace === void 0 ? {} : { workspace: props.workspace },
    data,
    detailIds,
    showFeed: true,
    openCardDetail,
    openInstrument: props.openInstrument,
    openPage: props.openPage
  };
  let surfaceNode;
  let surfaceName;
  if (!showDefault && surface !== void 0) {
    surfaceName = surface.id === "" ? "replacement" : surface.id;
    surfaceNode = (0, import_react19.createElement)(SurfaceBoundary, {
      // 换了一个替换面就重开边界:旧面的异常状态不该困住新面。
      key: surface.id,
      onFallback: () => {
        setOverrideDefault(true);
      }
    }, (0, import_react19.createElement)(surface.component, surfaceProps));
  } else if (surface !== void 0 && layout.snapshot !== void 0) {
    surfaceName = "default";
    surfaceNode = (0, import_react19.createElement)(SurfaceBoundary, {
      // 默认面(Task 15 的容器)抛错时回退到占位,而不是把整页带走。
      key: "default",
      fallback: placeholderOf(layout)
    }, (0, import_react19.createElement)(surface.component, {
      ...surfaceProps,
      config: layout.snapshot,
      components,
      onSaveLayout: layout.save,
      onResetLayout: layout.reset
    }));
  } else if (surface !== void 0) {
    surfaceName = "default";
    surfaceNode = (0, import_react19.createElement)(
      "div",
      { className: "dsh-invest-home-discover-fallback" },
      (0, import_react19.createElement)("div", {
        className: "dsh-invest-home-discover-notice",
        role: "status"
      }, layoutBannerText(layout)),
      (0, import_react19.createElement)(SurfaceBoundary, {
        key: "default",
        fallback: placeholderOf(layout)
      }, (0, import_react19.createElement)(surface.component, {
        ...surfaceProps,
        components
      }))
    );
  } else {
    surfaceName = "default";
    surfaceNode = placeholderOf(layout);
  }
  return (0, import_react19.createElement)(
    "div",
    {
      className: "dsh-invest-home-discover",
      "data-surface": surfaceName,
      "data-layout-status": layout.status
    },
    (0, import_react19.createElement)("div", { className: "dsh-invest-home-discover-main" }, surfaceNode)
  );
}

// src/client/styles.ts
var HOME_CSS = `
/*
 * 令牌在页面根与**账号弹窗**上都定义:弹窗 portal 到 body,不在页面根的子树里,
 * 否则里面所有 var(--home-*) 都会因为读不到值而整条失效。
 */
.dsh-invest-home-root,
.dsh-invest-home-account-dialog,
.dsh-invest-home-customize-dialog,
.dsh-invest-home-search-overlay {
  --home-up: var(--dsw-alias-state-error-primary, #f6465d);
  --home-down: var(--dsw-alias-state-success-primary, #0ecb81);
  --home-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --home-text-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --home-text: var(--dsw-alias-label-primary, #e6e8eb);
  --home-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --home-border-strong: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.32));
  --home-bg: var(--dsw-alias-bg-base, transparent);
  --home-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --home-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  /* 宿主的业务蓝在亮/暗两套里都够对比度;不用写死的浅蓝(白底只有 ~3.2:1)。 */
  --home-accent: var(--dsw-alias-state-business-primary, #2563eb);
  --home-mono: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, monospace);
  --home-warn: var(--dsw-alias-state-warn-label, #c08a2e);
  /* 卡片材料:比页面底稍亮一层,不靠每张卡一条投影堆体积。 */
  --home-card-bg: color-mix(in srgb, var(--home-layer) 86%, var(--home-bg));
  --home-card-bg-hover: color-mix(in srgb, var(--home-layer) 100%, var(--home-bg));
}

.dsh-invest-home-root {
  /*
   * 纵向 flex:短页(只有一条列表)时,翻页器要吃掉头与 tab 条之外的剩余高度,
   * 否则内容下方的空白落在视口之外,横滑/滚轮在那里没有接收者 —— 看起来就是
   * 「只有卡片那点区域能操作」。
   */
  display: flex;
  flex-direction: column;
  position: relative;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  color: var(--home-text);
  background: var(--home-bg);
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.45;
}

.dsh-invest-home-hero {
  box-sizing: border-box;
  flex: none;
  position: relative;
  overflow: hidden;
  padding: 12px 14px;
  min-height: 62px;
}

/*
 * 装饰光晕比内容移动得慢(0.18x 对 0.35x):两层位移差就是视差。
 * 两者都随滚动淡出;数值由滚动处理器写进根节点的自定义属性。
 */
.dsh-invest-home-hero::before {
  content: '';
  position: absolute;
  inset: -40% -12% 0;
  border-radius: 50% 50% 0 0;
  background:
    radial-gradient(120% 100% at 12% 0%, color-mix(in srgb, var(--home-accent) 22%, transparent), transparent 68%);
  transform: translate3d(0, calc(var(--home-scroll, 0px) * 0.18), 0);
  opacity: calc(1 - var(--home-fade, 0));
  pointer-events: none;
}

.dsh-invest-home-hero-inner {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  transform: translate3d(0, calc(var(--home-scroll, 0px) * 0.35), 0);
  opacity: calc(1 - var(--home-fade, 0));
  will-change: transform, opacity;
}

.dsh-invest-home-hero-spacer {
  flex: 1 1 auto;
  min-width: 0;
}

.dsh-invest-home-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 38px;
  height: 38px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--home-border);
  border-radius: 999px;
  color: var(--home-text);
  background: var(--home-layer);
  cursor: pointer;
}

.dsh-invest-home-avatar img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.dsh-invest-home-avatar-initials {
  font-size: 14px;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

.dsh-invest-home-avatar[data-status='loading'] .dsh-invest-home-avatar-initials {
  opacity: 0.4;
}

@media (hover: hover) {
  .dsh-invest-home-avatar:hover {
    border-color: color-mix(in srgb, var(--home-accent) 55%, var(--home-border));
  }

  .dsh-invest-home-icon:hover {
    color: var(--home-text);
    background: var(--home-hover);
  }
}

.dsh-invest-home-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 9px;
  color: var(--home-text-soft);
  background: transparent;
  cursor: pointer;
}

.dsh-invest-home-icon[aria-expanded='true'] {
  border-color: var(--home-border);
  color: var(--home-text);
  background: var(--home-hover);
}

.dsh-invest-home-stick {
  flex: none;
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: stretch;
  gap: 2px;
  padding: 0 2px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  background: color-mix(in srgb, var(--home-bg) 96%, transparent);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid transparent;
  transition: border-color 160ms ease, box-shadow 160ms ease;
}

.dsh-invest-home-stick::-webkit-scrollbar {
  display: none;
}

.dsh-invest-home-root[data-scrolled='true'] .dsh-invest-home-stick {
  border-bottom-color: var(--home-border-strong);
  box-shadow: 0 10px 18px -14px rgba(0, 0, 0, 0.35);
}

.dsh-invest-home-tab {
  position: relative;
  flex: none;
  min-height: 38px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  color: var(--home-text-soft);
  font-size: 13px;
  font-weight: 500;
  max-width: 10em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-invest-home-tab::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--home-accent);
  transform: translateX(-50%);
  transition: width 160ms ease;
}

/* 宽容器把四个 tab 均分:主导航不该只占左半行。 */
@container (min-width: 560px) {
  .dsh-invest-home-tab {
    flex: 1 1 0;
    max-width: none;
    text-align: center;
  }
}

.dsh-invest-home-tab[aria-selected='true'] {
  color: var(--home-text);
}

.dsh-invest-home-tab[aria-selected='true']::after {
  width: 22px;
}

.dsh-invest-home-tab:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--home-accent) 70%, transparent);
  outline-offset: -2px;
  border-radius: 8px;
}

.dsh-invest-home-pager-viewport {
  /* 与根节点的 flex 配套:基准高度仍是当前页的实测高度,剩余空间由它吃掉。 */
  flex: 1 0 auto;
  position: relative;
  /* track 没铺满视口(短页)时,下面那条缝也要按 pan-y 判定,不然浏览器会双轴抢。 */
  touch-action: pan-y;
  /*
   * clip 而不是 hidden:视口里放的是 n 页宽的 track,而 hidden 仍然是一个可编程
   * 滚动的容器 —— 指针/焦点落在某一页上时浏览器可以把视口横向滚走,整页内容
   * 就与 tab 条错位。clip 只裁切,不产生滚动位置。
   */
  overflow: hidden;
  overflow: clip;
  transition: height 180ms ease;
}

.dsh-invest-home-pager {
  display: flex;
  align-items: flex-start;
  touch-action: pan-y;
  /* transform 由 pager.tsx 直接写在元素上:自定义属性会继承,白白波及四页面板。 */
  transition: transform 220ms cubic-bezier(0.22, 0.61, 0.36, 1);
  will-change: transform;
}

.dsh-invest-home-pager[data-dragging='true'] {
  transition: none;
  cursor: grabbing;
}

/* 跨多页跳转:中间页可能没挂载,滑过去是空白,直接落位。 */
.dsh-invest-home-pager[data-instant='true'] {
  transition: none;
}

.dsh-invest-home-panel {
  /*
   * 必须 border-box:flex-basis 的 100% 是对内容盒算的,加了 28px 内边距后
   * 每页会比视口宽 28px,transform 一联动整页就右移并被裁掉一条。
   */
  box-sizing: border-box;
  flex: 0 0 100%;
  min-width: 0;
  padding: 10px 14px 18px;
}

.dsh-invest-home-discover-cards {
  box-sizing: border-box;
  /* 横向留白已经由 tab 面板(.dsh-invest-home-panel)给过,这里只留纵向节奏。 */
  padding: 2px 0 4px;
}

.dsh-invest-home-masonry {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: 8px;
  column-gap: 12px;
  /*
   * 网格项默认 stretch 到自己的网格区域高度;那样量到的就是「已经拉伸过」的
   * 高度,跨度永远收敛到 1 行。start 让项保持内容高度,量到的才是卡片真正需要
   * 的行数。
   */
  align-items: start;
}

.dsh-invest-home-masonry-item {
  min-width: 0;
  /* 卡片之间的纵向留白算进量到的高度里,否则跨度会少一行、卡片贴在一起。 */
  padding-bottom: 12px;
  grid-column: span 1;
}

@container (min-width: 520px) {
  .dsh-invest-home-masonry {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dsh-invest-home-masonry-item[data-span='2'] {
    grid-column: span 2;
  }
}

.dsh-invest-home-card {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--home-border);
  border-radius: 10px;
  background: var(--home-card-bg);
  /* 一条内高光取代投影:十张卡不叠十层阴影,层次仍在。 */
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--home-text) 6%, transparent);
  transition: border-color 160ms ease, background-color 160ms ease;
}

.dsh-invest-home-card:focus-within {
  border-color: color-mix(in srgb, var(--home-accent) 38%, var(--home-border));
}

@media (hover: hover) {
  .dsh-invest-home-card:hover {
    border-color: color-mix(in srgb, var(--home-accent) 30%, var(--home-border));
    background: var(--home-card-bg-hover);
  }
}

.dsh-invest-home-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--home-border) 72%, transparent);
}

.dsh-invest-home-card-head-text {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  min-width: 0;
}

.dsh-invest-home-card-title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: transparent;
  color: var(--home-text);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.25;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-home-card-title[type='button'] {
  cursor: pointer;
}

.dsh-invest-home-card-title[type='button']:hover {
  color: color-mix(in srgb, var(--home-accent) 72%, var(--home-text));
}

.dsh-invest-home-card-title[type='button']:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--home-accent) 65%, transparent);
  outline-offset: 2px;
  border-radius: 4px;
}

/* 数据状态章:实时/缓存/读取中/离线;颜色只承载状态,不装饰。 */
.dsh-invest-home-card-chip {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  align-self: center;
  padding: 0 5px;
  border: 1px solid var(--home-border);
  border-radius: 999px;
  color: var(--home-muted);
  background: color-mix(in srgb, var(--home-text) 3%, transparent);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.6;
  white-space: nowrap;
}

.dsh-invest-home-card-chip-dot {
  flex: none;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

/*
 * 实时是默认态:只用一个小绿点 + 灰字,不再给一整枚彩色胶囊。缓存/离线才是
 * 异常,它们保留边框与底色 —— 一张页面上不该有十枚都在喊的胶囊。
 */
.dsh-invest-home-card-chip[data-tone='live'] {
  border-color: transparent;
  color: var(--home-muted);
  background: transparent;
}

.dsh-invest-home-card-chip[data-tone='live'] .dsh-invest-home-card-chip-dot {
  background: var(--home-down);
}

.dsh-invest-home-card-chip[data-tone='cached'] {
  border-color: color-mix(in srgb, var(--home-warn) 34%, transparent);
  color: var(--home-warn);
  background: color-mix(in srgb, var(--home-warn) 8%, transparent);
}

.dsh-invest-home-card-chip[data-tone='error'] {
  border-color: color-mix(in srgb, var(--home-up) 34%, transparent);
  color: var(--home-up);
  background: color-mix(in srgb, var(--home-up) 8%, transparent);
}

.dsh-invest-home-card-chip[data-tone='loading'] .dsh-invest-home-card-chip-dot {
  animation: dsh-invest-home-pulse 1.2s ease-in-out infinite;
}

.dsh-invest-home-card-dot {
  display: inline-block;
  flex: none;
  align-self: center;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--home-muted);
}

.dsh-invest-home-card-dot[data-status='available'] {
  background: var(--home-down);
}

/* 有状态章时不再单画一个「可用」圆点:同一件事被说两遍,右侧会挤成三个点。 */
.dsh-invest-home-card-chip + .dsh-invest-home-card-dot {
  display: none;
}

.dsh-invest-home-card-handle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  align-self: center;
  width: 22px;
  height: 22px;
  margin: 0 -4px 0 -2px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--home-muted);
  cursor: grab;
  touch-action: none;
  opacity: 0.45;
  transition: opacity 120ms ease, background-color 120ms ease;
}

.dsh-invest-home-card:hover .dsh-invest-home-card-handle,
.dsh-invest-home-card-handle:focus-visible {
  opacity: 1;
}

.dsh-invest-home-card-handle:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--home-accent) 65%, transparent);
  outline-offset: 1px;
}

@media (hover: hover) {
  .dsh-invest-home-card-handle:hover {
    background: var(--home-hover);
    color: var(--home-text-soft);
  }
}

.dsh-invest-home-card-body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 8px 10px 10px;
}

/* 头部的读取中圆点与(可选)body 的加载态共用这一个脉冲。 */
@keyframes dsh-invest-home-pulse { from { opacity: 1 } 50% { opacity: 0.45 } to { opacity: 1 } }

.dsh-invest-home-card-placeholder,
.dsh-invest-home-card-missing {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 4px 2px 6px;
}

.dsh-invest-home-card-placeholder-title,
.dsh-invest-home-card-missing-title {
  color: var(--home-text);
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-home-card-placeholder-hint,
.dsh-invest-home-card-missing-hint {
  color: var(--home-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

/*
 * 布局控制面还没到时的状态条:卡片仍然按 seed 默认布局画出来(fail open),
 * 这一行只负责说明「这是默认布局」。
 */

/* 卡片末尾的 7×24 信息流:时间在左,标题与摘要按阅读顺序排。 */
.dsh-invest-home-feed {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--home-border);
}

.dsh-invest-home-feed-head {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-bottom: 2px;
}

.dsh-invest-home-feed-title {
  color: var(--home-text);
  font-size: 12px;
  font-weight: 500;
}

.dsh-invest-home-feed-subtitle {
  color: var(--home-muted);
  font-size: 10px;
}

.dsh-invest-home-feed-list {
  display: flex;
  flex-direction: column;
}

.dsh-invest-home-feed-item {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr);
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--home-border) 55%, transparent);
}

.dsh-invest-home-feed-time {
  padding-top: 1px;
  color: var(--home-muted);
  font-family: var(--home-mono);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-home-feed-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dsh-invest-home-feed-item-title {
  margin: 0;
  color: var(--home-text);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.dsh-invest-home-feed-summary {
  margin: 0;
  color: var(--home-text-soft);
  font-size: 11px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.dsh-invest-home-feed-link {
  align-self: flex-start;
  color: var(--home-accent);
  font-size: 10.5px;
  text-decoration: none;
}

.dsh-invest-home-feed-link:hover { text-decoration: underline; }

.dsh-invest-home-feed-state {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 2px;
  color: var(--home-muted);
  font-size: 11px;
}

.dsh-invest-home-feed-retry {
  padding: 2px 8px;
  border: 1px solid var(--home-border);
  border-radius: 6px;
  background: transparent;
  color: var(--home-text);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-home-feed-end {
  padding: 10px 2px 2px;
  color: var(--home-muted);
  font-size: 10px;
  text-align: center;
}

.dsh-invest-home-feed-sentinel {
  height: 1px;
}

@container (max-width: 360px) {
  .dsh-invest-home-feed-item {
    grid-template-columns: 36px minmax(0, 1fr);
    gap: 6px;
  }
}

.dsh-invest-home-discover-notice {
  margin: 2px 0 10px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--home-hover);
  color: var(--home-text-soft);
  font-size: 12px;
}

.dsh-invest-home-discover-empty {
  margin: 4px 0 12px;
  padding: 22px 16px;
  border: 1px dashed var(--home-border-strong);
  border-radius: 10px;
  text-align: center;
}

.dsh-invest-home-discover-empty-title {
  color: var(--home-text);
  font-size: 14px;
  font-weight: 500;
}

.dsh-invest-home-discover-empty-hint {
  margin-top: 5px;
  color: var(--home-text-soft);
  font-size: 12px;
}

.dsh-invest-home-discover-customize {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px dashed var(--home-border-strong);
  border-radius: 10px;
  background: transparent;
  color: var(--home-text-soft);
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-home-discover-customize:hover {
  color: var(--home-text);
  background: var(--home-hover);
}

/*
 * 自定义首页弹窗:行是「标题 + 开关 + 上/下 + 跨度」。弹窗 portal 到 body,
 * 所以令牌也定义在 .dsh-invest-home-customize-dialog 上(见文件头)。
 */
.dsh-invest-home-customize {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.dsh-invest-home-customize-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: min(52vh, 420px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.dsh-invest-home-customize-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto auto;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--home-border);
  border-radius: 8px;
  background: var(--home-layer);
}

.dsh-invest-home-customize-row-title {
  min-width: 0;
  overflow: hidden;
  color: var(--home-text);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-home-customize-row-action,
.dsh-invest-home-customize-row-span {
  box-sizing: border-box;
  min-height: 26px;
  padding: 2px 8px;
  border: 1px solid var(--home-border);
  border-radius: 6px;
  color: var(--home-text-soft);
  background: transparent;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}

.dsh-invest-home-customize-row-action {
  min-width: 26px;
  padding-inline: 0;
}

.dsh-invest-home-customize-row-action:disabled,
.dsh-invest-home-customize-row-span:disabled {
  cursor: default;
  opacity: 0.45;
}

.dsh-invest-home-customize-row-action:hover:not(:disabled),
.dsh-invest-home-customize-row-span:hover:not(:disabled) {
  color: var(--home-text);
  background: var(--home-hover);
}

.dsh-invest-home-customize-row-action:focus-visible,
.dsh-invest-home-customize-row-span:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--home-accent) 65%, transparent);
  outline-offset: 1px;
}

.dsh-invest-home-customize-status {
  margin: 0;
  color: var(--home-text-soft);
  font-size: 13px;
}

.dsh-invest-home-customize-error {
  margin: 0;
  color: var(--home-up);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.dsh-invest-home-customize-hint {
  margin: 0;
  color: var(--home-muted);
  font-size: 12px;
}

.dsh-invest-home-customize-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* 拖拽:插入位置线占满一行;被拖的卡半透明,提示它正被移动。 */
.dsh-invest-home-drag-line {
  grid-column: 1 / -1;
  height: 2px;
  margin: 2px 0 6px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--home-accent) 70%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--home-accent) 35%, transparent);
}

.dsh-invest-home-masonry-item[data-dragging='true'] {
  opacity: 0.55;
}

.dsh-invest-home-discover-reorder-error {
  margin: 6px 0 10px;
  color: var(--home-up);
  font-size: 12px;
}

/*
 * 详情栈:同一内容区换成详情。发现面留在 DOM 里(它的状态与焦点目标都要留着),
 * 用 hidden 隐藏;类规则不能盖过 UA 的 [hidden] 显示,所以把 display 说清楚。
 */
.dsh-invest-home-discover-main[hidden] {
  display: none;
}

.dsh-invest-home-detail {
  box-sizing: border-box;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

/*
 * 核心页面栈用 dsh-color-bg-elevated 画底,但这版宿主没有声明 dsh-color-* 系列 ——
 * 深色主题下页面栈仍是白底,而文字令牌已经翻成浅色,详情页就变成白底浅字。
 * 详情包装层用宿主确实声明过的 dsw-alias 令牌兜住,页面 header 也一起换底。
 */
.dsh-invest-home-detail {
  background: var(--dsw-alias-bg-base, #fff);
}

.dsh-invest-home-detail .dsh-invest-page-header {
  background: var(--dsw-alias-bg-base, #fff);
  border-bottom-color: var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.2));
}

.dsh-invest-home-detail-body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  padding: 12px;
}

.dsh-invest-home-page-empty {
  margin: 0;
  padding: 24px 12px;
  color: var(--home-muted);
  font-size: 13px;
}

.dsh-invest-home-account-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  /* 老内核不认 dvh 时退回 vh;两条都可读,后者覆盖前者。 */
  max-height: calc(100vh - 180px);
  max-height: min(560px, calc(100dvh - 180px));
  overflow-y: auto;
  overscroll-behavior: contain;
}

.dsh-invest-home-account-text {
  color: var(--home-text-soft);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.dsh-invest-home-account-hint {
  margin-top: 4px;
  color: var(--home-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.dsh-invest-home-account-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.dsh-invest-home-account-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 40px;
  height: 40px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--home-hover);
  color: var(--home-text);
  font-size: 15px;
  font-weight: 500;
  text-transform: uppercase;
}

.dsh-invest-home-account-avatar img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.dsh-invest-home-account-action {
  align-self: flex-start;
  margin-top: 8px;
}

.dsh-invest-home-account-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 500;
}

.dsh-invest-home-account-handle {
  color: var(--home-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.dsh-invest-home-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  padding: 5px 12px;
  border: 1px solid var(--home-border);
  border-radius: 8px;
  color: var(--home-text);
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-invest-home-button:hover:not(:disabled) {
    background: var(--home-hover);
  }
}

.dsh-invest-home-button.is-primary {
  border-color: color-mix(in srgb, var(--home-accent) 60%, var(--home-border));
  background: color-mix(in srgb, var(--home-accent) 16%, transparent);
}

.dsh-invest-home-button:disabled {
  cursor: default;
  opacity: 0.55;
}

/*
 * 搜索浮层:portal 到 body,所以只靠 .dsh-invest-home-search-overlay 上的令牌
 * (见文件头)。输入框不用 type=search —— Chrome 会再画一个原生清除键,和我们
 * 自己的那个并排变成两个叉。
 */
.dsh-invest-home-search {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.dsh-invest-home-search-field {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  padding: 0 10px;
  border: 1px solid var(--home-border-strong);
  border-radius: 8px;
  background: color-mix(in srgb, var(--home-text) 5%, transparent);
}

.dsh-invest-home-search-field:focus-within {
  border-color: color-mix(in srgb, var(--home-accent) 60%, var(--home-border-strong));
}

.dsh-invest-home-search-glyph {
  flex: none;
  color: var(--home-muted);
}

.dsh-invest-home-search-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 34px;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--home-text);
  font-size: 13px;
}

.dsh-invest-home-search-input::placeholder {
  color: var(--home-muted);
}

.dsh-invest-home-search-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--home-muted);
  cursor: pointer;
}

.dsh-invest-home-search-clear:hover {
  color: var(--home-text);
  background: var(--home-hover);
}

.dsh-invest-home-search-results {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  max-height: min(48vh, 380px);
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
}

.dsh-invest-home-search-option {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 10px;
  border-radius: 8px;
  cursor: pointer;
}

.dsh-invest-home-search-option[data-active='true'] {
  background: var(--home-hover);
}

.dsh-invest-home-search-option[aria-disabled='true'] {
  cursor: default;
  opacity: 0.5;
}

.dsh-invest-home-search-option-icon {
  display: inline-flex;
  flex: none;
}

.dsh-invest-home-search-option-title {
  overflow: hidden;
  color: var(--home-text);
  font-size: 13px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-home-search-option-subtitle {
  overflow: hidden;
  color: var(--home-muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-home-search-state {
  padding: 8px 2px;
  color: var(--home-text-soft);
  font-size: 13px;
}

.dsh-invest-home-search-state-hint {
  margin-top: 4px;
  color: var(--home-muted);
  font-size: 12px;
}

.dsh-invest-home-search-error {
  color: var(--home-up);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.dsh-invest-home-search-retry {
  align-self: flex-start;
  margin-top: 8px;
}

.dsh-invest-home-messages-empty {
  padding: 6px 0 12px;
  color: var(--home-text-soft);
  font-size: 13px;
}

.dsh-invest-home-empty {
  margin: 18px 14px;
  padding: 24px 16px;
  border: 1px dashed var(--home-border-strong);
  border-radius: 10px;
  text-align: center;
}

.dsh-invest-home-empty-title {
  color: var(--home-text);
  font-size: 14px;
  font-weight: 500;
}

.dsh-invest-home-empty-hint {
  margin-top: 5px;
  color: var(--home-text-soft);
  font-size: 12px;
}

.dsh-invest-home-empty-action {
  margin-top: 12px;
  padding: 6px 12px;
  border: 1px solid var(--home-border-strong);
  border-radius: 8px;
  background: transparent;
  color: var(--home-text);
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-home-empty-action:hover {
  background: var(--home-hover);
}

.dsh-invest-home-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid var(--home-border);
  border-top-color: var(--home-accent);
  border-radius: 50%;
  animation: dsh-invest-home-spin 900ms linear infinite;
}

@keyframes dsh-invest-home-spin {
  to {
    transform: rotate(360deg);
  }
}

/*
 * 触屏:输入框提到 16px,否则 iOS Safari 聚焦时会把整页放大且无法还原;
 * 触控目标至少 40px。能力查询不是宽度查询,所以放在容器查询之前。
 */
@media (pointer: coarse) {
  .dsh-invest-home-icon {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-home-avatar {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-home-tab {
    min-height: 44px;
    padding: 0 14px;
  }

  .dsh-invest-home-search-input {
    height: 40px;
    font-size: 16px;
  }

  .dsh-invest-home-search-option {
    min-height: 40px;
    padding-block: 9px;
  }

  .dsh-invest-home-search-clear,
  .dsh-invest-home-account-action {
    min-height: 40px;
  }

  .dsh-invest-home-detail-back {
    min-height: 40px;
    padding-inline: 12px;
  }

  .dsh-invest-home-search-clear {
    width: 40px;
  }

  .dsh-invest-home-button {
    min-height: 40px;
    padding: 8px 14px;
    font-size: 13px;
  }

  .dsh-invest-home-customize-row {
    gap: 4px;
  }

  .dsh-invest-home-customize-row-action,
  .dsh-invest-home-customize-row-span {
    min-height: 40px;
  }

  .dsh-invest-home-customize-row-action {
    min-width: 40px;
  }
}

@container (max-width: 360px) {
  .dsh-invest-home-hero {
    padding-inline: 10px;
  }

  .dsh-invest-home-card-body {
    padding: 9px 10px 10px;
  }

  .dsh-invest-home-panel {
    padding-inline: 10px;
  }

  .dsh-invest-home-empty {
    margin-inline: 10px;
  }

  .dsh-invest-home-tab {
    padding-inline: 10px;
  }
}

@container (max-width: 280px) {
  .dsh-invest-home-hero-inner {
    gap: 4px;
  }
}
/* 用户关了动效就不位移:翻页仍发生,只是没有 220ms 的过程。 */
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-home-pager,
  .dsh-invest-home-pager-viewport {
    transition: none;
  }
}

`;
var STYLE_ID = "dsh-invest-home-styles";
function ensureStyles() {
  if (typeof document === "undefined") return false;
  if (document.getElementById(STYLE_ID) !== null) return false;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = HOME_CSS;
  document.head.appendChild(style);
  return true;
}

// src/client/index.tsx
var name = "dsh-invest-home";
var inject = ["slots"];
var DISCOVER_TAB_ID = "discover";
var INVEST_HOME_FEATURES = Object.freeze([
  "cards",
  "cardDetails",
  "surfaces",
  "search",
  "layout"
]);
var mountedHosts = /* @__PURE__ */ new WeakSet();
function homeIcon(size, selected) {
  if (selected) {
    return (0, import_react20.createElement)("svg", {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "currentColor",
      "aria-hidden": "true",
      focusable: "false",
      style: { flex: "none" }
    }, (0, import_react20.createElement)("path", {
      fillRule: "evenodd",
      d: "M11.3 1.8a1 1 0 0 1 1.4 0l9 8.1a1 1 0 0 1-1.4 1.5L19 10.3V20a2 2 0 0 1-2 2h-3.5v-5.5a1.5 1.5 0 0 0-3 0V22H7a2 2 0 0 1-2-2v-9.7l-1.3 1.1a1 1 0 1 1-1.4-1.5l9-8.1Z"
    }));
  }
  return (0, import_react20.createElement)(House, {
    size,
    strokeWidth: 1.75,
    "aria-hidden": "true",
    style: { flex: "none" }
  });
}
function makeHomeNavPage(deps) {
  return function HomeNavPage(props) {
    return (0, import_react20.createElement)(HomePage, {
      slots: deps.slots,
      registry: deps.registry,
      localeSource: deps.localeSource,
      searchHub: deps.searchHub,
      ...props.locale === void 0 ? {} : { locale: props.locale },
      ...props.sessionId === void 0 ? {} : { sessionId: props.sessionId },
      ...props.workspace === void 0 ? {} : { workspace: props.workspace },
      ...deps.onRestartGuide === void 0 ? {} : { onRestartGuide: deps.onRestartGuide },
      ...deps.report === void 0 ? {} : { report: deps.report }
    });
  };
}
function messageOf3(error) {
  return error instanceof Error ? error.message : String(error);
}
function discoverTabLabel(localeSource) {
  return () => translateWith(localeSource, "tab.discover");
}
function instrumentDetailOf(invest) {
  const detail = asRecord5(asRecord5(invest)?.["instrumentDetail"]);
  if (detail === null || typeof detail["open"] !== "function") return void 0;
  return detail;
}
function makeDiscoverOpeners(invest) {
  const detail = instrumentDetailOf(invest);
  const coreOpen = asRecord5(invest)?.["openInstrument"];
  const nav = navFaceOf(invest)?.nav;
  return {
    openInstrument(instrumentId, template) {
      if (typeof instrumentId !== "string" || instrumentId === "") return false;
      if (typeof coreOpen === "function") {
        try {
          return coreOpen(instrumentId, template) === true;
        } catch {
          return false;
        }
      }
      if (detail === void 0) return false;
      try {
        void Promise.resolve(detail.open({
          instrumentId,
          ...template === void 0 ? {} : { template }
        })).catch(() => void 0);
        return true;
      } catch {
        return false;
      }
    },
    openPage(pageId) {
      if (nav === void 0 || typeof pageId !== "string" || pageId === "") return false;
      try {
        return nav.show(pageId) === true;
      } catch {
        return false;
      }
    }
  };
}
function makeDiscoverTabPage(deps) {
  return function DiscoverTab(props) {
    return (0, import_react20.createElement)(DiscoverShell, {
      active: props.active,
      slots: deps.slots,
      ...props.locale === void 0 ? {} : { locale: props.locale },
      ...props.sessionId === void 0 ? {} : { sessionId: props.sessionId },
      ...props.workspace === void 0 ? {} : { workspace: props.workspace },
      data: deps.data,
      openInstrument: deps.openers.openInstrument,
      openPage: deps.openers.openPage,
      ...deps.pages === void 0 ? {} : { pages: deps.pages }
    });
  };
}
function UnavailableDiscoverTab() {
  return (0, import_react20.createElement)("div", { className: "dsh-invest-home-discover-unavailable" }, "数据面不可用");
}
function declareHomeSlots(ctx, slots, warn) {
  try {
    ctx.effect(() => slots.inject(OVERLAY_SLOT, () => {
      if (entrySeated(slots, OVERLAY_SLOT, HOME_SLOT_OWNER_ID)) return void 0;
      try {
        return slots.register({
          name: OVERLAY_SLOT,
          id: HOME_SLOT_OWNER_ID,
          children: {
            [HOME_TABS_SLOT]: { kind: "list", scope: "root" },
            [HOME_DISCOVER_SLOT]: { kind: "single", scope: "root" },
            [HOME_CARDS_SLOT]: { kind: "list", scope: "root" },
            [HOME_CARD_DETAILS_SLOT]: { kind: "list", scope: "root" }
          }
        }, () => null);
      } catch (error) {
        warn(`首页席位声明被拒(下游注入不可用):${messageOf3(error)}`);
        return void 0;
      }
    }), "dsh-invest-home: home slots");
  } catch (error) {
    warn(`首页席位注入失败(下游注入不可用):${messageOf3(error)}`);
  }
}
function registerDefaultDiscoverSurface(ctx, slots, warn) {
  try {
    ctx.effect(() => slots.inject(HOME_DISCOVER_SLOT, () => {
      try {
        return slots.register({
          name: HOME_DISCOVER_SLOT,
          priority: DEFAULT_DISCOVER_SURFACE_PRIORITY
        }, DiscoverContainer);
      } catch (error) {
        warn(`默认发现面注册被拒(发现 tab 只剩占位):${messageOf3(error)}`);
        return void 0;
      }
    }), "dsh-invest-home: default discover surface");
  } catch (error) {
    warn(`默认发现面注入失败(发现 tab 只剩占位):${messageOf3(error)}`);
  }
}
function registerDiscoverTab(ctx, registry, slots, component, label, warn) {
  try {
    return slots.inject(HOME_TABS_SLOT, () => {
      let disposeTab;
      let disposeDefault;
      try {
        disposeTab = slots.register({
          name: HOME_TABS_SLOT,
          id: DISCOVER_TAB_ID,
          order: 20,
          priority: -1,
          label
        }, component);
        disposeDefault = registry.setDefaultTab(DISCOVER_TAB_ID);
      } catch (error) {
        warn(`内建发现 tab 注册被拒:${messageOf3(error)}`);
      }
      return () => {
        if (typeof disposeDefault === "function") disposeDefault();
        if (typeof disposeTab === "function") disposeTab();
      };
    });
  } catch (error) {
    warn(`内建发现 tab 席位注入失败:${messageOf3(error)}`);
    return () => void 0;
  }
}
function apply(ctx) {
  ensureStyles();
  const slots = slotsOf(ctx);
  if (slots === void 0) {
    console.warn("[dsh-invest-home] slots 形状不符,首页未注册。");
    return;
  }
  if (mountedHosts.has(slots)) {
    console.info("[dsh-invest-home] 本页已挂载过本插件,跳过重复注册。");
    return;
  }
  if (typeof ctx.inject !== "function") {
    console.warn("[dsh-invest-home] ctx.inject 不可用,首页未注册。");
    return;
  }
  mountedHosts.add(slots);
  ctx.effect(() => () => {
    mountedHosts.delete(slots);
  }, "dsh-invest-home: mount guard");
  const localeSource = createLocaleSource();
  const t = (key, params) => translateWith(localeSource, key, params);
  const warn = (message) => {
    console.warn(`[dsh-invest-home] ${message}`);
  };
  const registry = createInvestHomeRegistry(warn);
  const layoutHub = createLayoutHub();
  const searchHub = createSearchHub();
  const investHome = {
    ...registry,
    features: INVEST_HOME_FEATURES,
    subscribeLayout: (listener) => layoutHub.subscribe(listener),
    saveLayout: (patch) => layoutHub.save(patch),
    registerSearch: (provider) => searchHub.register(provider)
  };
  if (typeof ctx.provide !== "function") {
    console.warn("[dsh-invest-home] ctx.provide 不可用,下游插件拿不到 ctx.investHome(首页不受影响)。");
  } else {
    try {
      ctx.provide("investHome", investHome);
    } catch (error) {
      console.warn(`[dsh-invest-home] ctx.investHome 注册被拒(下游插件挂不上来):${String(error)}`);
    }
  }
  declareHomeSlots(ctx, slots, warn);
  registerDefaultDiscoverSurface(ctx, slots, warn);
  ctx.inject(["locale"], (injected) => {
    const face = localeFaceOf(injected.get("locale"));
    if (face === void 0) {
      console.warn("[dsh-invest-home] locale 形状不符,界面回退默认语言。");
      return;
    }
    localeSource.set(face);
    let disposeDictionaries = () => {
    };
    try {
      disposeDictionaries = face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
    } catch (error) {
      console.warn(`[dsh-invest-home] 字典注册被拒(界面回退默认语言):${String(error)}`);
    }
    return () => {
      localeSource.set(void 0);
      disposeDictionaries();
    };
  });
  ctx.inject(["invest"], (injected) => {
    const invest = injected.get("invest");
    const data = dataFaceOf(asRecord5(invest)?.["data"]);
    layoutHub.attach(data);
    const nav = navFaceOf(invest);
    if (nav === void 0) {
      console.warn("[dsh-invest-home] invest 形状不符,首页挂不进导航组。");
      return;
    }
    if (!nav.features.includes("nav")) {
      console.warn("[dsh-invest-home] 核心没有 nav 能力面:首页挂不进导航组。");
      return;
    }
    let disposeNav;
    try {
      disposeNav = nav.nav.register({
        id: HOME_NAV_ID,
        order: 0,
        title: () => t("nav.title"),
        description: () => t("nav.description"),
        icon: (size, selected) => homeIcon(size, selected),
        component: makeHomeNavPage({
          slots,
          registry,
          localeSource,
          searchHub,
          report: reportFaceOf(invest),
          onRestartGuide: () => {
            const raw = invest;
            raw?.onboarding?.request?.();
          }
        })
      });
      console.info(`[dsh-invest-home] 首页已注册到导航组(${HOME_NAV_ID})。`);
    } catch (error) {
      console.warn(`[dsh-invest-home] 首页注册被拒:${String(error)}`);
    }
    const openers = makeDiscoverOpeners(invest);
    const pages = asRecord5(asRecord5(invest)?.["pages"]) !== null ? asRecord5(invest)?.["pages"] : void 0;
    const component = data === void 0 ? UnavailableDiscoverTab : makeDiscoverTabPage({ slots, data, openers, ...pages === void 0 ? {} : { pages } });
    let disposeHomeCardPage = () => {
    };
    if (data !== void 0 && pages !== void 0) {
      try {
        disposeHomeCardPage = pages.register({
          kind: "home-card",
          sharedId: (params) => `card-${params.cardId}-title`,
          component: createHomeCardPage({ slots, data, openInstrument: openers.openInstrument, openPage: openers.openPage })
        });
      } catch (error) {
        warn(`home-card 页面注册被拒(详情退回 target 回退):${messageOf3(error)}`);
      }
    }
    const disposeDiscoverTab = registerDiscoverTab(
      ctx,
      registry,
      slots,
      component,
      discoverTabLabel(localeSource),
      warn
    );
    const hasInstrumentDetail = instrumentDetailOf(invest) !== void 0;
    let disposeSearch = () => {
    };
    try {
      disposeSearch = registerCatalogSearch(searchHub, hasInstrumentDetail ? { openInstrument: openers.openInstrument } : {});
    } catch (error) {
      warn(`内置搜索来源注册被拒(搜索浮层只剩说明):${messageOf3(error)}`);
    }
    return () => {
      disposeSearch();
      disposeHomeCardPage();
      disposeDiscoverTab();
      if (typeof disposeNav === "function") disposeNav();
    };
  });
}
/*! Bundled license information:

lucide-react/dist/esm/shared/src/utils.js:
lucide-react/dist/esm/defaultAttributes.js:
lucide-react/dist/esm/Icon.js:
lucide-react/dist/esm/createLucideIcon.js:
lucide-react/dist/esm/icons/bell.js:
lucide-react/dist/esm/icons/grip-vertical.js:
lucide-react/dist/esm/icons/house.js:
lucide-react/dist/esm/icons/log-out.js:
lucide-react/dist/esm/icons/refresh-cw.js:
lucide-react/dist/esm/icons/search.js:
lucide-react/dist/esm/icons/user-round.js:
lucide-react/dist/esm/icons/x.js:
lucide-react/dist/esm/lucide-react.js:
  (**
   * @license lucide-react v0.468.0 - ISC
   *
   * This source code is licensed under the ISC license.
   * See the LICENSE file in the root directory of this source tree.
   *)
*/

return module.exports;
}});
//# sourceMappingURL=client.js.map
