window.__ModuleLoader__.load({ id: "dsh-invest-market", factory: (require) => {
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
  MARKET_NAV_ID: () => MARKET_NAV_ID,
  MARKET_NAV_ORDER: () => MARKET_NAV_ORDER,
  apply: () => apply,
  name: () => name,
  navTitleForTest: () => navTitleForTest
});
module.exports = __toCommonJS(index_exports);
var import_react22 = require("react");

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/createLucideIcon.js
var import_react2 = require("react");

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/shared/src/utils.js
var toKebabCase = (string) => string.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
var mergeClasses = (...classes) => classes.filter((className, index, array) => {
  return Boolean(className) && className.trim() !== "" && array.indexOf(className) === index;
}).join(" ").trim();

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/Icon.js
var import_react = require("react");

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
var Icon = (0, import_react.forwardRef)(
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
    return (0, import_react.createElement)(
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
        ...iconNode.map(([tag, attrs]) => (0, import_react.createElement)(tag, attrs)),
        ...Array.isArray(children) ? children : [children]
      ]
    );
  }
);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/createLucideIcon.js
var createLucideIcon = (iconName, iconNode) => {
  const Component = (0, import_react2.forwardRef)(
    ({ className, ...props }, ref) => (0, import_react2.createElement)(Icon, {
      ref,
      iconNode,
      className: mergeClasses(`lucide-${toKebabCase(iconName)}`, className),
      ...props
    })
  );
  Component.displayName = `${iconName}`;
  return Component;
};

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/activity.js
var Activity = createLucideIcon("Activity", [
  [
    "path",
    {
      d: "M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2",
      key: "169zse"
    }
  ]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/bitcoin.js
var Bitcoin = createLucideIcon("Bitcoin", [
  [
    "path",
    {
      d: "M11.767 19.089c4.924.868 6.14-6.025 1.216-6.894m-1.216 6.894L5.86 18.047m5.908 1.042-.347 1.97m1.563-8.864c4.924.869 6.14-6.025 1.215-6.893m-1.215 6.893-3.94-.694m5.155-6.2L8.29 4.26m5.908 1.042.348-1.97M7.48 20.364l3.126-17.727",
      key: "yr8idg"
    }
  ]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/building-2.js
var Building2 = createLucideIcon("Building2", [
  ["path", { d: "M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z", key: "1b4qmf" }],
  ["path", { d: "M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2", key: "i71pzd" }],
  ["path", { d: "M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2", key: "10jefs" }],
  ["path", { d: "M10 6h4", key: "1itunk" }],
  ["path", { d: "M10 10h4", key: "tcdvrf" }],
  ["path", { d: "M10 14h4", key: "kelpxr" }],
  ["path", { d: "M10 18h4", key: "1ulq68" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/chart-candlestick.js
var ChartCandlestick = createLucideIcon("ChartCandlestick", [
  ["path", { d: "M9 5v4", key: "14uxtq" }],
  ["rect", { width: "4", height: "6", x: "7", y: "9", rx: "1", key: "f4fvz0" }],
  ["path", { d: "M9 15v2", key: "r5rk32" }],
  ["path", { d: "M17 3v2", key: "1l2re6" }],
  ["rect", { width: "4", height: "8", x: "15", y: "5", rx: "1", key: "z38je5" }],
  ["path", { d: "M17 13v3", key: "5l0wba" }],
  ["path", { d: "M3 3v16a2 2 0 0 0 2 2h16", key: "c24i48" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/chevron-down.js
var ChevronDown = createLucideIcon("ChevronDown", [
  ["path", { d: "m6 9 6 6 6-6", key: "qrunsl" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/chevron-right.js
var ChevronRight = createLucideIcon("ChevronRight", [
  ["path", { d: "m9 18 6-6-6-6", key: "mthhwq" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/chevron-up.js
var ChevronUp = createLucideIcon("ChevronUp", [["path", { d: "m18 15-6-6-6 6", key: "153udz" }]]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/coins.js
var Coins = createLucideIcon("Coins", [
  ["circle", { cx: "8", cy: "8", r: "6", key: "3yglwk" }],
  ["path", { d: "M18.09 10.37A6 6 0 1 1 10.34 18", key: "t5s6rm" }],
  ["path", { d: "M7 6h1v4", key: "1obek4" }],
  ["path", { d: "m16.71 13.88.7.71-2.82 2.82", key: "1rbuyh" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/flag.js
var Flag = createLucideIcon("Flag", [
  ["path", { d: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", key: "i9b6wo" }],
  ["line", { x1: "4", x2: "4", y1: "22", y2: "15", key: "1cm3nv" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/globe.js
var Globe = createLucideIcon("Globe", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
  ["path", { d: "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20", key: "13o1zl" }],
  ["path", { d: "M2 12h20", key: "9i4pu4" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/layers.js
var Layers = createLucideIcon("Layers", [
  [
    "path",
    {
      d: "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",
      key: "zw3jo"
    }
  ],
  [
    "path",
    {
      d: "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12",
      key: "1wduqc"
    }
  ],
  [
    "path",
    {
      d: "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17",
      key: "kqbvx6"
    }
  ]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/layout-grid.js
var LayoutGrid = createLucideIcon("LayoutGrid", [
  ["rect", { width: "7", height: "7", x: "3", y: "3", rx: "1", key: "1g98yp" }],
  ["rect", { width: "7", height: "7", x: "14", y: "3", rx: "1", key: "6d4xhi" }],
  ["rect", { width: "7", height: "7", x: "14", y: "14", rx: "1", key: "nxv5o0" }],
  ["rect", { width: "7", height: "7", x: "3", y: "14", rx: "1", key: "1bb6yr" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/refresh-cw.js
var RefreshCw = createLucideIcon("RefreshCw", [
  ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
  ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
  ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
  ["path", { d: "M8 16H3v5", key: "1cv678" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/scroll-text.js
var ScrollText = createLucideIcon("ScrollText", [
  ["path", { d: "M15 12h-5", key: "r7krc0" }],
  ["path", { d: "M15 8h-5", key: "1khuty" }],
  ["path", { d: "M19 17V5a2 2 0 0 0-2-2H4", key: "zz82l3" }],
  [
    "path",
    {
      d: "M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3",
      key: "1ph1d7"
    }
  ]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/search.js
var Search = createLucideIcon("Search", [
  ["circle", { cx: "11", cy: "11", r: "8", key: "4ej97u" }],
  ["path", { d: "m21 21-4.3-4.3", key: "1qie3q" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/settings.js
var Settings = createLucideIcon("Settings", [
  [
    "path",
    {
      d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z",
      key: "1qme2f"
    }
  ],
  ["circle", { cx: "12", cy: "12", r: "3", key: "1v7zrd" }]
]);

// ../../node_modules/.pnpm/lucide-react@0.468.0_react@18.3.1/node_modules/lucide-react/dist/esm/icons/x.js
var X = createLucideIcon("X", [
  ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
  ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
]);

// src/client/components/market-surface.tsx
var import_react12 = require("react");

// src/client/categories.tsx
var import_react8 = require("react");

// src/client/category-meta.ts
var DEFAULT_CATEGORY_ID = "global";
var CATEGORY_META = [
  {
    id: "global",
    titleKey: "category.global",
    summaryKey: "category.global.summary",
    coverage: "full",
    datasets: ["sina:world-indices", "sina:futures", "eastmoney:headlines", "eastmoney:flash"]
  },
  {
    id: "a-share",
    titleKey: "category.a-share",
    summaryKey: "category.a-share.summary",
    coverage: "full",
    datasets: [
      "tencent:index-quotes",
      "eastmoney:trends",
      "eastmoney:breadth",
      "tencent:turnover",
      "eastmoney:capital-flow",
      "eastmoney:limit-up",
      "eastmoney:movers",
      "eastmoney:hotspots",
      "eastmoney:hot-sectors"
    ]
  },
  {
    id: "hk",
    titleKey: "category.hk",
    summaryKey: "category.hk.summary",
    providerKey: "category.hk.provider",
    coverage: "partial",
    datasets: ["sina:hk"]
  },
  {
    id: "us",
    titleKey: "category.us",
    summaryKey: "category.us.summary",
    providerKey: "category.us.provider",
    coverage: "partial",
    datasets: ["sina:us"]
  },
  {
    id: "crypto",
    titleKey: "category.crypto",
    summaryKey: "category.crypto.summary",
    providerKey: "category.crypto.provider",
    coverage: "full",
    datasets: ["coingecko:top-coins"]
  },
  {
    id: "etf",
    titleKey: "category.etf",
    summaryKey: "category.etf.summary",
    providerKey: "category.etf.provider",
    coverage: "partial",
    datasets: ["eastmoney:etf-quotes"]
  },
  {
    id: "futures",
    titleKey: "category.futures",
    summaryKey: "category.futures.summary",
    providerKey: "category.futures.provider",
    coverage: "partial",
    datasets: ["sina:futures"]
  },
  {
    id: "gold",
    titleKey: "category.gold",
    summaryKey: "category.gold.summary",
    providerKey: "category.gold.provider",
    coverage: "full",
    datasets: ["sina:metals"]
  },
  {
    id: "convertible",
    titleKey: "category.convertible",
    summaryKey: "category.convertible.summary",
    providerKey: "category.convertible.provider",
    coverage: "partial",
    datasets: ["sina:convertibles"]
  },
  {
    id: "all",
    titleKey: "category.all",
    summaryKey: "category.all.summary",
    coverage: "full",
    datasets: []
  }
];

// src/client/tabs/a-share-tab.tsx
var import_react6 = require("react");

// src/client/dataset-params.ts
var TURNOVER_PARAMS = Object.freeze({ limit: 5 });
var MOVERS_PARAMS = Object.freeze({ limit: 5 });
var HOTSPOTS_PARAMS = Object.freeze({ limit: 5 });
var HK_MOVERS_PARAMS = Object.freeze({ limit: 10 });
var US_MOVERS_PARAMS = Object.freeze({ limit: 10 });
var ETF_AMOUNT_PARAMS = Object.freeze({ limit: 10, sort: "amount" });
var ETF_GAINERS_PARAMS = Object.freeze({ limit: 10, sort: "gainers" });
var ETF_LOSERS_PARAMS = Object.freeze({ limit: 10, sort: "losers" });
var CONVERTIBLE_AMOUNT_PARAMS = Object.freeze({ limit: 10, sort: "amount" });
var CONVERTIBLE_GAINERS_PARAMS = Object.freeze({ limit: 10, sort: "gainers" });
var CONVERTIBLE_LOSERS_PARAMS = Object.freeze({ limit: 10, sort: "losers" });
var COIN_MARKET_CAP_PARAMS = Object.freeze({ limit: 10, sort: "market_cap" });
var COIN_VOLUME_PARAMS = Object.freeze({ limit: 10, sort: "volume" });
var COIN_GAINERS_PARAMS = Object.freeze({ limit: 10, sort: "gainers" });
var COIN_LOSERS_PARAMS = Object.freeze({ limit: 10, sort: "losers" });
var HOT_SECTORS_PARAMS = Object.freeze({ limit: 10 });
var CAPITAL_FLOW_PARAMS = Object.freeze({ limit: 10 });
var LIMIT_UP_PARAMS = Object.freeze({ limit: 12 });
var HEADLINES_PARAMS = Object.freeze({ limit: 10 });
var FLASH_PARAMS = Object.freeze({ limit: 10 });

// src/client/use-dataset.ts
var import_react3 = require("react");

// src/shared/dataset-cache.ts
var MARKET_CACHE_VERSION = 1;
var MARKET_CACHE_MAX_ENTRY_BYTES = 256 * 1024;
var MARKET_CACHE_MAX_ENTRIES = 32;
var MARKET_CACHE_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
var MARKET_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1e3;
var MARKET_CACHE_WRITE_LIMIT = 8;
var MARKET_CACHE_STORAGE_KEY = "dsh-invest-market:datasets:v1";
var MARKET_CACHE_MARKER_KEY = "__dsh_invest_market_state";
function emptyCacheMarker() {
  return { [MARKET_CACHE_MARKER_KEY]: "empty" };
}
function errorCacheMarker(code, message) {
  return { [MARKET_CACHE_MARKER_KEY]: "error", code, message };
}
function isCacheMarker(value3) {
  if (typeof value3 !== "object" || value3 === null || Array.isArray(value3)) return false;
  const kind = value3[MARKET_CACHE_MARKER_KEY];
  return kind === "empty" || kind === "error";
}
function canonicalValue(value3) {
  if (value3 === null || value3 === void 0) return "null";
  if (typeof value3 === "number") return Number.isFinite(value3) ? String(value3) : "null";
  if (typeof value3 === "string" || typeof value3 === "boolean") return JSON.stringify(value3);
  if (Array.isArray(value3)) return `[${value3.map((one) => canonicalValue(one)).join(",")}]`;
  if (typeof value3 === "object") {
    const record = value3;
    const keys = Object.keys(record).filter((key) => record[key] !== void 0).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalValue(record[key])}`).join(",")}}`;
  }
  return "null";
}
function canonicalCacheParams(params) {
  return canonicalValue(params === void 0 || params === null ? {} : params);
}
function marketCacheKeyOf(dataset, params) {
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
function isUsableRecord(record, now, maxAgeMs = MARKET_CACHE_MAX_AGE_MS) {
  if (typeof record.dataset !== "string" || record.dataset === "") return false;
  if (!Number.isFinite(record.asOf) || !Number.isFinite(record.cachedAt)) return false;
  if (now - record.cachedAt > maxAgeMs) return false;
  if (record.data === null || record.data === void 0) return false;
  if (record.params === null || typeof record.params !== "object" || Array.isArray(record.params)) {
    return false;
  }
  return true;
}

// src/client/dataset-cache.ts
var MARKET_CACHE_REQUEST_PATH = "/dsh-invest-market/cache";
var MARKET_CACHE_FLUSH_MS = 800;
function defaultFetch() {
  const env = globalThis.process?.env;
  if (env?.["VITEST"] === "true") return void 0;
  return typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : void 0;
}
function defaultStorage() {
  try {
    const storage = globalThis.localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}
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
    if (!isUsableRecord(full, now, MARKET_CACHE_MAX_AGE_MS)) continue;
    records.push(full);
  }
  return records;
}
function createDatasetCacheClient(options = {}) {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  const request = fetchImpl;
  const path = options.path ?? MARKET_CACHE_REQUEST_PATH;
  const now = options.now ?? (() => Date.now());
  const flushMs = Math.max(0, options.flushMs ?? MARKET_CACHE_FLUSH_MS);
  const storage = options.storage === void 0 ? defaultStorage() : options.storage;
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
  const keep = (record) => {
    const key = marketCacheKeyOf(record.dataset, record.params);
    const existing = loaded.get(key);
    if (existing !== void 0 && existing.cachedAt >= record.cachedAt) return;
    loaded.set(key, {
      dataset: record.dataset,
      params: record.params,
      data: record.data,
      asOf: record.asOf,
      cachedAt: record.cachedAt
    });
  };
  if (storage !== null) {
    try {
      const raw = storage.getItem(MARKET_CACHE_STORAGE_KEY);
      if (raw !== null && raw !== "") {
        const parsed = JSON.parse(raw);
        const version2 = parsed?.version;
        const entries = parsed?.entries;
        if (version2 === MARKET_CACHE_VERSION && Array.isArray(entries)) {
          for (const record of recordsOf({ ok: true, data: { entries } }, now())) keep(record);
        }
      }
    } catch {
    }
  }
  let mirrorWarned = false;
  const persistMirror = () => {
    if (storage === null) return;
    const at = now();
    const records = [];
    for (const frame of loaded.values()) {
      if (!isUsableRecord(frame, at, MARKET_CACHE_MAX_AGE_MS)) continue;
      records.push({
        dataset: frame.dataset,
        params: frame.params,
        data: frame.data,
        asOf: frame.asOf,
        cachedAt: frame.cachedAt
      });
    }
    records.sort((left, right) => right.cachedAt - left.cachedAt);
    const bounded = [];
    let bytes = 0;
    for (const record of records) {
      if (bounded.length >= MARKET_CACHE_MAX_ENTRIES) break;
      const size = cacheBytesOf(record.data) ?? Number.POSITIVE_INFINITY;
      if (size > MARKET_CACHE_MAX_ENTRY_BYTES) continue;
      if (bytes + size > MARKET_CACHE_MAX_TOTAL_BYTES) continue;
      bytes += size;
      bounded.push(record);
    }
    try {
      storage.setItem(
        MARKET_CACHE_STORAGE_KEY,
        JSON.stringify({ version: MARKET_CACHE_VERSION, entries: bounded })
      );
    } catch (error) {
      if (mirrorWarned) return;
      mirrorWarned = true;
      warn(`market dataset cache: 同步镜像写入失败(${error instanceof Error ? error.message : String(error)})`);
    }
  };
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
    persistMirror();
    if (pending.size === 0) return;
    if (request === void 0) {
      pending.clear();
      return;
    }
    const batch = [...pending.entries()].slice(0, MARKET_CACHE_WRITE_LIMIT);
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
        warn(`market dataset cache: 写回失败(HTTP ${response.status})`);
      }
    } catch (error) {
      if (!disposed) {
        for (const [key, entry] of batch) {
          if (!pending.has(key)) pending.set(key, entry);
        }
      }
      warn(`market dataset cache: 写回失败(${error instanceof Error ? error.message : String(error)})`);
    }
    if (pending.size > 0 && !disposed) schedule();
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
        if (request === void 0) return;
        try {
          const response = await request(path, {
            method: "GET",
            headers: { accept: "application/json" },
            cache: "no-store"
          });
          if (!response.ok || disposed) return;
          const payload = await response.json();
          for (const record of recordsOf(payload, now())) {
            const key = marketCacheKeyOf(record.dataset, record.params);
            if (local.has(key)) continue;
            keep(record);
          }
          persistMirror();
        } catch (error) {
          warn(`market dataset cache: 读缓存失败(${error instanceof Error ? error.message : String(error)})`);
        }
      })();
      return loadPromise;
    },
    read(dataset, params) {
      if (disposed) return void 0;
      const frame = loaded.get(marketCacheKeyOf(dataset, params));
      if (frame === void 0) return void 0;
      if (now() - frame.cachedAt > MARKET_CACHE_MAX_AGE_MS) return void 0;
      return { data: frame.data, asOf: frame.asOf, cachedAt: frame.cachedAt };
    },
    save(entry) {
      if (disposed) return;
      if (entry.data === null || entry.data === void 0) return;
      const bytes = cacheBytesOf(entry.data);
      if (bytes === void 0 || bytes > MARKET_CACHE_MAX_ENTRY_BYTES) return;
      const params = entry.params ?? {};
      const key = marketCacheKeyOf(entry.dataset, params);
      const at = now();
      loaded.set(key, {
        dataset: entry.dataset,
        params,
        data: entry.data,
        asOf: entry.asOf,
        cachedAt: at
      });
      local.add(key);
      pending.set(key, entry);
      if (pending.size >= MARKET_CACHE_WRITE_LIMIT) void flush(false);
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
var defaultDatasetCache = createDatasetCacheClient();

// src/client/use-dataset.ts
var FIRST_FRAME_TIMEOUT_MS = 12e3;
function frameState(frame, cached) {
  if (frame.data === null || frame.data === void 0) return { status: "empty" };
  const asOf = typeof frame.asOf === "number" && Number.isFinite(frame.asOf) ? frame.asOf : Date.now();
  return {
    status: "ready",
    value: frame.data,
    asOf,
    stale: frame.stale === true,
    cached
  };
}
function errorState(error) {
  if (typeof error === "object" && error !== null) {
    const record = error;
    const code = typeof record["code"] === "string" && record["code"] !== "" ? record["code"] : "unknown";
    const message = typeof record["message"] === "string" && record["message"] !== "" ? record["message"] : code;
    return { status: "error", code, message };
  }
  if (typeof error === "string" && error !== "") return { status: "error", code: "unknown", message: error };
  return { status: "error", code: "unknown", message: String(error) };
}
function paramsKey(params) {
  if (params === void 0) return "{}";
  const keys = Object.keys(params).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${JSON.stringify(params[key] ?? null)}`).join(",")}}`;
}
function cacheStateOf(hit) {
  if (isCacheMarker(hit.data)) {
    if (hit.data[MARKET_CACHE_MARKER_KEY] === "empty") return { status: "empty" };
    const code = typeof hit.data.code === "string" && hit.data.code !== "" ? hit.data.code : "unknown";
    const message = typeof hit.data.message === "string" && hit.data.message !== "" ? hit.data.message : code;
    return { status: "error", code, message };
  }
  return { status: "ready", value: hit.data, asOf: hit.asOf, stale: true, cached: true };
}
function seedOf(data, cache, id, params) {
  try {
    const event = data.peek(id, params ?? {});
    if (event !== void 0) {
      return frameState({
        data: event.data,
        asOf: event.asOf,
        ...event.stale === true ? { stale: true } : {}
      }, false);
    }
  } catch {
  }
  if (cache === void 0) return void 0;
  const hit = cache.read(id, params ?? {});
  return hit === void 0 ? void 0 : cacheStateOf(hit);
}
function useDataset(data, id, params, nonce = 0, cache, options = {}) {
  const enabled = options.enabled !== false;
  const key = paramsKey(params);
  const identity = `${id}\0${key}`;
  const loadingState = { status: "loading" };
  const [state, setState] = (0, import_react3.useState)(() => enabled ? seedOf(data, cache, id, params) ?? loadingState : loadingState);
  const stateRef = (0, import_react3.useRef)(state);
  const [renderedIdentity, setRenderedIdentity] = (0, import_react3.useState)(identity);
  if (renderedIdentity !== identity) {
    setRenderedIdentity(identity);
    const next = enabled ? seedOf(data, cache, id, params) ?? loadingState : loadingState;
    stateRef.current = next;
    setState(next);
  }
  const [generation, setGeneration] = (0, import_react3.useState)(0);
  const retry = (0, import_react3.useCallback)(() => {
    setGeneration((one) => one + 1);
  }, []);
  (0, import_react3.useEffect)(() => {
    if (!enabled) {
      stateRef.current = loadingState;
      setState(loadingState);
      return () => {
      };
    }
    let closed = false;
    let timer;
    const settle = (next) => {
      if (closed) return;
      if (timer !== void 0) {
        clearTimeout(timer);
        timer = void 0;
      }
      stateRef.current = next;
      setState(next);
    };
    const remember = (data2, asOf = Date.now()) => {
      cache?.save({ dataset: id, params: params ?? {}, data: data2, asOf });
    };
    const seeded = seedOf(data, cache, id, params);
    if (seeded !== void 0) {
      settle(seeded);
    } else {
      stateRef.current = { status: "loading" };
      setState({ status: "loading" });
      timer = setTimeout(() => {
        timer = void 0;
        if (stateRef.current.status !== "loading") return;
        const next = errorState({ code: "timeout", message: "dataset 在 12s 内没有发出第一帧" });
        remember(errorCacheMarker(next.code, next.message));
        settle(next);
      }, FIRST_FRAME_TIMEOUT_MS);
    }
    if (cache !== void 0 && seeded === void 0) {
      void cache.load().then(() => {
        if (closed) return;
        if (stateRef.current.status !== "loading" && stateRef.current.status !== "error") return;
        const hit = cache.read(id, params ?? {});
        if (hit !== void 0) settle(cacheStateOf(hit));
      });
    }
    const off = data.subscribe(
      id,
      params ?? {},
      (frame) => {
        const next = frameState(frame, false);
        settle(next);
        if (next.status === "ready") {
          remember(next.value, next.asOf);
        } else if (next.status === "empty") {
          remember(emptyCacheMarker());
        }
      },
      (error) => {
        if (closed) return;
        const prev = stateRef.current;
        if (prev.status === "ready") {
          if (!prev.stale) settle({ ...prev, stale: true });
          return;
        }
        const failure = errorState(error);
        remember(errorCacheMarker(failure.code, failure.message));
        settle(failure);
      },
      (status) => {
        if (closed) return;
        if (status === "down" || status === "retrying") {
          const prev = stateRef.current;
          if (prev.status === "ready") {
            if (!prev.stale) settle({ ...prev, stale: true });
            return;
          }
          if (status === "down" && prev.status === "loading") {
            const failure = errorState({ code: "down", message: "dataset 订阅已断开" });
            remember(errorCacheMarker(failure.code, failure.message));
            settle(failure);
          }
        }
      }
    );
    return () => {
      closed = true;
      if (timer !== void 0) clearTimeout(timer);
      off();
    };
  }, [data, identity, nonce, generation, retry, cache, enabled]);
  return (0, import_react3.useMemo)(() => ({ ...state, retry }), [state, retry]);
}

// src/client/module-prefs.ts
var import_react4 = require("react");
var MODULE_PREFS_KEY = "dsh-invest-market:modules:v1";
var PAGE_MODULES = {
  global: {
    titleKey: "category.global",
    groups: [{
      modules: [
        { id: "g.indices", titleKey: "section.globalIndices" },
        { id: "g.futures", titleKey: "section.indexFutures" },
        { id: "g.news", titleKey: "section.news" }
      ]
    }]
  },
  "a-share/market": {
    titleKey: "aShare.segment.market",
    groups: [{
      modules: [
        { id: "a.indices", titleKey: "section.indices" },
        { id: "a.pulse", titleKey: "section.pulse" },
        { id: "a.valuation", titleKey: "section.valuation" },
        { id: "a.capital", titleKey: "section.capitalFlow" }
      ]
    }]
  },
  "a-share/sectors": {
    titleKey: "aShare.segment.sectors",
    groups: [{
      modules: [
        { id: "a.hotspots", titleKey: "section.hotspots" },
        { id: "a.hot-sectors", titleKey: "section.hotSectors" }
      ]
    }]
  },
  "a-share/stocks": {
    titleKey: "aShare.segment.stocks",
    groups: [{
      modules: [
        { id: "a.limit-up", titleKey: "section.limitUp" },
        { id: "a.movers", titleKey: "section.movers" }
      ]
    }]
  },
  hk: {
    titleKey: "category.hk",
    groups: [{
      modules: [
        { id: "hk.quotes", titleKey: "section.quotes" },
        { id: "hk.movers", titleKey: "section.hkMovers" },
        { id: "hk.valuation", titleKey: "section.valuation" }
      ]
    }]
  },
  us: {
    titleKey: "category.us",
    groups: [{
      modules: [
        { id: "us.quotes", titleKey: "section.quotes" },
        { id: "us.movers", titleKey: "section.usMovers" },
        { id: "us.valuation", titleKey: "section.valuation" }
      ]
    }]
  },
  etf: {
    titleKey: "category.etf",
    groups: [{
      modules: [
        { id: "e.amount", titleKey: "etf.byAmount" },
        { id: "e.gainers", titleKey: "etf.gainers" },
        { id: "e.losers", titleKey: "etf.losers" },
        { id: "e.profiles", titleKey: "etf.profile.title" }
      ]
    }]
  },
  convertible: {
    titleKey: "category.convertible",
    groups: [{
      modules: [
        { id: "cb.amount", titleKey: "convertible.byAmount" },
        { id: "cb.gainers", titleKey: "convertible.gainers" },
        { id: "cb.losers", titleKey: "convertible.losers" }
      ]
    }]
  },
  crypto: {
    titleKey: "category.crypto",
    groups: [{
      modules: [
        { id: "c.stats", titleKey: "section.crypto" },
        { id: "c.cap", titleKey: "crypto.byMarketCap" },
        { id: "c.volume", titleKey: "crypto.byVolume" },
        { id: "c.gainers", titleKey: "crypto.gainers" },
        { id: "c.losers", titleKey: "crypto.losers" }
      ]
    }]
  }
};
var A_SHARE_PAGE_KEYS = {
  market: "a-share/market",
  sectors: "a-share/sectors",
  stocks: "a-share/stocks"
};
function defaultOrderOf(pageKey) {
  const page = PAGE_MODULES[pageKey];
  if (page === void 0) return [];
  return page.groups.flatMap((group) => group.modules.map((one) => one.id));
}
function titlesOf(pageKey) {
  const page = PAGE_MODULES[pageKey];
  const map = /* @__PURE__ */ new Map();
  for (const group of page?.groups ?? []) {
    for (const one of group.modules) map.set(one.id, one.titleKey);
  }
  return map;
}
function readStored() {
  const empty = { version: 1, pages: {} };
  if (typeof localStorage === "undefined") return empty;
  try {
    const raw = localStorage.getItem(MODULE_PREFS_KEY);
    if (raw === null || raw === "") return empty;
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return empty;
    const record = parsed;
    if (record.version !== 1) return empty;
    if (typeof record.pages !== "object" || record.pages === null) return empty;
    const pages = {};
    for (const [key, value3] of Object.entries(record.pages)) {
      if (!Array.isArray(value3)) continue;
      const list = [];
      for (const item of value3) {
        if (typeof item !== "object" || item === null) continue;
        const one = item;
        if (typeof one.id !== "string" || typeof one.enabled !== "boolean") continue;
        list.push({ id: one.id, enabled: one.enabled });
      }
      pages[key] = list;
    }
    return { version: 1, pages };
  } catch {
    return empty;
  }
}
function writeStored(prefs) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(MODULE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
  }
}
var memory = readStored();
var version = 0;
var listeners = /* @__PURE__ */ new Set();
function syncFromStorage() {
  memory = readStored();
  emit();
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === MODULE_PREFS_KEY || event.key === null) syncFromStorage();
  });
}
function emit() {
  version += 1;
  for (const listener of listeners) listener();
}
function subscribe(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function normalizedOf(pageKey) {
  const known = titlesOf(pageKey);
  const stored = memory.pages[pageKey] ?? [];
  const seen = /* @__PURE__ */ new Set();
  const list = [];
  for (const one of stored) {
    if (!known.has(one.id) || seen.has(one.id)) continue;
    seen.add(one.id);
    list.push({ id: one.id, enabled: one.enabled });
  }
  for (const id of defaultOrderOf(pageKey)) {
    if (seen.has(id)) continue;
    list.push({ id, enabled: true });
  }
  return list;
}
function settingsPageKeysOf(categoryId) {
  if (categoryId === "a-share") return Object.values(A_SHARE_PAGE_KEYS);
  return PAGE_MODULES[categoryId] === void 0 ? [] : [categoryId];
}
function resetPages(pageKeys) {
  const pages = { ...memory.pages };
  let changed = false;
  for (const key of pageKeys) {
    if (pages[key] === void 0) continue;
    delete pages[key];
    changed = true;
  }
  if (!changed) return;
  memory = { version: 1, pages };
  writeStored(memory);
  emit();
}
function useModulePrefs(pageKey) {
  (0, import_react4.useSyncExternalStore)(subscribe, () => version, () => version);
  const rows = normalizedOf(pageKey).map((one) => ({
    id: one.id,
    titleKey: titlesOf(pageKey).get(one.id),
    enabled: one.enabled
  }));
  const indexOf = new Map(rows.map((one, index) => [one.id, index]));
  const commit = (next) => {
    memory = {
      version: 1,
      pages: { ...memory.pages, [pageKey]: next.map((one) => ({ ...one })) }
    };
    writeStored(memory);
    emit();
  };
  const toggle = (0, import_react4.useCallback)((id) => {
    const next = normalizedOf(pageKey).map((one) => one.id === id ? { ...one, enabled: !one.enabled } : one);
    commit(next);
  }, [pageKey]);
  const move = (0, import_react4.useCallback)((id, direction) => {
    const list = [...normalizedOf(pageKey)];
    const at = list.findIndex((one) => one.id === id);
    const target = at + direction;
    if (at < 0 || target < 0 || target >= list.length) return;
    const [item] = list.splice(at, 1);
    if (item === void 0) return;
    list.splice(target, 0, item);
    commit(list);
  }, [pageKey]);
  const reset = (0, import_react4.useCallback)(() => {
    const next = memory.pages[pageKey];
    if (next === void 0) return;
    const pages = { ...memory.pages };
    delete pages[pageKey];
    memory = { version: 1, pages };
    writeStored(memory);
    emit();
  }, [pageKey]);
  return {
    pageKey,
    rows,
    enabled: (id) => indexOf.has(id) ? rows[indexOf.get(id)].enabled : true,
    order: (id) => indexOf.get(id) ?? -1,
    toggle,
    move,
    reset
  };
}

// src/client/components/module-slot.tsx
var import_jsx_runtime = require("react/jsx-runtime");
function ModuleSlot(props) {
  const { prefs, id, children } = props;
  if (!prefs.enabled(id)) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-invest-market-module", style: { order: prefs.order(id) }, "data-module-slot": id, children });
}

// src/shared/scenes.ts
var SCENE_A_SHARE_INDICES = "market:a-share-indices";
var SCENE_BREADTH = "market:breadth";
var SCENE_CRYPTO_TOP = "market:crypto-top";

// src/client/instrument-link.ts
var INDEX_TICKERS = {
  sse: "sh000001",
  szse: "sz399001",
  chinext: "sz399006",
  star50: "sh000680"
};
var TENCENT_GLOBAL_INDEX = {
  hsi: "hkHSI",
  hscei: "hkHSCEI",
  hstech: "hkHSTECH",
  sp500: "usINX",
  nasdaq: "usIXIC",
  dji: "usDJI"
};
var GLOBAL_INDEX_OF_TENCENT = Object.fromEntries(
  Object.entries(TENCENT_GLOBAL_INDEX).map(([id, code]) => [code.toUpperCase(), id])
);
function worldIndexIdOf(instrumentId) {
  const text = instrumentId.trim();
  const direct = /^sina:world-indices:([a-z0-9-]+)$/i.exec(text);
  if (direct?.[1] !== void 0) return direct[1];
  const index = /^tencent\.index:([A-Za-z0-9.]+)$/.exec(text);
  if (index?.[1] === void 0) return void 0;
  return GLOBAL_INDEX_OF_TENCENT[index[1].toUpperCase()];
}
function etfInstrumentOf(code) {
  if (!/^\d{6}$/.test(code)) return void 0;
  return code.startsWith("5") ? `tencent:sh${code}` : `tencent:sz${code}`;
}
function indexCodeOfInstrument(instrumentId) {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(":");
  const venue = at >= 0 ? text.slice(0, at) : "";
  const ticker = at >= 0 ? text.slice(at + 1) : text;
  if (venue === "eastmoney.index" && /^\d{6}$/.test(ticker)) return ticker;
  if (/^sh0\d{5}$/.test(ticker)) return ticker.slice(2);
  if (/^sz399\d{3}$/.test(ticker)) return ticker.slice(2);
  return void 0;
}
function boardCodeOfInstrument(instrumentId) {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(":");
  const venue = at >= 0 ? text.slice(0, at) : "";
  const ticker = (at >= 0 ? text.slice(at + 1) : text).toUpperCase();
  if (venue === "eastmoney.board" && /^BK\d{4}$/.test(ticker)) return ticker;
  return void 0;
}
function tickerOfConstituent(row) {
  if (!/^\d{6}$/.test(row.code)) return void 0;
  const exchange = row.exchange ?? "";
  if (exchange.includes("上海")) return `sh${row.code}`;
  if (exchange.includes("深圳")) return `sz${row.code}`;
  if (exchange.includes("北京")) return `bj${row.code}`;
  if (row.market === 1) return `sh${row.code}`;
  if (row.market === 0) return `sz${row.code}`;
  if (/^[48]/.test(row.code)) return `bj${row.code}`;
  if (/^[69]/.test(row.code)) return `sh${row.code}`;
  if (/^[023]/.test(row.code)) return `sz${row.code}`;
  return void 0;
}
function eastmoneyStockOf(instrumentId) {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(":");
  const venue = at >= 0 ? text.slice(0, at) : "";
  let ticker = at >= 0 ? text.slice(at + 1) : text;
  if (venue === "tencent") {
    if (/^\d{6}$/.test(ticker)) {
      const market = ticker.startsWith("92") ? "bj" : /^[569]/.test(ticker) ? "sh" : /^[48]/.test(ticker) ? "bj" : "sz";
      return { venue: `eastmoney.${market}.stock`, ticker };
    }
    if (/^(sh|sz|bj)\d{6}$/.test(ticker)) {
      const prefix = ticker.slice(0, 2);
      ticker = ticker.slice(2);
      if (prefix === "sh") return { venue: "eastmoney.sh.stock", ticker };
      if (prefix === "sz") return { venue: "eastmoney.sz.stock", ticker };
      return { venue: "eastmoney.bj.stock", ticker };
    }
  }
  if (/^eastmoney\.(sh|sz|bj)\.(stock|etf)$/.test(venue) && /^\d{6}$/.test(ticker)) {
    const market = /^eastmoney\.(sh|sz|bj)\./.exec(venue)?.[1] ?? "sh";
    return { venue: `eastmoney.${market}.stock`, ticker };
  }
  if (venue === "eastmoney" && /^\d{6}$/.test(ticker)) {
    return { venue: ticker.startsWith("6") ? "eastmoney.sh.stock" : "eastmoney.sz.stock", ticker };
  }
  return void 0;
}
function lixingerCompanyOf(instrumentId) {
  const text = instrumentId.trim();
  const at = text.indexOf(":");
  const venue = (at >= 0 ? text.slice(0, at) : "").toLowerCase();
  const ticker = (at >= 0 ? text.slice(at + 1) : text).trim();
  if (venue === "longbridge") {
    const match = /^([A-Za-z0-9.-]{1,20})\.(HK|US)$/i.exec(ticker);
    if (match === null) return void 0;
    const code = (match[1] ?? "").toUpperCase();
    return match[2]?.toUpperCase() === "HK" ? { market: "hk", ticker: code } : { market: "us", ticker: code };
  }
  if (venue === "fmp") {
    const symbol = ticker.replace(/^stock:/i, "").toUpperCase();
    return /^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol) ? { market: "us", ticker: symbol } : void 0;
  }
  const cn = eastmoneyStockOf(instrumentId);
  return cn === void 0 ? void 0 : { market: "cn", ticker: cn.ticker };
}
function etfHoldingsOf(instrumentId) {
  const text = instrumentId.trim();
  const at = text.indexOf(":");
  const venue = (at >= 0 ? text.slice(0, at) : "").toLowerCase();
  const ticker = (at >= 0 ? text.slice(at + 1) : text).toUpperCase();
  if (/^eastmoney\.(sh|sz)\.etf$/.test(venue) && /^\d{6}$/.test(ticker)) {
    return { id: "eastmoney:etf-holdings", ticker, venue };
  }
  if ((venue === "sse" || venue === "szse") && /^\d{6}$/.test(ticker)) {
    return { id: "eastmoney:etf-holdings", ticker, venue: `eastmoney.${venue === "sse" ? "sh" : "sz"}.etf` };
  }
  if (venue === "tencent") {
    const prefixed = /^(sh|sz)(\d{6})$/i.exec(ticker);
    const code = prefixed?.[2] ?? ticker;
    if (/^\d{6}$/.test(code) && /^[15]/.test(code)) {
      const exchange = prefixed?.[1]?.toLowerCase() ?? (code.startsWith("5") ? "sh" : "sz");
      return { id: "eastmoney:etf-holdings", ticker: code, venue: `eastmoney.${exchange}.etf` };
    }
  }
  if (venue === "fmp" && /^[A-Z0-9.^-]{1,16}$/.test(ticker)) {
    return { id: "fmp:etf-holdings", ticker };
  }
  return void 0;
}
function globalIdOf(instrumentId) {
  const text = instrumentId.trim();
  const match = /^sina-global:([a-z0-9-]+)$/i.exec(text);
  return match?.[1];
}
var OPTION_UNDERLYINGS = /* @__PURE__ */ new Set(["510050", "510300", "588000", "510500"]);
function optionUnderlyingOf(instrumentId) {
  const text = instrumentId.trim();
  const at = text.indexOf(":");
  const ticker = (at >= 0 ? text.slice(at + 1) : text).toUpperCase();
  return /^\d{6}$/.test(ticker) && OPTION_UNDERLYINGS.has(ticker) ? ticker : void 0;
}

// src/client/market-phase.ts
function isMarketStatus(value3) {
  return value3 === "preopen" || value3 === "auction" || value3 === "trading" || value3 === "break" || value3 === "closed";
}
var SHANGHAI_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  weekday: "short"
});
function shanghaiClock(now) {
  const parts = SHANGHAI_CLOCK.formatToParts(new Date(now));
  const part = (type) => parts.find((one) => one.type === type)?.value ?? "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    weekday: part("weekday"),
    minutes: Number(part("hour")) * 60 + Number(part("minute"))
  };
}
function fallbackPhase(now) {
  const clock = shanghaiClock(now);
  if (clock.weekday === "Sat" || clock.weekday === "Sun") return "closed";
  const minutes = clock.minutes;
  if (minutes < 9 * 60 + 15) return "closed";
  if (minutes < 9 * 60 + 30) return "auction";
  if (minutes < 11 * 60 + 30) return "trading";
  if (minutes < 13 * 60) return "break";
  if (minutes < 15 * 60) return "trading";
  return "closed";
}
function resolveMarketPhase(status, now) {
  return status ?? fallbackPhase(now);
}
function isLivePhase(phase) {
  return phase === "trading" || phase === "auction";
}
function isQuietPhase(phase) {
  return !isLivePhase(phase);
}

// src/client/format.ts
function toneOf(value3) {
  if (value3 === void 0 || value3 === null || !Number.isFinite(value3) || value3 === 0) return "flat";
  return value3 > 0 ? "up" : "down";
}
function formatPrice(value3, locale) {
  return new Intl.NumberFormat(locale.startsWith("en") ? "en-US" : "zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value3);
}
function formatEtfPrice(value3, locale) {
  return new Intl.NumberFormat(locale.startsWith("en") ? "en-US" : "zh-CN", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3
  }).format(value3);
}
function formatCount(value3, locale) {
  return new Intl.NumberFormat(locale.startsWith("en") ? "en-US" : "zh-CN", {
    maximumFractionDigits: 0
  }).format(value3);
}
function formatPct(value3) {
  const sign = value3 > 0 ? "+" : "";
  return `${sign}${value3.toFixed(2)}%`;
}
function formatAmount(value3, locale) {
  const english = locale.startsWith("en");
  const abs = Math.abs(value3);
  if (abs >= 1e12) return `${(value3 / 1e12).toFixed(2)}${english ? "T" : "万亿"}`;
  if (english) {
    if (abs >= 1e9) return `${(value3 / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${(value3 / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${(value3 / 1e3).toFixed(2)}K`;
  } else {
    if (abs >= 1e8) return `${(value3 / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `${(value3 / 1e4).toFixed(2)}万`;
  }
  return new Intl.NumberFormat(english ? "en-US" : "zh-CN", { maximumFractionDigits: 0 }).format(value3);
}
function formatMarketTime(value3) {
  const match = /(?:^|\s)(\d{2}:\d{2})/.exec(value3);
  return match?.[1] ?? value3;
}
function formatClock(ms, locale) {
  return new Intl.DateTimeFormat(locale.startsWith("en") ? "en-US" : "zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(ms);
}
function formatDay(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(5) : date;
}

// src/client/components/modules/shared.tsx
var import_react5 = require("react");

// src/client/i18nEn.ts
var DICT_EN = {
  "nav.title": "Market",
  "nav.description": "Global assets, A-share indices, breadth, turnover, intraday charts, movers, sectors and news",
  "page.title": "Market",
  "settings.title": "Market settings",
  "settings.hint": "Toggle modules for this category. Hidden modules stop subscribing and sending requests.",
  "settings.reset": "Reset",
  "settings.close": "Close",
  "settings.visible": "Shown",
  "settings.hidden": "Hidden",
  "settings.moveUp": "Move up",
  "settings.moveDown": "Move down",
  "settings.empty": "No configurable modules in this category.",
  "page.refresh": "Refresh",
  "page.updated": "Updated {time}",
  "page.never": "Waiting for data",
  "status.preopen": "Pre-open",
  "status.auction": "Auction",
  "status.trading": "Trading",
  "status.break": "Lunch break",
  "status.closed": "Closed",
  "aShare.segments": "A-share views",
  "aShare.segment.market": "Market",
  "aShare.segment.sectors": "Sectors",
  "aShare.segment.stocks": "Stocks",
  "tabs.label": "Market categories",
  "category.global": "Global",
  "category.a-share": "A-shares",
  "category.hk": "Hong Kong",
  "category.us": "US",
  "category.crypto": "Crypto",
  "category.etf": "ETF",
  "category.futures": "Futures",
  "category.gold": "Gold",
  "category.convertible": "Convertibles",
  "category.all": "All",
  "category.global.summary": "Major global indices and financial news",
  "category.a-share.summary": "A-share indices, market pulse, movers and sectors",
  "category.hk.summary": "Three HK indices and seven blue chips",
  "category.us.summary": "Three indices and mega caps",
  "category.crypto.summary": "Top 12 coins by market cap",
  "category.etf.summary": "Top ETFs by turnover, gainers and losers",
  "category.futures.summary": "Domestic commodity contracts and overseas futures",
  "category.gold.summary": "Gold and silver in London, New York and Shanghai",
  "category.convertible.summary": "Top 20 convertible bonds by turnover",
  "category.all.summary": "Browse categories, coverage and entry points",
  "category.hk.provider": "More Hong Kong quotes need Longbridge (dsh-invest-provider-longbridge) credentials.",
  "category.us.provider": "More US quotes need an FMP key (dsh-invest-provider-fmp).",
  "category.crypto.provider": "Crypto quotes come from dsh-invest-provider-binance or dsh-invest-provider-ccxt.",
  "category.etf.provider": "ETF rankings come from Eastmoney (dsh-invest-provider-eastmoney); catalogs also ship with sse / szse.",
  "category.futures.provider": "Only Sina overseas continuous contracts are wired; domestic futures need another source.",
  "category.gold.provider": "Only the Sina NY gold continuous contract is wired; more metals need another source.",
  "category.convertible.provider": "No provider covers convertible bonds yet.",
  "coverage.full": "Full",
  "coverage.partial": "Partial",
  "coverage.none": "None",
  "region.asiaPacific": "Asia-Pacific",
  "region.europe": "Europe, Africa & Middle East",
  "region.americas": "Americas",
  "section.global": "Global markets",
  "section.quotes": "Quotes",
  "section.indexFutures": "Index futures",
  "quotes.note.futures": "Index futures (A50, Hang Seng, mini Dow, Nikkei, CSI 300/500/50/1000) plus Chinese commodity main contracts and overseas gold/silver/crude/Brent. CFFEX treasury futures are not wired yet.",
  "quotes.group.indexFutures": "Index futures",
  "global.note": "US movers need a full-market US feed (FMP or Longbridge); this page shows indices, index futures and news.",
  "quote.nikkei": "Nikkei 225",
  "quote.ftse": "FTSE 100",
  "quote.dax": "DAX",
  "quote.cac": "CAC 40",
  "quote.sp500": "S&P 500",
  "quotes.group.hkTech": "HK tech",
  "quotes.group.usChina": "China ADRs",
  "quotes.group.metalsEtf": "Gold ETFs",
  "quotes.group.futuresBonds": "Treasury futures",
  "quote.09999": "Netease",
  "quote.09618": "JD.com",
  "quote.00981": "SMIC",
  "quote.01024": "Kuaishou",
  "quote.09868": "XPeng",
  "quote.pdd": "PDD",
  "quote.baba": "Alibaba",
  "quote.jd": "JD.com",
  "quote.nio": "NIO",
  "quote.bidu": "Baidu",
  "quote.t": "10Y CGB futures",
  "quote.tf": "5Y CGB futures",
  "quote.ts": "2Y CGB futures",
  "quote.tl": "30Y CGB futures",
  "quote.518880": "Gold ETF",
  "quote.161226": "Silver fund",
  "quote.a50": "FTSE A50 futures",
  "quote.hsiF": "HSI futures",
  "quote.ym": "Mini Dow",
  "quote.nkF": "Nikkei futures",
  "quote.if": "CSI 300 futures",
  "quote.ic": "CSI 500 futures",
  "quote.ih": "SSE 50 futures",
  "quote.im": "CSI 1000 futures",
  "etf.byAmount": "Turnover",
  "etf.gainers": "Gainers",
  "etf.losers": "Losers",
  "etf.board.view": "Ranking",
  "etf.column.fund": "Fund",
  "etf.column.change": "Change",
  "etf.column.turnover": "Turnover",
  "etf.summary.label": "ETF board readings",
  "etf.summary.turnover": "Top 10 turnover",
  "etf.summary.turnoverHint": "{count} funds",
  "etf.summary.breadth": "Breadth (top 10)",
  "etf.summary.up": "{count} up",
  "etf.summary.down": "{count} down",
  "etf.summary.flat": "{count} flat",
  "etf.summary.movers": "Leaders",
  "etf.summary.leader": "Leader",
  "etf.summary.laggard": "Laggard",
  "convertible.byAmount": "Turnover",
  "convertible.gainers": "Gainers",
  "convertible.losers": "Losers",
  "crypto.byMarketCap": "Market cap",
  "crypto.byVolume": "Turnover",
  "crypto.stats.cap": "Total cap",
  "crypto.stats.volume": "24h volume",
  "crypto.stats.dominance": "BTC dominance",
  "crypto.stats.change": "24h change",
  "crypto.stats.coins": "Active coins",
  "crypto.gainers": "24h gainers",
  "crypto.losers": "24h losers",
  "section.etf": "Active ETFs",
  "section.convertibles": "Convertible bonds",
  "section.crypto": "By market cap",
  "quotes.group.indices": "Indices",
  "quotes.group.hkBlue": "Blue chips",
  "quotes.group.usMega": "Mega caps",
  "quotes.group.futuresDomestic": "Domestic futures",
  "quotes.group.futuresOverseas": "Overseas futures",
  "quotes.group.metalsSpot": "Spot",
  "quotes.group.metalsFutures": "Futures",
  "quotes.note.hk": "Hang Seng, HSCEI, HSTECH and seven blue chips from Sina Finance (about one frame every 10s). Full-market HK quotes need Longbridge credentials.",
  "quotes.note.us": "Dow, Nasdaq, S&P 500 and seven mega caps from Sina Finance. Full US coverage and EOD need an FMP key.",
  "quotes.note.gold": "London spot gold/silver, NY futures and Shanghai main contracts from Sina Finance.",
  "etf.profile.title": "ETF profiles",
  "etf.profile.kc50": "STAR 50",
  "etf.profile.type": "Type",
  "etf.profile.inception": "Inception",
  "etf.profile.nav": "Latest NAV",
  "etf.profile.type.company": "Equity",
  "etf.profile.type.hybrid": "Hybrid",
  "etf.profile.type.bond": "Bond",
  "etf.profile.type.commodity": "Commodity",
  "etf.profile.type.reit": "REITs",
  "etf.profile.type.fof": "FOF",
  "etf.profile.exchange.sh": "Shanghai",
  "etf.profile.exchange.sz": "Shenzhen",
  "etf.profile.exchange.otc": "OTC",
  "etf.note.title": "About the data",
  "etf.note": "Top 10 ETFs by turnover, gainers and losers (Eastmoney, about one frame every 20s). Open a row for its chart, holdings, fund flow and sectors.",
  "etf.detail.kind": "Exchange-traded fund",
  "etf.detail.nav": "NAV",
  "etf.detail.premium": "Premium {pct}%",
  "etf.detail.discount": "Discount {pct}%",
  "etf.detail.premiumHint": "Estimated against the latest reported NAV; intraday NAV is not available",
  "etf.detail.range": "Day range",
  "etf.detail.rangeLabel": "Day range {low} to {high}, last {price}",
  "etf.detail.open": "Open",
  "etf.detail.prevClose": "Prev close",
  "etf.detail.amplitude": "Amplitude",
  "etf.detail.turnover": "Turnover",
  "convertible.note": "Convertible bonds ranked by turnover (Sina, top 20). Rows open a quote; charts are not wired yet.",
  "crypto.note": "Top 12 coins by market cap (CoinGecko public endpoint, about one frame every 30s). Rows open a quote; charts stay with venues such as Binance.",
  "quote.hsi": "Hang Seng",
  "quote.hscei": "HSCEI",
  "quote.hstech": "HSTECH",
  "quote.00700": "Tencent",
  "quote.09988": "Alibaba",
  "quote.03690": "Meituan",
  "quote.01810": "Xiaomi",
  "quote.00939": "CCB",
  "quote.02318": "Ping An",
  "quote.00388": "HKEX",
  "quote.dji": "Dow Jones",
  "quote.nasdaq": "Nasdaq",
  "quote.ixic": "Nasdaq",
  "quote.spx": "S&P 500",
  "quote.aapl": "Apple",
  "quote.msft": "Microsoft",
  "quote.nvda": "NVIDIA",
  "quote.tsla": "Tesla",
  "quote.amzn": "Amazon",
  "quote.googl": "Google",
  "quote.meta": "Meta",
  "quote.au": "Shanghai gold",
  "quote.ag": "Shanghai silver",
  "quote.cu": "Shanghai copper",
  "quote.rb": "Rebar",
  "quote.i": "Iron ore",
  "quote.sc": "Shanghai crude",
  "quote.ru": "Rubber",
  "quote.m": "Soybean meal",
  "quote.gc": "NY gold",
  "quote.si": "NY silver",
  "quote.cl": "NY crude",
  "quote.oil": "Brent",
  "quote.xau": "London gold",
  "quote.xag": "London silver",
  "section.globalIndices": "Global indices",
  "section.categoryQuotes": "Quotes",
  "category.placeholder.title": "No data source for this category yet",
  "category.placeholder.body": "Quotes appear here once the matching data-source plugin is installed; nothing is faked in the meantime.",
  "category.provider.title": "What is missing",
  "section.indices": "A-share indices",
  "section.pulse": "Market pulse",
  "section.capitalFlow": "Main funds",
  "section.hotSectors": "Hot sectors",
  "section.limitUp": "Limit-up pool",
  "limitUp.count": "{count} limit-up",
  "limitUp.streak": "{count}-day streak",
  "section.hkMovers": "HK movers",
  "section.usMovers": "US movers",
  "movers.hkEmpty": "Hong Kong movers are unavailable.",
  "movers.usEmpty": "US movers are unavailable.",
  "section.movers": "Stock movers",
  "section.hotspots": "Sector hotspots",
  "section.news": "Financial news",
  "global.sse": "SSE Composite",
  "global.hangSeng": "Hang Seng",
  "global.nasdaq": "Nasdaq",
  "global.kospi": "KOSPI",
  "global.nikkei": "Nikkei 225",
  "global.brent": "Brent crude",
  "global.newYorkGold": "New York gold",
  "index.sse": "SSE Composite",
  "index.szse": "SZSE Component",
  "index.chinext": "ChiNext",
  "index.star50": "STAR Composite",
  "breadth.label": "Shanghai + Shenzhen breadth",
  "breadth.rising": "Up",
  "breadth.falling": "Down",
  "breadth.flat": "Flat",
  "breadth.ratio": "Up/down {ratio}",
  "breadth.total": "{count} stocks",
  "turnover.label": "Market turnover",
  "turnover.latestDay": "Latest trading day {date}",
  "turnover.previousDay": "Prior trading day",
  "turnover.change": "vs. prior trading day",
  "turnover.caveat": "Daily turnover; while the market is open the latest bar is partial, so the change understates",
  "movers.gainers": "Gainers",
  "movers.losers": "Losers",
  "movers.netInflow": "Net inflow",
  "movers.netOutflow": "Net outflow",
  "hotspots.industry": "Industries",
  "hotspots.concept": "Concepts",
  "news.headlines": "Headlines",
  "news.flash": "7×24 wire",
  "state.loading": "Loading",
  "state.empty": "No data",
  "state.error": "Failed to load",
  "state.retry": "Retry",
  "state.stale": "Data may be stale",
  "state.staleChip": "Stale",
  "state.cached": "Last seen",
  "state.cachedHint": "Data from the last time this page was open ({time}); waiting for a new frame",
  "state.closed": "Closed",
  "state.closedHint": "Outside A-share trading hours; showing the last data received. Updates resume when trading opens.",
  "state.emptyHint": "The data source returned nothing this time.",
  "state.emptyClosed": "No new data while the market is closed; it resumes when trading opens.",
  "state.unavailable": "Unavailable",
  "instrument.open": "Open {name}",
  "detail.relatedEtfs": "Related ETFs",
  "relatedEtfs.emptyHint": "No related ETF for this index yet.",
  "relatedEtfs.errorHint": "Related ETFs are unavailable (set the Lixinger token in investment settings).",
  "relatedEtfs.notIndex": "This instrument is not an index.",
  "relatedEtfs.open": "Open {name}",
  "detail.options": "Options",
  "options.name": "Contract",
  "options.type": "Type",
  "options.strike": "Strike",
  "options.last": "Last",
  "options.pct": "Change %",
  "options.oi": "Open interest",
  "options.call": "Call",
  "options.put": "Put",
  "options.emptyHint": "No near-month options for this ETF.",
  "options.errorHint": "Option chain is temporarily unavailable.",
  "options.notSupported": "This ETF is not covered by Sina options.",
  "detail.worldQuote": "World index",
  "globalQuote.worldSource": "Snapshot from Sina Finance; candles from Tencent.",
  "globalQuote.worldNoChart": "No candles for this index; quote only.",
  "detail.globalQuote": "Quote",
  "globalQuote.last": "Last",
  "globalQuote.change": "Change",
  "globalQuote.pct": "Change %",
  "globalQuote.prevClose": "Prev close",
  "globalQuote.amount": "Turnover",
  "globalQuote.open": "Open",
  "globalQuote.high": "High",
  "globalQuote.low": "Low",
  "globalQuote.range": "Day range",
  "globalQuote.amplitude": "Amplitude",
  "globalQuote.noChart": "This asset has quotes only — no candles.",
  "globalQuote.emptyHint": "No quote for this asset.",
  "globalQuote.errorHint": "Global quote is temporarily unavailable.",
  "globalQuote.notGlobal": "This instrument is not a global asset.",
  "detail.valuation": "Valuation",
  "detail.fundamentals": "Fundamentals",
  "fundamentals.peTtm": "PE-TTM",
  "fundamentals.pePercentile": "PE 10y percentile",
  "fundamentals.pb": "PB",
  "fundamentals.pbPercentile": "PB 10y percentile",
  "fundamentals.ps": "PS-TTM",
  "fundamentals.dividend": "Dividend yield",
  "fundamentals.marketCap": "Market cap",
  "fundamentals.asOf": "As of",
  "fundamentals.notStock": "No company data for this instrument (A-shares, HK and US stocks are supported).",
  "fundamentals.emptyHint": "Lixinger has no valuation data for this stock.",
  "fundamentals.errorHint": "Company valuation is unavailable (Lixinger token required).",
  "fundamentals.financials": "Annual financials",
  "fundamentals.period": "Period",
  "fundamentals.revenue": "Revenue",
  "fundamentals.netProfit": "Net profit",
  "fundamentals.roe": "Weighted ROE",
  "fundamentals.dividends": "Dividends",
  "fundamentals.perShare": "Per share",
  "fundamentals.exDate": "Ex-date",
  "fundamentals.equity": "Share capital",
  "fundamentals.totalShares": "Total shares",
  "fundamentals.changeReason": "Reason",
  "valuation.peTotal": "P/E (total)",
  "valuation.peCalc": "P/E (calculation)",
  "valuation.dividendTotal": "Dividend yield (total)",
  "valuation.dividendCalc": "Dividend yield (calculation)",
  "valuation.asOf": "As of",
  "valuation.emptyHint": "No CSI valuation file for this index.",
  "valuation.errorHint": "Index valuation is temporarily unavailable.",
  "valuation.notIndex": "This instrument is not an index.",
  "section.valuation": "Index valuation",
  "valuation.hsi": "Hang Seng",
  "valuation.hstech": "HSTECH",
  "valuation.spx": "S&P 500",
  "valuation.ixic": "Nasdaq",
  "valuation.csi300": "CSI 300",
  "valuation.sse50": "SSE 50",
  "valuation.csi500": "CSI 500",
  "valuation.title": "Index valuation",
  "valuation.peTtmShort": "PE-TTM",
  "valuation.percentile10y": "10y percentile",
  "valuation.noValue": "—",
  "valuation.peTtm": "PE-TTM",
  "valuation.pb": "PB",
  "valuation.dividend": "Dividend yield",
  "valuation.pePercentile": "PE 10y percentile",
  "valuation.pbPercentile": "PB 10y percentile",
  "valuation.dividendPercentile": "Dividend 10y percentile",
  "valuation.marketCap": "Market cap",
  "valuation.lixingerEmpty": "Lixinger has no valuation data for this index.",
  "detail.etfHoldings": "ETF holdings",
  "etfHoldings.count": "{count} holdings",
  "etfHoldings.emptyHint": "No holdings for this ETF yet.",
  "etfHoldings.errorHint": "ETF holdings are temporarily unavailable.",
  "etfHoldings.notEtf": "This instrument is not an ETF.",
  "detail.ownership": "Ownership & flows",
  "ownership.dragon": "Dragon-tiger",
  "ownership.margin": "Margin",
  "ownership.holders": "Shareholders",
  "ownership.dividends": "Dividends",
  "ownership.block": "Block trades",
  "ownership.date": "Date",
  "ownership.reason": "Reason",
  "ownership.net": "Net buy",
  "ownership.financing": "Financing",
  "ownership.securities": "Securities lending",
  "ownership.total": "Total",
  "ownership.holderNum": "Holders",
  "ownership.change": "QoQ",
  "ownership.bonus": "Dividend/share",
  "ownership.plan": "Status",
  "ownership.price": "Price",
  "ownership.premium": "Premium",
  "ownership.amount": "Amount",
  "ownership.sectionError": "This section is temporarily unavailable.",
  "ownership.emptyHint": "No ownership or flow data for this stock.",
  "ownership.errorHint": "Ownership data is temporarily unavailable.",
  "ownership.notStock": "This instrument has no ownership data.",
  "detail.research": "Research",
  "research.emptyHint": "No research for this stock yet.",
  "research.errorHint": "Research is temporarily unavailable.",
  "research.notStock": "This instrument has no research.",
  "detail.fundFlow": "Fund flow",
  "fundFlow.latest": "Latest",
  "fundFlow.date": "Date",
  "fundFlow.main": "Main net",
  "fundFlow.pct": "Main %",
  "fundFlow.super": "Super large",
  "fundFlow.large": "Large",
  "fundFlow.emptyHint": "No fund-flow data for this instrument.",
  "fundFlow.errorHint": "Fund flow is temporarily unavailable.",
  "fundFlow.notStock": "This instrument has no fund flow.",
  "detail.sectors": "Sectors",
  "sectors.notStock": "This instrument has no sectors.",
  "sectors.emptyHint": "Eastmoney returned no sectors.",
  "sectors.errorHint": "Sectors are temporarily unavailable.",
  "sectors.open": "Open sector {name}",
  "detail.constituents": "Constituents",
  "constituents.count": "{count} constituents",
  "constituents.openRow": "Open {name} ({code}) details",
  "constituents.listName": "Name / code",
  "constituents.weight": "Weight",
  "constituents.price": "Price",
  "constituents.amount": "Turnover",
  "constituents.noQuote": "No quote",
  "constituents.search": "Search name or code",
  "constituents.searchAria": "Search constituents",
  "constituents.noMatch": "No matching instruments",
  "constituents.loadMore": "Load more",
  "constituents.emptyHint": "This index returned no constituent list this time.",
  "constituents.errorHint": "The constituent list is temporarily unavailable.",
  "constituents.notIndex": "This instrument is not a mainland index.",
  "constituents.official": "official",
  "constituents.sh": "SH",
  "constituents.sz": "SZ",
  "constituents.bj": "BJ",
  "constituents.us": "US",
  "error.rate-limited": "Data source is rate-limited; try again shortly",
  "error.not-covered": "This source does not cover it",
  "error.upstream-error": "Data source temporarily unavailable",
  "error.timeout": "No data received yet",
  "error.down": "Connection lost; retrying",
  "error.bad-request": "The request was rejected",
  "error.unknown": "Could not load",
  "chart.aria": "{name} intraday",
  "trends.unavailable": "No intraday",
  "emptyCard.title": "No data on this page yet",
  "emptyCard.body": "Quotes come from data-source plugins. CN/ETF, crypto and prediction markets work out of the box; US needs an FMP key, HK needs Longbridge credentials.",
  "emptyCard.closedTitle": "Market is closed",
  "emptyCard.closedBody": "Outside A-share trading hours, and there is no cached data to show. It updates automatically when trading opens.",
  "emptyCard.action": "Let the guide check data sources"
};

// src/client/i18nZh.ts
var DICT_ZH = {
  "nav.title": "行情",
  "nav.description": "全球资产、A 股指数、涨跌家数、成交额、分时、排行、板块热点与资讯",
  "page.title": "行情",
  "settings.title": "行情设置",
  "settings.hint": "按当前分类开关模块。隐藏的模块不再订阅数据，也不发请求。",
  "settings.reset": "恢复默认",
  "settings.close": "关闭",
  "settings.visible": "显示",
  "settings.hidden": "已隐藏",
  "settings.moveUp": "上移",
  "settings.moveDown": "下移",
  "settings.empty": "这个分类没有可配置的模块。",
  "page.refresh": "刷新",
  "page.updated": "更新于 {time}",
  "page.never": "等待数据",
  "status.preopen": "未开盘",
  "status.auction": "集合竞价",
  "status.trading": "交易中",
  "status.break": "午间休市",
  "status.closed": "已收盘",
  "aShare.segments": "A 股视图",
  "aShare.segment.market": "大盘",
  "aShare.segment.sectors": "板块",
  "aShare.segment.stocks": "个股",
  "tabs.label": "行情分类",
  "category.global": "全球",
  "category.a-share": "A 股",
  "category.hk": "港股",
  "category.us": "美股",
  "category.crypto": "加密货币",
  "category.etf": "ETF",
  "category.futures": "期货",
  "category.gold": "黄金",
  "category.convertible": "可转债",
  "category.all": "全部分类",
  "category.global.summary": "全球主要指数与财经资讯",
  "category.a-share.summary": "A 股指数、市场脉搏、排行与板块热点",
  "category.hk.summary": "三条港股指数与 7 只蓝筹",
  "category.us.summary": "三大指数与科技龙头",
  "category.crypto.summary": "按市值排的前 12 个币种",
  "category.etf.summary": "成交额 / 涨幅 / 跌幅三张场内 ETF 榜单",
  "category.futures.summary": "国内商品主连与外盘期货",
  "category.gold.summary": "伦敦/纽约/上海的金银",
  "category.convertible.summary": "成交额前 20 的可转债",
  "category.all.summary": "按分类查看覆盖度与入口",
  "category.hk.provider": "更多港股需要长桥（dsh-invest-provider-longbridge）凭据。",
  "category.us.provider": "更多美股需要 FMP Key（dsh-invest-provider-fmp）。",
  "category.crypto.provider": "加密行情由 dsh-invest-provider-binance 或 dsh-invest-provider-ccxt 提供。",
  "category.etf.provider": "场内 ETF 榜单由东方财富提供（dsh-invest-provider-eastmoney）；目录另见 sse / szse。",
  "category.futures.provider": "目前只有新浪的外盘主连；内盘期货需要另接数据源。",
  "category.gold.provider": "目前只有新浪的纽约金主连；更多贵金属需要另接数据源。",
  "category.convertible.provider": "可转债行情还没有 provider 覆盖。",
  "coverage.full": "完整",
  "coverage.partial": "部分",
  "coverage.none": "暂无",
  "region.asiaPacific": "亚太市场",
  "region.europe": "欧非中东",
  "region.americas": "美洲市场",
  "section.global": "全球市场",
  "section.quotes": "行情",
  "section.indexFutures": "股指期货",
  "quotes.note.futures": "股指期货（A50 / 恒生 / 迷你道指 / 日经 / 沪深300 / 中证500 / 上证50 / 中证1000）+ 国内商品主连（沪金/沪银/沪铜/螺纹/铁矿/原油/橡胶/豆粕）+ 外盘（纽约金银、纽约原油、布伦特）。中金所国债期货未接。",
  "quotes.group.indexFutures": "股指期货",
  "global.note": "异动外盘股票需要美股全市场榜单（FMP 或长桥），暂未接；这里只画指数、股指期货与资讯。",
  "quote.nikkei": "日经225",
  "quote.ftse": "富时100",
  "quote.dax": "德国DAX",
  "quote.cac": "法国CAC40",
  "quote.sp500": "标普500",
  "quotes.group.hkTech": "港股科技",
  "quotes.group.usChina": "中概股",
  "quotes.group.metalsEtf": "黄金 ETF",
  "quotes.group.futuresBonds": "国债期货",
  "quote.09999": "网易",
  "quote.09618": "京东集团",
  "quote.00981": "中芯国际",
  "quote.01024": "快手",
  "quote.09868": "小鹏汽车",
  "quote.pdd": "拼多多",
  "quote.baba": "阿里巴巴",
  "quote.jd": "京东",
  "quote.nio": "蔚来",
  "quote.bidu": "百度",
  "quote.t": "十年国债",
  "quote.tf": "五年国债",
  "quote.ts": "二年国债",
  "quote.tl": "三十年国债",
  "quote.518880": "黄金ETF",
  "quote.161226": "白银基金",
  "quote.a50": "富时A50期指",
  "quote.hsiF": "恒生期货",
  "quote.ym": "迷你道指",
  "quote.nkF": "日经期货",
  "quote.if": "沪深300主连",
  "quote.ic": "中证500主连",
  "quote.ih": "上证50主连",
  "quote.im": "中证1000主连",
  "etf.byAmount": "成交额",
  "etf.gainers": "涨幅",
  "etf.losers": "跌幅",
  "etf.board.view": "榜单",
  "etf.column.fund": "基金",
  "etf.column.change": "涨跌",
  "etf.column.turnover": "成交额",
  "etf.summary.label": "ETF 行情板读数",
  "etf.summary.turnover": "成交额前 10 合计",
  "etf.summary.turnoverHint": "{count} 只场内 ETF",
  "etf.summary.breadth": "前十涨跌",
  "etf.summary.up": "涨 {count}",
  "etf.summary.down": "跌 {count}",
  "etf.summary.flat": "平 {count}",
  "etf.summary.movers": "榜首",
  "etf.summary.leader": "领涨",
  "etf.summary.laggard": "领跌",
  "convertible.byAmount": "成交额",
  "convertible.gainers": "涨幅",
  "convertible.losers": "跌幅",
  "crypto.byMarketCap": "市值",
  "crypto.byVolume": "成交额",
  "crypto.stats.cap": "总市值",
  "crypto.stats.volume": "24h 成交额",
  "crypto.stats.dominance": "BTC 占比",
  "crypto.stats.change": "24h 变动",
  "crypto.stats.coins": "活跃币种",
  "crypto.gainers": "24h 涨幅",
  "crypto.losers": "24h 跌幅",
  "section.etf": "活跃 ETF",
  "section.convertibles": "可转债",
  "section.crypto": "市值榜",
  "quotes.group.indices": "指数",
  "quotes.group.hkBlue": "蓝筹",
  "quotes.group.usMega": "科技龙头",
  "quotes.group.futuresDomestic": "国内商品",
  "quotes.group.futuresOverseas": "外盘",
  "quotes.group.metalsSpot": "现货",
  "quotes.group.metalsFutures": "期货",
  "quotes.note.hk": "恒生、国企、恒生科技三条指数 + 7 只蓝筹（新浪财经，约 10 秒一帧）。全市场港股行情需要长桥凭据。",
  "quotes.note.us": "道指、纳指、标普 500 + 7 只科技龙头（新浪财经）。美股的完整目录与 EOD 需要 FMP Key。",
  "quotes.note.gold": "伦敦金银现货 + 纽约金银期货 + 上海金银主连（新浪财经）。",
  "etf.profile.title": "ETF 概况",
  "etf.profile.kc50": "科创50",
  "etf.profile.type": "类型",
  "etf.profile.inception": "成立",
  "etf.profile.nav": "最新净值",
  "etf.profile.type.company": "股票型",
  "etf.profile.type.hybrid": "混合型",
  "etf.profile.type.bond": "债券型",
  "etf.profile.type.commodity": "商品型",
  "etf.profile.type.reit": "REITs",
  "etf.profile.type.fof": "FOF",
  "etf.profile.exchange.sh": "上交所",
  "etf.profile.exchange.sz": "深交所",
  "etf.profile.exchange.otc": "场外",
  "etf.note.title": "数据说明",
  "etf.note": "三张榜单各取前 10 只场内 ETF（东方财富，约 20 秒一帧）。点一行查看 K 线、持仓、资金流与板块。",
  "etf.detail.kind": "场内 ETF",
  "etf.detail.nav": "净值",
  "etf.detail.premium": "溢价 {pct}%",
  "etf.detail.discount": "折价 {pct}%",
  "etf.detail.premiumHint": "按最新披露净值估算，盘中净值尚未更新",
  "etf.detail.range": "今日区间",
  "etf.detail.rangeLabel": "今日区间 {low} 至 {high}，现价 {price}",
  "etf.detail.open": "今开",
  "etf.detail.prevClose": "昨收",
  "etf.detail.amplitude": "振幅",
  "etf.detail.turnover": "成交额",
  "convertible.note": "按成交额排序的可转债（新浪，前 20 只）；点开只有报价，K 线还没接。",
  "crypto.note": "按市值排序的前 12 个币种（CoinGecko 公共端点，约 30 秒一帧）。点开是报价详情；K 线仍归 Binance 等行情源。",
  "quote.hsi": "恒生指数",
  "quote.hscei": "国企指数",
  "quote.hstech": "恒生科技",
  "quote.00700": "腾讯控股",
  "quote.09988": "阿里巴巴",
  "quote.03690": "美团",
  "quote.01810": "小米集团",
  "quote.00939": "建设银行",
  "quote.02318": "中国平安",
  "quote.00388": "香港交易所",
  "quote.dji": "道琼斯",
  "quote.nasdaq": "纳斯达克",
  "quote.ixic": "纳斯达克",
  "quote.spx": "标普 500",
  "quote.aapl": "苹果",
  "quote.msft": "微软",
  "quote.nvda": "英伟达",
  "quote.tsla": "特斯拉",
  "quote.amzn": "亚马逊",
  "quote.googl": "谷歌",
  "quote.meta": "Meta",
  "quote.au": "沪金",
  "quote.ag": "沪银",
  "quote.cu": "沪铜",
  "quote.rb": "螺纹钢",
  "quote.i": "铁矿石",
  "quote.sc": "上海原油",
  "quote.ru": "天然橡胶",
  "quote.m": "豆粕",
  "quote.gc": "纽约金",
  "quote.si": "纽约银",
  "quote.cl": "纽约原油",
  "quote.oil": "布伦特原油",
  "quote.xau": "伦敦金",
  "quote.xag": "伦敦银",
  "section.globalIndices": "全球指数",
  "section.categoryQuotes": "行情",
  "category.placeholder.title": "这个分类还没有数据源",
  "category.placeholder.body": "装上对应的数据源插件后，这里会自动出现行情；现在不画假数据。",
  "category.provider.title": "还差什么",
  "section.indices": "A 股指数",
  "section.pulse": "市场脉搏",
  "section.capitalFlow": "主力资金",
  "section.hotSectors": "热门板块",
  "section.limitUp": "涨停池",
  "limitUp.count": "{count} 只涨停",
  "limitUp.streak": "{count} 连板",
  "section.hkMovers": "港股涨跌榜",
  "section.usMovers": "美股涨跌榜",
  "movers.hkEmpty": "港股榜单暂时取不到。",
  "movers.usEmpty": "美股榜单暂时取不到。",
  "section.movers": "个股排行",
  "section.hotspots": "板块热点",
  "section.news": "财经资讯",
  "global.sse": "上证指数",
  "global.hangSeng": "恒生指数",
  "global.nasdaq": "纳斯达克",
  "global.kospi": "韩国综合",
  "global.nikkei": "日经指数",
  "global.brent": "布伦特原油",
  "global.newYorkGold": "纽约金主连",
  "index.sse": "上证指数",
  "index.szse": "深证成指",
  "index.chinext": "创业板指",
  "index.star50": "科创综指",
  "breadth.label": "沪深涨跌家数",
  "breadth.rising": "涨",
  "breadth.falling": "跌",
  "breadth.flat": "平",
  "breadth.ratio": "涨跌比 {ratio}",
  "breadth.total": "共 {count} 只",
  "turnover.label": "两市成交额",
  "turnover.latestDay": "最新交易日 {date}",
  "turnover.previousDay": "上一交易日",
  "turnover.change": "较上一交易日",
  "turnover.caveat": "日成交额；盘中最新一根为部分成交额，涨跌幅会偏低",
  "movers.gainers": "涨幅榜",
  "movers.losers": "跌幅榜",
  "movers.netInflow": "净流入",
  "movers.netOutflow": "净流出",
  "hotspots.industry": "行业",
  "hotspots.concept": "概念",
  "news.headlines": "要闻",
  "news.flash": "7×24 快讯",
  "state.loading": "正在加载",
  "state.empty": "暂无数据",
  "state.error": "加载失败",
  "state.retry": "重试",
  "state.stale": "数据可能已过期",
  "state.staleChip": "旧数据",
  "state.cached": "上次数据",
  "state.cachedHint": "上次打开行情页时看到的数据（{time}），正在等新数据",
  "state.closed": "休市",
  "state.closedHint": "当前不是 A 股交易时段，显示最近一次收到的数据；开盘后自动更新。",
  "state.emptyHint": "数据源这次没有返回内容。",
  "state.emptyClosed": "休市期间没有新数据，开盘后会恢复。",
  "state.unavailable": "暂不可用",
  "instrument.open": "打开 {name}",
  "detail.relatedEtfs": "相关 ETF",
  "relatedEtfs.emptyHint": "这只指数暂时没有相关 ETF。",
  "relatedEtfs.errorHint": "相关 ETF 暂时取不到（需要在投资设置里配置理杏仁 Token）。",
  "relatedEtfs.notIndex": "这个标的不是指数。",
  "relatedEtfs.open": "打开 {name}",
  "detail.options": "期权链",
  "options.name": "合约",
  "options.type": "类型",
  "options.strike": "行权价",
  "options.last": "最新",
  "options.pct": "涨跌幅",
  "options.oi": "持仓量",
  "options.call": "认购",
  "options.put": "认沽",
  "options.emptyHint": "这个 ETF 没有近月期权。",
  "options.errorHint": "期权链暂时取不到。",
  "options.notSupported": "这个 ETF 不在新浪期权覆盖范围内。",
  "detail.worldQuote": "全球指数",
  "globalQuote.worldSource": "快照来自新浪财经；K 线来自腾讯。",
  "globalQuote.worldNoChart": "这个指数暂无可用的 K 线，只显示报价。",
  "detail.globalQuote": "行情",
  "globalQuote.last": "最新",
  "globalQuote.change": "涨跌",
  "globalQuote.pct": "涨跌幅",
  "globalQuote.prevClose": "昨收",
  "globalQuote.amount": "成交额",
  "globalQuote.open": "今开",
  "globalQuote.high": "最高",
  "globalQuote.low": "最低",
  "globalQuote.range": "日内区间",
  "globalQuote.amplitude": "振幅",
  "globalQuote.noChart": "这个资产只有报价，没有 K 线。",
  "globalQuote.emptyHint": "这个资产没有可用报价。",
  "globalQuote.errorHint": "全球报价暂时取不到。",
  "globalQuote.notGlobal": "这个标的不是全球资产。",
  "detail.valuation": "估值",
  "detail.fundamentals": "基本面",
  "fundamentals.peTtm": "PE-TTM",
  "fundamentals.pePercentile": "PE 10 年分位",
  "fundamentals.pb": "PB",
  "fundamentals.pbPercentile": "PB 10 年分位",
  "fundamentals.ps": "PS-TTM",
  "fundamentals.dividend": "股息率",
  "fundamentals.marketCap": "总市值",
  "fundamentals.asOf": "截至",
  "fundamentals.notStock": "这个标的查不到个股数据（支持 A 股 / 港股 / 美股）。",
  "fundamentals.emptyHint": "理杏仁没有这只股票的估值数据。",
  "fundamentals.errorHint": "个股估值暂时取不到（需要理杏仁 Token）。",
  "fundamentals.financials": "年报指标",
  "fundamentals.period": "报告期",
  "fundamentals.revenue": "营业总收入",
  "fundamentals.netProfit": "归母净利润",
  "fundamentals.roe": "加权 ROE",
  "fundamentals.dividends": "分红",
  "fundamentals.perShare": "每股股息",
  "fundamentals.exDate": "除息日",
  "fundamentals.equity": "股本变动",
  "fundamentals.totalShares": "总股本",
  "fundamentals.changeReason": "变动原因",
  "valuation.peTotal": "PE（总股本）",
  "valuation.peCalc": "PE（计算用股本）",
  "valuation.dividendTotal": "股息率（总股本）",
  "valuation.dividendCalc": "股息率（计算用股本）",
  "valuation.asOf": "截至",
  "valuation.emptyHint": "中证没有这个指数的估值文件。",
  "valuation.errorHint": "指数估值暂时取不到。",
  "valuation.notIndex": "这个标的不是指数。",
  "section.valuation": "指数估值",
  "valuation.hsi": "恒生指数",
  "valuation.hstech": "恒生科技",
  "valuation.spx": "标普500",
  "valuation.ixic": "纳斯达克",
  "valuation.csi300": "沪深300",
  "valuation.sse50": "上证50",
  "valuation.csi500": "中证500",
  "valuation.title": "指数估值",
  "valuation.peTtmShort": "PE-TTM",
  "valuation.percentile10y": "10 年分位",
  "valuation.noValue": "—",
  "valuation.peTtm": "PE-TTM",
  "valuation.pb": "PB",
  "valuation.dividend": "股息率",
  "valuation.pePercentile": "PE 10 年分位",
  "valuation.pbPercentile": "PB 10 年分位",
  "valuation.dividendPercentile": "股息率 10 年分位",
  "valuation.marketCap": "总市值",
  "valuation.lixingerEmpty": "理杏仁没有这个指数的估值数据。",
  "detail.etfHoldings": "ETF 持仓",
  "etfHoldings.count": "{count} 只持仓",
  "etfHoldings.emptyHint": "这只 ETF 暂时没有持仓明细。",
  "etfHoldings.errorHint": "ETF 持仓暂时取不到。",
  "etfHoldings.notEtf": "这个标的不是 ETF。",
  "detail.ownership": "资金与股东",
  "ownership.dragon": "龙虎榜",
  "ownership.margin": "两融",
  "ownership.holders": "股东户数",
  "ownership.dividends": "分红送转",
  "ownership.block": "大宗交易",
  "ownership.date": "日期",
  "ownership.reason": "上榜原因",
  "ownership.net": "净买入",
  "ownership.financing": "融资余额",
  "ownership.securities": "融券余额",
  "ownership.total": "合计",
  "ownership.holderNum": "股东户数",
  "ownership.change": "环比",
  "ownership.bonus": "每股派息",
  "ownership.plan": "进度",
  "ownership.price": "成交价",
  "ownership.premium": "溢价",
  "ownership.amount": "成交额",
  "ownership.sectionError": "这一段暂时取不到。",
  "ownership.emptyHint": "这只股票没有资金与股东数据。",
  "ownership.errorHint": "资金与股东数据暂时取不到。",
  "ownership.notStock": "这个标的没有资金与股东数据。",
  "detail.research": "研报",
  "research.emptyHint": "这只股票暂时没有研报。",
  "research.errorHint": "研报暂时取不到。",
  "research.notStock": "这个标的没有研报。",
  "detail.fundFlow": "资金流",
  "fundFlow.latest": "最新",
  "fundFlow.date": "日期",
  "fundFlow.main": "主力净额",
  "fundFlow.pct": "主力占比",
  "fundFlow.super": "超大单",
  "fundFlow.large": "大单",
  "fundFlow.emptyHint": "这只标的没有资金流数据。",
  "fundFlow.errorHint": "资金流暂时取不到。",
  "fundFlow.notStock": "这个标的没有资金流。",
  "detail.sectors": "所属板块",
  "sectors.notStock": "这个标的没有所属板块。",
  "sectors.emptyHint": "东财没有返回所属板块。",
  "sectors.errorHint": "所属板块暂时取不到。",
  "sectors.open": "打开板块 {name}",
  "detail.constituents": "成分股",
  "constituents.count": "{count} 只成分股",
  "constituents.openRow": "打开 {name}（{code}）详情",
  "constituents.listName": "名称 / 代码",
  "constituents.weight": "权重",
  "constituents.price": "现价",
  "constituents.amount": "成交额",
  "constituents.noQuote": "暂无报价",
  "constituents.search": "搜索名称或代码",
  "constituents.searchAria": "在成分股里搜索",
  "constituents.noMatch": "没有匹配的标的",
  "constituents.loadMore": "加载更多",
  "constituents.emptyHint": "这个指数这次没有返回成分名单。",
  "constituents.errorHint": "成分名单暂时取不到。",
  "constituents.notIndex": "这个标的不是 A 股指数。",
  "constituents.official": "官方",
  "constituents.sh": "沪",
  "constituents.sz": "深",
  "constituents.bj": "京",
  "constituents.us": "美",
  "error.rate-limited": "数据源限速，稍后重试",
  "error.not-covered": "这个数据源没有这项数据",
  "error.upstream-error": "数据源暂时不可用",
  "error.timeout": "还没有收到数据",
  "error.down": "连接已断开，正在重试",
  "error.bad-request": "请求参数不被接受",
  "error.unknown": "暂时无法加载",
  "chart.aria": "{name}分时",
  "trends.unavailable": "分时不可用",
  "emptyCard.title": "这一页还没有数据",
  "emptyCard.body": "行情由数据源插件供数：A股/ETF、加密、预测市场开箱即用；美股要 FMP Key，港股要长桥凭据。",
  "emptyCard.closedTitle": "当前休市",
  "emptyCard.closedBody": "现在不是 A 股交易时段，也没有可显示的上次数据；开盘后会自动更新。",
  "emptyCard.action": "让引导检查数据源"
};

// src/client/i18n.ts
var NAMESPACE = "dsh-invest-market";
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
function boundTranslate(face, namespace = NAMESPACE) {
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
  const listeners2 = /* @__PURE__ */ new Set();
  return {
    subscribe(listener) {
      listeners2.add(listener);
      return () => {
        listeners2.delete(listener);
      };
    },
    getSnapshot: () => face,
    set(next) {
      if (next === face) return;
      face = next;
      for (const listener of [...listeners2]) {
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

// src/client/components/modules/shared.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
function useLocale(source) {
  const face = (0, import_react5.useSyncExternalStore)(source.subscribe, source.getSnapshot, source.getSnapshot);
  const active = face?.getSnapshot().active ?? DEFAULT_LOCALE;
  return { t: boundTranslate(face, NAMESPACE), locale: active };
}
function listOf(value3) {
  return Array.isArray(value3) ? value3 : [];
}
function toneClass(tone) {
  return `is-${tone}`;
}
var ERROR_CODES = /* @__PURE__ */ new Set([
  "rate-limited",
  "not-covered",
  "upstream-error",
  "timeout",
  "down",
  "bad-request",
  "unknown"
]);
function errorText(t, code, message) {
  return ERROR_CODES.has(code) ? t(`error.${code}`) : message;
}
function Chip({ spec }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `dsh-invest-market-chip is-${spec.tone}`, title: spec.title, children: spec.label });
}
function dataChip(t, state, locale) {
  switch (state.status) {
    case "loading":
      return { tone: "loading", label: t("state.loading") };
    case "error":
      return { tone: "error", label: t("state.error"), title: state.message };
    case "empty":
      return { tone: "empty", label: t("state.empty") };
    case "ready":
      if (state.cached) {
        return {
          tone: "cached",
          label: t("state.cached"),
          title: t("state.cachedHint", { time: formatClock(state.asOf, locale) })
        };
      }
      if (state.stale) return { tone: "stale", label: t("state.staleChip"), title: t("state.stale") };
      return void 0;
  }
}
function phaseChip(t, phase) {
  if (!isQuietPhase(phase)) return void 0;
  if (phase === "closed") return { tone: "closed", label: t("state.closed") };
  if (phase === "break") return { tone: "closed", label: t("status.break") };
  if (phase === "preopen") return { tone: "closed", label: t("status.preopen") };
  return void 0;
}
function maybeChip(spec) {
  return spec === void 0 ? [] : [spec];
}
function RetryNotice({ t, retry }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-invest-market-notice", role: "alert", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-notice-text", children: t("state.error") }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dsh-invest-market-text-button", onClick: retry, children: t("state.retry") })
  ] });
}
function SkeletonRows({ rows = 3 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "dsh-invest-market-skeleton-rows", "aria-hidden": "true", children: Array.from({ length: rows }, (_, index) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-skeleton-row" }, index)) });
}
function EmptyState({ t, closed }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-invest-market-empty", role: "status", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-empty-detail", children: closed ? t("state.emptyClosed") : t("state.emptyHint") })
  ] });
}
function EmptyCard(props) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-invest-market-empty-card", role: "status", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: props.title }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { children: props.body }),
    props.onAction === void 0 || props.actionLabel === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dsh-invest-market-empty-card-action", onClick: props.onAction, children: props.actionLabel })
  ] });
}
function SectionBody(props) {
  const { state, t, closed, skeleton, children } = props;
  if (state.status === "loading") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-invest-market-loading", "aria-busy": "true", "aria-label": t("state.loading"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-sr-only", children: t("state.loading") }),
      skeleton ?? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(SkeletonRows, {})
    ] });
  }
  if (state.status === "error") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-invest-market-notice", role: "alert", title: state.message, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-notice-text", children: t("state.error") }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-notice-detail", children: errorText(t, state.code, state.message) }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dsh-invest-market-text-button", onClick: state.retry, children: t("state.retry") })
    ] });
  }
  if (state.status === "empty") {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(EmptyState, { t, closed });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_jsx_runtime2.Fragment, { children: children(state.value) });
}
function Section(props) {
  const chips = props.chips ?? [];
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "section",
    {
      className: "dsh-invest-market-section",
      "data-section": props.kind,
      "aria-label": props.title,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-invest-market-section-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("h3", { className: "dsh-invest-market-section-title", children: props.title }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-section-rule", "aria-hidden": "true" }),
          chips.length === 0 && props.retry === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-invest-market-chips", children: [
            chips.map((chip) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Chip, { spec: chip }, `${chip.tone}:${chip.label}`)),
            props.retry === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dsh-invest-market-chip is-action", onClick: props.retry.onClick, children: props.retry.label })
          ] })
        ] }),
        props.children
      ]
    }
  );
}
function Card(props) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "div",
    {
      className: `dsh-invest-market-card${props.className === void 0 ? "" : ` ${props.className}`}`,
      "data-module": props.module,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "dsh-invest-market-card-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("h4", { className: "dsh-invest-market-card-title", children: [
            props.tone === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `dsh-invest-market-card-dot ${toneClass(props.tone)}`, "aria-hidden": "true" }),
            props.title
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-invest-market-chips", children: [
            props.chips?.map((chip) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Chip, { spec: chip }, `${chip.tone}:${chip.label}`)),
            props.retry === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("button", { type: "button", className: "dsh-invest-market-chip is-action", onClick: props.retry, children: props.t("state.retry") })
          ] })
        ] }),
        props.children
      ]
    }
  );
}
function retryActionOf(t, state) {
  if (state.status !== "ready" || !state.cached && !state.stale) return void 0;
  return { label: t("state.retry"), onClick: state.retry };
}
function latestAsOf(states) {
  let latest;
  for (const state of states) {
    if (state.status !== "ready") continue;
    latest = latest === void 0 ? state.asOf : Math.max(latest, state.asOf);
  }
  return latest;
}
function useReportDataTime(states, report) {
  const latest = latestAsOf(states);
  const ref = (0, import_react5.useRef)(report);
  ref.current = report;
  (0, import_react5.useEffect)(() => {
    ref.current?.(latest);
  }, [latest]);
}
function Row(props) {
  const { onOpen, heat } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
    "li",
    {
      className: `dsh-invest-market-row${onOpen === void 0 ? "" : " is-clickable"}`,
      ...onOpen === void 0 ? {} : {
        role: "button",
        tabIndex: 0,
        "aria-label": props.openLabel,
        onClick: onOpen,
        onKeyDown: (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onOpen();
        }
      },
      children: [
        heat === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
          "span",
          {
            className: `dsh-invest-market-heat-bar ${toneClass(props.tone)}`,
            style: { width: `${Math.max(0, Math.min(1, heat)) * 100}%` },
            "aria-hidden": "true"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `dsh-invest-market-rank${props.rank === 1 ? ` ${toneClass(props.tone)}` : ""}`, children: props.rank }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-invest-market-identity", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-name", children: props.name }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "dsh-invest-market-code", children: props.code })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "dsh-invest-market-value", children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `dsh-invest-market-primary ${toneClass(props.tone)}`, children: props.primary }),
          props.secondary === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: `dsh-invest-market-secondary${props.secondaryTone === void 0 ? "" : ` ${toneClass(props.secondaryTone)}`}`, children: props.secondary })
        ] })
      ]
    }
  );
}

// src/client/components/modules/breadth.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function BreadthBody(props) {
  const { value: value3, t, locale, closed } = props;
  const rising = Number.isFinite(value3.rising) ? value3.rising : 0;
  const falling = Number.isFinite(value3.falling) ? value3.falling : 0;
  const flat = Number.isFinite(value3.flat) ? value3.flat : 0;
  const total = rising + falling + flat;
  if (total <= 0) return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(EmptyState, { t, closed });
  const width = (count) => `${count / total * 100}%`;
  const ratio = falling > 0 ? (rising / falling).toFixed(2) : "—";
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
    "div",
    {
      className: "dsh-invest-market-breadth",
      role: "img",
      "aria-label": `${t("breadth.label")}: ${t("breadth.rising")} ${formatCount(rising, locale)}, ${t("breadth.falling")} ${formatCount(falling, locale)}, ${t("breadth.flat")} ${formatCount(flat, locale)}`,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-invest-market-breadth-figures", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dsh-invest-market-breadth-figure is-up", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: formatCount(rising, locale) }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("breadth.rising") })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "dsh-invest-market-breadth-figure is-down", children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { children: formatCount(falling, locale) }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: t("breadth.falling") })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-invest-market-breadth-track", "aria-hidden": "true", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-invest-market-breadth-seg is-up", style: { width: width(rising) } }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-invest-market-breadth-seg is-flat", style: { width: width(flat) } }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "dsh-invest-market-breadth-seg is-down", style: { width: width(falling) } })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "dsh-invest-market-breadth-foot", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { children: [
            t("breadth.flat"),
            " ",
            formatCount(flat, locale)
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { children: [
            t("breadth.ratio", { ratio }),
            " · ",
            t("breadth.total", { count: formatCount(total, locale) })
          ] })
        ] })
      ]
    }
  );
}

// src/client/components/modules/capital-flow.tsx
var import_jsx_runtime4 = require("react/jsx-runtime");
function CapitalFlowList(props) {
  const rows = listOf(props.value.rows);
  if (rows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(EmptyState, { t: props.t, closed: props.closed });
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("ul", { className: "dsh-invest-market-rows", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    Row,
    {
      rank: index + 1,
      name: row.name,
      code: row.ticker,
      tone: toneOf(row.mainNet),
      primary: formatAmount(row.mainNet, props.locale),
      secondary: formatPct(row.mainPct),
      secondaryTone: toneOf(row.mainPct),
      ...props.onOpenInstrument === void 0 || !/^\d{6}$/.test(row.ticker) ? {} : {
        openLabel: props.t("instrument.open", { name: row.name }),
        onOpen: () => {
          props.onOpenInstrument?.({
            instrumentId: `tencent:${row.ticker}`,
            template: "stock",
            name: row.name,
            price: row.price,
            changePct: row.changePct
          });
        }
      }
    },
    row.ticker
  )) });
}

// src/client/components/modules/hot-sectors.tsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function HotSectorList(props) {
  const rows = listOf(props.value.rows);
  if (rows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(EmptyState, { t: props.t, closed: props.closed });
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("ul", { className: "dsh-invest-market-rows", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    Row,
    {
      rank: index + 1,
      name: row.name,
      code: row.code,
      tone: toneOf(row.changePct),
      primary: formatPct(row.changePct),
      secondary: row.leader ?? (row.inflow === void 0 ? void 0 : formatAmount(row.inflow, props.locale)),
      ...props.onOpenInstrument === void 0 || !/^BK\d{4}$/.test(row.code) ? {} : {
        openLabel: props.t("instrument.open", { name: row.name }),
        onOpen: () => {
          props.onOpenInstrument?.({
            instrumentId: `eastmoney.board:${row.code}`,
            template: "market:board",
            assetClass: "index",
            name: row.name,
            changePct: row.changePct
          });
        }
      }
    },
    row.code
  )) });
}

// src/client/components/modules/hotspots.tsx
var import_jsx_runtime6 = require("react/jsx-runtime");
var HOTSPOT_GROUPS = ["industry", "concept"];
function HotspotsGrid(props) {
  const { value: value3, t, retry, closed } = props;
  const unavailable = listOf(value3.unavailable);
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "dsh-invest-market-hotspots", children: HOTSPOT_GROUPS.map((group) => {
    const missing = unavailable.includes(group);
    const rows = listOf(value3[group]);
    const peak = rows.reduce((max, row) => Math.max(max, Math.abs(row.changePct)), 0);
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Card, { module: group, title: t(`hotspots.${group}`), t, children: missing ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(RetryNotice, { t, retry }) : rows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(EmptyState, { t, closed }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("ul", { className: "dsh-invest-market-rows is-heat", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      Row,
      {
        rank: index + 1,
        name: row.name,
        code: row.code,
        tone: toneOf(row.changePct),
        primary: formatPct(row.changePct),
        heat: peak > 0 ? Math.sqrt(Math.abs(row.changePct) / peak) : 0,
        ...props.onOpenInstrument === void 0 || !/^BK\d{4}$/.test(row.code) ? {} : {
          openLabel: t("instrument.open", { name: row.name }),
          onOpen: () => {
            props.onOpenInstrument?.({
              instrumentId: `eastmoney.board:${row.code}`,
              template: "market:board",
              assetClass: "index",
              name: row.name,
              ...row.price === void 0 ? {} : { price: row.price },
              changePct: row.changePct
            });
          }
        }
      },
      row.code
    )) }) }, group);
  }) });
}

// src/client/components/sparkline.tsx
var import_jsx_runtime7 = require("react/jsx-runtime");
var WIDTH = 240;
var HEIGHT = 56;
var PAD = 4;
function pointsOf(values, min, max) {
  const span = max - min;
  return values.map((value3, index) => {
    const x = values.length <= 1 ? WIDTH / 2 : PAD + index / (values.length - 1) * (WIDTH - PAD * 2);
    const ratio = span <= 0 ? 0.5 : (value3 - min) / span;
    const y = HEIGHT - PAD - ratio * (HEIGHT - PAD * 2);
    return [x, y];
  });
}
function pathOf(points) {
  return points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
}
function areaOf(points) {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === void 0 || last === void 0) return "";
  const line = points.map(([x, y]) => `L ${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  return `M ${first[0].toFixed(2)},${HEIGHT} ${line} L ${last[0].toFixed(2)},${HEIGHT} Z`;
}
function Sparkline(props) {
  const { points, averages, baseline, label, tone, area } = props;
  if (points.length < 2) {
    return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "dsh-invest-market-chart-empty", "aria-hidden": "true" });
  }
  const values = [
    ...points,
    ...averages ?? [],
    ...baseline === void 0 || !Number.isFinite(baseline) ? [] : [baseline]
  ];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "dsh-invest-market-chart-empty", "aria-hidden": "true" });
  }
  if (max - min < 1e-9) {
    min -= 1;
    max += 1;
  }
  const baselineY = baseline === void 0 || !Number.isFinite(baseline) ? void 0 : HEIGHT - PAD - (baseline - min) / (max - min) * (HEIGHT - PAD * 2);
  const pricePoints = pointsOf(points, min, max);
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
    "svg",
    {
      className: `dsh-invest-market-chart is-${tone}${area === true ? " is-area" : ""}`,
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      preserveAspectRatio: "none",
      role: "img",
      "aria-label": label,
      children: [
        area === true ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("path", { className: "dsh-invest-market-chart-area", d: areaOf(pricePoints) }) : null,
        baselineY === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "line",
          {
            className: "dsh-invest-market-chart-baseline",
            x1: PAD,
            x2: WIDTH - PAD,
            y1: baselineY,
            y2: baselineY,
            vectorEffect: "non-scaling-stroke"
          }
        ),
        averages !== void 0 && averages.length >= 2 ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "polyline",
          {
            className: "dsh-invest-market-chart-average",
            points: pathOf(pointsOf(averages, min, max)),
            fill: "none",
            vectorEffect: "non-scaling-stroke"
          }
        ) : null,
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
          "polyline",
          {
            className: "dsh-invest-market-chart-price",
            points: pathOf(pricePoints),
            fill: "none",
            vectorEffect: "non-scaling-stroke"
          }
        )
      ]
    }
  );
}

// src/client/components/modules/index-board.tsx
var import_jsx_runtime8 = require("react/jsx-runtime");
var INDEX_IDS = ["sse", "szse", "chinext", "star50"];
function IndexTile(props) {
  const { id, quote, trend, unavailable, trendPending, t, locale, onOpen } = props;
  const missing = quote === void 0 || unavailable;
  const tone = toneOf(quote?.changePct);
  const open = onOpen === void 0 || quote === void 0 || missing ? void 0 : () => {
    onOpen(quote);
  };
  const className = `dsh-invest-market-index${missing ? " is-unavailable" : ""}${open === void 0 ? "" : " is-clickable"}`;
  const content = /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)(import_jsx_runtime8.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "dsh-invest-market-index-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-invest-market-index-name", children: t(`index.${id}`) }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: `dsh-invest-market-index-pct ${toneClass(tone)}`, children: quote === void 0 ? "—" : formatPct(quote.changePct) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: `dsh-invest-market-index-price ${toneClass(tone)}`, children: quote === void 0 ? "—" : formatPrice(quote.price, locale) }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-invest-market-index-spark", children: missing ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-invest-market-index-spark-empty", children: t("state.unavailable") }) : trend !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      Sparkline,
      {
        points: trend.points,
        averages: trend.averages,
        baseline: trend.previousClose,
        label: t("chart.aria", { name: t(`index.${id}`) }),
        tone,
        area: true
      }
    ) : trendPending ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-invest-market-index-spark-pending", "aria-hidden": "true" }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "dsh-invest-market-index-spark-empty", children: t("trends.unavailable") }) })
  ] });
  if (open === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className, title: missing ? t("state.unavailable") : void 0, children: content });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
    "button",
    {
      type: "button",
      className,
      "aria-label": t("instrument.open", { name: t(`index.${id}`) }),
      onClick: open,
      children: content
    }
  );
}
function IndexBoard(props) {
  const { quotes, unavailable, trends, trendsLoading, t, locale } = props;
  const series = listOf(trends?.series);
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "dsh-invest-market-indices", children: INDEX_IDS.map((id) => {
    const trend = series.find((one) => one.id === id);
    const points = listOf(trend?.points);
    return /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
      IndexTile,
      {
        id,
        quote: quotes.find((one) => one.id === id),
        trend: points.length < 2 || trend === void 0 ? void 0 : {
          points: points.map((one) => one.price),
          averages: points.map((one) => one.averagePrice),
          previousClose: trend.previousClose
        },
        unavailable: unavailable.includes(id),
        trendPending: trendsLoading,
        t,
        locale,
        ...props.onOpen === void 0 ? {} : { onOpen: (quote) => {
          props.onOpen?.(id, quote);
        } }
      },
      id
    );
  }) });
}

// src/client/components/modules/limit-up.tsx
var import_jsx_runtime9 = require("react/jsx-runtime");
function LimitUpItem(props) {
  const { row, rank, t, onOpen } = props;
  const meta = [
    row.time === void 0 ? void 0 : formatMarketTime(row.time),
    row.reason ?? row.industry
  ].filter((one) => one !== void 0 && one !== "");
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
    "li",
    {
      className: `dsh-invest-market-limit-up-row${onOpen === void 0 ? "" : " is-clickable"}`,
      ...onOpen === void 0 ? {} : {
        role: "button",
        tabIndex: 0,
        "aria-label": props.openLabel,
        onClick: onOpen,
        onKeyDown: (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onOpen();
        }
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-invest-market-rank", children: rank }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "dsh-invest-market-identity", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "dsh-invest-market-limit-up-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-invest-market-name", children: row.name }),
            row.streak === void 0 || row.streak < 2 ? null : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-invest-market-limit-up-streak", children: t("limitUp.streak", { count: row.streak }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-invest-market-code", children: [row.ticker, ...meta].join(" · ") })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "dsh-invest-market-primary is-up", children: formatPct(row.changePct) })
      ]
    }
  );
}
function LimitUpBoard(props) {
  const { value: value3, t, locale, closed } = props;
  const rows = listOf(value3.rows);
  if (rows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(EmptyState, { t, closed });
  const count = Number.isFinite(value3.count) && value3.count >= rows.length ? value3.count : rows.length;
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "dsh-invest-market-limit-up", children: [
    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("p", { className: "dsh-invest-market-limit-up-count", children: t("limitUp.count", { count: formatCount(count, locale) }) }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("ul", { className: "dsh-invest-market-rows is-limit-up", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
      LimitUpItem,
      {
        row,
        rank: index + 1,
        t,
        ...props.onOpenInstrument === void 0 || !/^\d{6}$/.test(row.ticker) ? {} : {
          openLabel: t("instrument.open", { name: row.name }),
          onOpen: () => {
            props.onOpenInstrument?.({
              instrumentId: `tencent:${row.ticker}`,
              template: "stock",
              name: row.name,
              price: row.price,
              changePct: row.changePct
            });
          }
        }
      },
      row.ticker
    )) })
  ] });
}

// src/client/components/modules/movers.tsx
var import_jsx_runtime10 = require("react/jsx-runtime");
var MOVER_SECTIONS = ["gainers", "losers", "netInflow", "netOutflow"];
var MOVER_TONE = {
  gainers: "up",
  losers: "down",
  netInflow: "up",
  netOutflow: "down"
};
function MoverList(props) {
  const { rows, section, t, locale, closed, onOpenInstrument } = props;
  const safeRows = listOf(rows);
  if (safeRows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(EmptyState, { t, closed });
  const flow = section === "netInflow" || section === "netOutflow";
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("ul", { className: "dsh-invest-market-rows", children: safeRows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
    Row,
    {
      rank: index + 1,
      name: row.name,
      code: row.ticker,
      tone: flow ? MOVER_TONE[section] : toneOf(row.changePct),
      primary: flow ? row.netInflow === void 0 ? "—" : formatAmount(row.netInflow, locale) : formatPct(row.changePct),
      secondary: flow ? formatPct(row.changePct) : formatPrice(row.price, locale),
      ...flow ? { secondaryTone: toneOf(row.changePct) } : {},
      ...onOpenInstrument === void 0 || !/^\d{6}$/.test(row.ticker) ? {} : {
        openLabel: t("instrument.open", { name: row.name }),
        onOpen: () => {
          onOpenInstrument({
            instrumentId: `tencent:${row.ticker}`,
            template: "stock",
            name: row.name,
            price: row.price,
            changePct: row.changePct
          });
        }
      }
    },
    row.ticker
  )) });
}
function MoversGrid(props) {
  const { value: value3, t, locale, retry, closed, onOpenInstrument } = props;
  const unavailable = listOf(value3.unavailable);
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "dsh-invest-market-movers", children: MOVER_SECTIONS.map((section) => {
    const missing = unavailable.includes(section);
    return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      Card,
      {
        module: section,
        title: t(`movers.${section}`),
        tone: MOVER_TONE[section],
        t,
        children: missing ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(RetryNotice, { t, retry }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
          MoverList,
          {
            rows: value3[section],
            section,
            t,
            locale,
            closed,
            ...onOpenInstrument === void 0 ? {} : { onOpenInstrument }
          }
        )
      },
      section
    );
  }) });
}

// src/client/components/modules/turnover.tsx
var import_jsx_runtime11 = require("react/jsx-runtime");
function TurnoverBody(props) {
  const { value: value3, t, locale, closed } = props;
  const points = listOf(value3.points).filter((one) => one !== null && typeof one === "object");
  const latest = points.at(-1);
  if (latest === void 0) return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(EmptyState, { t, closed });
  const previous = points.at(-2);
  const changePct = previous !== void 0 && previous.amount > 0 ? (latest.amount - previous.amount) / previous.amount * 100 : null;
  const maxSeries = points.reduce((max, one) => Math.max(max, one.amount), 0);
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-invest-market-turnover", children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-invest-market-turnover-main", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-invest-market-turnover-amount", children: formatAmount(latest.amount, locale) }),
      changePct === null ? null : /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        "span",
        {
          className: `dsh-invest-market-turnover-change ${toneClass(toneOf(changePct))}`,
          title: t("turnover.change"),
          children: formatPct(changePct)
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "dsh-invest-market-turnover-meta", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { children: t("turnover.latestDay", { date: latest.date }) }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { children: [
        t("turnover.previousDay"),
        " ",
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { children: previous === void 0 ? "—" : formatAmount(previous.amount, locale) })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "dsh-invest-market-turnover-series", "aria-hidden": "true", children: points.map((one, index) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "dsh-invest-market-turnover-bar-wrap", children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        "span",
        {
          className: `dsh-invest-market-turnover-bar${index === points.length - 1 ? " is-latest" : ""}`,
          style: { height: maxSeries > 0 ? `${Math.max(6, one.amount / maxSeries * 100)}%` : "6%" }
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "dsh-invest-market-turnover-bar-label", children: formatDay(one.date) })
    ] }, one.date)) }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("p", { className: "dsh-invest-market-hint", children: t("turnover.caveat") })
  ] });
}

// src/client/components/modules/valuation.tsx
var import_jsx_runtime12 = require("react/jsx-runtime");
function PercentileBar({ value: value3 }) {
  const clamped = Math.max(0, Math.min(100, value3));
  const tone = clamped <= 30 ? "is-cheap" : clamped >= 70 ? "is-rich" : "";
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "dsh-invest-market-percentile", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: `dsh-invest-market-percentile-fill ${tone}`, style: { width: `${clamped}%` } }) });
}
function ValuationBody(props) {
  const { value: value3, t, locale } = props;
  const hasAny = value3.peTtm !== void 0 || value3.pb !== void 0 || value3.dividendYieldPercent !== void 0;
  if (!hasAny) {
    return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("p", { className: "dsh-invest-market-valuation-empty", children: t("valuation.emptyHint") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("dl", { className: "dsh-invest-market-valuation", children: [
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dsh-invest-market-valuation-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("dt", { children: t("valuation.peTtm") }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("dd", { children: [
        value3.peTtm === void 0 ? t("valuation.noValue") : value3.peTtm.toFixed(2),
        value3.peTtmPercentile10y === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "dsh-invest-market-valuation-pct", children: [
          t("valuation.percentile10y"),
          " ",
          formatCount(value3.peTtmPercentile10y, locale),
          "%"
        ] })
      ] }),
      value3.peTtmPercentile10y === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(PercentileBar, { value: value3.peTtmPercentile10y })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dsh-invest-market-valuation-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("dt", { children: t("valuation.pb") }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("dd", { children: [
        value3.pb === void 0 ? t("valuation.noValue") : value3.pb.toFixed(2),
        value3.pbPercentile10y === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "dsh-invest-market-valuation-pct", children: [
          t("valuation.percentile10y"),
          " ",
          formatCount(value3.pbPercentile10y, locale),
          "%"
        ] })
      ] }),
      value3.pbPercentile10y === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(PercentileBar, { value: value3.pbPercentile10y })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dsh-invest-market-valuation-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("dt", { children: t("valuation.dividend") }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("dd", { children: value3.dividendYieldPercent === void 0 ? t("valuation.noValue") : formatPct(value3.dividendYieldPercent) })
    ] }),
    value3.asOf === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "dsh-invest-market-valuation-asof", children: [
      t("valuation.asOf"),
      " ",
      value3.asOf
    ] })
  ] });
}
function ValuationSection(props) {
  const { title, cards, t, locale } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "dsh-invest-market-valuations", "aria-label": title, children: cards.map(({ spec, state }) => /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
    Card,
    {
      module: `valuation-${spec.id}`,
      title: t(spec.labelKey),
      t,
      chips: maybeChip(dataChip(t, state, locale)),
      retry: retryActionOf(t, state)?.onClick,
      children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(SectionBody, { state, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(SkeletonRows, { rows: 3 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(ValuationBody, { value: value3, t, locale }) })
    },
    spec.id
  )) });
}
function IndexValuationPair(props) {
  const { specs, data, cache, nonce, localeSource: localeSource2 } = props;
  const first = useDataset(
    data,
    "lixinger:index-fundamental",
    { market: specs[0].market, index: specs[0].index },
    nonce,
    cache
  );
  const second = useDataset(
    data,
    "lixinger:index-fundamental",
    { market: specs[1].market, index: specs[1].index },
    nonce,
    cache
  );
  const { t, locale } = useLocale(localeSource2);
  const visible = [first, second].some((one) => one.status === "loading" || one.status === "ready");
  if (!visible) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Section, { kind: "valuation", title: t("section.valuation"), children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
    ValuationSection,
    {
      title: t("section.valuation"),
      cards: [
        { spec: specs[0], state: first },
        { spec: specs[1], state: second }
      ],
      t,
      locale
    }
  ) });
}

