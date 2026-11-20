// src/shared/detail.ts
var DETAIL_SECTIONS = ["news", "announcements", "profile", "depth"];

// src/shared/invest/errors.ts
var InvestError = class extends Error {
  /**
   * @param message - 人类可读的一句话（要指出字段/市场/切面）。
   * @param code - 封闭码表里的一个。
   */
  constructor(message, code) {
    super(message);
    this.code = code;
    this.name = "InvestError";
  }
  code;
};

// src/shared/invest/identity.ts
var VENUE_ID = /^[a-z][a-z0-9_.-]{0,31}$/;
var CONTRACT_FAMILIES = /* @__PURE__ */ new Set(["perp", "future", "option"]);
function venueId(raw) {
  const value = raw.trim();
  if (!VENUE_ID.test(value)) {
    throw new TypeError(`venue id 必须匹配 ${String(VENUE_ID)}:${JSON.stringify(raw)}`);
  }
  return value;
}
function expiryDay(ms) {
  return new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");
}
function marketKey(family, contract) {
  const takesContract = CONTRACT_FAMILIES.has(family);
  if (contract === void 0) {
    if (takesContract) throw new TypeError(`marketKey: ${family} 需要 contract`);
    return family;
  }
  if (!takesContract) throw new TypeError(`marketKey: ${family} 不接受 contract`);
  if (contract.settle.trim() === "") throw new TypeError("marketKey: contract.settle 不能为空");
  if (contract.settle.includes("-")) {
    throw new TypeError(`marketKey: contract.settle 不能含 '-'（${JSON.stringify(contract.settle)}）`);
  }
  const settle = contract.settle.trim().toLowerCase();
  if (family === "perp") return `${contract.margin}-${settle}`;
  if (contract.expiry === void 0) throw new TypeError(`marketKey: ${family} 需要 contract.expiry`);
  const day = expiryDay(contract.expiry);
  if (family === "future") return `future-${contract.margin}-${settle}-${day}`;
  if (contract.strike === void 0 || contract.right === void 0) {
    throw new TypeError("marketKey: option 需要 contract.strike 与 contract.right");
  }
  if (!Number.isFinite(contract.strike) || contract.strike <= 0) {
    throw new TypeError(`marketKey: option 的 contract.strike 必须是正数（${String(contract.strike)}）`);
  }
  const right = contract.right === "call" ? "C" : "P";
  return `option-${contract.margin}-${settle}-${day}-${contract.strike}-${right}`;
}

// src/shared/invest/timeframe.ts
var TO_VELA = Object.freeze({
  "1m": "1",
  "5m": "5",
  "15m": "15",
  "30m": "30",
  "60m": "60",
  "2h": "120",
  "4h": "240",
  "6h": "360",
  "8h": "480",
  "12h": "720",
  "1d": "D",
  "1w": "W",
  "1M": "M"
});
var FROM_VELA = Object.freeze(
  Object.fromEntries(Object.entries(TO_VELA).map(([timeframe, vela]) => [vela, timeframe]))
);
function velaTimeframe(tf) {
  return TO_VELA[tf];
}

