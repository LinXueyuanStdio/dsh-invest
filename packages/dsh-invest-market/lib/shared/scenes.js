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
export {
  MARKET_SCENES,
  MARKET_SCENE_VERSION,
  SCENE_A_SHARE_INDICES,
  SCENE_BREADTH,
  SCENE_CRYPTO_TOP,
  validateBreadth,
  validateIndexQuotes,
  validateTopCoins
};