// src/client/tabs/a-share-tab.tsx
var import_jsx_runtime13 = require("react/jsx-runtime");
var VALUATIONS = [
  { id: "csi300", labelKey: "valuation.csi300", market: "cn", index: "000300" },
  { id: "sse50", labelKey: "valuation.sse50", market: "cn", index: "000016" },
  { id: "csi500", labelKey: "valuation.csi500", market: "cn", index: "000905" }
];
var SEGMENTS = [
  { id: "market", titleKey: "aShare.segment.market" },
  { id: "sectors", titleKey: "aShare.segment.sectors" },
  { id: "stocks", titleKey: "aShare.segment.stocks" }
];
function AShareTab(props) {
  const { data, cache, nonce, localeSource: localeSource2 } = props;
  const { t, locale } = useLocale(localeSource2);
  const now = props.now ?? (() => Date.now());
  const [segment, setSegment] = (0, import_react6.useState)("market");
  const marketPrefs = useModulePrefs("a-share/market");
  const sectorPrefs = useModulePrefs("a-share/sectors");
  const stockPrefs = useModulePrefs("a-share/stocks");
  const indices = useDataset(data, SCENE_A_SHARE_INDICES, void 0, nonce, cache, { enabled: marketPrefs.enabled("a.indices") });
  const trends = useDataset(data, "eastmoney:trends", void 0, nonce, cache, { enabled: marketPrefs.enabled("a.indices") });
  const breadth = useDataset(data, SCENE_BREADTH, void 0, nonce, cache, { enabled: marketPrefs.enabled("a.pulse") });
  const turnover = useDataset(data, "tencent:turnover", TURNOVER_PARAMS, nonce, cache, { enabled: marketPrefs.enabled("a.pulse") });
  const capital = useDataset(data, "eastmoney:capital-flow", CAPITAL_FLOW_PARAMS, nonce, cache, { enabled: marketPrefs.enabled("a.capital") });
  const limitUp = useDataset(data, "eastmoney:limit-up", LIMIT_UP_PARAMS, nonce, cache, { enabled: stockPrefs.enabled("a.limit-up") });
  const movers = useDataset(data, "eastmoney:movers", MOVERS_PARAMS, nonce, cache, { enabled: stockPrefs.enabled("a.movers") });
  const hotspots = useDataset(data, "eastmoney:hotspots", HOTSPOTS_PARAMS, nonce, cache, { enabled: sectorPrefs.enabled("a.hotspots") });
  const hotSectors = useDataset(data, "eastmoney:hot-sectors", HOT_SECTORS_PARAMS, nonce, cache, { enabled: sectorPrefs.enabled("a.hot-sectors") });
  const valuationEnabled = marketPrefs.enabled("a.valuation");
  const valuation300 = useDataset(
    data,
    "lixinger:index-fundamental",
    { market: "cn", index: "000300" },
    nonce,
    cache,
    { enabled: valuationEnabled }
  );
  const valuation50 = useDataset(
    data,
    "lixinger:index-fundamental",
    { market: "cn", index: "000016" },
    nonce,
    cache,
    { enabled: valuationEnabled }
  );
  const valuation500 = useDataset(
    data,
    "lixinger:index-fundamental",
    { market: "cn", index: "000905" },
    nonce,
    cache,
    { enabled: valuationEnabled }
  );
  const states = [
    indices,
    trends,
    breadth,
    turnover,
    capital,
    limitUp,
    movers,
    hotspots,
    hotSectors,
    valuation300,
    valuation50,
    valuation500
  ];
  useReportDataTime(states, props.onDataTime);
  const reported = indices.status === "ready" ? indices.value.marketStatus : void 0;
  const phase = resolveMarketPhase(isMarketStatus(reported) ? reported : void 0, now());
  const quiet = isQuietPhase(phase);
  const quietChip = phaseChip(t, phase);
  const allEmpty = states.every((one) => one.status === "empty");
  const valuationVisible = [valuation300, valuation50, valuation500].some((one) => one.status === "loading" || one.status === "ready");
  const chipsFor = (state) => maybeChip(dataChip(t, state, locale));
  const trendRetry = trends.status === "error" ? { label: t("state.retry"), onClick: trends.retry } : void 0;
  const indexChips = trends.status === "error" ? [...chipsFor(indices), { tone: "error", label: t("trends.unavailable") }] : chipsFor(indices);
  const openStock = props.onOpenInstrument === void 0 ? {} : { onOpenInstrument: props.onOpenInstrument };
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "dsh-invest-market-page", children: [
    quietChip === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("p", { className: "dsh-invest-market-phase-note", role: "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: `dsh-invest-market-chip is-${quietChip.tone}`, children: quietChip.label }),
      t("state.closedHint")
    ] }),
    allEmpty ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
      EmptyCard,
      {
        title: quiet ? t("emptyCard.closedTitle") : t("emptyCard.title"),
        body: quiet ? t("emptyCard.closedBody") : t("emptyCard.body"),
        actionLabel: t("emptyCard.action"),
        ...props.onRestartGuide === void 0 ? {} : { onAction: props.onRestartGuide }
      }
    ) : null,
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "dsh-invest-market-segments", role: "group", "aria-label": t("aShare.segments"), children: SEGMENTS.map((one) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
      "button",
      {
        type: "button",
        className: "dsh-invest-market-segment",
        "data-segment": one.id,
        "aria-pressed": segment === one.id,
        onClick: () => {
          setSegment(one.id);
        },
        children: t(one.titleKey)
      },
      one.id
    )) }),
    segment === "market" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: marketPrefs, id: "a.indices", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        Section,
        {
          kind: "indices",
          title: t("section.indices"),
          chips: indexChips,
          retry: retryActionOf(t, indices) ?? trendRetry,
          children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: indices, t, closed: quiet, skeleton: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SkeletonRows, { rows: 2 }), children: (value3) => {
            const quotes = Array.isArray(value3.quotes) ? value3.quotes : [];
            if (quotes.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(EmptyState, { t, closed: quiet });
            return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
              IndexBoard,
              {
                quotes,
                unavailable: Array.isArray(value3.unavailable) ? value3.unavailable : [],
                trends: trends.status === "ready" ? trends.value : void 0,
                trendsLoading: trends.status === "loading",
                t,
                locale,
                ...props.onOpenInstrument === void 0 ? {} : {
                  onOpen: (id, quote) => {
                    const ticker = quote.ticker === "" ? INDEX_TICKERS[id] : quote.ticker;
                    props.onOpenInstrument?.({
                      // 腾讯的指数 K 线（fqkline）对 sh000001 / sz399001 都可用；
                      // 东财 push2his 在部分网络下会 socket hang up，指数页就没图。
                      instrumentId: `tencent.index:${ticker}`,
                      template: "index",
                      assetClass: "index",
                      name: t(`index.${id}`),
                      price: quote.price,
                      changePct: quote.changePct
                    });
                  }
                }
              }
            );
          } })
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: marketPrefs, id: "a.pulse", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Section, { kind: "pulse", title: t("section.pulse"), children: /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "dsh-invest-market-pulse", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          Card,
          {
            module: "breadth",
            title: t("breadth.label"),
            t,
            chips: maybeChip(dataChip(t, breadth, locale)),
            retry: breadth.status === "ready" && (breadth.cached || breadth.stale) ? breadth.retry : void 0,
            children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: breadth, t, closed: quiet, children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(BreadthBody, { value: value3, t, locale, closed: quiet }) })
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          Card,
          {
            module: "turnover",
            title: t("turnover.label"),
            t,
            chips: maybeChip(dataChip(t, turnover, locale)),
            retry: turnover.status === "ready" && (turnover.cached || turnover.stale) ? turnover.retry : void 0,
            children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: turnover, t, closed: quiet, children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(TurnoverBody, { value: value3, t, locale, closed: quiet }) })
          }
        )
      ] }) }) }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: marketPrefs, id: "a.valuation", children: valuationVisible ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        Section,
        {
          kind: "valuation",
          title: t("section.valuation"),
          children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            ValuationSection,
            {
              title: t("section.valuation"),
              cards: [
                { spec: VALUATIONS[0], state: valuation300 },
                { spec: VALUATIONS[1], state: valuation50 },
                { spec: VALUATIONS[2], state: valuation500 }
              ],
              t,
              locale
            }
          )
        }
      ) : null }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: marketPrefs, id: "a.capital", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        Section,
        {
          kind: "capital-flow",
          title: t("section.capitalFlow"),
          chips: chipsFor(capital),
          retry: retryActionOf(t, capital),
          children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: capital, t, closed: quiet, skeleton: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SkeletonRows, { rows: 4 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(CapitalFlowList, { value: value3, t, locale, closed: quiet, ...openStock }) })
        }
      ) })
    ] }) : null,
    segment === "sectors" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: sectorPrefs, id: "a.hotspots", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        Section,
        {
          kind: "hotspots",
          title: t("section.hotspots"),
          chips: chipsFor(hotspots),
          retry: retryActionOf(t, hotspots),
          children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: hotspots, t, closed: quiet, skeleton: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SkeletonRows, { rows: 3 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(HotspotsGrid, { value: value3, t, retry: hotspots.retry, closed: quiet, ...openStock }) })
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: sectorPrefs, id: "a.hot-sectors", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        Section,
        {
          kind: "hot-sectors",
          title: t("section.hotSectors"),
          chips: chipsFor(hotSectors),
          retry: retryActionOf(t, hotSectors),
          children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: hotSectors, t, closed: quiet, skeleton: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SkeletonRows, { rows: 4 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(HotSectorList, { value: value3, t, locale, closed: quiet, ...openStock }) })
        }
      ) })
    ] }) : null,
    segment === "stocks" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: stockPrefs, id: "a.limit-up", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        Section,
        {
          kind: "limit-up",
          title: t("section.limitUp"),
          chips: chipsFor(limitUp),
          retry: retryActionOf(t, limitUp),
          children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: limitUp, t, closed: quiet, skeleton: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SkeletonRows, { rows: 4 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(LimitUpBoard, { value: value3, t, locale, closed: quiet, ...openStock }) })
        }
      ) }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModuleSlot, { prefs: stockPrefs, id: "a.movers", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        Section,
        {
          kind: "movers",
          title: t("section.movers"),
          chips: chipsFor(movers),
          retry: retryActionOf(t, movers),
          children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SectionBody, { state: movers, t, closed: quiet, skeleton: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SkeletonRows, { rows: 4 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(MoversGrid, { value: value3, t, locale, retry: movers.retry, closed: quiet, ...openStock }) })
        }
      ) })
    ] }) : null
  ] });
}