// src/shared/errors.ts
function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/shared/invest/validation.ts
var SUPPORTED_FACETS = ["catalog", "history", "snapshot", "stream", "detail", "lake", "execution"];
var STREAM_CHANNELS = ["bars", "ticker", "orderbook", "trades"];
function invalid(message) {
  throw new InvestError(message, "invalid-manifest");
}
function conflict(message) {
  throw new InvestError(message, "capability-conflict");
}
function checkLabel(manifest) {
  const label = manifest.display;
  if (typeof label.zh !== "string" || typeof label.en !== "string" || label.zh.trim() === "" || label.en.trim() === "") {
    invalid(`venue ${manifest.id} 的 display 必须双语且非空`);
  }
}
function checkPlugin(manifest) {
  if (manifest.plugin === void 0) return;
  if (typeof manifest.plugin !== "string" || manifest.plugin.trim() === "") {
    invalid(`venue ${manifest.id} 的 plugin 必须是非空包名`);
  }
}
function checkFacetNames(manifest) {
  for (const name of Object.keys(manifest.facets)) {
    if (!SUPPORTED_FACETS.includes(name)) {
      throw new InvestError(
        `venue ${manifest.id} 声明了本版本不支持的切面 '${name}'（支持：${SUPPORTED_FACETS.join(" / ")}）`,
        "unsupported-feature"
      );
    }
  }
}
function checkCapsMarkets(manifest, facet, capsMarkets, marketKeys) {
  for (const market of capsMarkets ?? []) {
    if (!marketKeys.includes(market)) {
      conflict(`venue ${manifest.id} 的 ${facet}.caps.markets 含未声明的市场 '${market}'`);
    }
  }
}
function validateManifest(manifest, existing = []) {
  let id;
  try {
    id = venueId(manifest.id);
  } catch (error) {
    invalid(error instanceof Error ? error.message : `venue id 不合法：${String(manifest.id)}`);
  }
  const normalized = id === manifest.id ? manifest : { ...manifest, id };
  checkLabel(normalized);
  checkPlugin(normalized);
  const marketFacets = ["catalog", "history", "snapshot", "stream", "lake", "execution"];
  if (normalized.markets.length === 0) {
    if (normalized.facets.detail === void 0) {
      invalid(`venue ${id} 没有声明任何市场，也没有 detail 切面`);
    }
    for (const name of marketFacets) {
      if (normalized.facets[name] !== void 0) {
        invalid(`venue ${id} 没有声明市场，却声明了带市场轴的 ${name} 切面`);
      }
    }
  }
  let marketKeys;
  try {
    marketKeys = normalized.markets.map((decl) => marketKey(decl.family, decl.contract));
  } catch (error) {
    invalid(error instanceof Error ? error.message : "marketKey 生成失败");
  }
  const unique = /* @__PURE__ */ new Set();
  for (const key of marketKeys) {
    if (unique.has(key)) invalid(`venue ${id} 的 marketKey '${key}' 重复`);
    unique.add(key);
  }
  const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  const checkClock = (where, value) => {
    if (!isPlainObject(value)) invalid(`venue ${id} 的 ${where} 必须是对象`);
    if (!Array.isArray(value.sessions)) invalid(`venue ${id} 的 ${where}.sessions 必须是数组`);
    if (value.extended !== void 0 && !Array.isArray(value.extended)) {
      invalid(`venue ${id} 的 ${where}.extended 必须是数组`);
    }
    if (value.holidays !== void 0 && !Array.isArray(value.holidays)) {
      invalid(`venue ${id} 的 ${where}.holidays 必须是数组`);
    }
  };
  for (const decl of normalized.markets) {
    if (decl.clock !== void 0) checkClock("markets[].clock", decl.clock);
    if (decl.clocks !== void 0) {
      if (!isPlainObject(decl.clocks)) invalid(`venue ${id} 的 markets[].clocks 必须是对象`);
      for (const [suffix, value] of Object.entries(decl.clocks)) {
        checkClock(`markets[].clocks['${suffix}']`, value);
      }
    }
    if (decl.tick === void 0) continue;
    if (!Number.isFinite(decl.tick.price) || decl.tick.price <= 0 || !Number.isFinite(decl.tick.amount) || decl.tick.amount <= 0) {
      invalid(`venue ${id} 的 markets[].tick 必须是两个有限正数`);
    }
  }
  if (existing.some((one) => one.id === id)) {
    throw new InvestError(`venue '${id}' 已经注册过了`, "duplicate-venue");
  }
  if (normalized.defaultMarket !== void 0 && !marketKeys.includes(normalized.defaultMarket)) {
    conflict(`venue ${id} 的 defaultMarket '${normalized.defaultMarket}' 未声明`);
  }
  checkFacetNames(normalized);
  if (Object.keys(normalized.facets).length === 0) {
    invalid(`venue ${id} 至少要实现一个切面（catalog / history / snapshot / stream / detail / lake / execution）`);
  }
  checkCapsMarkets(normalized, "catalog", normalized.facets.catalog?.caps.markets, marketKeys);
  checkCapsMarkets(normalized, "snapshot", normalized.facets.snapshot?.caps.markets, marketKeys);
  const history = normalized.facets.history;
  if (history !== void 0) {
    checkCapsMarkets(normalized, "history", history.caps.markets, marketKeys);
    if (history.caps.timeframes.length === 0) {
      conflict(`venue ${id} 的 history.caps.timeframes 不能为空`);
    }
    for (const timeframe of history.caps.timeframes) {
      if (velaTimeframe(timeframe) === void 0) {
        conflict(`venue ${id} 的 history 周期 '${String(timeframe)}' 没有 Vela 写法`);
      }
    }
    if (!Number.isInteger(history.caps.pageSize) || history.caps.pageSize <= 0) {
      invalid(`venue ${id} 的 history.caps.pageSize 必须是正整数`);
    }
    if (history.caps.adjust.length === 0) {
      conflict(`venue ${id} 的 history.caps.adjust 不能为空`);
    }
  }
  const detail = normalized.facets.detail;
  if (detail !== void 0) {
    if (!Array.isArray(detail.caps.sections) || detail.caps.sections.length === 0) {
      invalid(`venue ${id} 的 detail.caps.sections 不能为空`);
    }
    if (typeof detail.accepts !== "function") invalid(`venue ${id} 的 detail 缺少 accepts()`);
    for (const section of detail.caps.sections) {
      if (!DETAIL_SECTIONS.includes(section)) {
        invalid(`venue ${id} 的 detail.caps.sections 含未知 section '${String(section)}'`);
      }
    }
    for (const section of DETAIL_SECTIONS) {
      const advertised = detail.caps.sections.includes(section);
      const implemented = typeof detail[section] === "function";
      if (advertised && !implemented) {
        conflict(`venue ${id} 的 detail 声明了 '${section}' 却没有实现`);
      }
      if (implemented && !advertised) {
        conflict(`venue ${id} 的 detail 实现了 '${section}' 却没有在 caps.sections 里声明`);
      }
    }
  }
  const lake = normalized.facets.lake;
  if (lake !== void 0) {
    checkCapsMarkets(normalized, "lake", lake.caps.markets, marketKeys);
    if (lake.caps.kinds.length === 0) conflict(`venue ${id} 的 lake.caps.kinds 不能为空`);
    if (!Number.isFinite(lake.caps.weightPerMinute) || lake.caps.weightPerMinute <= 0) {
      invalid(`venue ${id} 的 lake.caps.weightPerMinute 必须是正数`);
    }
    for (const market of Object.keys(lake.caps.calendars ?? {})) {
      if (!lake.caps.markets.includes(market)) {
        conflict(`venue ${id} 的 lake.caps.calendars 含未声明的市场 '${market}'`);
      }
    }
    if (lake.caps.backfillOnly !== true) {
      const readable = new Set(history === void 0 ? [] : history.caps.markets ?? marketKeys);
      const exempt = new Set(lake.caps.backfillOnlyMarkets ?? []);
      for (const market of lake.caps.markets) {
        if (exempt.has(market)) continue;
        if (!readable.has(market)) {
          conflict(`venue ${id} 的 lake.caps.markets 含不可读的市场 '${market}'（没有 history；只回填请设 backfillOnly）`);
        }
      }
    }
    if (typeof lake.create !== "function") invalid(`venue ${id} 的 lake 缺少 create()`);
    if (lake.map !== void 0 && lake.maps !== void 0) {
      conflict(`venue ${id} 的 lake 不能同时声明 map 与 maps`);
    }
    const checkLakeMap = (where, map) => {
      if (typeof map.venue !== "string" || map.venue.trim() === "") {
        invalid(`venue ${id} 的 ${where}.venue 必须是非空字符串`);
      }
      if (typeof map.marketType !== "string" || map.marketType.trim() === "") {
        invalid(`venue ${id} 的 ${where}.marketType 必须是非空字符串`);
      }
      if (map.ticker !== void 0 && typeof map.ticker !== "function") {
        invalid(`venue ${id} 的 ${where}.ticker 必须是函数`);
      }
    };
    const isMapObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
    if (lake.map !== void 0) {
      if (!isMapObject(lake.map)) invalid(`venue ${id} 的 lake.map 必须是对象`);
      checkLakeMap("lake.map", lake.map);
    }
    if (lake.maps !== void 0) {
      if (!isMapObject(lake.maps)) invalid(`venue ${id} 的 lake.maps 必须是对象`);
      if (Object.keys(lake.maps).length === 0) conflict(`venue ${id} 的 lake.maps 不能为空对象`);
      for (const [market, map] of Object.entries(lake.maps)) {
        if (!marketKeys.includes(market)) {
          conflict(`venue ${id} 的 lake.maps 含未声明的市场 '${market}'`);
        }
        if (!isMapObject(map)) invalid(`venue ${id} 的 lake.maps['${market}'] 必须是对象`);
        checkLakeMap(`lake.maps['${market}']`, map);
      }
    }
  }
  const execution = normalized.facets.execution;
  if (execution !== void 0) {
    checkCapsMarkets(normalized, "execution", execution.caps.markets, marketKeys);
    if (execution.caps.markets.length === 0) conflict(`venue ${id} 的 execution.caps.markets 不能为空`);
    const paperOnly = execution.caps.modes.length > 0 && execution.caps.modes.every((mode) => mode === "paper") && execution.caps.markets.length > 0 && execution.caps.markets.every((market) => (execution.modesFor?.(market) ?? execution.caps.modes).every((mode) => mode === "paper"));
    if (execution.adapter === void 0 && !paperOnly) {
      invalid(`venue ${id} 的 execution 缺少 adapter（执行器必须带凭据/探针面）`);
    }
    if (execution.caps.markets.length > 1 && execution.perMarket !== true) {
      conflict(`venue ${id} 的 execution 覆盖 ${execution.caps.markets.length} 个市场，必须声明 perMarket: true`);
    }
    if (execution.caps.modes.length === 0) conflict(`venue ${id} 的 execution.caps.modes 不能为空`);
    if (execution.caps.methods.length === 0) conflict(`venue ${id} 的 execution.caps.methods 不能为空`);
    if (!Array.isArray(execution.credential)) invalid(`venue ${id} 的 execution.credential 必须是数组`);
    if (execution.perMarket === true) {
      if (typeof execution.createIn !== "function") invalid(`venue ${id} 的 execution.perMarket 需要 createIn()`);
    } else if (typeof execution.create !== "function") invalid(`venue ${id} 的 execution 缺少 create()`);
    if (execution.executorId !== void 0 && typeof execution.executorId !== "function") {
      invalid(`venue ${id} 的 execution.executorId 必须是函数`);
    }
    const adapter = execution.adapter;
    if (adapter !== void 0 && Array.isArray(adapter.executorIds)) {
      const suffix = execution.caps.markets[0];
      const projected = execution.perMarket === true ? execution.caps.markets.flatMap((market) => (execution.modesFor?.(market) ?? execution.caps.modes).map((mode) => execution.executorId?.(mode, market) ?? `${mode}:${id}:${market}`)) : (execution.modesFor?.(suffix) ?? execution.caps.modes).map((mode) => execution.executorId?.(mode, suffix) ?? `${mode}:${id}:${suffix}`);
      for (const executorId of projected) {
        if (!adapter.executorIds.includes(executorId)) {
          conflict(`venue ${id} 的 execution 会创建 '${executorId}'，但 adapter 的 executorIds 没有声明它`);
        }
      }
    }
  }
  const stream = normalized.facets.stream;
  if (stream !== void 0) {
    checkCapsMarkets(normalized, "stream", stream.caps.markets, marketKeys);
    if (stream.caps.channels.length === 0) {
      conflict(`venue ${id} 的 stream.caps.channels 不能为空`);
    }
    if (typeof stream.caps.unwatch !== "boolean") {
      invalid(`venue ${id} 的 stream.caps.unwatch 必须是布尔值`);
    }
    if (stream.caps.maxSymbolsPerConn !== void 0 && (!Number.isInteger(stream.caps.maxSymbolsPerConn) || stream.caps.maxSymbolsPerConn < 0)) {
      invalid(`venue ${id} 的 stream.caps.maxSymbolsPerConn 必须是非负整数`);
    }
    for (const timeframe of stream.caps.timeframes ?? []) {
      if (velaTimeframe(timeframe) === void 0) {
        conflict(`venue ${id} 的 stream 周期 '${String(timeframe)}' 没有 Vela 写法`);
      }
    }
    const streamMarkets = new Set(stream.caps.markets ?? marketKeys);
    for (const channel of stream.caps.channels) {
      if (!STREAM_CHANNELS.includes(channel)) {
        invalid(`venue ${id} 的 stream 通道 '${String(channel)}' 不认识`);
      }
      for (const market of normalized.markets.filter((one) => streamMarkets.has(marketKey(one.family, one.contract)))) {
        const sample = {
          key: "probe",
          series: {
            venue: id,
            family: market.family,
            ...market.contract === void 0 ? {} : { contract: market.contract },
            symbol: "PROBE",
            timeframe: "1m"
          },
          channel
        };
        const where = `channel '${channel}', market '${marketKey(market.family, market.contract)}'`;
        let key;
        try {
          key = stream.caps.connKey(sample);
        } catch (error) {
          conflict(`venue ${id} 的 stream.caps.connKey(${where}) 抛错：${describeError(error)}`);
        }
        if (typeof key !== "string" || key.trim() === "") {
          conflict(`venue ${id} 的 stream.caps.connKey(${where}) 返回空`);
        }
      }
    }
  }
  return { manifest: normalized, marketKeys };
}

