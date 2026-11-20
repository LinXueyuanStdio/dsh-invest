// src/shared/invest/identity.ts
var VENUE_ID = /^[a-z][a-z0-9_.-]{0,31}$/;
var CONTRACT_FAMILIES = /* @__PURE__ */ new Set(["perp", "future", "option"]);
var MARKET_FAMILIES = [
  "spot",
  "margin",
  "perp",
  "future",
  "option",
  "stock",
  "etf",
  "fund",
  "fx",
  "prediction"
];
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
function parseInstrument(text) {
  const value = text.trim();
  const colon = value.indexOf(":");
  if (colon <= 0 || colon === value.length - 1) return void 0;
  const symbol = value.slice(colon + 1).trim();
  if (symbol === "") return void 0;
  try {
    return { venue: venueId(value.slice(0, colon).trim().toLowerCase()), symbol };
  } catch {
    return void 0;
  }
}
function marketOfKey(key) {
  const value = key.trim();
  if (value === "") return void 0;
  if (NON_CONTRACT_FAMILIES.has(value)) return { family: value };
  const parts = value.split("-");
  if (parts.length === 2) {
    const margin = marginOf(parts[0]);
    const settle = parts[1];
    if (margin === void 0 || settle === void 0 || settle === "") return void 0;
    return { family: "perp", contract: { margin, settle: settle.toUpperCase() } };
  }
  if (parts.length === 4 && parts[0] === "future") {
    const margin = marginOf(parts[1]);
    const settle = parts[2];
    const expiry = expiryOf(parts[3]);
    if (margin === void 0 || settle === void 0 || settle === "" || expiry === void 0) return void 0;
    return { family: "future", contract: { margin, settle: settle.toUpperCase(), expiry } };
  }
  if (parts.length === 6 && parts[0] === "option") {
    const margin = marginOf(parts[1]);
    const settle = parts[2];
    const expiry = expiryOf(parts[3]);
    const strikeText = parts[4];
    const strike = strikeText === void 0 || !/^[1-9]\d*$/.test(strikeText) ? Number.NaN : Number(strikeText);
    const right = parts[5] === "C" ? "call" : parts[5] === "P" ? "put" : void 0;
    if (margin === void 0 || settle === void 0 || settle === "" || expiry === void 0 || !Number.isFinite(strike) || strike <= 0 || right === void 0) {
      return void 0;
    }
    return { family: "option", contract: { margin, settle: settle.toUpperCase(), expiry, strike, right } };
  }
  return void 0;
}
var NON_CONTRACT_FAMILIES = /* @__PURE__ */ new Set([
  "spot",
  "margin",
  "stock",
  "etf",
  "fund",
  "fx",
  "prediction"
]);
function marginOf(value) {
  return value === "linear" || value === "inverse" ? value : void 0;
}
function expiryOf(day) {
  if (day === void 0 || !/^\d{8}$/.test(day)) return void 0;
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(4, 6)) - 1;
  const date = Number(day.slice(6, 8));
  const at = Date.UTC(year, month, date);
  if (!Number.isFinite(at)) return void 0;
  const back = new Date(at);
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month || back.getUTCDate() !== date) {
    return void 0;
  }
  return at;
}
export {
  MARKET_FAMILIES,
  marketKey,
  marketOfKey,
  parseInstrument,
  venueId
};
//# sourceMappingURL=identity.js.map