// src/client/tabs/all-categories-tab.tsx
var import_jsx_runtime14 = require("react/jsx-runtime");
function AllCategoriesTab(props) {
  const { t } = useLocale(props.localeSource);
  useReportDataTime([], props.onDataTime);
  const rows = props.categories.filter((one) => one.id !== "all");
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "dsh-invest-market-page", children: [
    /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("ul", { className: "dsh-invest-market-categories", "aria-label": t("tabs.label"), children: rows.map((category) => /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(
      "button",
      {
        type: "button",
        className: "dsh-invest-market-category-row",
        "data-category": category.id,
        "data-coverage": category.coverage,
        "aria-current": category.id === props.activeId ? "page" : void 0,
        onClick: () => {
          props.selectTab(category.id);
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dsh-invest-market-category-icon", "aria-hidden": "true", children: category.icon(18) }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("span", { className: "dsh-invest-market-category-main", children: [
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dsh-invest-market-category-title", children: t(category.titleKey) }),
            /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "dsh-invest-market-category-summary", children: t(category.summaryKey) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: `dsh-invest-market-category-badge is-${category.coverage}`, children: t(`coverage.${category.coverage}`) })
        ]
      }
    ) }, category.id)) }),
    /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("section", { className: "dsh-invest-market-provider-note", "aria-label": t("category.provider.title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("h3", { className: "dsh-invest-market-provider-note-title", children: t("category.provider.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("p", { className: "dsh-invest-market-provider-note-body", children: t("emptyCard.body") }),
      props.onRestartGuide === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(
        "button",
        {
          type: "button",
          className: "dsh-invest-market-empty-card-action",
          onClick: props.onRestartGuide,
          children: t("emptyCard.action")
        }
      )
    ] })
  ] });
}