// src/shared/sources.ts
var ICON_TAGS = /* @__PURE__ */ new Set([
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "g",
  "defs",
  "lineargradient",
  "stop"
]);
var VIEW_BOX = /^\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*$/;
var ICON_FORBIDDEN = [
  /<\s*\/?(script|foreignObject|image|use|style|animate|animateTransform|animateMotion|set|iframe|object|embed|audio|video|canvas|text|tspan|textPath|filter|mask|pattern|marker|symbol|switch|a|svg)\b/i,
  /\son[a-z]+\s*=/i,
  /(?:xlink:)?href\s*=/i,
  /(?:javascript|data|https?|ftp):/i,
  /@import|expression\s*\(|behavior\s*:/i,
  /<!--|<!\[cdata\[|<!doctype/i
];
function sanitizePluginIcon(icon) {
  if (icon === void 0) return void 0;
  if (icon.kind === "builtin") return icon.id.trim() === "" ? void 0 : icon;
  const viewBox = icon.viewBox.trim();
  const match = VIEW_BOX.exec(viewBox);
  if (match === null) return void 0;
  if (!(Number(match[3]) > 0) || !(Number(match[4]) > 0)) return void 0;
  const body = icon.body.trim();
  if (body === "" || new TextEncoder().encode(body).length > 8 * 1024) return void 0;
  if (ICON_FORBIDDEN.some((pattern) => pattern.test(body))) return void 0;
  for (const tag of body.matchAll(/<\s*\/?\s*([a-zA-Z][\w:-]*)/g)) {
    const name = tag[1]?.toLowerCase();
    if (name === void 0 || !ICON_TAGS.has(name)) return void 0;
  }
  return { kind: "svg", viewBox, body };
}

// src/testing.ts
function fail(manifest, message) {
  throw new Error(`${manifest.id}: ${message}`);
}
function requireText(manifest, where, value) {
  if (typeof value !== "string" || value.trim() === "") fail(manifest, `${where} 必须是非空字符串`);
}
function plain(value, path, seen) {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return;
  if (typeof value === "function") throw new Error(`${path} 是函数，caps 必须是纯数据`);
  if (typeof value === "object") {
    if (seen.has(value)) throw new Error(`${path} 有循环引用`);
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach((one, index) => plain(one, `${path}[${index}]`, seen));
      return;
    }
    for (const [key, one] of Object.entries(value)) plain(one, `${path}.${key}`, seen);
  }
}
function marketKeysOf(manifest) {
  return manifest.markets.map((decl) => marketKey(decl.family, decl.contract));
}
function expectedKeyOf(decl) {
  const contract = decl.contract;
  if (decl.family === "perp") {
    if (contract === void 0) throw new Error("perp 缺 contract");
    return `${contract.margin}-${contract.settle.trim().toLowerCase()}`;
  }
  if (decl.family === "future" || decl.family === "option") {
    if (contract === void 0 || contract.expiry === void 0) throw new Error(`${decl.family} 缺 contract.expiry`);
    const day = new Date(contract.expiry).toISOString().slice(0, 10).replaceAll("-", "");
    if (decl.family === "future") return `future-${contract.margin}-${contract.settle.trim().toLowerCase()}-${day}`;
    if (contract.strike === void 0 || contract.right === void 0) throw new Error("option 缺 strike/right");
    return `option-${contract.margin}-${contract.settle.trim().toLowerCase()}-${day}-${contract.strike}-${contract.right === "call" ? "C" : "P"}`;
  }
  return decl.family;
}
var MARKET_FACETS = ["catalog", "history", "snapshot", "stream", "lake", "execution"];
function describeVenue(manifest, options = {}) {
  const existing = options.existing ?? [];
  const checks = [];
  checks.push({
    name: "注册期校验（V1–V7）",
    run() {
      validateManifest(manifest, existing);
    }
  });
  checks.push({
    name: "markets 合法（详情源允许为空）、marketKey 可重现且不重复",
    run() {
      if (manifest.markets.length === 0 && manifest.facets.detail === void 0) {
        fail(manifest, "markets 为空时必须提供 detail 切面");
      }
      const keys = marketKeysOf(manifest);
      const unique = new Set(keys);
      if (unique.size !== keys.length) fail(manifest, `marketKey 重复：${keys.join(" / ")}`);
      const expected = manifest.markets.map(expectedKeyOf);
      if (JSON.stringify(keys) !== JSON.stringify(expected)) {
        fail(manifest, `marketKey 与文档语法不一致：${keys.join(",")} vs ${expected.join(",")}`);
      }
    }
  });
  checks.push({
    name: "每个市场的 display 是双语且非空",
    run() {
      for (const decl of manifest.markets) {
        requireText(manifest, "markets[].display.zh", decl.display.zh);
        requireText(manifest, "markets[].display.en", decl.display.en);
      }
    }
  });
  checks.push({
    name: "每个切面的 caps.markets 都属于声明市场",
    run() {
      const keys = new Set(marketKeysOf(manifest));
      for (const facet of MARKET_FACETS) {
        const caps = manifest.facets[facet]?.caps;
        for (const market of caps?.markets ?? []) {
          if (!keys.has(market)) fail(manifest, `${facet}.caps.markets 含未声明市场 '${market}'`);
        }
      }
    }
  });
  checks.push({
    name: "history 周期能翻成 Vela、pageSize 为正",
    run() {
      const history = manifest.facets.history;
      if (history === void 0) return;
      if (history.caps.timeframes.length === 0) fail(manifest, "history.caps.timeframes 不能为空");
      for (const timeframe of history.caps.timeframes) {
        if (velaTimeframe(timeframe) === void 0) fail(manifest, `history 周期 '${String(timeframe)}' 没有 Vela 写法`);
      }
      if (!Number.isInteger(history.caps.pageSize) || history.caps.pageSize <= 0) {
        fail(manifest, "history.caps.pageSize 必须是正整数");
      }
    }
  });
  checks.push({
    name: "stream 每个 channel × market 的 connKey 非空，且声明 unwatch",
    run() {
      const stream = manifest.facets.stream;
      if (stream === void 0) return;
      if (typeof stream.caps.unwatch !== "boolean") fail(manifest, "stream.caps.unwatch 必须是布尔值");
      const covered = new Set(stream.caps.markets ?? marketKeysOf(manifest));
      for (const channel of stream.caps.channels) {
        for (const decl of manifest.markets.filter((one) => covered.has(marketKey(one.family, one.contract)))) {
          const where = `channel='${channel}', market='${marketKey(decl.family, decl.contract)}'`;
          let key;
          try {
            key = stream.caps.connKey({
              key: "probe",
              series: {
                venue: manifest.id,
                family: decl.family,
                ...decl.contract === void 0 ? {} : { contract: decl.contract },
                symbol: "PROBE",
                timeframe: "1m"
              },
              channel
            });
          } catch (error) {
            fail(manifest, `stream.caps.connKey(${where}) 抛错：${error instanceof Error ? error.message : String(error)}`);
          }
          requireText(manifest, `stream.caps.connKey(${where})`, key);
        }
      }
    }
  });
  checks.push({
    name: "detail 的 sections 与实现一一对应",
    run() {
      const detail = manifest.facets.detail;
      if (detail === void 0) return;
      if (detail.caps.sections.length === 0) fail(manifest, "detail.caps.sections 不能为空");
      for (const section of detail.caps.sections) {
        if (!DETAIL_SECTIONS.includes(section)) {
          fail(manifest, `detail.caps.sections 含未知 section '${String(section)}'`);
        }
      }
      for (const section of DETAIL_SECTIONS) {
        const advertised = detail.caps.sections.includes(section);
        const implemented = typeof detail[section] === "function";
        if (advertised !== implemented) {
          fail(manifest, `detail '${section}' 声明=${String(advertised)} 实现=${String(implemented)}`);
        }
      }
    }
  });
  checks.push({
    name: "lake 的市场在 history 里可读，或显式 backfillOnly",
    run() {
      const lake = manifest.facets.lake;
      if (lake === void 0) return;
      if (lake.caps.backfillOnly === true) return;
      const history = manifest.facets.history;
      const readable = new Set(history === void 0 ? [] : history.caps.markets ?? marketKeysOf(manifest));
      const exempt = new Set(lake.caps.backfillOnlyMarkets ?? []);
      for (const market of lake.caps.markets) {
        if (exempt.has(market)) continue;
        if (!readable.has(market)) fail(manifest, `lake 市场 '${market}' 没有 history，也没声明 backfillOnly`);
      }
    }
  });
  checks.push({
    name: "execution caps 非空，且执行器都有 adapter 声明",
    run() {
      const execution = manifest.facets.execution;
      if (execution === void 0) return;
      if (execution.caps.modes.length === 0) fail(manifest, "execution.caps.modes 不能为空");
      if (execution.caps.markets.length === 0) fail(manifest, "execution.caps.markets 不能为空");
      if (execution.caps.methods.length === 0) fail(manifest, "execution.caps.methods 不能为空");
      if (!Array.isArray(execution.credential)) fail(manifest, "execution.credential 必须是数组");
      const adapter = execution.adapter;
      const paperOnly = execution.caps.modes.length > 0 && execution.caps.modes.every((mode) => mode === "paper") && execution.caps.markets.length > 0 && execution.caps.markets.every((market) => (execution.modesFor?.(market) ?? execution.caps.modes).every((mode) => mode === "paper"));
      if (adapter === void 0 && !paperOnly) fail(manifest, "execution 缺少 adapter（执行器必须带凭据/探针面）");
      if (adapter === void 0) return;
      if (!Array.isArray(adapter.executorIds)) fail(manifest, "adapter.executorIds 必须是数组");
      const suffix = execution.caps.markets[0];
      const projected = execution.perMarket === true ? execution.caps.markets.flatMap((market) => (execution.modesFor?.(market) ?? execution.caps.modes).map((mode) => execution.executorId?.(mode, market) ?? `${mode}:${manifest.id}:${market}`)) : (execution.modesFor?.(suffix) ?? execution.caps.modes).map((mode) => execution.executorId?.(mode, suffix) ?? `${mode}:${manifest.id}:${suffix}`);
      for (const id of projected) {
        if (!adapter.executorIds.includes(id)) fail(manifest, `executor '${id}' 没有被 adapter 声明`);
      }
    }
  });
  checks.push({
    name: "图标经过 sanitize 后不含可执行内容",
    run() {
      const icon = sanitizePluginIcon(manifest.icon);
      if (icon === void 0) return;
      const text = JSON.stringify(icon);
      if (/<script|javascript:|on\w+\s*=/i.test(text)) fail(manifest, "sanitize 后图标仍含可执行内容");
    }
  });
  checks.push({
    name: "caps 是可 JSON 序列化的纯数据（stream.connKey 除外）",
    run() {
      for (const facet of MARKET_FACETS) {
        const caps = manifest.facets[facet]?.caps;
        if (caps === void 0) continue;
        const copy = facet === "stream" ? Object.fromEntries(Object.entries(caps).filter(([key]) => key !== "connKey")) : caps;
        plain(copy, `${facet}.caps`, /* @__PURE__ */ new Set());
        const round = JSON.parse(JSON.stringify(copy));
        if (JSON.stringify(round) !== JSON.stringify(copy)) fail(manifest, `${facet}.caps JSON 往返不一致`);
      }
    }
  });
  checks.push({
    name: "display/description 是双语且非空",
    run() {
      for (const [where, value] of [["display", manifest.display], ["description", manifest.description]]) {
        if (value === void 0) continue;
        requireText(manifest, `${where}.zh`, value.zh);
        requireText(manifest, `${where}.en`, value.en);
      }
    }
  });
  return checks;
}
function assertVenue(manifest, options = {}) {
  const failures = [];
  for (const check of describeVenue(manifest, options)) {
    try {
      check.run();
    } catch (error) {
      if (error instanceof InvestError) failures.push(`${check.name} [${error.code}] ${error.message}`);
      else failures.push(`${check.name} ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`venue ${manifest.id} 一致性检查失败:
- ${failures.join("\n- ")}`);
  }
}
export {
  assertVenue,
  describeVenue
};
//# sourceMappingURL=testing.js.map