// src/client/tabs/convertible-tab.tsx
var import_jsx_runtime15 = require("react/jsx-runtime");
function ConvertibleRows(props) {
  const { rows, t, locale, onOpenInstrument } = props;
  if (rows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(EmptyState, { t, closed: false });
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("ul", { className: "dsh-invest-market-rows", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
    Row,
    {
      rank: index + 1,
      name: row.name,
      code: row.code,
      tone: toneOf(row.changePct),
      primary: formatPct(row.changePct),
      secondary: row.amount === void 0 ? void 0 : formatAmount(row.amount, locale),
      ...onOpenInstrument === void 0 ? {} : {
        openLabel: t("instrument.open", { name: row.name }),
        onOpen: () => {
          onOpenInstrument({
            instrumentId: `sina:cb:${row.code}`,
            template: "market:quote",
            name: row.name,
            price: row.price,
            changePct: row.changePct
          });
        }
      }
    },
    row.code
  )) });
}
function ConvertibleTab(props) {
  const { data, cache, nonce, localeSource: localeSource2 } = props;
  const { t, locale } = useLocale(localeSource2);
  const prefs = useModulePrefs("convertible");
  const amount = useDataset(data, "sina:convertibles", CONVERTIBLE_AMOUNT_PARAMS, nonce, cache, { enabled: prefs.enabled("cb.amount") });
  const gainers = useDataset(data, "sina:convertibles", CONVERTIBLE_GAINERS_PARAMS, nonce, cache, { enabled: prefs.enabled("cb.gainers") });
  const losers = useDataset(data, "sina:convertibles", CONVERTIBLE_LOSERS_PARAMS, nonce, cache, { enabled: prefs.enabled("cb.losers") });
  const states = [amount, gainers, losers];
  useReportDataTime(states, props.onDataTime);
  const open = props.onOpenInstrument;
  const board = (title, module2, state) => /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
    Card,
    {
      module: module2,
      title,
      t,
      chips: maybeChip(dataChip(t, state, locale)),
      retry: retryActionOf(t, state)?.onClick,
      children: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(SectionBody, { state, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(SkeletonRows, { rows: 5 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(ConvertibleRows, { rows: listOf(value3.rows), t, locale, ...open === void 0 ? {} : { onOpenInstrument: open } }) })
    }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "dsh-invest-market-page", children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(Section, { kind: "convertibles", title: t("section.convertibles"), children: /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "dsh-invest-market-lists", children: [
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(ModuleSlot, { prefs, id: "cb.amount", children: board(t("convertible.byAmount"), "cb-amount", amount) }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(ModuleSlot, { prefs, id: "cb.gainers", children: board(t("convertible.gainers"), "cb-gainers", gainers) }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(ModuleSlot, { prefs, id: "cb.losers", children: board(t("convertible.losers"), "cb-losers", losers) })
    ] }) }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("section", { className: "dsh-invest-market-provider-note", "aria-label": t("category.provider.title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("h3", { className: "dsh-invest-market-provider-note-title", children: t("category.provider.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("p", { className: "dsh-invest-market-provider-note-body", children: t("convertible.note") })
    ] })
  ] });
}

// src/client/tabs/crypto-tab.tsx
var import_jsx_runtime16 = require("react/jsx-runtime");
function CoinRows(props) {
  const { rows, t, locale, onOpenInstrument } = props;
  if (rows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(EmptyState, { t, closed: false });
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("ul", { className: "dsh-invest-market-rows", children: rows.map((row, index) => {
    const symbol = row.symbol.toUpperCase();
    return /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
      Row,
      {
        rank: Number.isFinite(row.rank) && row.rank > 0 ? row.rank : index + 1,
        name: row.name,
        code: row.marketCap === void 0 ? symbol : `${symbol} · ${formatAmount(row.marketCap, locale)}`,
        tone: toneOf(row.changePct24h),
        primary: formatPrice(row.price, locale),
        secondary: formatPct(row.changePct24h),
        secondaryTone: toneOf(row.changePct24h),
        ...onOpenInstrument === void 0 ? {} : {
          openLabel: t("instrument.open", { name: row.name }),
          onOpen: () => {
            onOpenInstrument({
              instrumentId: `binance:${symbol}USDT`,
              // 装 Binance 时这里是带 K 线的个股模板；没装时核心会画「未覆盖」，
              // 报价与名称仍来自 quoteHint，不会因为缺一个 venue 整页空白。
              template: "stock",
              name: row.name,
              price: row.price,
              changePct: row.changePct24h
            });
          }
        }
      },
      row.id
    );
  }) });
}
function StatTile(props) {
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dsh-invest-market-stat", children: [
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "dsh-invest-market-stat-label", children: props.label }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: `dsh-invest-market-stat-value${props.tone === void 0 ? "" : ` is-${props.tone}`}`, children: props.value })
  ] });
}
function StatsStrip(props) {
  const { value: value3, t, locale } = props;
  const tone = value3.marketCapChangePct24h >= 0 ? "up" : "down";
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dsh-invest-market-stats", children: [
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(StatTile, { label: t("crypto.stats.cap"), value: formatAmount(value3.totalMarketCapUsd, locale) }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(StatTile, { label: t("crypto.stats.volume"), value: formatAmount(value3.totalVolumeUsd, locale) }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(StatTile, { label: t("crypto.stats.dominance"), value: `${value3.btcDominancePct.toFixed(1)}%` }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(StatTile, { label: t("crypto.stats.change"), value: formatPct(value3.marketCapChangePct24h), tone })
  ] });
}
function CryptoTab(props) {
  const { data, cache, nonce, localeSource: localeSource2 } = props;
  const { t, locale } = useLocale(localeSource2);
  const prefs = useModulePrefs("crypto");
  const stats = useDataset(data, "coingecko:global-stats", void 0, nonce, cache, { enabled: prefs.enabled("c.stats") });
  const cap = useDataset(data, SCENE_CRYPTO_TOP, COIN_MARKET_CAP_PARAMS, nonce, cache, { enabled: prefs.enabled("c.cap") });
  const volume = useDataset(data, SCENE_CRYPTO_TOP, COIN_VOLUME_PARAMS, nonce, cache, { enabled: prefs.enabled("c.volume") });
  const gainers = useDataset(data, SCENE_CRYPTO_TOP, COIN_GAINERS_PARAMS, nonce, cache, { enabled: prefs.enabled("c.gainers") });
  const losers = useDataset(data, SCENE_CRYPTO_TOP, COIN_LOSERS_PARAMS, nonce, cache, { enabled: prefs.enabled("c.losers") });
  const states = [stats, cap, volume, gainers, losers];
  useReportDataTime(states, props.onDataTime);
  const open = props.onOpenInstrument;
  const board = (title, module2, state) => /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
    Card,
    {
      module: module2,
      title,
      t,
      chips: maybeChip(dataChip(t, state, locale)),
      retry: retryActionOf(t, state)?.onClick,
      children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(SectionBody, { state, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(SkeletonRows, { rows: 5 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(CoinRows, { rows: listOf(value3.rows), t, locale, ...open === void 0 ? {} : { onOpenInstrument: open } }) })
    }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dsh-invest-market-page", children: [
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(
      Section,
      {
        kind: "crypto",
        title: t("section.crypto"),
        chips: maybeChip(dataChip(t, stats, locale)),
        retry: retryActionOf(t, stats),
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(ModuleSlot, { prefs, id: "c.stats", children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(SectionBody, { state: stats, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(SkeletonRows, { rows: 1 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(StatsStrip, { value: value3, t, locale }) }) }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "dsh-invest-market-lists is-four", children: [
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(ModuleSlot, { prefs, id: "c.cap", children: board(t("crypto.byMarketCap"), "coin-cap", cap) }),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(ModuleSlot, { prefs, id: "c.volume", children: board(t("crypto.byVolume"), "coin-volume", volume) }),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(ModuleSlot, { prefs, id: "c.gainers", children: board(t("crypto.gainers"), "coin-gainers", gainers) }),
            /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(ModuleSlot, { prefs, id: "c.losers", children: board(t("crypto.losers"), "coin-losers", losers) })
          ] })
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("section", { className: "dsh-invest-market-provider-note", "aria-label": t("category.provider.title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("h3", { className: "dsh-invest-market-provider-note-title", children: t("category.provider.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("p", { className: "dsh-invest-market-provider-note-body", children: t("crypto.note") })
    ] })
  ] });
}

// src/client/components/etf-board.tsx
var import_react7 = require("react");
var import_jsx_runtime17 = require("react/jsx-runtime");
function laneTone(id) {
  return id === "gainers" ? "up" : id === "losers" ? "down" : "flat";
}
function rowsOf(state) {
  return state.status === "ready" ? listOf(state.value.rows) : [];
}
function EtfRow(props) {
  const { row, rank, locale, t, onOpen } = props;
  const tone = toneOf(row.changePct);
  const clickable = onOpen !== void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(
    "li",
    {
      className: `dsh-invest-market-etf-row${clickable ? " is-clickable" : ""}`,
      "data-rank": rank === 1 ? "1" : void 0,
      ...clickable ? {
        role: "button",
        tabIndex: 0,
        "aria-label": t("instrument.open", { name: row.name }),
        onClick: () => {
          onOpen(row);
        },
        onKeyDown: (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onOpen(row);
        }
      } : {},
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-rank", "aria-hidden": "true", children: String(rank).padStart(2, "0") }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: "dsh-invest-market-etf-fund", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-name", title: row.name, children: row.name }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: "dsh-invest-market-etf-meta", children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-code", children: row.code }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-price", children: formatEtfPrice(row.price, locale) })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: `dsh-invest-market-etf-change ${toneClass(tone)}`, children: formatPct(row.changePct) }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-amount", children: row.amount === void 0 ? "" : formatAmount(row.amount, locale) })
      ]
    }
  );
}
function LaneColumns({ t }) {
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-invest-market-etf-columns", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", {}),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("etf.column.fund") }),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("etf.column.change") }),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { children: t("etf.column.turnover") })
  ] });
}
function Lane(props) {
  const { lane, active, locale, t, onOpen } = props;
  const tone = laneTone(lane.id);
  const chip = dataChip(t, lane.state, locale);
  const retry = retryActionOf(t, lane.state);
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(
    "section",
    {
      className: "dsh-invest-market-etf-lane",
      "data-lane": lane.id,
      "data-module": lane.module,
      "data-active": active ? "true" : "false",
      "aria-label": lane.title,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("header", { className: "dsh-invest-market-etf-lane-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: `dsh-invest-market-etf-lane-mark ${toneClass(tone)}`, "aria-hidden": "true" }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("h4", { className: "dsh-invest-market-etf-lane-title", children: lane.title }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: "dsh-invest-market-etf-lane-tools", children: [
            chip === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(Chip, { spec: chip }),
            retry === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("button", { type: "button", className: "dsh-invest-market-chip is-action", onClick: retry.onClick, children: retry.label })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(LaneColumns, { t }),
        /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          SectionBody,
          {
            state: lane.state,
            t,
            closed: false,
            skeleton: /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(SkeletonRows, { rows: 6 }),
            children: (value3) => {
              const rows = listOf(value3.rows);
              if (rows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(EmptyState, { t, closed: false });
              return /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("ol", { className: "dsh-invest-market-etf-rows", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
                EtfRow,
                {
                  row,
                  rank: index + 1,
                  locale,
                  t,
                  ...onOpen === void 0 ? {} : { onOpen }
                },
                row.code
              )) });
            }
          }
        )
      ]
    }
  );
}
function BoardSummary(props) {
  const { lanes, locale, t } = props;
  const laneState = (id) => lanes.find((lane) => lane.id === id)?.state;
  const amountState = laneState("amount");
  const gainersState = laneState("gainers");
  const losersState = laneState("losers");
  const amountRows = amountState === void 0 ? [] : rowsOf(amountState);
  const gainers = gainersState === void 0 ? [] : rowsOf(gainersState);
  const losers = losersState === void 0 ? [] : rowsOf(losersState);
  const leader = gainers[0];
  const laggard = losers[0];
  const total = amountRows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const row of amountRows) {
    const tone = toneOf(row.changePct);
    if (tone === "up") up += 1;
    else if (tone === "down") down += 1;
    else flat += 1;
  }
  const counted = up + down + flat;
  if (counted === 0 && leader === void 0 && laggard === void 0) return null;
  const cells = (counted > 0 ? 2 : 0) + (leader === void 0 && laggard === void 0 ? 0 : 1);
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)(
    "div",
    {
      className: "dsh-invest-market-etf-summary",
      "data-cells": String(cells),
      "aria-label": t("etf.summary.label"),
      children: [
        counted > 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-invest-market-etf-summary-cell", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-summary-label", children: t("etf.summary.turnover") }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("strong", { className: "dsh-invest-market-etf-summary-value", children: formatAmount(total, locale) }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-summary-caption", children: t("etf.summary.turnoverHint", { count: counted }) })
        ] }) : null,
        counted > 0 ? /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-invest-market-etf-summary-cell", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-summary-label", children: t("etf.summary.breadth") }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: "dsh-invest-market-etf-summary-counts", children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("strong", { className: "is-up", children: t("etf.summary.up", { count: up }) }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("strong", { className: "is-down", children: t("etf.summary.down", { count: down }) }),
            flat === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "is-flat", children: t("etf.summary.flat", { count: flat }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: "dsh-invest-market-etf-breadth", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "is-up", style: { flexGrow: up } }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "is-flat", style: { flexGrow: flat } }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "is-down", style: { flexGrow: down } })
          ] })
        ] }) : null,
        leader === void 0 && laggard === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-invest-market-etf-summary-cell is-movers", children: [
          /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-summary-label", children: t("etf.summary.movers") }),
          leader === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: `dsh-invest-market-etf-mover ${toneClass(toneOf(leader.changePct))}`, children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-mover-tag", children: t("etf.summary.leader") }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-mover-name", title: leader.name, children: leader.name }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("strong", { children: formatPct(leader.changePct) })
          ] }),
          laggard === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("span", { className: `dsh-invest-market-etf-mover ${toneClass(toneOf(laggard.changePct))}`, children: [
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-mover-tag", children: t("etf.summary.laggard") }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("span", { className: "dsh-invest-market-etf-mover-name", title: laggard.name, children: laggard.name }),
            /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("strong", { children: formatPct(laggard.changePct) })
          ] })
        ] })
      ]
    }
  );
}
function EtfBoard(props) {
  const { lanes, locale, t, onOpen } = props;
  const [activeId, setActiveId] = (0, import_react7.useState)(void 0);
  if (lanes.length === 0) return null;
  const active = lanes.find((lane) => lane.id === activeId) ?? lanes[0];
  return /* @__PURE__ */ (0, import_jsx_runtime17.jsxs)("div", { className: "dsh-invest-market-etf-board", children: [
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(BoardSummary, { lanes, locale, t }),
    lanes.length < 2 ? null : /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      "div",
      {
        className: "dsh-invest-market-segments dsh-invest-market-etf-switch",
        role: "group",
        "aria-label": t("etf.board.view"),
        children: lanes.map((lane) => /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-invest-market-segment",
            "aria-pressed": lane.id === active.id ? "true" : "false",
            onClick: () => {
              setActiveId(lane.id);
            },
            children: lane.title
          },
          lane.id
        ))
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime17.jsx)("div", { className: "dsh-invest-market-etf-lanes", "data-lanes": String(lanes.length), children: lanes.map((lane) => /* @__PURE__ */ (0, import_jsx_runtime17.jsx)(
      Lane,
      {
        lane,
        active: lane.id === active.id,
        locale,
        t,
        ...onOpen === void 0 ? {} : { onOpen }
      },
      lane.id
    )) })
  ] });
}

// src/client/etf-labels.ts
var FUND_TYPE_KEYS = {
  company: "etf.profile.type.company",
  hybrid: "etf.profile.type.hybrid",
  bond: "etf.profile.type.bond",
  commodity: "etf.profile.type.commodity",
  reit: "etf.profile.type.reit",
  fof: "etf.profile.type.fof"
};
var EXCHANGE_KEYS = {
  sh: "etf.profile.exchange.sh",
  sz: "etf.profile.exchange.sz",
  jj: "etf.profile.exchange.otc"
};
function fundTypeLabel(t, fundType) {
  if (fundType === void 0 || fundType === "") return void 0;
  const key = FUND_TYPE_KEYS[fundType.toLowerCase()];
  return key === void 0 ? fundType : t(key);
}
function exchangeLabel(t, exchange) {
  if (exchange === void 0 || exchange === "") return void 0;
  const key = EXCHANGE_KEYS[exchange.toLowerCase()];
  return key === void 0 ? exchange.toUpperCase() : t(key);
}

// src/client/components/modules/etf-profiles.tsx
var import_jsx_runtime18 = require("react/jsx-runtime");
var PROFILE_ETFS = [
  { ticker: "510300", labelKey: "valuation.csi300" },
  { ticker: "588000", labelKey: "etf.profile.kc50" },
  { ticker: "518880", labelKey: "quote.518880" }
];
function netValueText(value3, locale) {
  return value3.toLocaleString(locale === "en" ? "en-US" : "zh-CN", { maximumFractionDigits: 4 });
}
function ProfileRow(props) {
  const { label, ticker, profile, nav, t, locale } = props;
  const latest = listOf(nav?.rows).at(-1);
  const type = fundTypeLabel(t, profile?.fundType);
  const exchange = exchangeLabel(t, profile?.exchange);
  const kind = [type, exchange].filter((one) => one !== void 0 && one !== "").join(" · ");
  return /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dsh-invest-market-profile", children: [
    /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dsh-invest-market-etf-profile-fund", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("span", { className: "dsh-invest-market-etf-profile-name", children: [
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-invest-market-profile-name", children: label }),
        /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-invest-market-profile-code", children: profile?.ticker ?? ticker })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("span", { className: "dsh-invest-market-etf-profile-meta", children: [
        kind === "" ? null : /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { children: kind }),
        /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("span", { children: [
          t("etf.profile.inception"),
          " ",
          profile?.inceptionDate ?? "—"
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime18.jsxs)("div", { className: "dsh-invest-market-etf-profile-nav", children: [
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-invest-market-etf-profile-nav-label", children: t("etf.profile.nav") }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-invest-market-etf-profile-nav-value", children: latest === void 0 ? "—" : netValueText(latest.netValue, locale) }),
      /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("span", { className: "dsh-invest-market-etf-profile-nav-date", children: latest?.date ?? "" })
    ] })
  ] });
}
function EtfProfiles(props) {
  const { data, cache, nonce, localeSource: localeSource2 } = props;
  const p300 = useDataset(data, "lixinger:fund-profile", { ticker: "510300" }, nonce, cache);
  const n300 = useDataset(data, "lixinger:fund-net-value", { ticker: "510300", days: 1 }, nonce, cache);
  const p588 = useDataset(data, "lixinger:fund-profile", { ticker: "588000" }, nonce, cache);
  const n588 = useDataset(data, "lixinger:fund-net-value", { ticker: "588000", days: 1 }, nonce, cache);
  const p518 = useDataset(data, "lixinger:fund-profile", { ticker: "518880" }, nonce, cache);
  const n518 = useDataset(data, "lixinger:fund-net-value", { ticker: "518880", days: 1 }, nonce, cache);
  const { t, locale } = useLocale(localeSource2);
  const states = [p300, n300, p588, n588, p518, n518];
  const visible = states.some((one) => one.status === "ready");
  if (!visible) return null;
  const read = (state) => state.status === "ready" ? state.value : void 0;
  const rows = [
    { labelKey: PROFILE_ETFS[0].labelKey, ticker: PROFILE_ETFS[0].ticker, profile: read(p300), nav: read(n300) },
    { labelKey: PROFILE_ETFS[1].labelKey, ticker: PROFILE_ETFS[1].ticker, profile: read(p588), nav: read(n588) },
    { labelKey: PROFILE_ETFS[2].labelKey, ticker: PROFILE_ETFS[2].ticker, profile: read(p518), nav: read(n518) }
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(Section, { kind: "etf-profiles", title: t("etf.profile.title"), children: /* @__PURE__ */ (0, import_jsx_runtime18.jsx)("div", { className: "dsh-invest-market-etf-profiles", children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime18.jsx)(
    ProfileRow,
    {
      label: t(row.labelKey),
      ticker: row.ticker,
      profile: row.profile,
      nav: row.nav,
      t,
      locale
    },
    row.ticker
  )) }) });
}

// src/client/tabs/etf-tab.tsx
var import_jsx_runtime19 = require("react/jsx-runtime");
function laneSpecsOf(t) {
  return [
    { id: "amount", pref: "e.amount", module: "etf-amount", title: t("etf.byAmount") },
    { id: "gainers", pref: "e.gainers", module: "etf-gainers", title: t("etf.gainers") },
    { id: "losers", pref: "e.losers", module: "etf-losers", title: t("etf.losers") }
  ];
}
function EtfTab(props) {
  const { data, cache, nonce, localeSource: localeSource2 } = props;
  const { t, locale } = useLocale(localeSource2);
  const prefs = useModulePrefs("etf");
  const amount = useDataset(data, "eastmoney:etf-quotes", ETF_AMOUNT_PARAMS, nonce, cache, { enabled: prefs.enabled("e.amount") });
  const gainers = useDataset(data, "eastmoney:etf-quotes", ETF_GAINERS_PARAMS, nonce, cache, { enabled: prefs.enabled("e.gainers") });
  const losers = useDataset(data, "eastmoney:etf-quotes", ETF_LOSERS_PARAMS, nonce, cache, { enabled: prefs.enabled("e.losers") });
  const states = [amount, gainers, losers];
  useReportDataTime(states, props.onDataTime);
  const open = props.onOpenInstrument;
  const openRow = open === void 0 ? void 0 : (row) => {
    const instrumentId = etfInstrumentOf(row.code);
    if (instrumentId === void 0) return;
    const target = {
      instrumentId,
      template: "market:etf",
      name: row.name,
      price: row.price,
      changePct: row.changePct
    };
    open(target);
  };
  const byId = { amount, gainers, losers };
  const lanes = laneSpecsOf(t).filter((one) => prefs.enabled(one.pref)).sort((left, right) => prefs.order(left.pref) - prefs.order(right.pref)).map((one) => ({
    id: one.id,
    module: one.module,
    title: one.title,
    state: byId[one.id]
  }));
  return /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("div", { className: "dsh-invest-market-page", children: [
    lanes.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(Section, { kind: "etf", title: t("section.etf"), children: /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(
      EtfBoard,
      {
        lanes,
        locale,
        t,
        ...openRow === void 0 ? {} : { onOpen: openRow }
      }
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(ModuleSlot, { prefs, id: "e.profiles", children: /* @__PURE__ */ (0, import_jsx_runtime19.jsx)(EtfProfiles, { data, cache, nonce, localeSource: localeSource2 }) }),
    /* @__PURE__ */ (0, import_jsx_runtime19.jsxs)("section", { className: "dsh-invest-market-provider-note is-plain", "aria-label": t("etf.note.title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("h3", { className: "dsh-invest-market-provider-note-title", children: t("etf.note.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime19.jsx)("p", { className: "dsh-invest-market-provider-note-body", children: t("etf.note") })
    ] })
  ] });
}

// src/client/components/modules/quote-board.tsx
var import_jsx_runtime20 = require("react/jsx-runtime");
function QuoteCell(props) {
  const { id, quote, t, locale, onOpen } = props;
  const label = t(`quote.${id}`);
  const tone = toneOf(quote?.changePct);
  const missing = quote === void 0;
  const content = /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)(import_jsx_runtime20.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-invest-market-quote-name", children: label }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: `dsh-invest-market-quote-price${missing ? " is-flat" : tone === "up" ? " is-up" : tone === "down" ? " is-down" : ""}`, children: missing ? "—" : formatPrice(quote.price, locale) }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-invest-market-quote-meta", children: missing ? /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: "dsh-invest-market-quote-pct", children: t("state.unavailable") }) : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("span", { className: `dsh-invest-market-quote-pct ${tone === "up" ? "is-up" : tone === "down" ? "is-down" : ""}`, children: formatPct(quote.changePct) }) })
  ] });
  if (onOpen === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dsh-invest-market-quote-item", "data-quote-id": id, children: content });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
    "button",
    {
      type: "button",
      className: "dsh-invest-market-quote-item is-clickable",
      "data-quote-id": id,
      "aria-label": props.openLabel,
      onClick: onOpen,
      onKeyDown: (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onOpen();
      },
      children: content
    }
  );
}
function QuoteBoard(props) {
  const { value: value3, groups, t, locale } = props;
  const quotes = listOf(value3.quotes);
  const byId = new Map(quotes.map((quote) => [quote.id, quote]));
  if (quotes.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(EmptyState, { t, closed: false });
  return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dsh-invest-market-quote-board", children: groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime20.jsxs)("section", { className: "dsh-invest-market-quote-region", "data-group": group.id, children: [
    group.titleKey === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("h4", { className: "dsh-invest-market-quote-region-title", children: t(group.titleKey) }),
    /* @__PURE__ */ (0, import_jsx_runtime20.jsx)("div", { className: "dsh-invest-market-quote-grid", children: group.ids.map((id) => {
      const quote = byId.get(id);
      return /* @__PURE__ */ (0, import_jsx_runtime20.jsx)(
        QuoteCell,
        {
          id,
          quote,
          t,
          locale,
          ...quote === void 0 || props.onOpen === void 0 ? {} : {
            openLabel: t("instrument.open", { name: t(`quote.${id}`) }),
            onOpen: () => {
              props.onOpen?.(id, quote);
            }
          }
        },
        id
      );
    }) })
  ] }, group.id)) });
}

// src/client/components/modules/news.tsx
var import_jsx_runtime21 = require("react/jsx-runtime");
function NewsList(props) {
  const { value: value3, t, closed, variant } = props;
  const items = listOf(value3.items);
  if (items.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(EmptyState, { t, closed });
  return /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("ul", { className: `dsh-invest-market-news is-${variant}`, children: items.map((item, index) => {
    const lead = variant === "lead" && index === 0;
    return /* @__PURE__ */ (0, import_jsx_runtime21.jsxs)(
      "li",
      {
        className: `dsh-invest-market-news-item${lead ? " is-lead" : ""}`,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-invest-market-news-time", children: formatMarketTime(item.time) }),
          item.url === void 0 ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("span", { className: "dsh-invest-market-news-title", children: item.title }) : /* @__PURE__ */ (0, import_jsx_runtime21.jsx)(
            "a",
            {
              className: "dsh-invest-market-news-title",
              href: item.url,
              target: "_blank",
              rel: "noreferrer noopener",
              children: item.title
            }
          ),
          item.summary !== "" && lead ? /* @__PURE__ */ (0, import_jsx_runtime21.jsx)("p", { className: "dsh-invest-market-news-summary", children: item.summary }) : null
        ]
      },
      item.id
    );
  }) });
}

// src/client/tabs/global-tab.tsx
var import_jsx_runtime22 = require("react/jsx-runtime");
var WORLD_GROUPS = [
  { id: "asiaPacific", titleKey: "region.asiaPacific", ids: ["hsi", "hscei", "nikkei"] },
  { id: "europe", titleKey: "region.europe", ids: ["ftse", "dax", "cac"] },
  { id: "americas", titleKey: "region.americas", ids: ["dji", "nasdaq", "sp500"] }
];
var INDEX_FUTURES_GROUP = [
  { id: "indexFutures", ids: ["a50", "hsiF", "ym", "nkF", "if", "ic", "ih", "im"] }
];
function GlobalTab(props) {
  const { data, cache, nonce, localeSource: localeSource2 } = props;
  const { t, locale } = useLocale(localeSource2);
  const prefs = useModulePrefs("global");
  const world = useDataset(data, "sina:world-indices", void 0, nonce, cache, { enabled: prefs.enabled("g.indices") });
  const futures = useDataset(data, "sina:futures", void 0, nonce, cache, { enabled: prefs.enabled("g.futures") });
  const headlines = useDataset(data, "eastmoney:headlines", HEADLINES_PARAMS, nonce, cache, { enabled: prefs.enabled("g.news") });
  const flash = useDataset(data, "eastmoney:flash", FLASH_PARAMS, nonce, cache, { enabled: prefs.enabled("g.news") });
  const states = [world, futures, headlines, flash];
  useReportDataTime(states, props.onDataTime);
  const allEmpty = states.every((one) => one.status === "empty");
  const open = props.onOpenInstrument;
  return /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dsh-invest-market-page", children: [
    allEmpty ? /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
      EmptyCard,
      {
        title: t("emptyCard.title"),
        body: t("emptyCard.body"),
        actionLabel: t("emptyCard.action"),
        ...props.onRestartGuide === void 0 ? {} : { onAction: props.onRestartGuide }
      }
    ) : null,
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(ModuleSlot, { prefs, id: "g.indices", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
      Section,
      {
        kind: "global-indices",
        title: t("section.globalIndices"),
        chips: maybeChip(dataChip(t, world, locale)),
        retry: retryActionOf(t, world),
        children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SectionBody, { state: world, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SkeletonRows, { rows: 3 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
          QuoteBoard,
          {
            value: value3,
            groups: WORLD_GROUPS,
            t,
            locale,
            ...open === void 0 ? {} : {
              onOpen: (id, quote) => {
                const indexCode = TENCENT_GLOBAL_INDEX[id];
                open({
                  instrumentId: indexCode === void 0 ? `sina:world-indices:${id}` : `tencent.index:${indexCode}`,
                  template: indexCode === void 0 ? "market:quote" : "market:index",
                  name: t(`quote.${id}`),
                  price: quote.price,
                  changePct: quote.changePct
                });
              }
            }
          }
        ) })
      }
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(ModuleSlot, { prefs, id: "g.futures", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
      Section,
      {
        kind: "index-futures",
        title: t("section.indexFutures"),
        chips: maybeChip(dataChip(t, futures, locale)),
        retry: retryActionOf(t, futures),
        children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SectionBody, { state: futures, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SkeletonRows, { rows: 3 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
          QuoteBoard,
          {
            value: value3,
            groups: INDEX_FUTURES_GROUP,
            t,
            locale,
            ...open === void 0 ? {} : {
              onOpen: (id, quote) => {
                open({
                  instrumentId: `sina:futures:${id}`,
                  template: "market:quote",
                  name: t(`quote.${id}`),
                  price: quote.price,
                  changePct: quote.changePct
                });
              }
            }
          }
        ) })
      }
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(ModuleSlot, { prefs, id: "g.news", children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(Section, { kind: "news", title: t("section.news"), children: /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("div", { className: "dsh-invest-market-news-grid", children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        Card,
        {
          module: "headlines",
          title: t("news.headlines"),
          className: "dsh-invest-market-news-card",
          t,
          chips: maybeChip(dataChip(t, headlines, locale)),
          retry: headlines.status === "ready" && (headlines.cached || headlines.stale) ? headlines.retry : void 0,
          children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SectionBody, { state: headlines, t, closed: false, children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(NewsList, { value: value3, t, closed: false, variant: "lead" }) })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(
        Card,
        {
          module: "flash",
          title: t("news.flash"),
          className: "dsh-invest-market-news-card",
          t,
          chips: maybeChip(dataChip(t, flash, locale)),
          retry: flash.status === "ready" && (flash.cached || flash.stale) ? flash.retry : void 0,
          children: /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(SectionBody, { state: flash, t, closed: false, children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime22.jsx)(NewsList, { value: value3, t, closed: false, variant: "wire" }) })
        }
      )
    ] }) }) }),
    /* @__PURE__ */ (0, import_jsx_runtime22.jsxs)("section", { className: "dsh-invest-market-provider-note", "aria-label": t("category.provider.title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("h3", { className: "dsh-invest-market-provider-note-title", children: t("category.provider.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime22.jsx)("p", { className: "dsh-invest-market-provider-note-body", children: t("global.note") })
    ] })
  ] });
}

// src/client/tabs/quote-tab.tsx
var import_jsx_runtime23 = require("react/jsx-runtime");
var HK_QUOTE_CONFIG = {
  datasetId: "sina:hk",
  groups: [
    { id: "indices", titleKey: "quotes.group.indices", ids: ["hsi", "hscei", "hstech"] },
    { id: "blueChips", titleKey: "quotes.group.hkBlue", ids: ["00700", "09988", "03690", "01810", "00939", "02318", "00388"] },
    { id: "tech", titleKey: "quotes.group.hkTech", ids: ["09999", "09618", "00981", "01024", "09868"] }
  ],
  noteKey: "quotes.note.hk",
  instrumentOf: (id) => `sina:hk:${id}`
};
var US_QUOTE_CONFIG = {
  datasetId: "sina:us",
  groups: [
    { id: "indices", titleKey: "quotes.group.indices", ids: ["dji", "ixic", "spx"] },
    { id: "megaCaps", titleKey: "quotes.group.usMega", ids: ["aapl", "msft", "nvda", "tsla", "amzn", "googl", "meta"] },
    { id: "china", titleKey: "quotes.group.usChina", ids: ["pdd", "baba", "jd", "nio", "bidu"] }
  ],
  noteKey: "quotes.note.us",
  instrumentOf: (id) => `sina:us:${id}`
};
var FUTURES_QUOTE_CONFIG = {
  datasetId: "sina:futures",
  groups: [
    { id: "index", titleKey: "quotes.group.indexFutures", ids: ["a50", "hsiF", "ym", "nkF", "if", "ic", "ih", "im"] },
    { id: "bonds", titleKey: "quotes.group.futuresBonds", ids: ["t", "tf", "ts", "tl"] },
    { id: "domestic", titleKey: "quotes.group.futuresDomestic", ids: ["au", "ag", "cu", "rb", "i", "sc", "ru", "m"] },
    { id: "overseas", titleKey: "quotes.group.futuresOverseas", ids: ["gc", "si", "cl", "oil"] }
  ],
  noteKey: "quotes.note.futures",
  instrumentOf: (id) => `sina:futures:${id}`
};
var GOLD_QUOTE_CONFIG = {
  datasetId: "sina:metals",
  groups: [
    { id: "spot", titleKey: "quotes.group.metalsSpot", ids: ["xau", "xag"] },
    { id: "futures", titleKey: "quotes.group.metalsFutures", ids: ["gc", "si", "au", "ag"] },
    { id: "etf", titleKey: "quotes.group.metalsEtf", ids: ["518880", "161226"] }
  ],
  noteKey: "quotes.note.gold",
  instrumentOf: (id) => `sina:metals:${id}`
};
function QuoteTab(props) {
  const { data, cache, nonce, localeSource: localeSource2, config, enabled = true } = props;
  const { t, locale } = useLocale(localeSource2);
  const state = useDataset(data, config.datasetId, void 0, nonce, cache, { enabled });
  useReportDataTime([state], props.onDataTime);
  return /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("div", { className: "dsh-invest-market-page", children: [
    /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
      Section,
      {
        kind: "quotes",
        title: t("section.quotes"),
        chips: maybeChip(dataChip(t, state, locale)),
        retry: retryActionOf(t, state),
        children: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(SectionBody, { state, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(SkeletonRows, { rows: 3 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime23.jsx)(
          QuoteBoard,
          {
            value: value3,
            groups: config.groups,
            t,
            locale,
            ...props.onOpenInstrument === void 0 ? {} : {
              onOpen: (id, quote) => {
                props.onOpenInstrument?.({
                  instrumentId: config.instrumentOf(id),
                  template: "market:quote",
                  name: t(`quote.${id}`),
                  price: quote.price,
                  changePct: quote.changePct
                });
              }
            }
          }
        ) })
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime23.jsxs)("section", { className: "dsh-invest-market-provider-note", "aria-label": t("category.provider.title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("h3", { className: "dsh-invest-market-provider-note-title", children: t("category.provider.title") }),
      /* @__PURE__ */ (0, import_jsx_runtime23.jsx)("p", { className: "dsh-invest-market-provider-note-body", children: t(config.noteKey) })
    ] })
  ] });
}

// src/client/components/modules/overseas-movers.tsx
var import_jsx_runtime24 = require("react/jsx-runtime");
function MoverRows(props) {
  const { rows, t, locale, unavailable, emptyHint, onOpen, openLabelOf } = props;
  if (unavailable) {
    return /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("p", { className: "dsh-invest-market-valuation-empty", children: emptyHint });
  }
  if (rows.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("p", { className: "dsh-invest-market-valuation-empty", children: t("state.emptyHint") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime24.jsx)("ul", { className: "dsh-invest-market-rows", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
    Row,
    {
      rank: index + 1,
      name: row.name,
      code: row.code,
      tone: toneOf(row.changePct),
      primary: formatPct(row.changePct),
      secondary: formatPrice(row.price, locale),
      ...onOpen === void 0 ? {} : {
        openLabel: openLabelOf?.(row),
        onOpen: () => {
          onOpen(row);
        }
      }
    },
    row.code
  )) });
}
function OverseasMoversBoard(props) {
  const {
    datasetId,
    params,
    titleKey,
    kind,
    emptyHintKey,
    data,
    cache,
    nonce,
    localeSource: localeSource2,
    onOpenInstrument,
    instrumentIdOf
  } = props;
  const state = useDataset(data, datasetId, params, nonce, cache);
  const { t, locale } = useLocale(localeSource2);
  const open = onOpenInstrument === void 0 ? void 0 : (row) => {
    onOpenInstrument({
      instrumentId: instrumentIdOf(row),
      template: "market:quote",
      name: row.name,
      price: row.price,
      changePct: row.changePct
    });
  };
  const openLabelOf = (row) => t("instrument.open", { name: row.name });
  const card = (which, labelKey, stateOf) => /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
    Card,
    {
      module: `${kind}-${which}`,
      title: t(labelKey),
      t,
      chips: maybeChip(dataChip(t, stateOf, locale)),
      retry: retryActionOf(t, stateOf)?.onClick,
      children: /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(SectionBody, { state: stateOf, t, closed: false, skeleton: /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(SkeletonRows, { rows: 5 }), children: (value3) => /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(
        MoverRows,
        {
          rows: value3[which],
          t,
          locale,
          unavailable: value3.unavailable.includes(which),
          emptyHint: t(emptyHintKey),
          ...open === void 0 ? {} : { onOpen: open, openLabelOf }
        }
      ) })
    }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime24.jsx)(Section, { kind, title: t(titleKey), chips: maybeChip(dataChip(t, state, locale)), retry: retryActionOf(t, state), children: /* @__PURE__ */ (0, import_jsx_runtime24.jsxs)("div", { className: "dsh-invest-market-lists is-two", children: [
    card("gainers", "movers.gainers", state),
    card("losers", "movers.losers", state)
  ] }) });
}

// src/client/tabs/market-pages.tsx
var import_jsx_runtime25 = require("react/jsx-runtime");
var HK_VALUATIONS = [
  { id: "hsi", labelKey: "valuation.hsi", market: "hk", index: "HSI" },
  { id: "hstech", labelKey: "valuation.hstech", market: "hk", index: "HSTECH" }
];
var US_VALUATIONS = [
  { id: "spx", labelKey: "valuation.spx", market: "us", index: ".INX" },
  { id: "ixic", labelKey: "valuation.ixic", market: "us", index: ".IXIC" }
];
function QuoteWithValuations(props) {
  const { page, config, valuations, movers, prefs, quotesId, moversId, valuationId } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime25.jsxs)("div", { className: "dsh-invest-market-page", children: [
    /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(ModuleSlot, { prefs, id: quotesId, children: /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(QuoteTab, { ...page, config, enabled: prefs.enabled(quotesId) }) }),
    /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(ModuleSlot, { prefs, id: moversId, children: /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(
      OverseasMoversBoard,
      {
        datasetId: movers.datasetId,
        params: movers.params,
        titleKey: movers.titleKey,
        kind: movers.kind,
        emptyHintKey: movers.emptyHintKey,
        data: page.data,
        cache: page.cache,
        nonce: page.nonce,
        localeSource: page.localeSource,
        ...page.onOpenInstrument === void 0 ? {} : { onOpenInstrument: page.onOpenInstrument },
        instrumentIdOf: movers.instrumentIdOf
      }
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(ModuleSlot, { prefs, id: valuationId, children: valuations.length === 2 ? /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(
      IndexValuationPair,
      {
        specs: valuations,
        data: page.data,
        cache: page.cache,
        nonce: page.nonce,
        localeSource: page.localeSource
      }
    ) : null })
  ] });
}
function HkTab(props) {
  const prefs = useModulePrefs("hk");
  return /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(
    QuoteWithValuations,
    {
      page: props,
      prefs,
      quotesId: "hk.quotes",
      moversId: "hk.movers",
      valuationId: "hk.valuation",
      config: HK_QUOTE_CONFIG,
      valuations: HK_VALUATIONS,
      movers: {
        datasetId: "eastmoney:hk-movers",
        params: HK_MOVERS_PARAMS,
        titleKey: "section.hkMovers",
        kind: "hk-movers",
        emptyHintKey: "movers.hkEmpty",
        instrumentIdOf: (row) => `eastmoney:hk:${row.code}`
      }
    }
  );
}
function UsTab(props) {
  const prefs = useModulePrefs("us");
  return /* @__PURE__ */ (0, import_jsx_runtime25.jsx)(
    QuoteWithValuations,
    {
      page: props,
      prefs,
      quotesId: "us.quotes",
      moversId: "us.movers",
      valuationId: "us.valuation",
      config: US_QUOTE_CONFIG,
      valuations: US_VALUATIONS,
      movers: {
        datasetId: "eastmoney:us-movers",
        params: US_MOVERS_PARAMS,
        titleKey: "section.usMovers",
        kind: "us-movers",
        emptyHintKey: "movers.usEmpty",
        instrumentIdOf: (row) => `eastmoney:us:${row.code}`
      }
    }
  );
}

// src/client/categories.tsx
var COMPONENTS = {
  global: GlobalTab,
  "a-share": AShareTab,
  hk: HkTab,
  us: UsTab,
  crypto: CryptoTab,
  etf: EtfTab,
  futures: (props) => (0, import_react8.createElement)(QuoteTab, { ...props, config: FUTURES_QUOTE_CONFIG }),
  gold: (props) => (0, import_react8.createElement)(QuoteTab, { ...props, config: GOLD_QUOTE_CONFIG }),
  convertible: ConvertibleTab,
  all: AllCategoriesTab
};
var ICONS = {
  global: (size) => (0, import_react8.createElement)(Globe, { size, strokeWidth: 1.75, "aria-hidden": true }),
  "a-share": (size) => (0, import_react8.createElement)(Activity, { size, strokeWidth: 1.75, "aria-hidden": true }),
  hk: (size) => (0, import_react8.createElement)(Building2, { size, strokeWidth: 1.75, "aria-hidden": true }),
  us: (size) => (0, import_react8.createElement)(Flag, { size, strokeWidth: 1.75, "aria-hidden": true }),
  crypto: (size) => (0, import_react8.createElement)(Bitcoin, { size, strokeWidth: 1.75, "aria-hidden": true }),
  etf: (size) => (0, import_react8.createElement)(Layers, { size, strokeWidth: 1.75, "aria-hidden": true }),
  futures: (size) => (0, import_react8.createElement)(ChartCandlestick, { size, strokeWidth: 1.75, "aria-hidden": true }),
  gold: (size) => (0, import_react8.createElement)(Coins, { size, strokeWidth: 1.75, "aria-hidden": true }),
  convertible: (size) => (0, import_react8.createElement)(ScrollText, { size, strokeWidth: 1.75, "aria-hidden": true }),
  all: (size) => (0, import_react8.createElement)(LayoutGrid, { size, strokeWidth: 1.75, "aria-hidden": true })
};
var MARKET_CATEGORIES = CATEGORY_META.map((meta) => ({
  ...meta,
  icon: ICONS[meta.id],
  component: COMPONENTS[meta.id]
}));

// src/client/scroll.ts
var FADE_DISTANCE = 64;
function applyScroll(node, top) {
  const value3 = Number.isFinite(top) && top > 0 ? top : 0;
  const fade = Math.min(1, value3 / FADE_DISTANCE);
  node.style.setProperty("--market-scroll", `${value3}px`);
  node.style.setProperty("--market-fade", fade.toFixed(3));
  const scrolled = value3 > 2 ? "true" : "false";
  if (node.dataset["scrolled"] !== scrolled) node.dataset["scrolled"] = scrolled;
}
function scrollTopOf(node) {
  const top = node.scrollTop;
  return Number.isFinite(top) && top > 0 ? top : 0;
}

// src/client/components/settings-dialog.tsx
var import_react9 = require("react");
var import_react_dom = require("react-dom");
var import_jsx_runtime26 = require("react/jsx-runtime");
function ModuleRow(props) {
  const { prefs, id, title, index, count, t } = props;
  const enabled = prefs.enabled(id);
  return /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("li", { className: "dsh-invest-market-settings-row", "data-settings-row": id, children: [
    /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("span", { className: "dsh-invest-market-settings-order", children: [
      /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
        "button",
        {
          type: "button",
          className: "dsh-invest-market-settings-move",
          "aria-label": `${t("settings.moveUp")}: ${title}`,
          title: t("settings.moveUp"),
          disabled: index === 0,
          onClick: () => {
            prefs.move(id, -1);
          },
          children: /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(ChevronUp, { size: 12, "aria-hidden": "true" })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
        "button",
        {
          type: "button",
          className: "dsh-invest-market-settings-move",
          "aria-label": `${t("settings.moveDown")}: ${title}`,
          title: t("settings.moveDown"),
          disabled: index === count - 1,
          onClick: () => {
            prefs.move(id, 1);
          },
          children: /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(ChevronDown, { size: 12, "aria-hidden": "true" })
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: `dsh-invest-market-settings-name${enabled ? "" : " is-off"}`, children: title }),
    /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
      "button",
      {
        type: "button",
        className: "dsh-invest-market-settings-toggle",
        "aria-pressed": enabled,
        "data-settings-toggle": id,
        onClick: () => {
          prefs.toggle(id);
        },
        children: enabled ? t("settings.visible") : t("settings.hidden")
      }
    )
  ] });
}
function PageSettings(props) {
  const { pageKey, t } = props;
  const page = PAGE_MODULES[pageKey];
  const prefs = useModulePrefs(pageKey);
  if (page === void 0) return null;
  const rows = prefs.rows;
  return /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("section", { className: "dsh-invest-market-settings-group", "aria-label": t(page.titleKey), children: [
    /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("h4", { className: "dsh-invest-market-settings-group-title", children: t(page.titleKey) }),
    page.groups.map((group, groupIndex) => /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: "dsh-invest-market-settings-group-body", children: [
      group.titleKey === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("h5", { className: "dsh-invest-market-settings-subtitle", children: t(group.titleKey) }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("ul", { className: "dsh-invest-market-settings-list", children: rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
        ModuleRow,
        {
          prefs,
          id: row.id,
          title: t(row.titleKey),
          index,
          count: rows.length,
          t
        },
        row.id
      )) })
    ] }, `${pageKey}-${groupIndex}`))
  ] });
}
function SettingsDialog(props) {
  const { open, onClose, pageKeys, localeSource: localeSource2 } = props;
  const { t } = useLocale(localeSource2);
  const panelRef = (0, import_react9.useRef)(null);
  (0, import_react9.useEffect)(() => {
    if (!open) return void 0;
    panelRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  const body = pageKeys.map((pageKey) => /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(PageSettings, { pageKey, t }, pageKey));
  return (0, import_react_dom.createPortal)(
    /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
      "div",
      {
        className: "dsh-invest-market-settings-backdrop",
        role: "presentation",
        onClick: onClose,
        children: /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)(
          "div",
          {
            ref: panelRef,
            className: "dsh-invest-market-settings",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": t("settings.title"),
            "data-testid": "market-settings-dialog",
            tabIndex: -1,
            onClick: (event) => {
              event.stopPropagation();
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("header", { className: "dsh-invest-market-settings-head", children: [
                /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("h3", { className: "dsh-invest-market-settings-title", children: t("settings.title") }),
                /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "dsh-invest-market-icon-button",
                    "aria-label": t("settings.close"),
                    title: t("settings.close"),
                    "data-testid": "market-settings-close",
                    onClick: onClose,
                    children: /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(X, { size: 14, "aria-hidden": "true" })
                  }
                )
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("p", { className: "dsh-invest-market-settings-hint", children: t("settings.hint") }),
              /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: "dsh-invest-market-settings-body", children: body.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("p", { className: "dsh-invest-market-settings-hint", children: t("settings.empty") }) : body }),
              /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("footer", { className: "dsh-invest-market-settings-foot", children: /* @__PURE__ */ (0, import_jsx_runtime26.jsx)(
                "button",
                {
                  type: "button",
                  className: "dsh-invest-market-settings-reset",
                  onClick: () => {
                    resetPages(pageKeys);
                  },
                  children: t("settings.reset")
                }
              ) })
            ]
          }
        )
      }
    ),
    document.body
  );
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
    className: "dsh-invest-market-pager-viewport",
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
    className: "dsh-invest-market-pager",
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
function MarketTabStrip(props) {
  const buttons = (0, import_react11.useRef)(/* @__PURE__ */ new Map());
  const { categories, activeId, onSelect } = props;
  (0, import_react11.useEffect)(() => {
    reveal(buttons.current.get(activeId));
  }, [activeId]);
  const onKeyDown = (0, import_react11.useCallback)((event) => {
    if (categories.length === 0) return;
    const at = categories.findIndex((category) => category.id === activeId);
    const from = at < 0 ? 0 : at;
    let next = from;
    if (event.key === "ArrowRight") next = (from + 1) % categories.length;
    else if (event.key === "ArrowLeft") next = (from - 1 + categories.length) % categories.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = categories.length - 1;
    else return;
    event.preventDefault();
    const target = categories[next];
    if (target === void 0) return;
    onSelect(target.id);
    setTimeout(() => {
      reveal(buttons.current.get(target.id));
      buttons.current.get(target.id)?.focus();
    }, 0);
  }, [activeId, categories, onSelect]);
  return (0, import_react11.createElement)("div", {
    className: "dsh-invest-market-stick",
    role: "tablist",
    "aria-label": props.label,
    "aria-orientation": "horizontal",
    onKeyDown
  }, categories.map((category, index) => (0, import_react11.createElement)("button", {
    key: category.id,
    ref: (node) => {
      if (node === null) buttons.current.delete(category.id);
      else buttons.current.set(category.id, node);
    },
    id: props.idOf(index),
    type: "button",
    role: "tab",
    className: "dsh-invest-market-tab",
    "data-category": category.id,
    "aria-selected": category.id === activeId,
    "aria-controls": props.panelIdOf(index),
    tabIndex: category.id === activeId ? 0 : -1,
    onClick: () => onSelect(category.id)
  }, props.titleOf(category))));
}

// src/client/components/market-surface.tsx
var import_jsx_runtime27 = require("react/jsx-runtime");
function domId(base, part) {
  return `${base}-${part}`;
}
function MarketSurface(props) {
  const { data, localeSource: localeSource2 } = props;
  const cache = props.cache ?? defaultDatasetCache;
  const now = props.now ?? (() => Date.now());
  const { t, locale } = useLocale(localeSource2);
  const rootRef = (0, import_react12.useRef)(null);
  const base = (0, import_react12.useId)().replace(/:/g, "");
  const categories = MARKET_CATEGORIES;
  const [activeId, setActiveId] = (0, import_react12.useState)(DEFAULT_CATEGORY_ID);
  const [visited, setVisited] = (0, import_react12.useState)(() => /* @__PURE__ */ new Set());
  const [nonce, setNonce] = (0, import_react12.useState)(0);
  const [dataTimes, setDataTimes] = (0, import_react12.useState)({});
  const activeIndex = Math.max(0, categories.findIndex((one) => one.id === activeId));
  const active = categories[activeIndex];
  const updatedAt = dataTimes[activeId];
  const indices = useDataset(data, SCENE_A_SHARE_INDICES, void 0, nonce, cache);
  const reported = indices.status === "ready" ? indices.value.marketStatus : void 0;
  const phase = resolveMarketPhase(isMarketStatus(reported) ? reported : void 0, now());
  (0, import_react12.useLayoutEffect)(() => {
    setVisited((previous) => previous.has(activeId) ? previous : new Set(previous).add(activeId));
  }, [activeId]);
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
    setActiveId(id);
    resetScroll();
  }, [resetScroll]);
  const shift = (0, import_react12.useCallback)((direction) => {
    const next = categories[activeIndex + direction];
    if (next === void 0) return;
    selectTab(next.id);
  }, [activeIndex, categories, selectTab]);
  const refresh = (0, import_react12.useCallback)(() => {
    setNonce((one) => one + 1);
  }, []);
  const [settingsOpen, setSettingsOpen] = (0, import_react12.useState)(false);
  const settingsPages = settingsPageKeysOf(activeId);
  const reportTime = (0, import_react12.useCallback)((id) => (asOf) => {
    setDataTimes((previous) => previous[id] === asOf ? previous : { ...previous, [id]: asOf });
  }, []);
  (0, import_react12.useEffect)(() => {
    const node = rootRef.current;
    if (node !== null) applyScroll(node, scrollTopOf(node));
  }, []);
  const onScroll = (0, import_react12.useCallback)((event) => {
    applyScroll(event.currentTarget, scrollTopOf(event.currentTarget));
  }, []);
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(
    "main",
    {
      ref: rootRef,
      className: "dsh-invest-market-root",
      "aria-label": t("page.title"),
      "data-testid": "market-root",
      "data-scrolled": "false",
      "data-category": activeId,
      onScroll,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("header", { className: "dsh-invest-market-hero", children: /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "dsh-invest-market-hero-inner", children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "dsh-invest-market-heading", children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("h2", { className: "dsh-invest-market-title", children: t("page.title") }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { className: `dsh-invest-market-status is-${phase}`, children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: "dsh-invest-market-status-dot", "aria-hidden": "true" }),
              t(`status.${phase}`)
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: "dsh-invest-market-actions", children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: "dsh-invest-market-updated", children: updatedAt === void 0 ? t("page.never") : t("page.updated", { time: formatClock(updatedAt, locale) }) }),
            settingsPages.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
              "button",
              {
                type: "button",
                className: "dsh-invest-market-icon-button",
                onClick: () => {
                  setSettingsOpen(true);
                },
                "aria-label": t("settings.title"),
                title: t("settings.title"),
                "data-testid": "market-settings",
                children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Settings, { size: 14, "aria-hidden": "true" })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
              "button",
              {
                type: "button",
                className: "dsh-invest-market-icon-button",
                onClick: refresh,
                "aria-label": t("page.refresh"),
                title: t("page.refresh"),
                children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(RefreshCw, { size: 14, "aria-hidden": "true" })
              }
            )
          ] })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
          MarketTabStrip,
          {
            categories,
            activeId,
            onSelect: selectTab,
            label: t("tabs.label"),
            titleOf: (category) => t(category.titleKey),
            idOf,
            panelIdOf
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Pager, { index: activeIndex, count: categories.length, onShift: shift, children: categories.map((category, index) => {
          const current = category.id === activeId;
          const pageProps = {
            data,
            localeSource: localeSource2,
            cache,
            nonce,
            active: current,
            activeId,
            categories,
            selectTab,
            onDataTime: reportTime(category.id),
            ...props.onOpenInstrument === void 0 ? {} : { onOpenInstrument: props.onOpenInstrument },
            ...props.onRestartGuide === void 0 ? {} : { onRestartGuide: props.onRestartGuide },
            ...props.now === void 0 ? {} : { now: props.now }
          };
          return /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
            "div",
            {
              id: panelIdOf(index),
              role: "tabpanel",
              "aria-labelledby": idOf(index),
              className: "dsh-invest-market-panel",
              "data-category": category.id,
              "aria-hidden": current ? void 0 : true,
              tabIndex: current ? 0 : -1,
              ref: (node) => {
                if (node !== null) node.inert = !current;
              },
              children: isMounted(index, category.id) ? /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(category.component, { ...pageProps }) : null
            },
            category.id
          );
        }) }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(
          SettingsDialog,
          {
            open: settingsOpen,
            onClose: () => {
              setSettingsOpen(false);
            },
            pageKeys: settingsPages,
            localeSource: localeSource2
          }
        )
      ]
    }
  );
}

// src/client/detail-tabs/registry.ts
var import_react19 = require("react");

// src/client/detail-tabs/index-constituents.tsx
var import_react17 = require("react");

// src/client/detail-tabs/frame.tsx
var import_jsx_runtime28 = require("react/jsx-runtime");
function Skeleton({ rows }) {
  return /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("div", { className: "dsh-invest-market-skeleton-rows", "aria-hidden": "true", children: Array.from({ length: rows }, (_, index) => /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "dsh-invest-market-skeleton-row" }, index)) });
}
function DetailTabFrame(props) {
  const { state, t, onRetry, emptyHint, errorHint, skeletonRows = 5, testId, children } = props;
  const retry = onRetry ?? state.retry;
  if (state.status === "loading") {
    return /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)(
      "div",
      {
        className: "dsh-invest-market-detail-tab",
        "data-testid": testId,
        "aria-busy": "true",
        "aria-label": t("state.loading"),
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "dsh-invest-market-sr-only", children: t("state.loading") }),
          /* @__PURE__ */ (0, import_jsx_runtime28.jsx)(Skeleton, { rows: skeletonRows })
        ]
      }
    );
  }
  if (state.status === "error") {
    return /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("div", { className: "dsh-invest-market-detail-tab", "data-testid": testId, children: /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("div", { className: "dsh-invest-market-notice", role: "alert", title: state.message, children: [
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "dsh-invest-market-notice-text", children: t("state.error") }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "dsh-invest-market-notice-detail", children: errorHint ?? t("state.error") }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("button", { type: "button", className: "dsh-invest-market-text-button", onClick: retry, children: t("state.retry") })
    ] }) });
  }
  if (state.status === "empty") {
    return /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("div", { className: "dsh-invest-market-detail-tab", "data-testid": testId, children: /* @__PURE__ */ (0, import_jsx_runtime28.jsxs)("p", { className: "dsh-invest-market-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
      /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("span", { className: "dsh-invest-market-empty-detail", children: emptyHint ?? t("state.emptyHint") })
    ] }) });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime28.jsx)("div", { className: "dsh-invest-market-detail-tab", "data-testid": testId, children });
}

// src/client/detail-tabs/locale.ts
var import_react13 = require("react");
function useDetailLocale(source) {
  const face = (0, import_react13.useSyncExternalStore)(source.subscribe, source.getSnapshot, source.getSnapshot);
  const active = face?.getSnapshot().active ?? DEFAULT_LOCALE;
  return { t: boundTranslate(face, NAMESPACE), locale: active };
}

// src/client/detail-tabs/constituent-list.tsx
var import_react14 = require("react");
var import_jsx_runtime29 = require("react/jsx-runtime");
var CONSTITUENT_PAGE_SIZE = 100;
var ROW_HEIGHT = 40;
var PRELOAD_MARGIN_PX = 800;
var CONSTITUENT_SEARCH_THRESHOLD = 30;
function marketLabelOfConstituent(row, t) {
  const exchange = row.exchange ?? "";
  if (exchange.includes("上海")) return t("constituents.sh");
  if (exchange.includes("深圳")) return t("constituents.sz");
  if (exchange.includes("北京")) return t("constituents.bj");
  if (row.market === 1) return t("constituents.sh");
  if (row.market === 0) return t("constituents.sz");
  if (/^[48]/.test(row.code)) return t("constituents.bj");
  if (/^[69]/.test(row.code)) return t("constituents.sh");
  if (/^[023]/.test(row.code)) return t("constituents.sz");
  return void 0;
}
function openConstituent(ctx, deps, row) {
  if (ctx.variant === "page" && deps.openInstrument !== void 0) {
    deps.openInstrument({
      instrumentId: row.instrumentId,
      name: row.name,
      // 两个 dataset 的成员都是股票；显式给模板免得详情先画一帧 default。
      template: "stock",
      assetClass: "stock"
    });
    return;
  }
  ctx.openSymbol(row.instrumentId);
}
function barWidth(value3, max) {
  if (value3 === void 0 || max <= 0 || !Number.isFinite(value3)) return "0%";
  return `${Math.max(2, Math.min(100, value3 / max * 100)).toFixed(1)}%`;
}
var Row2 = (0, import_react14.memo)(function Row3(props) {
  const { entry, showWeight, showQuotes, maxWeight, t, locale, quote, onOpen } = props;
  const { row, rank } = entry;
  const instrumentId = row.instrumentId;
  const openable = instrumentId !== void 0 && onOpen !== void 0;
  const tone = quote === void 0 ? "flat" : toneOf(quote.changePct);
  const content = /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)(import_jsx_runtime29.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-rank", children: rank }),
    /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)("span", { className: "dsh-invest-market-constituent-identity", children: [
      /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-name", title: row.name, children: row.name }),
      /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)("span", { className: "dsh-invest-market-constituent-meta", children: [
        /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-code", children: row.code }),
        row.market === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)(import_jsx_runtime29.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-dot", "aria-hidden": "true", children: "·" }),
          /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-market", children: row.market })
        ] })
      ] })
    ] }),
    showWeight ? /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)("span", { className: "dsh-invest-market-constituent-weight-cell", children: [
      /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-weight", children: row.weightPercent === void 0 ? "—" : `${row.weightPercent.toFixed(2)}%` }),
      /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-weight-track", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
        "span",
        {
          className: "dsh-invest-market-constituent-weight-fill",
          style: { width: barWidth(row.weightPercent, maxWeight) }
        }
      ) })
    ] }) : null,
    showQuotes ? /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)(
      "span",
      {
        className: "dsh-invest-market-constituent-quote",
        "data-testid": "market-constituent-quote",
        title: quote === void 0 ? t("constituents.noQuote") : `${t("constituents.amount")} ${formatAmount(quote.amount, locale)}`,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: `dsh-invest-market-constituent-price${quote === void 0 ? " is-empty" : ` is-${tone}`}`, children: quote === void 0 ? "—" : formatPrice(quote.price, locale) }),
          /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: `dsh-invest-market-constituent-pct${quote === void 0 ? " is-empty" : ` is-${tone}`}`, children: quote === void 0 ? "—" : formatPct(quote.changePct) })
        ]
      }
    ) : null,
    /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-chevron", "aria-hidden": "true", children: openable ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(ChevronRight, { size: 14, strokeWidth: 1.75 }) : null })
  ] });
  return /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("li", { children: instrumentId !== void 0 && onOpen !== void 0 ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
    "button",
    {
      type: "button",
      className: `dsh-invest-market-constituent-row${showQuotes ? " is-quoted" : ""}${showWeight ? " is-weighted" : ""}`,
      "data-testid": "market-constituent",
      "data-instrument-id": instrumentId,
      "aria-label": t("constituents.openRow", { name: row.name, code: row.code }),
      onClick: () => {
        onOpen({ ...row, instrumentId });
      },
      children: content
    }
  ) : /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("div", { className: `dsh-invest-market-constituent-row is-static${showQuotes ? " is-quoted" : ""}${showWeight ? " is-weighted" : ""}`, children: content }) });
});
function ConstituentList(props) {
  const {
    rows,
    t,
    locale,
    onOpen,
    quotes,
    onSymbolsChange,
    pageSize = CONSTITUENT_PAGE_SIZE,
    searchThreshold = CONSTITUENT_SEARCH_THRESHOLD,
    noMatchText
  } = props;
  const [query, setQuery] = (0, import_react14.useState)("");
  const [loaded, setLoaded] = (0, import_react14.useState)(pageSize);
  const [quoteChunk, setQuoteChunk] = (0, import_react14.useState)(0);
  const listRef = (0, import_react14.useRef)(null);
  const sentinelRef = (0, import_react14.useRef)(null);
  const openRef = (0, import_react14.useRef)(onOpen);
  openRef.current = onOpen;
  const openRow = (0, import_react14.useCallback)((row) => {
    openRef.current?.(row);
  }, []);
  const tRef = (0, import_react14.useRef)(t);
  tRef.current = t;
  const translate = (0, import_react14.useCallback)((key, params) => tRef.current(key, params), []);
  const showQuotes = quotes !== void 0;
  const showWeight = rows.some((row) => row.weightPercent !== void 0);
  const maxWeight = (0, import_react14.useMemo)(() => {
    let max = 0;
    for (const row of rows) {
      if (row.weightPercent !== void 0 && row.weightPercent > max) max = row.weightPercent;
    }
    return max;
  }, [rows]);
  const ranked = (0, import_react14.useMemo)(() => {
    const needle = query.trim().toLowerCase();
    const all = rows.map((row, at) => ({ row, rank: at + 1 }));
    if (needle === "") return all;
    return all.filter(({ row }) => row.name.toLowerCase().includes(needle) || row.code.toLowerCase().includes(needle));
  }, [rows, query]);
  const shown = ranked.slice(0, loaded);
  const loadedCount = Math.min(loaded, ranked.length);
  const searchable = rows.length >= searchThreshold;
  (0, import_react14.useEffect)(() => {
    const sentinel = sentinelRef.current;
    const node = listRef.current;
    if (sentinel === null || node === null || loaded >= ranked.length) return;
    if (typeof IntersectionObserver === "undefined") return;
    const scroller = node.closest(".dsh-invest-instrument-scroll");
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setLoaded((count) => Math.min(ranked.length, count + pageSize));
    }, {
      root: scroller instanceof Element ? scroller : null,
      rootMargin: `${PRELOAD_MARGIN_PX}px 0px`
    });
    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [loaded, ranked.length, pageSize]);
  (0, import_react14.useEffect)(() => {
    const node = listRef.current;
    if (node === null) return;
    const scroller = node.closest(".dsh-invest-instrument-scroll");
    let frame = 0;
    let last = -1;
    const raf = (callback) => typeof requestAnimationFrame === "function" ? requestAnimationFrame(callback) : setTimeout(callback, 16);
    const cancel = (id) => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
      else clearTimeout(id);
    };
    const measure = () => {
      frame = 0;
      const rect = node.getBoundingClientRect();
      const viewTop = scroller === null ? 0 : scroller.getBoundingClientRect().top;
      const viewHeight = scroller === null ? window.innerHeight : scroller.clientHeight;
      const first = Math.max(0, Math.floor((viewTop - rect.top) / ROW_HEIGHT));
      const center = first + Math.floor(viewHeight / ROW_HEIGHT / 2) + Math.floor(pageSize / 2);
      const max = Math.max(0, Math.ceil(loadedCount / pageSize) - 1);
      const next = Math.min(max, Math.max(0, Math.floor(center / pageSize)));
      if (next === last) return;
      last = next;
      setQuoteChunk(next);
    };
    const onScroll = () => {
      if (frame === 0) frame = raf(measure);
    };
    const target = scroller ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    measure();
    return () => {
      target.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame !== 0) cancel(frame);
    };
  }, [loadedCount, pageSize, ranked.length]);
  const maxChunk = Math.max(0, Math.ceil(Math.max(1, loadedCount) / pageSize) - 1);
  const activeChunk = Math.min(quoteChunk, maxChunk);
  const quoteRows = showQuotes ? ranked.slice(activeChunk * pageSize, Math.min((activeChunk + 1) * pageSize, loadedCount)) : [];
  const symbolsKey = quoteRows.map((entry) => entry.row.instrumentId).filter((id) => id !== void 0).join(",");
  (0, import_react14.useEffect)(() => {
    onSymbolsChange?.(symbolsKey === "" ? [] : symbolsKey.split(","));
  }, [symbolsKey]);
  const loadMore = () => {
    setLoaded((count) => Math.min(ranked.length, count + pageSize));
  };
  return /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)(import_jsx_runtime29.Fragment, { children: [
    searchable ? /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)("div", { className: "dsh-invest-market-constituent-search", children: [
      /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
        Search,
        {
          className: "dsh-invest-market-constituent-search-icon",
          size: 13,
          strokeWidth: 1.75,
          "aria-hidden": "true"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
        "input",
        {
          type: "search",
          className: "dsh-invest-market-constituent-search-input",
          "data-testid": "market-constituent-search",
          value: query,
          placeholder: t("constituents.search"),
          "aria-label": t("constituents.searchAria"),
          onChange: (event) => {
            setQuery(event.target.value);
            setLoaded(pageSize);
            setQuoteChunk(0);
          }
        }
      )
    ] }) : null,
    /* @__PURE__ */ (0, import_jsx_runtime29.jsxs)(
      "div",
      {
        className: `dsh-invest-market-constituent-columns${showQuotes ? " is-quoted" : ""}${showWeight ? " is-weighted" : ""}`,
        "aria-hidden": "true",
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-column-name", children: t("constituents.listName") }),
          showWeight ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-column-weight", children: t("constituents.weight") }) : null,
          showQuotes ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("span", { className: "dsh-invest-market-constituent-column-price", children: t("constituents.price") }) : null
        ]
      }
    ),
    ranked.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("p", { className: "dsh-invest-market-constituent-nomatch", role: "status", children: noMatchText ?? t("constituents.noMatch") }) : /* @__PURE__ */ (0, import_jsx_runtime29.jsx)("ol", { className: "dsh-invest-market-constituent-list", ref: listRef, children: shown.map((entry) => /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      Row2,
      {
        entry,
        showWeight,
        showQuotes,
        maxWeight,
        t: translate,
        locale,
        quote: entry.row.instrumentId === void 0 ? void 0 : quotes?.get(entry.row.instrumentId),
        ...onOpen === void 0 ? {} : { onOpen: openRow }
      },
      entry.row.id
    )) }),
    loaded < ranked.length ? /* @__PURE__ */ (0, import_jsx_runtime29.jsx)(
      "button",
      {
        ref: sentinelRef,
        type: "button",
        className: "dsh-invest-market-text-button dsh-invest-market-constituent-more",
        "data-testid": "market-constituent-more",
        onClick: loadMore,
        children: t("constituents.loadMore")
      }
    ) : null
  ] });
}

// src/client/detail-tabs/constituent-quotes.tsx
var import_react15 = require("react");
var import_jsx_runtime30 = require("react/jsx-runtime");
var CONSTITUENT_QUOTES_DATASET = "tencent:quotes";
var CONSTITUENT_QUOTES_MAX = 100;
var CONSTITUENT_QUOTES_KEEP = 400;
function ConstituentQuoteFeed(props) {
  const { data, symbols, onQuotes } = props;
  const requestedKey = symbols.join(",");
  const state = useDataset(
    data,
    CONSTITUENT_QUOTES_DATASET,
    { symbols: requestedKey }
  );
  (0, import_react15.useEffect)(() => {
    if (state.status === "ready") {
      onQuotes(Array.isArray(state.value.quotes) ? state.value.quotes : [], symbols);
    } else if (state.status === "empty" || state.status === "error") {
      onQuotes([], symbols);
    }
  }, [state, onQuotes, requestedKey]);
  return null;
}
function sameSymbols(left, right) {
  if (left.length !== right.length) return false;
  return left.every((one, at) => one === right[at]);
}
function useConstituentQuotes(data) {
  const [symbols, setSymbols] = (0, import_react15.useState)([]);
  const [quotes, setQuotes] = (0, import_react15.useState)(() => /* @__PURE__ */ new Map());
  const onSymbolsChange = (0, import_react15.useCallback)((instrumentIds) => {
    const next = instrumentIds.filter((id) => id.startsWith("tencent:")).map((id) => id.slice("tencent:".length)).slice(0, CONSTITUENT_QUOTES_MAX);
    setSymbols((previous) => sameSymbols(previous, next) ? previous : next);
  }, []);
  const onQuotes = (0, import_react15.useCallback)((incoming, requested) => {
    setQuotes((previous) => {
      const next = new Map(previous);
      for (const symbol of requested) next.delete(symbol);
      for (const quote of incoming) {
        next.delete(quote.symbol);
        next.set(quote.symbol, quote);
      }
      while (next.size > CONSTITUENT_QUOTES_KEEP) {
        const oldest = next.keys().next().value;
        if (oldest === void 0) break;
        next.delete(oldest);
      }
      return next;
    });
  }, []);
  const quoteMap = (0, import_react15.useMemo)(() => {
    const map = /* @__PURE__ */ new Map();
    for (const [symbol, quote] of quotes) map.set(`tencent:${symbol}`, quote);
    return map;
  }, [quotes]);
  const feed = symbols.length === 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime30.jsx)(ConstituentQuoteFeed, { data, symbols, onQuotes });
  return { quotes: quoteMap, onSymbolsChange, feed };
}

// src/client/detail-tabs/use-detail-sources.ts
var import_react16 = require("react");
function sourceKey(source) {
  return `${source.id}\0${canonicalCacheParams(source.params)}`;
}
function useDetailSources(data, cache, sources) {
  const keys = sources.map(sourceKey).join("|");
  const [cursor, setCursor] = (0, import_react16.useState)(0);
  const active = sources[Math.min(cursor, sources.length - 1)];
  const state = useDataset(data, active.id, active.params, cursor, cache);
  const errorCode = state.status === "error" ? state.code : "";
  (0, import_react16.useEffect)(() => {
    setCursor(0);
  }, [keys]);
  (0, import_react16.useEffect)(() => {
    if (state.status !== "error") return;
    if (cursor >= sources.length - 1) return;
    setCursor((one) => Math.min(one + 1, sources.length - 1));
  }, [state.status, errorCode, cursor, sources.length]);
  const retry = (0, import_react16.useCallback)(() => {
    if (cursor === 0) {
      state.retry();
      return;
    }
    setCursor(0);
  }, [cursor, state.retry]);
  return { ...state, sourceId: active.id, retry };
}

// src/client/detail-tabs/index-constituents.tsx
var import_jsx_runtime31 = require("react/jsx-runtime");
function sourcesOf(index, board) {
  if (board !== void 0) {
    return [{ id: "eastmoney:board-members", params: { board } }];
  }
  const code = index ?? "";
  return [
    { id: "eastmoney:index-constituents", params: { index: code } },
    { id: "cnindex:csi-constituents", params: { index: code } },
    { id: "cnindex:cni-constituents", params: { index: code } },
    { id: "lixinger:index-constituents", params: { index: code } },
    { id: "sina:index-constituents", params: { index: code } }
  ];
}
function tickerOf(row) {
  return tickerOfConstituent(row);
}
function listRowsOf(rows, t) {
  return rows.map((row, at) => {
    const ticker = tickerOf(row);
    return {
      id: `${row.code}:${at}`,
      name: row.name,
      code: row.code,
      market: marketLabelOfConstituent(row, t),
      weightPercent: row.weightPercent,
      instrumentId: ticker === void 0 ? void 0 : `tencent:${ticker}`
    };
  });
}
function ConstituentsBody(props) {
  const { index, board, ctx, deps, t, locale } = props;
  const sources = (0, import_react17.useMemo)(() => sourcesOf(index, board), [index, board]);
  const state = useDetailSources(deps.data, deps.cache, sources);
  const { quotes, onSymbolsChange, feed } = useConstituentQuotes(deps.data);
  const rows = state.status === "ready" && Array.isArray(state.value.rows) ? state.value.rows : [];
  const listRows = listRowsOf(rows, t);
  return /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(
    DetailTabFrame,
    {
      state,
      t,
      onRetry: state.retry,
      testId: "market-constituents",
      emptyHint: t("constituents.emptyHint"),
      errorHint: t("constituents.errorHint"),
      skeletonRows: 5,
      children: /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("div", { className: "dsh-invest-market-constituents", children: [
        /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("div", { className: "dsh-invest-market-constituent-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("span", { className: "dsh-invest-market-constituent-index", children: board ?? index }),
          /* @__PURE__ */ (0, import_jsx_runtime31.jsxs)("span", { className: "dsh-invest-market-constituent-count", children: [
            t("constituents.count", { count: rows.length }),
            state.sourceId.startsWith("cnindex:") ? ` · ${t("constituents.official")}` : ""
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(
          ConstituentList,
          {
            rows: listRows,
            t,
            locale,
            quotes,
            onSymbolsChange,
            onOpen: (row) => {
              openConstituent(ctx, deps, row);
            }
          },
          `${state.sourceId}:${index ?? board}`
        ),
        feed
      ] })
    }
  );
}
function ConstituentsTab(props) {
  const { t, locale } = useDetailLocale(props.deps.localeSource);
  const index = indexCodeOfInstrument(props.ctx.target.instrumentId);
  const board = boardCodeOfInstrument(props.ctx.target.instrumentId);
  if (index === void 0 && board === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime31.jsx)("p", { className: "dsh-invest-market-empty", children: t("constituents.notIndex") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime31.jsx)(ConstituentsBody, { index, board, ctx: props.ctx, deps: props.deps, t, locale });
}

// src/client/detail-tabs/use-detail-dataset.ts
function useDetailDataset(data, cache, source) {
  return useDataset(data, source.id, source.params, 0, cache);
}

// src/client/detail-tabs/sectors.tsx
var import_jsx_runtime32 = require("react/jsx-runtime");
function SectorsBody(props) {
  const { t } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "eastmoney:stock-sectors", params: { venue: props.stock.venue, ticker: props.stock.ticker } }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime32.jsx)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-sectors",
      emptyHint: t("sectors.emptyHint"),
      errorHint: t("sectors.errorHint"),
      children: state.status === "ready" && state.value.sectors.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("ul", { className: "dsh-invest-market-detail-list", children: state.value.sectors.map((sector) => /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime32.jsxs)(
        "button",
        {
          type: "button",
          className: "dsh-invest-market-board-row",
          "aria-label": t("sectors.open", { name: sector.name }),
          onClick: () => {
            props.ctx.openSymbol(`eastmoney.board:${sector.code}`);
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("span", { className: "dsh-invest-market-board-name", children: sector.name }),
            /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("span", { className: "dsh-invest-market-board-code", children: sector.code }),
            /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("span", { className: `dsh-invest-market-change ${(sector.changePct ?? 0) >= 0 ? "is-up" : "is-down"}`, children: sector.changePct === void 0 ? "—" : `${sector.changePct.toFixed(2)}%` })
          ]
        }
      ) }, sector.code)) }) : null
    }
  );
}
function SectorsTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const ref = eastmoneyStockOf(props.ctx.target.instrumentId);
  if (ref === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime32.jsx)("p", { className: "dsh-invest-market-empty", children: t("sectors.notStock") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime32.jsx)(SectorsBody, { ctx: props.ctx, deps: props.deps, stock: ref, t });
}

// src/client/detail-tabs/fund-flow.tsx
var import_jsx_runtime33 = require("react/jsx-runtime");
function money(value3) {
  const abs = Math.abs(value3);
  if (abs >= 1e8) return `${(value3 / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(value3 / 1e4).toFixed(0)}万`;
  return String(value3);
}
function FundFlowBody(props) {
  const { t } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "eastmoney:stock-fund-flow", params: { venue: props.stock.venue, ticker: props.stock.ticker, days: 20 } }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-fund-flow",
      emptyHint: t("fundFlow.emptyHint"),
      errorHint: t("fundFlow.errorHint"),
      children: [
        state.status === "ready" && state.value.points.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("p", { className: "dsh-invest-market-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
          /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("fundFlow.emptyHint") })
        ] }) : null,
        state.status === "ready" && state.value.points.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("div", { className: "dsh-invest-market-fund-flow", children: [
          state.value.summary === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("div", { className: "dsh-invest-market-fund-flow-summary", children: [
            /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("span", { children: t("fundFlow.latest") }),
            /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("strong", { className: state.value.summary.mainNet >= 0 ? "is-up" : "is-down", children: money(state.value.summary.mainNet) }),
            /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("span", { className: state.value.summary.mainPct >= 0 ? "is-up" : "is-down", children: [
              state.value.summary.mainPct.toFixed(2),
              "%"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
            /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("tr", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("th", { children: t("fundFlow.date") }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("th", { children: t("fundFlow.main") }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("th", { children: t("fundFlow.pct") }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("th", { children: t("fundFlow.super") }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("th", { children: t("fundFlow.large") })
            ] }) }),
            /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("tbody", { children: state.value.points.slice().reverse().map((point) => /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("tr", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("td", { children: point.date }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("td", { className: point.mainNet >= 0 ? "is-up" : "is-down", children: money(point.mainNet) }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsxs)("td", { className: point.mainPct >= 0 ? "is-up" : "is-down", children: [
                point.mainPct.toFixed(2),
                "%"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("td", { children: point.superLargeNet === void 0 ? "—" : money(point.superLargeNet) }),
              /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("td", { children: point.largeNet === void 0 ? "—" : money(point.largeNet) })
            ] }, point.date)) })
          ] })
        ] }) : null
      ]
    }
  );
}
function FundFlowTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const stock = eastmoneyStockOf(props.ctx.target.instrumentId);
  if (stock === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime33.jsx)("p", { className: "dsh-invest-market-empty", children: t("fundFlow.notStock") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime33.jsx)(FundFlowBody, { ctx: props.ctx, deps: props.deps, stock, t });
}

// src/client/detail-tabs/research.tsx
var import_jsx_runtime34 = require("react/jsx-runtime");
function ResearchBody(props) {
  const { t } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "eastmoney:stock-research", params: { venue: props.stock.venue, ticker: props.stock.ticker, limit: 20 } }
  );
  const empty = state.status === "ready" && state.value.items.length === 0;
  return /* @__PURE__ */ (0, import_jsx_runtime34.jsxs)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-research",
      emptyHint: t("research.emptyHint"),
      errorHint: t("research.errorHint"),
      children: [
        empty ? /* @__PURE__ */ (0, import_jsx_runtime34.jsxs)("p", { className: "dsh-invest-market-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime34.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
          /* @__PURE__ */ (0, import_jsx_runtime34.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("research.emptyHint") })
        ] }) : null,
        state.status === "ready" && state.value.items.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime34.jsx)("ul", { className: "dsh-invest-market-detail-list", children: state.value.items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime34.jsxs)("li", { className: "dsh-invest-market-research-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime34.jsx)(
            "a",
            {
              className: "dsh-invest-market-research-title",
              href: item.url ?? "#",
              target: "_blank",
              rel: "noreferrer noopener",
              children: item.title
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime34.jsxs)("span", { className: "dsh-invest-market-research-meta", children: [
            item.org,
            " · ",
            item.publishedAt,
            item.rating === void 0 ? "" : ` · ${item.rating}`
          ] })
        ] }, item.id)) }) : null
      ]
    }
  );
}
function ResearchTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const stock = eastmoneyStockOf(props.ctx.target.instrumentId);
  if (stock === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime34.jsx)("p", { className: "dsh-invest-market-empty", children: t("research.notStock") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime34.jsx)(ResearchBody, { deps: props.deps, stock, t });
}

// src/client/detail-tabs/ownership.tsx
var import_jsx_runtime35 = require("react/jsx-runtime");
function money2(value3) {
  if (value3 === void 0) return "—";
  const abs = Math.abs(value3);
  if (abs >= 1e8) return `${(value3 / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(value3 / 1e4).toFixed(0)}万`;
  return String(value3);
}
function Section2(props) {
  const { title, section, t, children } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("section", { className: "dsh-invest-market-ownership-section", children: [
    /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("h4", { className: "dsh-invest-market-ownership-title", children: title }),
    section?.status === "error" ? /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("p", { className: "dsh-invest-market-empty", title: section.message, children: /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("ownership.sectionError") }) }) : section?.status === "empty" ? /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("p", { className: "dsh-invest-market-empty", children: /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("state.empty") }) }) : children
  ] });
}
function OwnershipBody(props) {
  const { t } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "eastmoney:stock-ownership", params: { venue: props.stock.venue, ticker: props.stock.ticker } }
  );
  const sections = state.status === "ready" ? state.value.sections : void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime35.jsx)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-ownership",
      emptyHint: t("ownership.emptyHint"),
      errorHint: t("ownership.errorHint"),
      children: sections === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("div", { className: "dsh-invest-market-ownership", children: [
        /* @__PURE__ */ (0, import_jsx_runtime35.jsx)(Section2, { title: t("ownership.dragon"), section: sections.dragonTiger, t, children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.date") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.reason") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.net") })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("tbody", { children: sections.dragonTiger.rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.date }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.reason || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { className: row.netBuy >= 0 ? "is-up" : "is-down", children: money2(row.netBuy) })
          ] }, `${row.date}:${row.reason}`)) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime35.jsx)(Section2, { title: t("ownership.margin"), section: sections.margin, t, children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.date") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.financing") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.securities") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.total") })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("tbody", { children: sections.margin.rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.date }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: money2(row.financingBalance) }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: money2(row.securitiesBalance) }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: money2(row.totalBalance) })
          ] }, row.date)) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime35.jsx)(Section2, { title: t("ownership.holders"), section: sections.holders, t, children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.date") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.holderNum") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.change") })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("tbody", { children: sections.holders.rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.date }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.holderNum.toLocaleString() }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { className: (row.changeRatio ?? 0) <= 0 ? "is-down" : "is-up", children: row.changeRatio === void 0 ? "—" : `${row.changeRatio.toFixed(2)}%` })
          ] }, row.date)) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime35.jsx)(Section2, { title: t("ownership.dividends"), section: sections.dividends, t, children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.date") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.bonus") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.plan") })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("tbody", { children: sections.dividends.rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.date }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.bonusRmb === void 0 ? "—" : `${row.bonusRmb}元` }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.plan ?? "—" })
          ] }, `${row.date}:${row.plan ?? ""}`)) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime35.jsx)(Section2, { title: t("ownership.block"), section: sections.blockTrades, t, children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.date") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.price") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.premium") }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("th", { children: t("ownership.amount") })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("tbody", { children: sections.blockTrades.rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime35.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.date }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: row.price ?? "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { className: (row.premiumPct ?? 0) >= 0 ? "is-up" : "is-down", children: row.premiumPct === void 0 ? "—" : `${row.premiumPct.toFixed(2)}%` }),
            /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("td", { children: money2(row.amount) })
          ] }, `${row.date}:${row.price ?? ""}`)) })
        ] }) })
      ] })
    }
  );
}
function OwnershipTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const stock = eastmoneyStockOf(props.ctx.target.instrumentId);
  if (stock === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime35.jsx)("p", { className: "dsh-invest-market-empty", children: t("ownership.notStock") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime35.jsx)(OwnershipBody, { deps: props.deps, stock, t });
}

// src/client/detail-tabs/etf-holdings.tsx
var import_jsx_runtime36 = require("react/jsx-runtime");
var FMP_TICKER = /^[A-Z0-9.^-]{1,16}$/;
function listRowsOf2(rows, fmp, t) {
  return rows.map((row, at) => {
    if (fmp) {
      const symbol = row.code.trim().toUpperCase();
      return {
        id: `${row.code}:${at}`,
        name: row.name,
        code: row.code,
        market: t("constituents.us"),
        weightPercent: row.weightPercent,
        instrumentId: FMP_TICKER.test(symbol) ? `fmp:${symbol}` : void 0
      };
    }
    const ticker = tickerOfConstituent(row);
    return {
      id: `${row.code}:${at}`,
      name: row.name,
      code: row.code,
      market: marketLabelOfConstituent(row, t),
      weightPercent: row.weightPercent,
      instrumentId: ticker === void 0 ? void 0 : `tencent:${ticker}`
    };
  });
}
function EtfHoldingsBody(props) {
  const { t, holding, locale } = props;
  const fmp = holding.id === "fmp:etf-holdings";
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: holding.id, params: fmp ? { ticker: holding.ticker } : { venue: holding.venue, ticker: holding.ticker } }
  );
  const { quotes, onSymbolsChange, feed } = useConstituentQuotes(props.deps.data);
  const rows = state.status === "ready" ? state.value.rows : [];
  const listRows = listRowsOf2(rows, fmp, t);
  return /* @__PURE__ */ (0, import_jsx_runtime36.jsxs)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-etf-holdings",
      emptyHint: t("etfHoldings.emptyHint"),
      errorHint: t("etfHoldings.errorHint"),
      children: [
        state.status === "ready" && rows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime36.jsxs)("p", { className: "dsh-invest-market-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime36.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
          /* @__PURE__ */ (0, import_jsx_runtime36.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("etfHoldings.emptyHint") })
        ] }) : null,
        rows.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime36.jsxs)("div", { className: "dsh-invest-market-constituents", children: [
          /* @__PURE__ */ (0, import_jsx_runtime36.jsxs)("div", { className: "dsh-invest-market-constituent-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime36.jsx)("span", { className: "dsh-invest-market-constituent-index", children: holding.ticker }),
            /* @__PURE__ */ (0, import_jsx_runtime36.jsxs)("span", { className: "dsh-invest-market-constituent-count", children: [
              t("etfHoldings.count", { count: rows.length }),
              state.status === "ready" && state.value.asOf !== void 0 ? ` · ${state.value.asOf}` : ""
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime36.jsx)(
            ConstituentList,
            {
              rows: listRows,
              t,
              locale,
              ...fmp ? {} : { quotes, onSymbolsChange },
              onOpen: (row) => {
                openConstituent(props.ctx, props.deps, row);
              }
            },
            `${holding.id}:${holding.ticker}`
          ),
          fmp ? null : feed
        ] }) : null
      ]
    }
  );
}
function EtfHoldingsTab(props) {
  const { t, locale } = useDetailLocale(props.deps.localeSource);
  const ref = etfHoldingsOf(props.ctx.target.instrumentId);
  if (ref === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime36.jsx)("p", { className: "dsh-invest-market-empty", children: t("etfHoldings.notEtf") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime36.jsx)(EtfHoldingsBody, { ctx: props.ctx, deps: props.deps, holding: ref, t, locale });
}

// src/client/detail-tabs/index-valuation.tsx
var import_react18 = require("react");
var import_jsx_runtime37 = require("react/jsx-runtime");
function OfficialFacts(props) {
  const { value: value3, t } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("dl", { className: "dsh-invest-market-facts", children: [
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.peTotal") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: value3.peTotal?.toFixed(2) ?? "—" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.peCalc") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: value3.peCalculation?.toFixed(2) ?? "—" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.dividendTotal") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("dd", { children: [
        value3.dividendYieldTotalPercent?.toFixed(2) ?? "—",
        "%"
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.dividendCalc") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("dd", { children: [
        value3.dividendYieldCalculationPercent?.toFixed(2) ?? "—",
        "%"
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.asOf") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: value3.asOf })
    ] })
  ] });
}
function pct(value3) {
  return value3 === void 0 ? "—" : `${value3.toFixed(2)}%`;
}
function LixingerFacts(props) {
  const { value: value3, t, locale } = props;
  return /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("dl", { className: "dsh-invest-market-facts", children: [
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.peTtm") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: value3.peTtm?.toFixed(2) ?? "—" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.pePercentile") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: pct(value3.peTtmPercentile10y) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.pb") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: value3.pb?.toFixed(2) ?? "—" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.pbPercentile") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: pct(value3.pbPercentile10y) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.dividend") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: pct(value3.dividendYieldPercent) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.dividendPercentile") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: pct(value3.dividendYieldPercentile10y) })
    ] }),
    value3.marketCap === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.marketCap") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: formatAmount(value3.marketCap, locale) })
    ] }),
    value3.asOf === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime37.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dt", { children: t("valuation.asOf") }),
      /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("dd", { children: value3.asOf })
    ] })
  ] });
}
function ValuationBody2(props) {
  const { t, index, locale } = props;
  const sources = (0, import_react18.useMemo)(() => [
    { id: "cnindex:index-valuation", params: { index } },
    { id: "lixinger:index-fundamental", params: { index } }
  ], [index]);
  const state = useDetailSources(props.deps.data, props.deps.cache, sources);
  const fromLixinger = state.sourceId === "lixinger:index-fundamental";
  return /* @__PURE__ */ (0, import_jsx_runtime37.jsx)(
    DetailTabFrame,
    {
      state,
      t,
      onRetry: state.retry,
      testId: "market-index-valuation",
      emptyHint: fromLixinger ? t("valuation.lixingerEmpty") : t("valuation.emptyHint"),
      errorHint: t("valuation.errorHint"),
      children: state.status === "ready" ? fromLixinger ? /* @__PURE__ */ (0, import_jsx_runtime37.jsx)(LixingerFacts, { value: state.value, t, locale }) : /* @__PURE__ */ (0, import_jsx_runtime37.jsx)(OfficialFacts, { value: state.value, t }) : null
    }
  );
}
function IndexValuationTab(props) {
  const { t, locale } = useDetailLocale(props.deps.localeSource);
  const index = indexCodeOfInstrument(props.ctx.target.instrumentId);
  if (index === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime37.jsx)("p", { className: "dsh-invest-market-empty", children: t("valuation.notIndex") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime37.jsx)(ValuationBody2, { deps: props.deps, index, t, locale });
}

// src/client/detail-tabs/fundamentals.tsx
var import_jsx_runtime38 = require("react/jsx-runtime");
function pct2(value3) {
  return value3 === void 0 ? "—" : `${value3.toFixed(2)}%`;
}
function FinancialsSection(props) {
  const { t, market, ticker, locale } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "lixinger:company-financials", params: { market, ticker } }
  );
  const rows = state.status === "ready" && Array.isArray(state.value.rows) ? state.value.rows : [];
  if (rows.length === 0) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("section", { className: "dsh-invest-market-fundamentals-financials", children: [
    /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("h4", { className: "dsh-invest-market-section-title", children: t("fundamentals.financials") }),
    /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
      /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("tr", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.period") }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.revenue") }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.netProfit") }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.roe") })
      ] }) }),
      /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("tbody", { children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("tr", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.period }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.revenue === void 0 ? "—" : formatAmount(row.revenue, locale) }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.netProfit === void 0 ? "—" : formatAmount(row.netProfit, locale) }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: pct2(row.roePercent) })
      ] }, row.period)) })
    ] })
  ] });
}
function DividendsSection(props) {
  const { t, market, ticker, locale } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "lixinger:company-dividend", params: { market, ticker } }
  );
  const rows = state.status === "ready" && Array.isArray(state.value.rows) ? state.value.rows.slice(0, 5) : [];
  if (rows.length === 0) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("section", { className: "dsh-invest-market-fundamentals-dividends", children: [
    /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("h4", { className: "dsh-invest-market-section-title", children: t("fundamentals.dividends") }),
    /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
      /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("tr", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.period") }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.perShare") }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.exDate") })
      ] }) }),
      /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("tbody", { children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("tr", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.date }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.dividendPerShare === void 0 ? row.content ?? "—" : row.dividendPerShare.toFixed(3) }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.exDate ?? "—" })
      ] }, row.date)) })
    ] })
  ] });
}
function EquitySection(props) {
  const { t, market, ticker, locale } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "lixinger:company-equity-change", params: { market, ticker } }
  );
  const rows = state.status === "ready" && Array.isArray(state.value.rows) ? state.value.rows.slice(0, 3) : [];
  if (rows.length === 0) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("section", { className: "dsh-invest-market-fundamentals-equity", children: [
    /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("h4", { className: "dsh-invest-market-section-title", children: t("fundamentals.equity") }),
    /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
      /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("tr", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.period") }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.totalShares") }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("th", { scope: "col", children: t("fundamentals.changeReason") })
      ] }) }),
      /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("tbody", { children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("tr", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.date }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.totalShares === void 0 ? "—" : formatAmount(row.totalShares, locale) }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("td", { children: row.changeReason ?? "—" })
      ] }, row.date)) })
    ] })
  ] });
}
function FundamentalsBody(props) {
  const { t, market, ticker, locale } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "lixinger:company-fundamental", params: { market, ticker } }
  );
  return /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-fundamentals",
      emptyHint: t("fundamentals.emptyHint"),
      errorHint: t("fundamentals.errorHint"),
      children: [
        state.status === "ready" ? /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("dl", { className: "dsh-invest-market-facts", children: [
          /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.peTtm") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: state.value.peTtm?.toFixed(2) ?? "—" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.pePercentile") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: pct2(state.value.peTtmPercentile10y) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.pb") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: state.value.pb?.toFixed(2) ?? "—" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.pbPercentile") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: pct2(state.value.pbPercentile10y) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.ps") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: state.value.psTtm?.toFixed(2) ?? "—" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.dividend") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: pct2(state.value.dividendYieldPercent) })
          ] }),
          state.value.marketCap === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.marketCap") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: formatAmount(state.value.marketCap, locale) })
          ] }),
          state.value.asOf === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime38.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dt", { children: t("fundamentals.asOf") }),
            /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("dd", { children: state.value.asOf })
          ] })
        ] }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)(FinancialsSection, { deps: props.deps, market, ticker, t, locale }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)(DividendsSection, { deps: props.deps, market, ticker, t, locale }),
        /* @__PURE__ */ (0, import_jsx_runtime38.jsx)(EquitySection, { deps: props.deps, market, ticker, t, locale })
      ]
    }
  );
}
function FundamentalsTab(props) {
  const { t, locale } = useDetailLocale(props.deps.localeSource);
  const ref = lixingerCompanyOf(props.ctx.target.instrumentId);
  if (ref === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime38.jsx)("p", { className: "dsh-invest-market-empty", children: t("fundamentals.notStock") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime38.jsx)(
    FundamentalsBody,
    {
      deps: props.deps,
      market: ref.market,
      ticker: ref.ticker,
      t,
      locale
    }
  );
}

// src/client/detail-tabs/global-quote.tsx
var import_jsx_runtime39 = require("react/jsx-runtime");
function value(value3, digits = 2) {
  return value3 === null || value3 === void 0 || !Number.isFinite(value3) ? "—" : value3.toLocaleString("en-US", { maximumFractionDigits: digits });
}
function DayRange(props) {
  const { quote, t } = props;
  const low = quote.low;
  const high = quote.high;
  if (low === null || high === null || !Number.isFinite(low) || !Number.isFinite(high) || high <= low) {
    return null;
  }
  const clamped = Math.min(high, Math.max(low, quote.price));
  const position = (clamped - low) / (high - low) * 100;
  const amplitude = quote.previousClose !== null && quote.previousClose > 0 ? (high - low) / quote.previousClose * 100 : void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { className: "dsh-invest-market-range", children: [
    /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { className: "dsh-invest-market-range-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("span", { children: t("globalQuote.range") }),
      amplitude === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("span", { children: [
        t("globalQuote.amplitude"),
        " ",
        amplitude.toFixed(2),
        "%"
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime39.jsx)(
      "div",
      {
        className: "dsh-invest-market-range-track",
        role: "img",
        "aria-label": `${t("globalQuote.range")}: ${value(low)} - ${value(high)}`,
        children: /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("span", { className: "dsh-invest-market-range-marker", style: { left: `${position}%` } })
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { className: "dsh-invest-market-range-labels", children: [
      /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("span", { children: [
        t("globalQuote.low"),
        " ",
        value(low)
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("span", { children: [
        t("globalQuote.high"),
        " ",
        value(high)
      ] })
    ] })
  ] });
}
function GlobalBody(props) {
  const { t, id } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "sina:global", params: {} }
  );
  const quote = state.status === "ready" ? state.value.quotes.find((one) => one.id === id) : void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime39.jsx)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-global-quote",
      emptyHint: t("globalQuote.emptyHint"),
      errorHint: t("globalQuote.errorHint"),
      children: quote === void 0 ? /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("p", { className: "dsh-invest-market-empty", children: [
        /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
        /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("globalQuote.emptyHint") })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { className: "dsh-invest-market-quote", children: [
        /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("dl", { className: "dsh-invest-market-facts is-quote", children: [
          /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dt", { children: t("globalQuote.last") }),
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dd", { children: value(quote.price) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dt", { children: t("globalQuote.change") }),
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dd", { children: value(quote.change) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dt", { children: t("globalQuote.pct") }),
            /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("dd", { children: [
              value(quote.changePct),
              "%"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dt", { children: t("globalQuote.prevClose") }),
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dd", { children: value(quote.previousClose) })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime39.jsx)(DayRange, { quote, t }),
        quote.open === null && quote.high === null && quote.low === null ? null : /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("dl", { className: "dsh-invest-market-facts is-quote", children: [
          /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dt", { children: t("globalQuote.open") }),
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dd", { children: value(quote.open) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dt", { children: t("globalQuote.high") }),
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dd", { children: value(quote.high) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime39.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dt", { children: t("globalQuote.low") }),
            /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("dd", { children: value(quote.low) })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("p", { className: "dsh-invest-market-hint", children: t("globalQuote.noChart") })
      ] })
    }
  );
}
function GlobalQuoteTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const id = globalIdOf(props.ctx.target.instrumentId);
  if (id === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime39.jsx)("p", { className: "dsh-invest-market-empty", children: t("globalQuote.notGlobal") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime39.jsx)(GlobalBody, { deps: props.deps, id, t });
}

// src/client/detail-tabs/world-quote.tsx
var import_jsx_runtime40 = require("react/jsx-runtime");
function value2(value3, digits = 2) {
  return value3 === null || value3 === void 0 || !Number.isFinite(value3) ? "—" : value3.toLocaleString("en-US", { maximumFractionDigits: digits });
}
function WorldBody(props) {
  const { deps, id, hasChart, t } = props;
  const state = useDetailDataset(deps.data, deps.cache, { id: "sina:world-indices", params: {} });
  const quote = state.status === "ready" ? state.value.quotes.find((one) => one.id === id) : void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime40.jsx)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-world-quote",
      emptyHint: t("globalQuote.emptyHint"),
      errorHint: t("globalQuote.errorHint"),
      children: quote === void 0 ? /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("p", { className: "dsh-invest-market-empty", children: [
        /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
        /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("globalQuote.emptyHint") })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { className: "dsh-invest-market-quote", children: [
        /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("dl", { className: "dsh-invest-market-facts is-quote", children: [
          /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dt", { children: t("globalQuote.last") }),
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dd", { children: value2(quote.price) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dt", { children: t("globalQuote.change") }),
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dd", { children: value2(quote.change) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dt", { children: t("globalQuote.pct") }),
            /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("dd", { children: [
              value2(quote.changePct),
              "%"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dt", { children: t("globalQuote.prevClose") }),
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dd", { children: value2(quote.previousClose) })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime40.jsx)(DayRange, { quote, t }),
        quote.open === null && quote.high === null && quote.low === null ? null : /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("dl", { className: "dsh-invest-market-facts is-quote", children: [
          /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dt", { children: t("globalQuote.open") }),
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dd", { children: value2(quote.open) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dt", { children: t("globalQuote.high") }),
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dd", { children: value2(quote.high) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime40.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dt", { children: t("globalQuote.low") }),
            /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("dd", { children: value2(quote.low) })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("p", { className: "dsh-invest-market-hint", children: hasChart ? t("globalQuote.worldSource") : t("globalQuote.worldNoChart") })
      ] })
    }
  );
}
function WorldQuoteTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const id = worldIndexIdOf(props.ctx.target.instrumentId);
  if (id === void 0) return /* @__PURE__ */ (0, import_jsx_runtime40.jsx)("p", { className: "dsh-invest-market-empty", children: t("globalQuote.notGlobal") });
  return /* @__PURE__ */ (0, import_jsx_runtime40.jsx)(WorldBody, { deps: props.deps, id, hasChart: props.ctx.template === "market:index", t });
}

// src/client/detail-tabs/options.tsx
var import_jsx_runtime41 = require("react/jsx-runtime");
function OptionsBody(props) {
  const { t, underlying } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "sina:option-chain", params: { underlying } }
  );
  const rows = state.status === "ready" ? state.value.rows : [];
  return /* @__PURE__ */ (0, import_jsx_runtime41.jsxs)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-options",
      emptyHint: t("options.emptyHint"),
      errorHint: t("options.errorHint"),
      children: [
        state.status === "ready" && rows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime41.jsxs)("p", { className: "dsh-invest-market-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
          /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("options.emptyHint") })
        ] }) : null,
        rows.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime41.jsxs)("table", { className: "dsh-invest-market-data-table", children: [
          /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime41.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("th", { children: t("options.name") }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("th", { children: t("options.type") }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("th", { children: t("options.strike") }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("th", { children: t("options.last") }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("th", { children: t("options.pct") }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("th", { children: t("options.oi") })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("tbody", { children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime41.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("td", { children: row.name }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("td", { children: row.type === "call" ? t("options.call") : t("options.put") }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("td", { children: row.strike.toFixed(4) }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("td", { children: row.last?.toFixed(4) ?? "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("td", { className: (row.changePct ?? 0) >= 0 ? "is-up" : "is-down", children: row.changePct === void 0 ? "—" : `${row.changePct.toFixed(2)}%` }),
            /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("td", { children: row.openInterest?.toLocaleString() ?? "—" })
          ] }, row.code)) })
        ] }) : null
      ]
    }
  );
}
function OptionsTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const underlying = optionUnderlyingOf(props.ctx.target.instrumentId);
  if (underlying === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime41.jsx)("p", { className: "dsh-invest-market-empty", children: t("options.notSupported") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime41.jsx)(OptionsBody, { deps: props.deps, underlying, t });
}

// src/client/detail-tabs/related-etfs.tsx
var import_jsx_runtime42 = require("react/jsx-runtime");
function RelatedBody(props) {
  const { t, index } = props;
  const state = useDetailDataset(
    props.deps.data,
    props.deps.cache,
    { id: "lixinger:tracking-fund", params: { index } }
  );
  const rows = state.status === "ready" ? state.value.rows : [];
  return /* @__PURE__ */ (0, import_jsx_runtime42.jsxs)(
    DetailTabFrame,
    {
      state,
      t,
      testId: "market-related-etfs",
      emptyHint: t("relatedEtfs.emptyHint"),
      errorHint: t("relatedEtfs.errorHint"),
      children: [
        state.status === "ready" && rows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime42.jsxs)("p", { className: "dsh-invest-market-empty", children: [
          /* @__PURE__ */ (0, import_jsx_runtime42.jsx)("strong", { className: "dsh-invest-market-empty-title", children: t("state.empty") }),
          /* @__PURE__ */ (0, import_jsx_runtime42.jsx)("span", { className: "dsh-invest-market-empty-detail", children: t("relatedEtfs.emptyHint") })
        ] }) : null,
        rows.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime42.jsx)("ul", { className: "dsh-invest-market-detail-list", children: rows.map((row) => {
          const venue = row.market === "sz" ? "eastmoney.sz.etf" : "eastmoney.sh.etf";
          return /* @__PURE__ */ (0, import_jsx_runtime42.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime42.jsxs)(
            "button",
            {
              type: "button",
              className: "dsh-invest-market-board-row",
              "aria-label": t("relatedEtfs.open", { name: row.shortName ?? row.name }),
              onClick: () => {
                props.ctx.openSymbol(`${venue}:${row.code}`);
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime42.jsx)("span", { className: "dsh-invest-market-board-name", children: row.shortName ?? row.name }),
                /* @__PURE__ */ (0, import_jsx_runtime42.jsx)("span", { className: "dsh-invest-market-board-code", children: row.code })
              ]
            }
          ) }, row.code);
        }) }) : null
      ]
    }
  );
}
function RelatedEtfsTab(props) {
  const { t } = useDetailLocale(props.deps.localeSource);
  const index = indexCodeOfInstrument(props.ctx.target.instrumentId);
  if (index === void 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime42.jsx)("p", { className: "dsh-invest-market-empty", children: t("relatedEtfs.notIndex") });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime42.jsx)(RelatedBody, { ctx: props.ctx, deps: props.deps, index, t });
}

// src/client/detail-tabs/registry.ts
var DETAIL_TABS = [
  {
    id: "market:related-etfs",
    titleKey: "detail.relatedEtfs",
    templates: ["index"],
    order: 25,
    when: (ctx) => indexCodeOfInstrument(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(RelatedEtfsTab, { ctx, deps })
  },
  {
    id: "market:options",
    titleKey: "detail.options",
    templates: ["etf", "market:etf"],
    order: 110,
    when: (ctx) => optionUnderlyingOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(OptionsTab, { ctx, deps })
  },
  {
    id: "market:global-quote",
    titleKey: "detail.globalQuote",
    templates: ["market:quote"],
    order: 30,
    when: (ctx) => globalIdOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(GlobalQuoteTab, { ctx, deps })
  },
  {
    id: "market:world-quote",
    titleKey: "detail.worldQuote",
    templates: ["market:quote", "market:index"],
    order: 30,
    when: (ctx) => worldIndexIdOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(WorldQuoteTab, { ctx, deps })
  },
  {
    id: "market:fundamentals",
    titleKey: "detail.fundamentals",
    templates: ["stock"],
    order: 22,
    when: (ctx) => lixingerCompanyOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(FundamentalsTab, { ctx, deps })
  },
  {
    id: "market:index-valuation",
    titleKey: "detail.valuation",
    templates: ["index"],
    order: 20,
    when: (ctx) => indexCodeOfInstrument(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(IndexValuationTab, { ctx, deps })
  },
  {
    id: "market:etf-holdings",
    titleKey: "detail.etfHoldings",
    templates: ["etf"],
    order: 95,
    when: (ctx) => etfHoldingsOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(EtfHoldingsTab, { ctx, deps })
  },
  /*
   * 详情页的 ETF 模板把「持仓」放在第一项：基金的持仓就是这只 ETF 的正文，
   * 盘口 tab 反而没有数据（腾讯 detail 只认 0/3/6 开头的 A 股，5/1 开头的
   * 场内基金不在其内），所以 market:etf 的默认 tab 集合里根本没有 core:depth。
   */
  {
    id: "market:etf-holdings-view",
    titleKey: "detail.etfHoldings",
    templates: ["market:etf"],
    order: 11,
    when: (ctx) => etfHoldingsOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(EtfHoldingsTab, { ctx, deps })
  },
  {
    id: "market:ownership",
    titleKey: "detail.ownership",
    templates: ["stock"],
    order: 100,
    when: (ctx) => eastmoneyStockOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(OwnershipTab, { ctx, deps })
  },
  {
    id: "market:research",
    titleKey: "detail.research",
    templates: ["stock"],
    order: 90,
    when: (ctx) => eastmoneyStockOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(ResearchTab, { ctx, deps })
  },
  {
    id: "market:fund-flow",
    titleKey: "detail.fundFlow",
    templates: ["stock", "etf", "market:etf"],
    order: 80,
    when: (ctx) => eastmoneyStockOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(FundFlowTab, { ctx, deps })
  },
  {
    id: "market:sectors",
    titleKey: "detail.sectors",
    templates: ["stock", "etf", "market:etf"],
    order: 70,
    when: (ctx) => eastmoneyStockOf(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(SectorsTab, { ctx, deps })
  },
  {
    id: "market:constituents",
    titleKey: "detail.constituents",
    templates: ["index", "market:board"],
    order: 15,
    when: (ctx) => indexCodeOfInstrument(ctx.target.instrumentId) !== void 0 || boardCodeOfInstrument(ctx.target.instrumentId) !== void 0,
    render: (ctx, deps) => (0, import_react19.createElement)(ConstituentsTab, { ctx, deps })
  }
];
function registerDetailTabs(detail, deps, options = {}) {
  const warn = options.warn ?? (() => {
  });
  const disposers = [];
  for (const spec of DETAIL_TABS) {
    try {
      disposers.push(detail.slots.registerTab({
        id: spec.id,
        templates: spec.templates,
        ...spec.order === void 0 ? {} : { order: spec.order },
        title: () => translateWith(deps.localeSource, spec.titleKey),
        when: (ctx) => {
          try {
            return spec.when === void 0 ? true : spec.when(ctx);
          } catch {
            return false;
          }
        },
        render: (ctx) => spec.render(ctx, deps)
      }));
    } catch (error) {
      warn(`详情 tab ${spec.id} 注册被拒：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
      }
    }
    disposers.length = 0;
  };
}

// src/client/detail-tabs/index-facts.tsx
var import_jsx_runtime43 = require("react/jsx-runtime");
function IndexFacts(props) {
  const { ctx, data, cache, localeSource: localeSource2 } = props;
  const code = ctx.template === "index" ? indexCodeOfInstrument(ctx.target.instrumentId) : void 0;
  const { t, locale } = useLocale(localeSource2);
  const state = useDataset(data, "tencent:index-quotes", void 0, 0, cache, {
    enabled: code !== void 0
  });
  if (code === void 0 || state.status !== "ready") return null;
  const quote = state.value.quotes.find((one) => one.ticker.endsWith(code));
  if (quote === void 0) return null;
  const facts = [
    { key: "open", label: t("globalQuote.open"), value: formatPrice(quote.open, locale) },
    { key: "high", label: t("globalQuote.high"), value: formatPrice(quote.high, locale) },
    { key: "low", label: t("globalQuote.low"), value: formatPrice(quote.low, locale) },
    { key: "prevClose", label: t("globalQuote.prevClose"), value: formatPrice(quote.previousClose, locale) },
    { key: "amount", label: t("globalQuote.amount"), value: formatAmount(quote.amount, locale) }
  ];
  return /* @__PURE__ */ (0, import_jsx_runtime43.jsx)(import_jsx_runtime43.Fragment, { children: facts.map((fact) => /* @__PURE__ */ (0, import_jsx_runtime43.jsxs)("div", { className: "dsh-invest-instrument-fact", children: [
    /* @__PURE__ */ (0, import_jsx_runtime43.jsx)("dt", { children: fact.label }),
    /* @__PURE__ */ (0, import_jsx_runtime43.jsx)("dd", { children: fact.value })
  ] }, fact.key)) });
}

// src/client/instrument-templates.tsx
var import_react20 = require("react");

// src/client/components/etf-detail-hero.tsx
var import_jsx_runtime44 = require("react/jsx-runtime");
function exchangeOf(code) {
  if (!/^\d{6}$/.test(code)) return void 0;
  return code.startsWith("5") ? "sh" : code.startsWith("1") ? "sz" : void 0;
}
function changeText(value3) {
  return `${value3 > 0 ? "+" : ""}${value3.toFixed(3)}`;
}
function positionOf(value3, low, high) {
  if (!(high > low)) return 0.5;
  return Math.max(0, Math.min(1, (value3 - low) / (high - low)));
}
function NavInfo(props) {
  const { code, price, data, cache, locale, t } = props;
  const enabled = code !== void 0;
  const key = code ?? "";
  const profile = useDataset(data, "lixinger:fund-profile", { ticker: key }, 0, cache, { enabled });
  const nav = useDataset(data, "lixinger:fund-net-value", { ticker: key, days: 1 }, 0, cache, { enabled });
  const latest = nav.status === "ready" ? listOf(nav.value.rows).at(-1) : void 0;
  const fund = profile.status === "ready" ? profile.value : void 0;
  const type = fundTypeLabel(t, fund?.fundType);
  const premium = latest !== void 0 && price !== void 0 && latest.netValue > 0 ? (price - latest.netValue) / latest.netValue * 100 : void 0;
  if (latest === void 0 && type === void 0) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)(import_jsx_runtime44.Fragment, { children: [
    type === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { className: "dsh-invest-market-etf-tag", children: type }),
    latest === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("span", { className: "dsh-invest-market-etf-hero-nav", children: [
      /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { className: "dsh-invest-market-etf-hero-nav-label", children: t("etf.detail.nav") }),
      /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("strong", { className: "dsh-invest-market-etf-hero-nav-value", children: latest.netValue.toLocaleString(locale === "en" ? "en-US" : "zh-CN", { maximumFractionDigits: 4 }) }),
      premium === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime44.jsx)(
        "em",
        {
          className: `dsh-invest-market-etf-hero-nav-premium ${premium >= 0 ? "is-up" : "is-down"}`,
          title: t("etf.detail.premiumHint"),
          children: t(premium >= 0 ? "etf.detail.premium" : "etf.detail.discount", { pct: Math.abs(premium).toFixed(2) })
        }
      )
    ] })
  ] });
}
function EtfDetailHero(props) {
  const { ctx, facts, data, cache, localeSource: localeSource2 } = props;
  const { t, locale } = useLocale(localeSource2);
  const holding = etfHoldingsOf(ctx.target.instrumentId);
  const code = holding?.ticker;
  const exchange = code === void 0 ? void 0 : exchangeOf(code);
  const amount = useDataset(
    data,
    "eastmoney:etf-quotes",
    ETF_AMOUNT_PARAMS,
    0,
    cache,
    { enabled: code !== void 0 }
  );
  const row = amount.status !== "ready" || code === void 0 ? void 0 : listOf(amount.value.rows).find((one) => one.code === code);
  const price = row?.price ?? ctx.quoteHint?.price;
  const changePct = row?.changePct ?? ctx.quoteHint?.changePct;
  const change = row?.change;
  const tone = toneOf(changePct);
  const low = row?.low;
  const high = row?.high;
  const range = low !== void 0 && high !== void 0 && price !== void 0 && high > low ? { low, high, price } : void 0;
  const prevClose = price !== void 0 && change !== void 0 ? price - change : void 0;
  const amplitude = range !== void 0 && prevClose !== void 0 && prevClose > 0 ? (range.high - range.low) / prevClose * 100 : void 0;
  const dayFacts = [
    row?.open === void 0 ? void 0 : { key: "open", label: t("etf.detail.open"), value: formatEtfPrice(row.open, locale) },
    prevClose === void 0 ? void 0 : { key: "prevClose", label: t("etf.detail.prevClose"), value: formatEtfPrice(prevClose, locale) },
    amplitude === void 0 ? void 0 : { key: "amplitude", label: t("etf.detail.amplitude"), value: `${amplitude.toFixed(2)}%` },
    row?.amount === void 0 ? void 0 : { key: "amount", label: t("etf.detail.turnover"), value: formatAmount(row.amount, locale) }
  ].filter((one) => one !== void 0);
  const hasFacts = dayFacts.length > 0 || facts !== void 0 && facts !== null && facts !== false;
  return /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("div", { className: "dsh-invest-market-etf-hero", children: [
    /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("div", { className: "dsh-invest-market-etf-hero-top", children: [
      /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("div", { className: `dsh-invest-instrument-price ${toneClass(tone)}`, children: [
        /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("strong", { children: price === void 0 ? "—" : formatEtfPrice(price, locale) }),
        /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { children: changePct === void 0 ? "—" : formatPct(changePct) }),
        change === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("em", { className: "dsh-invest-market-etf-hero-change", children: changeText(change) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("div", { className: "dsh-invest-market-etf-hero-tags", children: [
        exchange === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { className: "dsh-invest-market-etf-tag", children: exchangeLabel(t, exchange) }),
        /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { className: "dsh-invest-market-etf-tag", children: t("etf.detail.kind") }),
        /* @__PURE__ */ (0, import_jsx_runtime44.jsx)(NavInfo, { code, price, data, cache, locale, t })
      ] })
    ] }),
    range === void 0 ? null : /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)(
      "div",
      {
        className: `dsh-invest-market-etf-range ${toneClass(tone)}`,
        role: "img",
        "aria-label": t("etf.detail.rangeLabel", {
          low: formatEtfPrice(range.low, locale),
          high: formatEtfPrice(range.high, locale),
          price: formatEtfPrice(range.price, locale)
        }),
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { className: "dsh-invest-market-etf-range-label", children: t("etf.detail.range") }),
          /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("span", { className: "dsh-invest-market-etf-range-track", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime44.jsx)(
              "span",
              {
                className: "dsh-invest-market-etf-range-fill",
                style: { width: `${positionOf(range.price, range.low, range.high) * 100}%` }
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime44.jsx)(
              "span",
              {
                className: "dsh-invest-market-etf-range-dot",
                style: { left: `${positionOf(range.price, range.low, range.high) * 100}%` }
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("span", { className: "dsh-invest-market-etf-range-ends", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { children: formatEtfPrice(range.low, locale) }),
            /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("span", { children: formatEtfPrice(range.high, locale) })
          ] })
        ]
      }
    ),
    hasFacts ? /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("dl", { className: "dsh-invest-instrument-facts dsh-invest-market-etf-hero-facts", children: [
      dayFacts.map((fact) => /* @__PURE__ */ (0, import_jsx_runtime44.jsxs)("div", { className: "dsh-invest-instrument-fact", children: [
        /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("dt", { children: fact.label }),
        /* @__PURE__ */ (0, import_jsx_runtime44.jsx)("dd", { children: fact.value })
      ] }, fact.key)),
      facts
    ] }) : null
  ] });
}

// src/client/instrument-templates.tsx
function priceText(value3, locale) {
  if (value3 === void 0 || !Number.isFinite(value3)) return "—";
  return value3.toLocaleString(locale === "en" ? "en-US" : "zh-CN", { maximumFractionDigits: 4 });
}
function pctText(value3) {
  if (value3 === void 0 || !Number.isFinite(value3)) return "—";
  return `${value3 >= 0 ? "+" : ""}${value3.toFixed(2)}%`;
}
function MarketLayout(props, options) {
  const { ctx, slots } = props;
  const price = ctx.quoteHint?.price;
  const changePct = ctx.quoteHint?.changePct;
  const tone = changePct === void 0 ? "" : changePct >= 0 ? "is-up" : "is-down";
  return (0, import_react20.createElement)(
    "section",
    {
      className: `dsh-invest-instrument-detail is-${ctx.variant} market-detail`,
      "data-testid": "instrument-detail-page",
      "data-symbol": ctx.target.instrumentId,
      "data-template": ctx.template
    },
    slots.header(),
    (0, import_react20.createElement)(
      "div",
      { className: "dsh-invest-instrument-scroll" },
      (0, import_react20.createElement)(
        "div",
        { className: "dsh-invest-instrument-quote" },
        (0, import_react20.createElement)(
          "div",
          {
            className: `dsh-invest-instrument-price ${tone}`,
            "data-testid": "instrument-detail-price"
          },
          (0, import_react20.createElement)("strong", null, priceText(price, ctx.locale)),
          (0, import_react20.createElement)("span", null, pctText(changePct))
        ),
        slots.facts()
      ),
      options.chart ? (0, import_react20.createElement)(
        "div",
        { className: "dsh-invest-instrument-chart-block" },
        (0, import_react20.createElement)(
          "div",
          { className: "dsh-invest-instrument-chart-stage-wrap" },
          slots.chart(),
          (0, import_react20.createElement)("div", { className: "dsh-invest-instrument-chart-overlay" }, slots.chartOverlay())
        ),
        slots.chartToolbar()
      ) : null,
      slots.tabs(),
      (0, import_react20.createElement)("div", {
        className: "dsh-invest-instrument-body",
        "data-testid": "instrument-detail-body"
      }, slots.tabBody())
    )
  );
}
function EtfTemplate(props, deps, localeSource2) {
  const { ctx, slots } = props;
  return (0, import_react20.createElement)(
    "section",
    {
      className: `dsh-invest-instrument-detail is-${ctx.variant} dsh-invest-market-etf-detail`,
      "data-testid": "instrument-detail-page",
      "data-symbol": ctx.target.instrumentId,
      "data-template": ctx.template
    },
    slots.header(),
    (0, import_react20.createElement)(
      "div",
      { className: "dsh-invest-instrument-scroll" },
      (0, import_react20.createElement)(EtfDetailHero, {
        ctx,
        facts: slots.facts(),
        data: deps.data,
        cache: deps.cache,
        localeSource: localeSource2
      }),
      (0, import_react20.createElement)(
        "div",
        { className: "dsh-invest-instrument-chart-block" },
        (0, import_react20.createElement)(
          "div",
          { className: "dsh-invest-instrument-chart-stage-wrap" },
          slots.chart(),
          (0, import_react20.createElement)("div", { className: "dsh-invest-instrument-chart-overlay" }, slots.chartOverlay())
        ),
        slots.chartToolbar()
      ),
      slots.tabs(),
      (0, import_react20.createElement)("div", {
        className: "dsh-invest-instrument-body",
        "data-testid": "instrument-detail-body"
      }, slots.tabBody())
    )
  );
}
function BoardTemplate(props) {
  return MarketLayout(props, { chart: true });
}
function QuoteTemplate(props) {
  return MarketLayout(props, { chart: false });
}
function registerMarketTemplates(templates, localeSource2, deps) {
  const disposers = [
    templates.register({
      id: "market:board",
      title: "Board",
      order: 210,
      defaults: { tabs: [] },
      render: BoardTemplate
    }),
    templates.register({
      id: "market:quote",
      title: "Quote",
      order: 211,
      defaults: { tabs: [] },
      render: QuoteTemplate
    }),
    templates.register({
      id: "market:index",
      title: "Index",
      order: 212,
      defaults: { tabs: [] },
      render: BoardTemplate
    }),
    templates.register({
      id: "market:etf",
      title: "ETF",
      order: 213,
      // 核心 tab 只认 `defaults.tabs` 里列出的 id；这里与核心 `etf` 模板保持同一组。
      defaults: {
        // 场内基金的腾讯盘口切面不认 5/1 开头，core:depth 只会是一张失败卡。
        tabs: ["core:news", "core:profile"],
        chart: { timeframe: "D" }
      },
      render: (props) => EtfTemplate(props, deps, localeSource2)
    })
  ];
  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
      }
    }
    disposers.length = 0;
  };
}

// src/client/pages/market-instrument-page.tsx
var import_react21 = require("react");
var MARKET_INSTRUMENT_PAGE = "market:instrument";
function createMarketInstrumentPage(detail) {
  return function MarketInstrumentPage({ params, back }) {
    const [instance, setInstance] = (0, import_react21.useState)(void 0);
    (0, import_react21.useEffect)(() => {
      const created = detail.create({
        target: {
          instrumentId: params.instrumentId,
          ...params.name === void 0 ? {} : { name: params.name },
          ...params.assetClass === void 0 ? {} : { assetClass: params.assetClass }
        },
        variant: "page",
        // 非模态：页面栈本身就是外壳，再套一层模态层会把它缩成居中的浮层。
        // 视图 header 的返回接页面栈的 back；不接的话那颗箭头只是「上一只标的」。
        onBack: back,
        chrome: { back: true, search: false, pager: false },
        ...params.template === void 0 ? {} : { template: params.template },
        ...params.price === void 0 && params.changePct === void 0 ? {} : { quoteHint: { price: params.price, changePct: params.changePct } }
      });
      setInstance(created);
      return () => {
        created.dispose();
      };
    }, [detail, params.instrumentId, params.template, params.name, params.assetClass, params.price, params.changePct, back]);
    return instance === void 0 ? null : (0, import_react21.createElement)("div", { className: "dsh-invest-market-detail-page" }, (0, import_react21.createElement)(instance.View));
  };
}

// src/client/services.ts
function instrumentDetailOf(value3) {
  const face = asRecord(asRecord(value3)?.["instrumentDetail"]);
  if (face === null || typeof face["open"] !== "function") return void 0;
  const slots = asRecord(face["slots"]);
  if (slots === null || typeof slots["registerTab"] !== "function") return void 0;
  return face;
}
function asRecord(value3) {
  return typeof value3 === "object" && value3 !== null && !Array.isArray(value3) ? value3 : null;
}
function localeFaceOf(value3) {
  const face = asRecord(value3);
  if (face === null) return void 0;
  if (typeof face["register"] !== "function") return void 0;
  if (typeof face["bind"] !== "function") return void 0;
  if (typeof face["getSnapshot"] !== "function") return void 0;
  if (typeof face["subscribe"] !== "function") return void 0;
  return value3;
}
function investOf(value3) {
  const face = asRecord(value3);
  if (face === null || !Array.isArray(face["features"])) return void 0;
  const nav = asRecord(face["nav"]);
  if (nav === null || typeof nav["register"] !== "function") return void 0;
  const data = asRecord(face["data"]);
  if (data === null || typeof data["subscribe"] !== "function") return void 0;
  return value3;
}
function pagesOf(value3) {
  const face = asRecord(asRecord(value3)?.["pages"]);
  if (face === null) return void 0;
  if (typeof face["register"] !== "function" || typeof face["open"] !== "function") return void 0;
  return face;
}
function loggerOf(ctx) {
  const source = ctx.logger;
  if (typeof source === "function") {
    try {
      const named = source("dsh-invest-market");
      if (typeof named === "object" && named !== null) return named;
    } catch {
    }
  }
  if (typeof source === "object" && source !== null) return source;
  return {};
}

// src/client/styles.ts
var MARKET_CSS = `
/*
 * 变量声明单独一块，并挂在**所有**可能出现的顶层面上：
 * 页面根之外，详情 tab 的内容是核心渲染的（不在 root 里），共用状态件
 * （empty / notice / quote）也得拿到同一套变量，否则颜色声明会整条失效。
 */
.dsh-invest-market-root,
.dsh-invest-market-detail-tab,
.dsh-invest-market-empty,
.dsh-invest-market-notice,
.dsh-invest-market-quote,
.dsh-invest-market-settings,
.dsh-invest-market-settings-backdrop,
.dsh-invest-market-etf-detail {
  --market-up: var(--dsw-alias-state-error-primary, #f6465d);
  --market-down: var(--dsw-alias-state-success-primary, #0ecb81);
  --market-text: var(--dsw-alias-label-primary, #1f1f1f);
  --market-text-soft: var(--dsw-alias-label-secondary, #606060);
  --market-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --market-border: var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  --market-divider: var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.26));
  --market-bg: var(--dsw-alias-bg-base, transparent);
  --market-card: var(--dsw-alias-card-fill, rgba(127, 127, 127, 0.06));
  --market-card-hover: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.1));
  --market-hover: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.1));
  --market-skeleton: var(--dsw-alias-bg-skeleton, rgba(127, 127, 127, 0.08));
  --market-accent: var(--dsw-alias-link, #4d8dff);
  --market-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  --market-up-bg: color-mix(in srgb, var(--market-up) 12%, transparent);
  --market-down-bg: color-mix(in srgb, var(--market-down) 12%, transparent);
  --market-accent-bg: color-mix(in srgb, var(--market-accent) 12%, transparent);
  --market-warn-bg: color-mix(in srgb, var(--market-warn) 14%, transparent);
  /*
   * 行情板的「纸面」取宿主的 settings-card 材质（带描边的一层），而不是再把
   * card-fill 的灰盒子叠一层。没有这组 token 的宿主上退回原来的灰底 + 细线。
   */
  --market-sheet: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-1, transparent));
  --market-sheet-stroke: var(--dsw-alias-settings-card-stroke, var(--market-border));
}

.dsh-invest-market-root {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  padding: 0;
  color: var(--market-text);
  background: var(--market-bg);
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.45;
}

.dsh-invest-market-root .is-up {
  color: var(--market-up);
}

.dsh-invest-market-root .is-down {
  color: var(--market-down);
}

.dsh-invest-market-root .is-flat {
  color: var(--market-text-soft);
}

.dsh-invest-market-root .is-unavailable {
  opacity: 0.55;
}

/* ── 页头（hero）：视差 + 淡出 ─────────────────────────────────────────── */

.dsh-invest-market-hero {
  box-sizing: border-box;
  flex: none;
  position: relative;
  overflow: hidden;
  padding: 12px 16px 4px;
  min-height: 58px;
}

/*
 * 装饰光晕比内容移动得慢（0.18x 对 0.35x）：两层位移差就是视差。
 * 两者都随滚动淡出；数值由 scroll.ts 写进根节点的自定义属性。
 */
.dsh-invest-market-hero::before {
  content: '';
  position: absolute;
  inset: -40% -12% 0;
  border-radius: 50% 50% 0 0;
  background: radial-gradient(
    120% 100% at 12% 0%,
    color-mix(in srgb, var(--market-accent) 20%, transparent),
    transparent 68%
  );
  transform: translate3d(0, calc(var(--market-scroll, 0px) * 0.18), 0);
  opacity: calc(1 - var(--market-fade, 0));
  pointer-events: none;
}

.dsh-invest-market-hero-inner {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  transform: translate3d(0, calc(var(--market-scroll, 0px) * 0.35), 0);
  opacity: calc(1 - var(--market-fade, 0));
  will-change: transform, opacity;
}

/* ── 粘滞分类条 ───────────────────────────────────────────────────────── */

.dsh-invest-market-stick {
  flex: none;
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: stretch;
  gap: 2px;
  padding: 0 6px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  background: color-mix(in srgb, var(--market-bg) 96%, transparent);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid transparent;
  transition: border-color 160ms ease, box-shadow 160ms ease;
}

.dsh-invest-market-stick::-webkit-scrollbar {
  display: none;
}

.dsh-invest-market-root[data-scrolled='true'] .dsh-invest-market-stick {
  border-bottom-color: var(--market-border);
  box-shadow: 0 10px 18px -14px rgba(0, 0, 0, 0.35);
}

.dsh-invest-market-tab {
  position: relative;
  flex: none;
  min-height: 38px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--market-text-soft);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-invest-market-tab::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--market-accent);
  transform: translateX(-50%);
  transition: width 160ms ease;
}

.dsh-invest-market-tab[aria-selected='true'] {
  color: var(--market-text);
}

.dsh-invest-market-tab[aria-selected='true']::after {
  width: 22px;
}

.dsh-invest-market-tab:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--market-accent) 70%, transparent);
  outline-offset: -2px;
  border-radius: 8px;
}

/* 宽面板才把十项均分：660px 时十个中文标签挤不下，宁可横滑。 */
@container (min-width: 900px) {
  .dsh-invest-market-tab {
    flex: 1 1 0;
    min-width: 0;
    text-align: center;
  }
}

/* ── 翻页轨道与面板 ───────────────────────────────────────────────────── */

.dsh-invest-market-pager-viewport {
  flex: 1 0 auto;
  position: relative;
  touch-action: pan-y;
  overflow: hidden;
  overflow: clip;
  transition: height 180ms ease;
}

.dsh-invest-market-pager {
  display: flex;
  align-items: flex-start;
  touch-action: pan-y;
  transition: transform 220ms cubic-bezier(0.22, 0.61, 0.36, 1);
  will-change: transform;
}

.dsh-invest-market-pager[data-dragging='true'] {
  transition: none;
  cursor: grabbing;
}

.dsh-invest-market-pager[data-instant='true'] {
  transition: none;
}

.dsh-invest-market-panel {
  box-sizing: border-box;
  flex: 0 0 100%;
  min-width: 0;
  padding: 10px 16px 18px;
}

.dsh-invest-market-heading {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-title {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  letter-spacing: 0.01em;
  white-space: nowrap;
}

.dsh-invest-market-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--market-text-soft);
  font-size: 11px;
  white-space: nowrap;
}

.dsh-invest-market-status-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--market-muted);
}

.dsh-invest-market-status.is-trading {
  color: var(--market-accent);
}

.dsh-invest-market-status.is-trading .dsh-invest-market-status-dot {
  background: var(--market-accent);
  box-shadow: 0 0 0 3px var(--market-accent-bg);
}

.dsh-invest-market-status.is-auction,
.dsh-invest-market-status.is-break,
.dsh-invest-market-status.is-preopen {
  color: var(--market-warn);
}

.dsh-invest-market-status.is-auction .dsh-invest-market-status-dot,
.dsh-invest-market-status.is-break .dsh-invest-market-status-dot,
.dsh-invest-market-status.is-preopen .dsh-invest-market-status-dot {
  background: var(--market-warn);
}

.dsh-invest-market-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex: none;
  flex-wrap: wrap;
}

.dsh-invest-market-stale {
  color: var(--market-warn);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-updated {
  color: var(--market-muted);
  font-size: 11px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: var(--market-text-soft);
  background: transparent;
  cursor: pointer;
}

.dsh-invest-market-phase-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  line-height: 1.5;
}

/* ── A 股的二级分段（大盘 / 板块 / 个股） ─────────────────────────────── */

.dsh-invest-market-segments {
  display: flex;
  align-items: center;
  gap: 2px;
  align-self: flex-start;
  padding: 2px;
  border-radius: 9px;
  background: var(--market-card);
}

.dsh-invest-market-segment {
  padding: 4px 14px;
  border: 0;
  border-radius: 7px;
  color: var(--market-text-soft);
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-invest-market-segment[aria-pressed='true'] {
  color: var(--market-accent);
  background: var(--market-accent-bg);
}

.dsh-invest-market-segment:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

/* ── 全部分类索引 ─────────────────────────────────────────────────────── */

.dsh-invest-market-categories {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-category-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 8px;
  border: 0;
  border-radius: 8px;
  color: inherit;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-category-row[aria-current='page'] {
  background: var(--market-card);
}

.dsh-invest-market-category-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  color: var(--market-text-soft);
  background: var(--market-card);
}

.dsh-invest-market-category-main {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1 1 auto;
}

.dsh-invest-market-category-title {
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-market-category-summary {
  color: var(--market-muted);
  font-size: 11px;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-category-badge {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  color: var(--market-muted);
  background: var(--market-skeleton);
  font-size: 9.5px;
  line-height: 1.6;
  white-space: nowrap;
}

.dsh-invest-market-category-badge.is-full {
  color: var(--market-accent);
  background: var(--market-accent-bg);
}

.dsh-invest-market-category-badge.is-partial {
  color: var(--market-warn);
  background: var(--market-warn-bg);
}

/* ── 部分覆盖页与缺口页 ───────────────────────────────────────────────── */

.dsh-invest-market-global-grid.is-flat {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.dsh-invest-market-provider-note {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--market-card);
}

.dsh-invest-market-provider-note-title {
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  font-weight: 500;
}

.dsh-invest-market-provider-note-body {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  line-height: 1.55;
}

.dsh-invest-market-placeholder {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 18px 16px;
  border-radius: 10px;
  background: var(--market-card);
}

.dsh-invest-market-placeholder-title {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
}

.dsh-invest-market-placeholder-body {
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  line-height: 1.55;
}

/* 缺口卡里已经有底色，里面的「还差什么」不再叠一层。 */
.dsh-invest-market-placeholder .dsh-invest-market-provider-note {
  padding: 0;
  background: transparent;
}

/* ── 分类页容器 ───────────────────────────────────────────────────────── */

.dsh-invest-market-page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}

/* 模块槽：设置里的顺序靠 flex order，隐藏时整个槽不挂载。 */
.dsh-invest-market-module {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}

/* ── 行情设置对话框 ───────────────────────────────────────────────────── */

.dsh-invest-market-settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(0 0 0 / 28%);
}

.dsh-invest-market-settings {
  display: flex;
  flex-direction: column;
  width: min(420px, 100%);
  max-height: min(80vh, 640px);
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid var(--market-divider);
  background: var(--dsw-alias-bg-base, #fff);
  box-shadow: 0 18px 48px rgb(0 0 0 / 22%);
  outline: none;
}

.dsh-invest-market-settings-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 8px;
}

.dsh-invest-market-settings-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.dsh-invest-market-settings-hint {
  margin: 0;
  padding: 0 14px 8px;
  color: var(--market-muted);
  font-size: 10.5px;
  line-height: 1.5;
}

.dsh-invest-market-settings-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 0 14px 8px;
}

.dsh-invest-market-settings-group {
  padding: 8px 0;
  border-top: 1px solid var(--market-line);
}

.dsh-invest-market-settings-group-title {
  margin: 0 0 6px;
  color: var(--market-muted);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.dsh-invest-market-settings-subtitle {
  margin: 6px 0 4px;
  color: var(--market-text-soft);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-market-settings-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-settings-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 2px;
}

.dsh-invest-market-settings-order {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dsh-invest-market-settings-move {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 14px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: var(--market-card);
  color: var(--market-muted);
  cursor: pointer;
}

.dsh-invest-market-settings-move:disabled {
  opacity: 0.35;
  cursor: default;
}

.dsh-invest-market-settings-move:hover:not(:disabled) {
  color: var(--market-text);
}

.dsh-invest-market-settings-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-settings-name.is-off {
  color: var(--market-muted);
  text-decoration: line-through;
}

.dsh-invest-market-settings-toggle {
  flex: 0 0 auto;
  padding: 3px 8px;
  border: 1px solid var(--market-line);
  border-radius: 999px;
  background: var(--market-card);
  color: var(--market-muted);
  font-size: 10px;
  cursor: pointer;
}

.dsh-invest-market-settings-toggle[aria-pressed='true'] {
  border-color: var(--market-accent);
  color: var(--market-accent);
}

.dsh-invest-market-settings-foot {
  display: flex;
  justify-content: flex-end;
  padding: 8px 14px 12px;
  border-top: 1px solid var(--market-line);
}

.dsh-invest-market-settings-reset {
  padding: 4px 10px;
  border: 1px solid var(--market-line);
  border-radius: 6px;
  background: var(--market-card);
  color: var(--market-muted);
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-market-settings-reset:hover {
  color: var(--market-text);
}

/* ── 分区骨架 ─────────────────────────────────────────────────────────── */

.dsh-invest-market-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.dsh-invest-market-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-section-title {
  flex: none;
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.02em;
}

.dsh-invest-market-section-rule {
  flex: 1 1 auto;
  min-width: 8px;
  height: 1px;
  background: var(--market-border);
}

.dsh-invest-market-chips {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  flex-wrap: wrap;
  min-width: 0;
}

.dsh-invest-market-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 0;
  border-radius: 999px;
  color: var(--market-muted);
  background: var(--market-card);
  font-family: inherit;
  font-size: 9.5px;
  line-height: 1.6;
  white-space: nowrap;
}

.dsh-invest-market-chip.is-cached {
  color: var(--market-accent);
  background: var(--market-accent-bg);
}

.dsh-invest-market-chip.is-stale {
  color: var(--market-warn);
  background: var(--market-warn-bg);
}

.dsh-invest-market-chip.is-error {
  color: var(--market-up);
  background: var(--market-up-bg);
}

.dsh-invest-market-chip.is-action {
  cursor: pointer;
  color: var(--market-text-soft);
}

.dsh-invest-market-chip.is-action:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

.dsh-invest-market-item-state {
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.4;
  white-space: nowrap;
}

/* ── 模块卡 ───────────────────────────────────────────────────────────── */

.dsh-invest-market-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--market-card);
}

.dsh-invest-market-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-card-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}

.dsh-invest-market-card-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 2px;
  background: var(--market-muted);
}

.dsh-invest-market-card-dot.is-up {
  background: var(--market-up);
}

.dsh-invest-market-card-dot.is-down {
  background: var(--market-down);
}

/* ── 全球市场：按区域分组的报价板 ─────────────────────────────────────── */

.dsh-invest-market-global {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 2px 0;
}

.dsh-invest-market-global-region,
.dsh-invest-market-quote-region {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-global-region-title,
.dsh-invest-market-quote-region-title {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
}

.dsh-invest-market-global-grid,
.dsh-invest-market-quote-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.dsh-invest-market-global-item,
.dsh-invest-market-quote-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 2px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}

.dsh-invest-market-global-item.is-clickable,
.dsh-invest-market-quote-item.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-global-name,
.dsh-invest-market-quote-name {
  color: var(--market-muted);
  font-size: 10px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-global-price,
.dsh-invest-market-quote-price {
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-global-meta,
.dsh-invest-market-quote-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.dsh-invest-market-global-pct,
.dsh-invest-market-quote-pct {
  display: inline-flex;
  align-items: center;
  padding: 0 5px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-global-pct.is-up,
.dsh-invest-market-quote-pct.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-global-pct.is-down,
.dsh-invest-market-quote-pct.is-down {
  background: var(--market-down-bg);
}

/* ── A 股指数：带分时面积图的卡片 ─────────────────────────────────────── */

.dsh-invest-market-indices {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-index {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 9px 10px 6px;
  border: 0;
  border-radius: 10px;
  background: var(--market-card);
  color: inherit;
  font: inherit;
  text-align: left;
}

.dsh-invest-market-index.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-index-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-index-name {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--market-text-soft);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-index-price {
  font-size: 20px;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-index-pct {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-index-pct.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-index-pct.is-down {
  background: var(--market-down-bg);
}

.dsh-invest-market-index-spark {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 38px;
  min-width: 0;
}

.dsh-invest-market-index-spark .dsh-invest-market-chart {
  height: 38px;
}

.dsh-invest-market-index-spark .dsh-invest-market-chart-empty {
  height: 38px;
}

.dsh-invest-market-index-spark-empty {
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.4;
}

.dsh-invest-market-index-spark-pending {
  display: block;
  width: 100%;
  height: 10px;
  border-radius: 3px;
  background: var(--market-skeleton);
}

/* ── 市场脉搏 ─────────────────────────────────────────────────────────── */

.dsh-invest-market-pulse {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-breadth {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-breadth-figures {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-breadth-figure {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-market-breadth-figure strong {
  font-size: 18px;
  font-weight: 500;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-breadth-figure span {
  font-size: 10px;
  color: var(--market-text-soft);
}

.dsh-invest-market-breadth-track {
  display: flex;
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--market-skeleton);
}

.dsh-invest-market-breadth-seg {
  height: 100%;
}

.dsh-invest-market-breadth-seg.is-up {
  background: var(--market-up);
}

.dsh-invest-market-breadth-seg.is-down {
  background: var(--market-down);
}

.dsh-invest-market-breadth-seg.is-flat {
  background: var(--market-muted);
  opacity: 0.5;
}

.dsh-invest-market-breadth-foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-turnover-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.dsh-invest-market-turnover-amount {
  font-size: 20px;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-change {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-change.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-turnover-change.is-down {
  background: var(--market-down-bg);
}

.dsh-invest-market-turnover-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-meta strong {
  color: var(--market-text-soft);
  font-weight: 500;
}

.dsh-invest-market-turnover-series {
  display: flex;
  align-items: flex-end;
  gap: 5px;
  height: 56px;
  padding-top: 2px;
}

.dsh-invest-market-turnover-bar-wrap {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  justify-items: center;
  gap: 3px;
  flex: 1;
  height: 100%;
  min-width: 0;
}

.dsh-invest-market-turnover-bar {
  align-self: end;
  width: 100%;
  max-width: 22px;
  border-radius: 3px 3px 0 0;
  background: var(--market-skeleton);
}

.dsh-invest-market-turnover-bar.is-latest {
  background: var(--market-accent);
  opacity: 0.75;
}

.dsh-invest-market-turnover-bar-label {
  color: var(--market-muted);
  font-size: 9px;
  white-space: nowrap;
}

/* ── 榜单与热点：同一种行，两种读法 ───────────────────────────────────── */

.dsh-invest-market-movers {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-hotspots {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-rows {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-row {
  position: relative;
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 5px 2px;
  border-top: 1px solid var(--market-border);
  border-radius: 5px;
}

.dsh-invest-market-row:first-child {
  border-top-color: transparent;
}

.dsh-invest-market-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-heat-bar {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 0;
  border-radius: 5px;
  background: var(--market-up);
  opacity: 0.09;
  pointer-events: none;
}

.dsh-invest-market-heat-bar.is-down {
  background: var(--market-down);
}

.dsh-invest-market-heat-bar.is-flat {
  background: var(--market-muted);
}

.dsh-invest-market-rank {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  color: var(--market-text-soft);
  background: var(--market-skeleton);
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-rank.is-up {
  color: var(--market-up);
  background: var(--market-up-bg);
}

.dsh-invest-market-rank.is-down {
  color: var(--market-down);
  background: var(--market-down-bg);
}

.dsh-invest-market-identity {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-market-name {
  font-size: 12px;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-code {
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-value {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-market-primary {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-primary.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-primary.is-down {
  background: var(--market-down-bg);
}

.dsh-invest-market-primary.is-flat {
  background: var(--market-skeleton);
}

.dsh-invest-market-secondary {
  color: var(--market-muted);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-secondary.is-up {
  color: var(--market-up);
}

.dsh-invest-market-secondary.is-down {
  color: var(--market-down);
}

/* ── 多张榜单并排（ETF / 可转债 / 加密货币） ─────────────────────────── */

.dsh-invest-market-lists {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

/* 四张榜两两并排；三张仍然三列。 */
.dsh-invest-market-lists.is-four {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* 两张榜（港股/美股涨跌）并排。 */
.dsh-invest-market-lists.is-two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* ── ETF 行情板 ───────────────────────────────────────────────────────── */

.dsh-invest-market-etf-board {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--market-sheet-stroke);
  border-radius: 12px;
  background: var(--market-sheet);
}

/* 读数带：合计成交额 / 涨跌分布 / 领涨领跌。 */
.dsh-invest-market-etf-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-bottom: 1px solid var(--market-border);
}

.dsh-invest-market-etf-summary-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 12px 14px;
}

.dsh-invest-market-etf-summary-cell.is-movers {
  grid-column: 1 / -1;
  gap: 4px;
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-etf-summary-cell:not(.is-movers) + .dsh-invest-market-etf-summary-cell:not(.is-movers) {
  border-left: 1px solid var(--market-border);
}

.dsh-invest-market-etf-summary-label {
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.4;
}

.dsh-invest-market-etf-summary-value {
  color: var(--market-text);
  font-size: 24px;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-summary-caption {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-etf-summary-counts {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-summary-counts .is-up {
  color: var(--market-up);
}

.dsh-invest-market-etf-summary-counts .is-down {
  color: var(--market-down);
}

.dsh-invest-market-etf-summary-counts .is-flat {
  color: var(--market-muted);
  font-weight: 400;
}

.dsh-invest-market-etf-breadth {
  display: flex;
  gap: 2px;
  width: 100%;
  height: 3px;
  margin-top: 5px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--market-skeleton);
}

.dsh-invest-market-etf-breadth > span {
  flex-basis: 0;
  height: 100%;
}

.dsh-invest-market-etf-breadth .is-up {
  background: var(--market-up);
}

.dsh-invest-market-etf-breadth .is-down {
  background: var(--market-down);
}

.dsh-invest-market-etf-breadth .is-flat {
  background: var(--market-muted);
  opacity: 0.4;
}

.dsh-invest-market-etf-mover {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  font-size: 11.5px;
}

.dsh-invest-market-etf-mover + .dsh-invest-market-etf-mover {
  border-top: 1px solid var(--market-border);
  padding-top: 3px;
}

.dsh-invest-market-etf-mover-tag {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-etf-mover-name {
  min-width: 0;
  overflow: hidden;
  color: var(--market-text-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-etf-mover strong {
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-mover.is-up strong {
  color: var(--market-up);
}

.dsh-invest-market-etf-mover.is-down strong {
  color: var(--market-down);
}

/* 榜单切换：窄栏一次只看一张榜；宽栏切换器会隐藏，三张榜并排。 */
.dsh-invest-market-etf-switch {
  margin: 10px 14px 2px;
  align-self: flex-start;
  background: var(--market-hover);
}

.dsh-invest-market-etf-lanes {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-market-etf-lane {
  --etf-tone: var(--market-text-soft);
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-market-etf-lane[data-lane='gainers'] {
  --etf-tone: var(--market-up);
}

.dsh-invest-market-etf-lane[data-lane='losers'] {
  --etf-tone: var(--market-down);
}

.dsh-invest-market-etf-lane[data-active='false'] {
  display: none;
}

.dsh-invest-market-etf-lane-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 10px 12px 2px;
}

.dsh-invest-market-etf-lane-mark {
  flex: none;
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--etf-tone);
}

.dsh-invest-market-etf-lane-title {
  margin: 0;
  color: var(--market-text);
  font-size: 12px;
  font-weight: 500;
}

.dsh-invest-market-etf-lane-tools {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  min-width: 0;
}

/* 表头与行共用同一套列宽：数字列才真的对齐，而不是各自右浮动。 */
.dsh-invest-market-etf-columns,
.dsh-invest-market-etf-row {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) 58px 64px;
  align-items: center;
  gap: 8px;
}

.dsh-invest-market-etf-columns {
  padding: 0 12px 4px;
  color: var(--market-muted);
  font-size: 9.5px;
  letter-spacing: 0.02em;
}

.dsh-invest-market-etf-columns > span:nth-child(3),
.dsh-invest-market-etf-columns > span:nth-child(4) {
  text-align: right;
}

.dsh-invest-market-etf-rows {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0 6px 6px;
  list-style: none;
}

.dsh-invest-market-etf-row {
  position: relative;
  padding: 5px 6px;
  border-radius: 6px;
}

.dsh-invest-market-etf-row + .dsh-invest-market-etf-row {
  border-top: 1px solid var(--market-border);
  border-radius: 0;
}

.dsh-invest-market-etf-row[data-rank='1'] {
  box-shadow: inset 2px 0 0 var(--etf-tone);
}

.dsh-invest-market-etf-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-etf-rank {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.dsh-invest-market-etf-row[data-rank='1'] .dsh-invest-market-etf-rank {
  color: var(--market-text);
  font-weight: 500;
}

.dsh-invest-market-etf-fund {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-market-etf-name {
  min-width: 0;
  overflow: hidden;
  color: var(--market-text);
  font-size: 12.5px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-etf-meta {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-price {
  color: var(--market-text-soft);
}

.dsh-invest-market-etf-change {
  font-size: 12.5px;
  font-weight: 500;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-change.is-up {
  color: var(--market-up);
}

.dsh-invest-market-etf-change.is-down {
  color: var(--market-down);
}

.dsh-invest-market-etf-change.is-flat {
  color: var(--market-text-soft);
}

.dsh-invest-market-etf-amount {
  color: var(--market-muted);
  font-size: 10.5px;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* 数据源说明：ETF 的脚注是一段说明，不再是一张「还差什么」的灰卡。 */
.dsh-invest-market-provider-note.is-plain {
  padding: 10px 2px 0;
  border-top: 1px solid var(--market-border);
  border-radius: 0;
  background: transparent;
}

.dsh-invest-market-provider-note.is-plain .dsh-invest-market-provider-note-title {
  color: var(--market-text-soft);
  font-size: 11px;
}

/* ── 指数估值 ─────────────────────────────────────────────────────────── */

.dsh-invest-market-valuations {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.dsh-invest-market-valuation {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0;
}

.dsh-invest-market-valuation-row {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  align-items: center;
  gap: 2px 8px;
  min-width: 0;
}

.dsh-invest-market-valuation-row dt {
  color: var(--market-muted);
  font-size: 10.5px;
}

.dsh-invest-market-valuation-row dd {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-valuation-row .dsh-invest-market-percentile {
  grid-column: 2;
}

.dsh-invest-market-valuation-pct {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-percentile {
  display: block;
  height: 3px;
  border-radius: 2px;
  background: var(--market-skeleton);
  overflow: hidden;
}

.dsh-invest-market-percentile-fill {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--market-muted);
}

.dsh-invest-market-percentile-fill.is-cheap {
  background: var(--market-accent);
}

.dsh-invest-market-percentile-fill.is-rich {
  background: var(--market-warn);
}

.dsh-invest-market-valuation-asof {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-valuation-empty {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
}

/* ── ETF 概况：一张基金事实表 ─────────────────────────────────────────── */

.dsh-invest-market-etf-profiles {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--market-sheet-stroke);
  border-radius: 12px;
  background: var(--market-sheet);
}

/* 行自己不再是一张灰盒：底色、圆角、内边距全部让给外层的表。 */
.dsh-invest-market-etf-profiles .dsh-invest-market-profile {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: flex-start;
  gap: 4px 16px;
  padding: 12px 14px;
  border-radius: 0;
  background: transparent;
}

.dsh-invest-market-etf-profiles .dsh-invest-market-profile + .dsh-invest-market-profile {
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-etf-profile-fund {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dsh-invest-market-etf-profile-name {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-etf-profile-name .dsh-invest-market-profile-name {
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-etf-profile-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  color: var(--market-muted);
  font-size: 10.5px;
  line-height: 1.5;
}

/* 类型与成立日是两个事实，不是一句话；中间用一条细线隔开。 */
.dsh-invest-market-etf-profile-meta > span + span {
  padding-left: 10px;
  border-left: 1px solid var(--market-border);
}

.dsh-invest-market-etf-profile-nav {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-profile-nav-label {
  color: var(--market-muted);
  font-size: 9.5px;
}

.dsh-invest-market-etf-profile-nav-value {
  color: var(--market-text);
  font-size: 15px;
  font-weight: 500;
  line-height: 1.2;
}

.dsh-invest-market-etf-profile-nav-date {
  color: var(--market-muted);
  font-size: 9.5px;
}

/* ── 加密市场总览 ─────────────────────────────────────────────────────── */

.dsh-invest-market-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 12px;
}

.dsh-invest-market-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--market-card);
}

.dsh-invest-market-stat-label {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-stat-value {
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-stat-value.is-up {
  color: var(--market-up);
}

.dsh-invest-market-stat-value.is-down {
  color: var(--market-down);
}

/* ── 涨停池 ───────────────────────────────────────────────────────────── */

.dsh-invest-market-limit-up {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-market-limit-up-count {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-limit-up-row {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 5px 2px;
  border-top: 1px solid var(--market-border);
  border-radius: 5px;
}

.dsh-invest-market-rows.is-limit-up > .dsh-invest-market-limit-up-row:first-child {
  border-top-color: transparent;
}

.dsh-invest-market-limit-up-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-limit-up-row > .dsh-invest-market-primary {
  justify-self: end;
}

.dsh-invest-market-limit-up-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-limit-up-streak {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  color: var(--market-up);
  background: var(--market-up-bg);
  font-size: 9.5px;
  font-weight: 500;
  white-space: nowrap;
}

.dsh-invest-market-limit-up-row.is-clickable:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

/* ── 资讯 ─────────────────────────────────────────────────────────────── */

.dsh-invest-market-news-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  align-items: start;
}

.dsh-invest-market-news {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-news-item {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  column-gap: 8px;
  row-gap: 3px;
  padding: 6px 0;
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-news-item:first-child {
  border-top-color: transparent;
  padding-top: 0;
}

.dsh-invest-market-news-time {
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-news-title {
  color: var(--market-text);
  font-size: 12px;
  line-height: 1.45;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.dsh-invest-market-news-item.is-lead .dsh-invest-market-news-title {
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-market-news-title:hover {
  text-decoration: underline;
}

.dsh-invest-market-news-summary {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--market-text-soft);
  font-size: 11px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.dsh-invest-market-news.is-wire {
  gap: 0;
}

.dsh-invest-market-news.is-wire .dsh-invest-market-news-item {
  position: relative;
  padding-left: 14px;
  border-top: 0;
}

.dsh-invest-market-news.is-wire .dsh-invest-market-news-item::before {
  content: '';
  position: absolute;
  top: 13px;
  left: 1px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--market-muted);
}

.dsh-invest-market-news.is-wire .dsh-invest-market-news-item::after {
  content: '';
  position: absolute;
  top: 20px;
  bottom: 2px;
  left: 3px;
  width: 1px;
  background: var(--market-divider);
}

.dsh-invest-market-news.is-wire .dsh-invest-market-news-item:last-child::after {
  display: none;
}

/* ── 状态：失败 / 空 / 加载 ───────────────────────────────────────────── */

.dsh-invest-market-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  color: var(--market-text-soft);
  background: var(--market-warn-bg);
  font-size: 11px;
}

.dsh-invest-market-notice-text {
  flex: none;
  color: var(--market-text);
}

.dsh-invest-market-notice-detail {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--market-muted);
}

.dsh-invest-market-text-button {
  flex: none;
  margin-left: auto;
  padding: 2px 8px;
  border: 1px solid var(--market-border);
  border-radius: 6px;
  color: var(--market-text);
  background: transparent;
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-market-empty {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
}

.dsh-invest-market-empty-title {
  color: var(--market-text-soft);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-market-empty-detail {
  font-size: 10px;
}

.dsh-invest-market-empty-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--market-card);
}

.dsh-invest-market-empty-card p {
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.dsh-invest-market-empty-card strong {
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-market-empty-card-action {
  padding: 4px 10px;
  border: 1px solid var(--market-border);
  border-radius: 8px;
  background: transparent;
  color: var(--market-text);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-market-hint {
  margin: 0;
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.45;
}

.dsh-invest-market-loading {
  min-height: 40px;
}

.dsh-invest-market-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

@keyframes dsh-invest-market-shimmer {
  from { opacity: 0.45; }
  to { opacity: 1; }
}

.dsh-invest-market-skeleton-rows {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-skeleton-row {
  display: block;
  height: 11px;
  border-radius: 4px;
  background: var(--market-skeleton);
  animation: dsh-invest-market-shimmer 1.1s ease-in-out infinite alternate;
}

/* ── 分时缩略图 ───────────────────────────────────────────────────────── */

.dsh-invest-market-chart {
  display: block;
  width: 100%;
  height: 56px;
}

.dsh-invest-market-chart-area {
  fill: var(--market-accent);
  opacity: 0.14;
  stroke: none;
}

.dsh-invest-market-chart.is-up .dsh-invest-market-chart-area {
  fill: var(--market-up);
}

.dsh-invest-market-chart.is-down .dsh-invest-market-chart-area {
  fill: var(--market-down);
}

.dsh-invest-market-chart-baseline {
  stroke: var(--market-border);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.dsh-invest-market-chart-average {
  stroke: var(--market-muted);
  stroke-width: 1;
  stroke-dasharray: 2 2;
  opacity: 0.7;
}

.dsh-invest-market-chart-price {
  stroke: var(--market-accent);
  stroke-width: 1.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.dsh-invest-market-chart.is-up .dsh-invest-market-chart-price {
  stroke: var(--market-up);
}

.dsh-invest-market-chart.is-down .dsh-invest-market-chart-price {
  stroke: var(--market-down);
}

.dsh-invest-market-chart-empty {
  display: grid;
  place-items: center;
  width: 100%;
  height: 56px;
  border-radius: 6px;
  color: var(--market-muted);
  background: var(--market-skeleton);
  font-size: 10px;
}

/* ── quote-only 详情：报价卡与日内区间 ───────────────────────────────── */

.dsh-invest-market-quote {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.dsh-invest-market-facts.is-quote {
  grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
  gap: 8px;
}

.dsh-invest-market-facts.is-quote > div {
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--market-card);
}

.dsh-invest-market-facts.is-quote dt {
  font-size: 10px;
}

.dsh-invest-market-facts.is-quote dd {
  margin-top: 4px;
  font-size: 15px;
  font-weight: 500;
}

.dsh-invest-market-range {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-market-range-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 11px;
}

.dsh-invest-market-range-track {
  position: relative;
  height: 6px;
  border-radius: 999px;
  background: var(--market-skeleton);
}

.dsh-invest-market-range-marker {
  position: absolute;
  top: -3px;
  width: 2px;
  height: 12px;
  border-radius: 1px;
  background: var(--market-text);
}

.dsh-invest-market-range-labels {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

/* ── 详情 tab（与页面共用状态件） ─────────────────────────────────────── */

.dsh-invest-market-facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 8px;
  margin: 0;
}

.dsh-invest-market-facts > div {
  padding: 8px;
  border-radius: 6px;
  background: var(--dsh-color-fill-secondary, rgb(127 127 127 / 8%));
}

.dsh-invest-market-facts dt {
  opacity: 0.62;
  font-size: 0.86em;
}

.dsh-invest-market-facts dd {
  margin: 3px 0 0;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.dsh-invest-market-ownership {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dsh-invest-market-ownership-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dsh-invest-market-ownership-title {
  margin: 0;
  font-size: 0.95em;
  opacity: 0.76;
}

.dsh-invest-market-research-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 4px;
  border-bottom: 1px solid var(--dsh-color-border-subtle, rgb(127 127 127 / 16%));
}

.dsh-invest-market-research-title {
  color: inherit;
  font-weight: 550;
  text-decoration: none;
}

.dsh-invest-market-research-title:hover {
  text-decoration: underline;
}

.dsh-invest-market-research-meta {
  opacity: 0.66;
  font-size: 0.92em;
}

.dsh-invest-market-data-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-data-table th,
.dsh-invest-market-data-table td {
  padding: 5px 6px;
  border-bottom: 1px solid var(--dsh-color-border-subtle, rgb(127 127 127 / 16%));
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-market-data-table th:first-child,
.dsh-invest-market-data-table td:first-child {
  text-align: left;
}

.dsh-invest-market-fund-flow-summary {
  display: flex;
  gap: 10px;
  align-items: baseline;
  padding: 6px 4px;
}

.dsh-invest-market-data-table .is-up {
  color: var(--dsh-color-danger, #d33);
}

.dsh-invest-market-data-table .is-down {
  color: var(--dsh-color-success, #080);
}

.dsh-invest-market-detail-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-board-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 8px;
  align-items: center;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-board-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-board-code {
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-change {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-change.is-up {
  color: var(--dsh-color-danger, #d33);
}

.dsh-invest-market-change.is-down {
  color: var(--dsh-color-success, #080);
}

.dsh-invest-market-detail-tab {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-detail-page {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.dsh-invest-market-detail-page > * {
  flex: 1 1 auto;
  min-height: 0;
}

/* ── ETF 详情报价带（market:etf 模板） ──────────────────────────────── */

.dsh-invest-market-etf-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--market-border);
}

.dsh-invest-market-etf-hero-top {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.dsh-invest-market-etf-hero .dsh-invest-instrument-price {
  gap: 8px;
}

.dsh-invest-market-etf-hero-change {
  align-self: center;
  color: var(--market-muted);
  font-size: 12px;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-hero-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  width: 100%;
}

.dsh-invest-market-etf-tag {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 5px;
  color: var(--market-text-soft);
  background: var(--market-card);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-etf-hero-nav {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-hero-nav-label {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-etf-hero-nav-value {
  color: var(--market-text);
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-market-etf-hero-nav-premium {
  font-size: 11px;
  font-style: normal;
  font-weight: 500;
}

.dsh-invest-market-etf-hero-nav-premium.is-up {
  color: var(--market-up);
}

.dsh-invest-market-etf-hero-nav-premium.is-down {
  color: var(--market-down);
}

/* 今日区间：一条线 + 一个现价点；低高写在两端，不另占一行 facts。 */
.dsh-invest-market-etf-range {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dsh-invest-market-etf-range-label {
  color: var(--market-muted);
  font-size: 9.5px;
}

.dsh-invest-market-etf-range-track {
  position: relative;
  display: block;
  height: 4px;
  border-radius: 2px;
  background: var(--market-skeleton);
}

.dsh-invest-market-etf-range-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  border-radius: 2px;
  background: var(--market-text-soft);
  opacity: 0.28;
}

.dsh-invest-market-etf-range-dot {
  position: absolute;
  top: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  border-radius: 50%;
  background: var(--market-text);
  box-shadow: 0 0 0 2px var(--market-sheet, transparent);
  transform: translateY(-50%);
}

.dsh-invest-market-etf-range.is-up .dsh-invest-market-etf-range-dot {
  background: var(--market-up);
}

.dsh-invest-market-etf-range.is-down .dsh-invest-market-etf-range-dot {
  background: var(--market-down);
}

.dsh-invest-market-etf-range-ends {
  display: flex;
  justify-content: space-between;
  color: var(--market-muted);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-hero-facts {
  grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
  gap: 4px 16px;
  margin-top: 2px;
}

/* 核心 facts 是「标签左、值右」；ETF 的四个数更短，紧凑成「标签值」一对更好读。 */
.dsh-invest-market-etf-hero-facts .dsh-invest-instrument-fact {
  justify-content: flex-start;
  gap: 8px;
}

.dsh-invest-market-constituents {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

/* 名单自己的搜索：只在行数过阈值时出现（见 constituent-list.tsx）。 */
.dsh-invest-market-constituent-search {
  display: flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  height: 28px;
  margin: 2px 0 3px;
  padding: 0 8px;
  border: 1px solid var(--market-border);
  border-radius: 6px;
  background: var(--market-card);
}

.dsh-invest-market-constituent-search:focus-within {
  border-color: color-mix(in srgb, var(--market-accent) 60%, transparent);
}

.dsh-invest-market-constituent-search-icon {
  flex: none;
  color: var(--market-muted);
}

.dsh-invest-market-constituent-search-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: 0;
  color: var(--market-text);
  background: transparent;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-market-constituent-search-input::placeholder {
  color: var(--market-muted);
}

.dsh-invest-market-constituent-row.is-static {
  cursor: default;
}

.dsh-invest-market-constituent-more {
  align-self: center;
  /* 共用 text-button 的 margin-left:auto 会把它推到右边；这里两个方向都 auto 才是居中。 */
  margin-inline: auto;
  margin-top: 8px;
}

.dsh-invest-market-constituent-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-constituent-index {
  letter-spacing: 0.04em;
}

/*
 * 表头与行共用同一套网格：名次、身份（两行）、权重、箭头。数字列右对齐，
 * 名称列吃掉剩余宽度 —— 窄栏里先裁名称，不许把权重挤出可视区。
 */
.dsh-invest-market-constituent-columns {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto 14px;
  align-items: center;
  gap: 6px;
  padding: 0 2px 2px;
  color: var(--market-muted);
  font-size: 9.5px;
  letter-spacing: 0.04em;
}

.dsh-invest-market-constituent-column-name {
  grid-column: 2;
}

.dsh-invest-market-constituent-column-weight {
  grid-column: 3;
  min-width: 64px;
  text-align: right;
}

.dsh-invest-market-constituent-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-constituent-row {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto 14px;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 40px;
  padding: 4px 2px;
  border: 0;
  border-top: 1px solid var(--market-border);
  color: inherit;
  background: transparent;
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-constituent-list li:first-child .dsh-invest-market-constituent-row {
  border-top: 0;
}

.dsh-invest-market-constituent-columns.is-quoted.is-weighted,
.dsh-invest-market-constituent-row.is-quoted.is-weighted {
  grid-template-columns: 22px minmax(0, 1fr) auto auto 14px;
}

.dsh-invest-market-constituent-row:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

.dsh-invest-market-constituent-rank {
  padding-right: 2px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.dsh-invest-market-constituent-identity {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-market-constituent-name {
  min-width: 0;
  overflow: hidden;
  color: var(--market-text);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-constituent-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.2;
}

.dsh-invest-market-constituent-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.2px;
}

.dsh-invest-market-constituent-dot {
  opacity: 0.65;
}

.dsh-invest-market-constituent-market {
  letter-spacing: 0.04em;
}

.dsh-invest-market-constituent-weight-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  min-width: 64px;
}

.dsh-invest-market-constituent-weight {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.dsh-invest-market-constituent-weight-track {
  width: 64px;
  height: 2px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--market-border);
}

.dsh-invest-market-constituent-weight-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--market-accent);
  opacity: 0.7;
}

.dsh-invest-market-constituent-quote {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  min-width: 62px;
}

.dsh-invest-market-constituent-price {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.dsh-invest-market-constituent-pct {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.dsh-invest-market-constituent-price.is-up,
.dsh-invest-market-constituent-pct.is-up {
  color: var(--market-up);
}

.dsh-invest-market-constituent-price.is-down,
.dsh-invest-market-constituent-pct.is-down {
  color: var(--market-down);
}

.dsh-invest-market-constituent-price.is-flat,
.dsh-invest-market-constituent-pct.is-flat {
  color: var(--market-text-soft);
}

.dsh-invest-market-constituent-price.is-empty,
.dsh-invest-market-constituent-pct.is-empty {
  color: var(--market-muted);
}

.dsh-invest-market-constituent-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--market-muted);
  opacity: 0.5;
}

.dsh-invest-market-constituent-nomatch {
  margin: 8px 0;
  color: var(--market-muted);
  font-size: 11px;
}

/* ── 交互态 ───────────────────────────────────────────────────────────── */

.dsh-invest-market-icon-button:focus-visible,
.dsh-invest-market-text-button:focus-visible,
.dsh-invest-market-news-title:focus-visible,
.dsh-invest-market-empty-card-action:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

.dsh-invest-market-root .dsh-invest-market-index.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-global-item.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-quote-item.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-row.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-etf-row.is-clickable:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

@media (hover: hover) {
  .dsh-invest-market-icon-button:hover {
    color: var(--market-text);
    background: var(--market-hover);
  }

  .dsh-invest-market-chip.is-action:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-text-button:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-empty-card-action:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-index.is-clickable:hover {
    background: var(--market-card-hover);
  }

  .dsh-invest-market-global-item.is-clickable:hover,
  .dsh-invest-market-quote-item.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-row.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-etf-row.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-board-row:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-constituent-row:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-constituent-row.is-static:hover {
    background: transparent;
  }

  .dsh-invest-market-constituent-row:hover .dsh-invest-market-constituent-chevron {
    color: var(--market-accent);
    opacity: 1;
  }


  .dsh-invest-market-category-row:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-limit-up-row.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-segment:hover {
    background: var(--market-hover);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-invest-market-skeleton-row {
    animation: none;
  }

  .dsh-invest-market-pager,
  .dsh-invest-market-pager-viewport {
    transition: none;
  }
}

/* ── 宽度分档（容器查询） ─────────────────────────────────────────────── */

@container (max-width: 1000px) {
  .dsh-invest-market-movers,
  .dsh-invest-market-lists {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* 只剩一格时不要留半张空表。 */
.dsh-invest-market-etf-summary[data-cells='1'] {
  grid-template-columns: minmax(0, 1fr);
}

.dsh-invest-market-etf-summary[data-cells='1'] .dsh-invest-market-etf-summary-cell.is-movers {
  grid-column: auto;
  border-top: 0;
}

/* 行情板：读数带在 820px 以上三格，榜单在 940px 以上并排。 */
@container (min-width: 820px) {
  .dsh-invest-market-etf-summary[data-cells='3'] {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .dsh-invest-market-etf-summary-cell.is-movers {
    grid-column: auto;
    border-top: 0;
  }

  .dsh-invest-market-etf-summary-cell + .dsh-invest-market-etf-summary-cell {
    border-left: 1px solid var(--market-border);
  }
}

@container (min-width: 940px) {
  .dsh-invest-market-etf-switch {
    display: none;
  }

  .dsh-invest-market-etf-lanes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  }

  .dsh-invest-market-etf-lane,
  .dsh-invest-market-etf-lane[data-active='false'] {
    display: flex;
  }

  .dsh-invest-market-etf-lane + .dsh-invest-market-etf-lane {
    border-left: 1px solid var(--market-border);
  }
}

@container (max-width: 680px) {
  .dsh-invest-market-valuations {
    grid-template-columns: minmax(0, 1fr);
  }

  .dsh-invest-market-lists,
  .dsh-invest-market-lists.is-four,
  .dsh-invest-market-lists.is-two {
    grid-template-columns: minmax(0, 1fr);
  }

  .dsh-invest-market-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dsh-invest-market-global-grid,
  .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container (max-width: 620px) {
  .dsh-invest-market-indices {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dsh-invest-market-news-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 560px) {
  .dsh-invest-market-pulse,
  .dsh-invest-market-movers {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 430px) {
  .dsh-invest-market-hotspots {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 420px) {
  .dsh-invest-market-global-grid,
  .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 360px) {

  .dsh-invest-market-indices {
    grid-template-columns: minmax(0, 1fr);
  }
}

/*
 * 262–320px 的 dock / 分栏：权重列先让位，保住名称与当前页行情。
 * 只挂在详情页的命名容器上，避免和行情页自己的宽度分档互相影响。
 */
@container dsh-invest-instrument (max-width: 320px) {
  .dsh-invest-market-constituent-columns,
  .dsh-invest-market-constituent-row,
  .dsh-invest-market-constituent-columns.is-quoted.is-weighted,
  .dsh-invest-market-constituent-row.is-quoted.is-weighted {
    grid-template-columns: 22px minmax(0, 1fr) auto 14px;
  }

  .dsh-invest-market-constituent-weight-cell,
  .dsh-invest-market-constituent-column-weight {
    display: none;
  }
}

@media (pointer: coarse) {
  .dsh-invest-market-icon-button {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-market-tab {
    min-height: 44px;
    padding-inline: 14px;
  }

  .dsh-invest-market-text-button {
    min-height: 40px;
    padding: 8px 12px;
    font-size: 12px;
  }

  .dsh-invest-market-row {
    padding-block: 8px;
  }

  .dsh-invest-market-etf-row {
    min-height: 40px;
    padding-block: 8px;
  }

  .dsh-invest-market-etf-lane-tools .dsh-invest-market-chip.is-action {
    min-height: 40px;
    padding-inline: 10px;
  }

  .dsh-invest-market-limit-up-row {
    padding-block: 8px;
  }

  .dsh-invest-market-segment {
    min-height: 40px;
    padding-inline: 16px;
  }

  .dsh-invest-market-category-row {
    min-height: 44px;
  }

  .dsh-invest-market-constituent-row {
    min-height: 44px;
  }

  .dsh-invest-market-constituent-search {
    height: 36px;
  }


  /*
   * iOS Safari 在输入框字号小于 16px 时会自动放大整页；缩回去要用户手动捏合，
   * 而这一下会连带把详情页的滚动位置弄丢。
   */
  .dsh-invest-market-constituent-search-input {
    font-size: 16px;
  }
}
`;
var STYLE_ID = "dsh-invest-market-styles";
function ensureStyles(doc = typeof document === "undefined" ? void 0 : document) {
  if (doc === void 0) return false;
  if (doc.getElementById(STYLE_ID) !== null) return false;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = MARKET_CSS;
  doc.head.appendChild(style);
  return true;
}

// src/client/index.tsx
var name = "dsh-invest-market";
var MARKET_NAV_ID = "market";
var MARKET_NAV_ORDER = 10;
function marketIcon(size, selected) {
  return (0, import_react22.createElement)(Activity, {
    size,
    strokeWidth: selected ? 2.2 : 1.75,
    "aria-hidden": true,
    style: { flex: "none" }
  });
}
var localeSource = createLocaleSource();
function apply(ctx) {
  const log = loggerOf(ctx);
  const injections = [];
  ctx.effect(() => {
    let localeDispose;
    let navDispose;
    let localeFace;
    let investFace;
    let detailDisposers = [];
    const disposeDetail = () => {
      for (const dispose of detailDisposers.reverse()) {
        try {
          dispose();
        } catch {
        }
      }
      detailDisposers = [];
    };
    const offLocale = ctx.inject?.(["locale"], (injected) => {
      const face = localeFaceOf(injected.get("locale"));
      if (face === void 0) {
        log.warn?.("locale 到了但形状不符：行情页先用默认语言。");
        return;
      }
      if (localeFace === face) return;
      localeFace = face;
      localeDispose?.();
      localeDispose = void 0;
      localeSource.set(face);
      try {
        localeDispose = face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
      } catch (error) {
        log.warn?.(`语言字典注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }
    });
    if (offLocale !== void 0) injections.push(offLocale);
    const offInvest = ctx.inject?.(["invest"], (injected) => {
      const invest = investOf(injected.get("invest"));
      if (invest === void 0) {
        log.warn?.("invest 未就绪或缺少 data/nav：行情页不注册。");
        return;
      }
      if (!invest.features.includes("datasets")) {
        log.warn?.("核心没有 datasets 能力：行情页不注册。");
        return;
      }
      if (investFace === invest) return;
      investFace = invest;
      navDispose?.();
      navDispose = void 0;
      disposeDetail();
      ensureStyles();
      const detail = instrumentDetailOf(invest);
      const pages = pagesOf(invest);
      let pageOpenable = false;
      if (detail !== void 0 && pages !== void 0) {
        try {
          detailDisposers.push(pages.register({
            kind: MARKET_INSTRUMENT_PAGE,
            component: createMarketInstrumentPage(detail)
          }));
          pageOpenable = true;
        } catch (error) {
          log.warn?.(`详情页注册被拒：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const openInstrument = (target, seat) => {
        if (pageOpenable && pages !== void 0 && seat !== "main") {
          try {
            pages.open({
              kind: MARKET_INSTRUMENT_PAGE,
              params: {
                instrumentId: target.instrumentId,
                ...target.template === void 0 ? {} : { template: target.template },
                ...target.name === void 0 ? {} : { name: target.name },
                ...target.assetClass === void 0 ? {} : { assetClass: target.assetClass },
                ...target.price === void 0 ? {} : { price: target.price },
                ...target.changePct === void 0 ? {} : { changePct: target.changePct }
              },
              title: target.name ?? target.instrumentId
            });
            return;
          } catch {
          }
        }
        if (detail === void 0) return;
        try {
          void detail.open({
            instrumentId: target.instrumentId,
            ...target.template === void 0 ? {} : { template: target.template },
            ...target.assetClass === void 0 ? {} : { assetClass: target.assetClass },
            ...target.name === void 0 ? {} : { name: target.name },
            ...target.price === void 0 && target.changePct === void 0 ? {} : { quoteHint: { price: target.price, changePct: target.changePct } }
          }).catch(() => void 0);
        } catch {
        }
      };
      try {
        navDispose = invest.nav.register({
          id: MARKET_NAV_ID,
          order: MARKET_NAV_ORDER,
          title: () => translateWith(localeSource, "nav.title"),
          description: () => translateWith(localeSource, "nav.description"),
          icon: (size, selected) => marketIcon(size, selected),
          component: (navProps) => {
            ensureStyles();
            return (0, import_react22.createElement)(MarketSurface, {
              data: invest.data,
              localeSource,
              cache: defaultDatasetCache,
              onOpenInstrument: (target) => {
                openInstrument(target, navProps.seat);
              },
              onRestartGuide: () => {
                const raw = injected.get("invest");
                raw?.onboarding?.request?.();
              }
            });
          }
        });
      } catch (error) {
        log.warn?.(`行情页注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }
      if (detail === void 0) return;
      try {
        detailDisposers.push(registerMarketTemplates(detail.templates, localeSource, {
          data: invest.data,
          cache: defaultDatasetCache
        }));
      } catch (error) {
        log.warn?.(`行情模板注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }
      if (!invest.features.includes("instrumentDetailSlots")) return;
      try {
        detailDisposers.push(registerDetailTabs(
          detail,
          {
            data: invest.data,
            cache: defaultDatasetCache,
            localeSource,
            // 详情 tab 里点成分股/持仓：压进同一页面栈，返回回到指数/ETF 页。
            openInstrument: (target) => {
              openInstrument(target);
            }
          },
          { warn: (message) => log.warn?.(message) }
        ));
        if (typeof detail.slots.registerFact === "function") {
          detailDisposers.push(detail.slots.registerFact({
            id: "market:index-facts",
            order: 20,
            render: (ctx2) => (0, import_react22.createElement)(IndexFacts, {
              ctx: ctx2,
              data: invest.data,
              cache: defaultDatasetCache,
              localeSource
            })
          }));
        }
        if (typeof detail.slots.registerTabFilter === "function") {
          detailDisposers.push(detail.slots.registerTabFilter({
            id: "market:index-core-hide",
            templates: ["index"],
            when: (ctx2) => indexCodeOfInstrument(ctx2.target.instrumentId) !== void 0,
            hide: (tab) => tab.source === "core"
          }));
        }
      } catch (error) {
        log.warn?.(`成分股 tab 注册被拒：${error instanceof Error ? error.message : String(error)}`);
      }
    });
    if (offInvest !== void 0) injections.push(offInvest);
    return () => {
      for (const injection of injections) {
        try {
          injection.dispose?.();
        } catch {
        }
      }
      injections.length = 0;
      navDispose?.();
      navDispose = void 0;
      disposeDetail();
      localeDispose?.();
      localeDispose = void 0;
      localeFace = void 0;
      investFace = void 0;
      localeSource.set(void 0);
    };
  }, "dsh-invest-market: client");
}
function navTitleForTest() {
  return boundTranslate(localeSource.getSnapshot())("nav.title");
}
/*! Bundled license information:

lucide-react/dist/esm/shared/src/utils.js:
lucide-react/dist/esm/defaultAttributes.js:
lucide-react/dist/esm/Icon.js:
lucide-react/dist/esm/createLucideIcon.js:
lucide-react/dist/esm/icons/activity.js:
lucide-react/dist/esm/icons/bitcoin.js:
lucide-react/dist/esm/icons/building-2.js:
lucide-react/dist/esm/icons/chart-candlestick.js:
lucide-react/dist/esm/icons/chevron-down.js:
lucide-react/dist/esm/icons/chevron-right.js:
lucide-react/dist/esm/icons/chevron-up.js:
lucide-react/dist/esm/icons/coins.js:
lucide-react/dist/esm/icons/flag.js:
lucide-react/dist/esm/icons/globe.js:
lucide-react/dist/esm/icons/layers.js:
lucide-react/dist/esm/icons/layout-grid.js:
lucide-react/dist/esm/icons/refresh-cw.js:
lucide-react/dist/esm/icons/scroll-text.js:
lucide-react/dist/esm/icons/search.js:
lucide-react/dist/esm/icons/settings.js:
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
