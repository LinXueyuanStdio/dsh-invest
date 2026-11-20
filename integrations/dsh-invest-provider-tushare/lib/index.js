// src/shared/dataset.ts
var DAILY_BASIC_DATASET = "tushare:daily-basic";
var FINANCIALS_DATASET = "tushare:financials";
var FINA_INDICATOR_DATASET = "tushare:fina-indicator";
var MONEYFLOW_DATASET = "tushare:moneyflow";
var TOP_LIST_DATASET = "tushare:top-list";
var HOLDER_NUMBER_DATASET = "tushare:holder-number";
var DIVIDEND_DATASET = "tushare:dividend";
var FINANCIAL_STATEMENTS = ["income", "balancesheet", "cashflow"];
var STATEMENT_API = Object.freeze({
  income: "income",
  balancesheet: "balancesheet",
  cashflow: "cashflow"
});

// src/shared/descriptor.ts
var PLUGIN_NAME = "dsh-invest-provider-tushare";
var LOG_PREFIX = "[dsh-invest-provider-tushare]";
var SOURCE_LABEL = { zh: "TuShare", en: "TuShare" };
var SOURCE_LINKS = [
  { rel: "docs", url: "https://tushare.pro/document/2", label: { zh: "TuShare 数据接口文档", en: "TuShare API reference" } },
  { rel: "api-key", url: "https://tushare.pro/user/token", label: { zh: "TuShare Token", en: "TuShare token" } }
];
var API_ORIGIN = "https://api.tushare.pro";
var TOKEN_REF = "TUSHARE_TOKEN";
var MARKET_KEY = "stock";
var EXCHANGE_VENUES = Object.freeze([
  {
    venue: "tushare.sh.stock",
    exchange: "SH",
    upstream: "SSE",
    marketDisplay: { zh: "沪市 A 股", en: "Shanghai A-shares" },
    display: { zh: "TuShare·沪市股票", en: "TuShare · Shanghai stocks" },
    description: { zh: "沪市 A 股的目录与日/周/月 K 线（前复权/后复权）", en: "Shanghai A-share catalog and daily/weekly/monthly K-lines (forward/backward adjusted)" },
    order: 41,
    defaultTicker: "tushare.sh.stock:600519"
  },
  {
    venue: "tushare.sz.stock",
    exchange: "SZ",
    upstream: "SZSE",
    marketDisplay: { zh: "深市 A 股", en: "Shenzhen A-shares" },
    display: { zh: "TuShare·深市股票", en: "TuShare · Shenzhen stocks" },
    description: { zh: "深市 A 股的目录与日/周/月 K 线（前复权/后复权）", en: "Shenzhen A-share catalog and daily/weekly/monthly K-lines (forward/backward adjusted)" },
    order: 42,
    defaultTicker: "tushare.sz.stock:000001"
  },
  {
    venue: "tushare.bj.stock",
    exchange: "BJ",
    upstream: "BSE",
    marketDisplay: { zh: "北交所 A 股", en: "Beijing A-shares" },
    display: { zh: "TuShare·北交所", en: "TuShare · Beijing" },
    description: { zh: "北交所股票的目录与日/周/月 K 线（前复权/后复权）", en: "Beijing Stock Exchange catalog and daily/weekly/monthly K-lines (forward/backward adjusted)" },
    order: 43,
    defaultTicker: "tushare.bj.stock:920982"
  }
]);
var HISTORY_TIMEFRAMES = ["1d", "1w", "1M"];
var HISTORY_API = Object.freeze({
  "1d": "daily",
  "1w": "weekly",
  "1M": "monthly"
});
var PAGE_SIZE = 4500;
var DEFAULT_LIMIT = 300;
var HISTORY_ADJUST = ["qfq", "hfq"];
var A_SHARE_HOLIDAYS = [
  // 2024
  "2024-01-01",
  "2024-02-09",
  "2024-02-12",
  "2024-02-13",
  "2024-02-14",
  "2024-02-15",
  "2024-02-16",
  "2024-04-04",
  "2024-04-05",
  "2024-05-01",
  "2024-05-02",
  "2024-05-03",
  "2024-06-10",
  "2024-09-16",
  "2024-09-17",
  "2024-10-01",
  "2024-10-02",
  "2024-10-03",
  "2024-10-04",
  "2024-10-07",
  // 2025
  "2025-01-01",
  "2025-01-28",
  "2025-01-29",
  "2025-01-30",
  "2025-01-31",
  "2025-02-03",
  "2025-02-04",
  "2025-04-04",
  "2025-05-01",
  "2025-05-02",
  "2025-05-05",
  "2025-06-02",
  "2025-10-01",
  "2025-10-02",
  "2025-10-03",
  "2025-10-06",
  "2025-10-07",
  "2025-10-08",
  // 2026
  "2026-01-01",
  "2026-01-02",
  "2026-02-16",
  "2026-02-17",
  "2026-02-18",
  "2026-02-19",
  "2026-02-20",
  "2026-02-23",
  "2026-04-06",
  "2026-05-01",
  "2026-05-04",
  "2026-05-05",
  "2026-06-19",
  "2026-09-25",
  "2026-10-01",
  "2026-10-02",
  "2026-10-05",
  "2026-10-06",
  "2026-10-07"
];
var POINTS_NOTE = {
  stockBasic: 2e3,
  daily: 120,
  adjusted: 2e3,
  weekly: 2e3,
  monthly: 2e3,
  fundamentals: 2e3
};

// src/host/auth.ts
function textOf(value) {
  if (typeof value !== "string") return void 0;
  const text = value.trim();
  return text === "" ? void 0 : text;
}
function valueOf(resolved) {
  if (typeof resolved === "string") return textOf(resolved);
  if (typeof resolved === "object" && resolved !== null) {
    return textOf(resolved.value);
  }
  return void 0;
}
async function resolveToken(options = {}) {
  const environment = options.environment ?? (() => process.env);
  const host = options.credentials?.();
  if (host !== void 0) {
    try {
      const resolved = valueOf(await host.resolve(TOKEN_REF));
      if (resolved !== void 0) return resolved;
    } catch {
    }
  }
  return textOf(environment()[TOKEN_REF]);
}
async function resolveTokenForQuery(credentials, options = {}) {
  if (credentials !== void 0) {
    const direct = textOf(credentials[TOKEN_REF]) ?? textOf(credentials["token"]);
    if (direct !== void 0) return direct;
  }
  return resolveToken(options);
}

// src/host/errors.ts
var TushareError = class extends Error {
  /** 核心据此决定路由状态码与重试语义。 */
  code;
  /**
   * @param code - 封闭集合里的一档。
   * @param message - 给人看的一句话（不含秘密；标的与下游状态码可以有）。
   */
  constructor(code, message) {
    super(message);
    this.name = "TushareError";
    this.code = code;
  }
};
function classifyTushareError(error) {
  if (!(error instanceof TushareError)) return void 0;
  if (error.code === "bad-args") return "not-covered";
  return error.code;
}
var RATE_LIMIT_HINTS = ["每分钟", "频率", "频繁", "次数", "稍后", "太累"];
var PERMISSION_HINTS = ["权限", "积分", "token", "Token", "TOKEN", "没有访问"];
function errorOfApiCode(code, message, what) {
  const text = message.trim() === "" ? `code ${String(code)}` : message.trim();
  if (RATE_LIMIT_HINTS.some((hint) => text.includes(hint))) {
    return new TushareError("rate-limited", `TuShare ${what} 触发限流：${text}`);
  }
  if (code === 2002 || PERMISSION_HINTS.some((hint) => text.includes(hint))) {
    const tail = text.endsWith("。") ? "" : "。";
    return new TushareError(
      "upstream-error",
      `TuShare ${what} 权限不足：${text}${tail}该接口需要对应的积分权限（日线 120 积分起；目录/复权/周月线/基本面 2000 积分起），见 TuShare 权限中心。`
    );
  }
  return new TushareError("upstream-error", `TuShare ${what} 返回 code ${String(code)}：${text}`);
}
function errorOfStatus(status, what) {
  if (status === 429) return new TushareError("rate-limited", `TuShare ${what} 触发限流（HTTP 429），稍后重试`);
  return new TushareError("upstream-error", `TuShare ${what} 返回 HTTP ${String(status)}`);
}
function missingTokenError() {
  return new TushareError(
    "upstream-error",
    "TuShare Token 未配置：在「投资设置 → 数据源 → TuShare」里填写，或写进 .env（TUSHARE_TOKEN=…），或导出同名环境变量。"
  );
}

// src/host/parse.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function textOf2(value) {
  if (typeof value !== "string") return void 0;
  const text = value.trim();
  return text === "" ? void 0 : text;
}
function numberOf(value, where) {
  const parsed = value === null || value === void 0 ? Number.NaN : typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(parsed)) {
    throw new TushareError("upstream-error", `TuShare 的 ${where} 不是有限数：${JSON.stringify(value)}`);
  }
  return parsed;
}
function optionalNumberOf(value, where) {
  if (value === null || value === void 0) return void 0;
  if (typeof value === "string" && value.trim() === "") return void 0;
  return numberOf(value, where);
}
function tableOf(data, what) {
  if (data === null || data === void 0) return { fields: [], rows: [] };
  if (!isRecord(data)) {
    throw new TushareError("upstream-error", `TuShare ${what} 的 data 不是对象`);
  }
  const rawFields = data["fields"];
  const rawItems = data["items"];
  if (!Array.isArray(rawFields) || !Array.isArray(rawItems)) {
    throw new TushareError("upstream-error", `TuShare ${what} 的 data 缺少 fields/items`);
  }
  const fields = rawFields.map((field) => {
    const name2 = textOf2(field);
    if (name2 === void 0) {
      throw new TushareError("upstream-error", `TuShare ${what} 的字段名里出现了非字符串`);
    }
    return name2;
  });
  const rows = [];
  for (const [index, rawRow] of rawItems.entries()) {
    if (!Array.isArray(rawRow)) {
      throw new TushareError("upstream-error", `TuShare ${what} 第 ${String(index + 1)} 行不是数组`);
    }
    if (rawRow.length !== fields.length) {
      throw new TushareError(
        "upstream-error",
        `TuShare ${what} 第 ${String(index + 1)} 行有 ${String(rawRow.length)} 列，与列名（${String(fields.length)}）不一致`
      );
    }
    const row = {};
    for (const [column, field] of fields.entries()) row[field] = rawRow[column];
    rows.push(row);
  }
  return { fields, rows };
}

// src/host/http.ts
function createTushareClient(options) {
  const origin = options.origin ?? API_ORIGIN;
  let tail = Promise.resolve();
  const once = async (port, call) => {
    const token = call.token ?? await options.token?.();
    if (token === void 0) throw missingTokenError();
    const body = JSON.stringify({
      api_name: call.api,
      token,
      params: call.params ?? {},
      ...call.fields === void 0 ? {} : { fields: call.fields.join(",") }
    });
    let response;
    try {
      response = await port.fetchJson(origin, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body
      });
    } catch (error) {
      throw new TushareError(
        "upstream-error",
        `TuShare ${call.api} 请求失败：${error instanceof Error ? error.message : String(error)}`
      );
    }
    if (response.status !== 200) throw errorOfStatus(response.status, call.api);
    if (!isRecord(response.body)) {
      throw new TushareError("upstream-error", `TuShare ${call.api} 的响应不是 JSON 对象`);
    }
    const envelope = response.body;
    const code = typeof envelope.code === "number" ? envelope.code : Number(envelope.code);
    if (!Number.isFinite(code)) {
      throw new TushareError("upstream-error", `TuShare ${call.api} 的响应缺少 code`);
    }
    if (code !== 0) {
      throw errorOfApiCode(code, textOf2(envelope.msg) ?? "", call.api);
    }
    return tableOf(envelope.data, call.api);
  };
  return {
    call(port, call) {
      const task = tail.then(() => once(port, call));
      tail = task.catch(() => void 0);
      return task;
    }
  };
}

// src/host/symbol.ts
var BARE = /^\d{6}$/;
var SUFFIXED = /^(\d{6})[.．]?(SH|SZ|BJ)$/i;
var PREFIXED = /^(SH|SZ|BJ)(\d{6})$/i;
function exchangeOfCode(code) {
  if (code.startsWith("92")) return "BJ";
  const first = code.slice(0, 1);
  if (first === "6") return "SH";
  if (first === "0" || first === "3") return "SZ";
  if (first === "4" || first === "8") return "BJ";
  if (first === "9") return "SH";
  return void 0;
}
function parseTushareTicker(raw) {
  const value = raw.trim();
  const suffixed = SUFFIXED.exec(value);
  if (suffixed !== null) {
    const code = suffixed[1] ?? "";
    const exchange = suffixed[2]?.toUpperCase();
    return exchangeOfCode(code) === exchange ? { code, exchange } : void 0;
  }
  const prefixed = PREFIXED.exec(value);
  if (prefixed !== null) {
    const exchange = prefixed[1]?.toUpperCase();
    const code = prefixed[2] ?? "";
    return exchangeOfCode(code) === exchange ? { code, exchange } : void 0;
  }
  if (BARE.test(value)) {
    const exchange = exchangeOfCode(value);
    return exchange === void 0 ? void 0 : { code: value, exchange };
  }
  return void 0;
}
function tsCodeOf(code, exchange) {
  return `${code}.${exchange}`;
}
function acceptsOnExchange(exchange, symbol) {
  return parseTushareTicker(symbol)?.exchange === exchange;
}
var EXCHANGE_LABEL = Object.freeze({
  SH: "沪",
  SZ: "深",
  BJ: "京"
});
function symbolRowOf(row, exchange) {
  const symbol = typeof row["symbol"] === "string" ? row["symbol"].trim() : "";
  const tsCode = typeof row["ts_code"] === "string" ? row["ts_code"].trim() : "";
  const parsed = BARE.test(symbol) ? parseTushareTicker(symbol) : parseTushareTicker(tsCode);
  if (parsed === void 0 || parsed.exchange !== exchange) return void 0;
  const name2 = typeof row["name"] === "string" ? row["name"].trim() : "";
  if (name2 === "") return void 0;
  const market = typeof row["market"] === "string" ? row["market"].trim() : "";
  const description = market === "" ? `${name2} · ${EXCHANGE_LABEL[parsed.exchange]}` : `${name2} · ${market}`;
  return {
    ticker: parsed.code,
    description,
    type: "stock",
    // A 股最小价格变动是 0.01 元（科创板/创业板也一样）；影响价格轴的小数位。
    mintick: 0.01
  };
}

// src/host/datasets.ts
var DEFAULT_LIMIT2 = 200;
var MAX_LIMIT = 5e3;
function dayParam(params, key) {
  const raw = params[key];
  if (raw === void 0 || raw === null) return void 0;
  if (typeof raw !== "string") throw new TushareError("bad-args", `${key} 必须是日期字符串`);
  const text = raw.trim();
  if (text === "") return void 0;
  const compact = text.replace(/-/g, "");
  if (!/^\d{8}$/.test(compact)) throw new TushareError("bad-args", `${key} 必须是 YYYYMMDD 或 YYYY-MM-DD`);
  return compact;
}
function tickerParamValue(params) {
  return params["ticker"] ?? params["tsCode"] ?? params["ts_code"];
}
function exchangeParam(params) {
  const raw = params["exchange"] ?? params["market"];
  if (raw === void 0 || raw === null) return void 0;
  if (typeof raw !== "string") throw new TushareError("bad-args", "exchange 必须是字符串");
  const text = raw.trim().toUpperCase();
  if (text === "") return void 0;
  const alias = {
    SH: "SH",
    SSE: "SH",
    SZ: "SZ",
    SZSE: "SZ",
    BJ: "BJ",
    BSE: "BJ"
  };
  const exchange = alias[text];
  if (exchange === void 0) {
    throw new TushareError("bad-args", `exchange 只能是 sh / sz / bj；收到 ${JSON.stringify(raw)}`);
  }
  return exchange;
}
function tickerParam(params) {
  const raw = tickerParamValue(params);
  if (raw === void 0 || raw === null) return void 0;
  if (typeof raw !== "string") throw new TushareError("bad-args", "ticker 必须是字符串");
  const text = raw.trim();
  if (text === "") return void 0;
  const explicit = exchangeParam(params);
  const parsed = parseTushareTicker(text);
  if (parsed === void 0) {
    throw new TushareError(
      "bad-args",
      `ticker 必须是 6 位 A 股代码（例如 600519），也认 600519.SH / sh600519；收到 ${JSON.stringify(raw)}`
    );
  }
  if (explicit !== void 0 && explicit !== parsed.exchange) {
    throw new TushareError(
      "bad-args",
      `ticker ${parsed.code} 的号段属于 ${parsed.exchange}，与 exchange=${explicit} 冲突`
    );
  }
  const exchange = explicit ?? parsed.exchange;
  return { ticker: parsed.code, tsCode: tsCodeOf(parsed.code, exchange) };
}
function requireTicker(params) {
  const value = tickerParam(params);
  if (value === void 0) throw new TushareError("bad-args", "需要 ticker（例如 600519）");
  return value;
}
function limitParam(params) {
  const raw = params["limit"];
  if (raw === void 0 || raw === null) return DEFAULT_LIMIT2;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > MAX_LIMIT) {
    throw new TushareError("bad-args", `limit 必须是 1–${String(MAX_LIMIT)} 的整数`);
  }
  return raw;
}
function enumParam(params, key, allowed, fallback) {
  const raw = params[key];
  if (raw === void 0 || raw === null) return fallback;
  if (typeof raw !== "string") throw new TushareError("bad-args", `${key} 必须是字符串`);
  const text = raw.trim();
  if (!allowed.includes(text)) {
    throw new TushareError("bad-args", `${key} 只能是 ${allowed.join(" / ")}`);
  }
  return text;
}
var DATE_PARAMS = {
  startDate: { type: "string", description: "起始日期 YYYY-MM-DD（缺省由上游决定）" },
  endDate: { type: "string", description: "结束日期 YYYY-MM-DD" },
  limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: `行数，缺省 ${DEFAULT_LIMIT2}` }
};
var SPECS = [
  {
    id: DAILY_BASIC_DATASET,
    api: "daily_basic",
    title: { zh: "每日指标（估值）", en: "Daily valuation" },
    description: {
      zh: "PE/PB/PS/股息率、换手率、量比、总市值/流通市值与股本。给 ticker 看单只的时间序列，给 tradeDate 看某天全市场",
      en: "PE/PB/PS/dividend yield, turnover, volume ratio, market cap and share counts. Pass ticker for one symbol over time or tradeDate for the whole market on one day"
    },
    params: {
      ticker: { type: "string", description: "6 位 A 股代码，例如 600519（也认 600519.SH）" },
      exchange: { type: "string", enum: ["sh", "sz", "bj"], description: "交易所；裸码时会自动按号段推断" },
      tradeDate: { type: "string", description: "交易日 YYYY-MM-DD（与 ticker 二选一）" },
      ...DATE_PARAMS
    },
    build(params) {
      const ticker = tickerParam(params);
      const tradeDate = dayParam(params, "tradeDate");
      const startDate = dayParam(params, "startDate");
      const endDate = dayParam(params, "endDate");
      if (ticker === void 0 && tradeDate === void 0) {
        throw new TushareError("bad-args", "daily-basic 需要 ticker 或 tradeDate 之一（否则是一次全市场全历史的请求）");
      }
      return {
        ...ticker === void 0 ? {} : { ticker: ticker.ticker },
        limit: limitParam(params),
        params: {
          ...ticker === void 0 ? {} : { ts_code: ticker.tsCode },
          ...tradeDate === void 0 ? {} : { trade_date: tradeDate },
          ...startDate === void 0 ? {} : { start_date: startDate },
          ...endDate === void 0 ? {} : { end_date: endDate }
        }
      };
    }
  },
  {
    id: FINANCIALS_DATASET,
    api: "income",
    title: { zh: "财务三表", en: "Financial statements" },
    description: {
      zh: "利润表 / 资产负债表 / 现金流量表（金额单位：元）。按 statement 选表，按 ticker 取该股的报表期",
      en: "Income statement / balance sheet / cash flow (amounts in CNY). Pick the statement and the symbol"
    },
    params: {
      ticker: { type: "string", description: "6 位 A 股代码，例如 600519（也认 600519.SH）" },
      exchange: { type: "string", enum: ["sh", "sz", "bj"], description: "交易所；裸码时会自动按号段推断" },
      statement: { type: "string", enum: [...FINANCIAL_STATEMENTS], description: "income / balancesheet / cashflow，缺省 income" },
      period: { type: "string", description: "财报期 YYYYMMDD（如 20251231），可选" },
      ...DATE_PARAMS
    },
    build(params) {
      const ticker = requireTicker(params);
      const statement = enumParam(params, "statement", FINANCIAL_STATEMENTS, "income");
      const period = dayParam(params, "period");
      const startDate = dayParam(params, "startDate");
      const endDate = dayParam(params, "endDate");
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...period === void 0 ? {} : { period },
          ...startDate === void 0 ? {} : { start_date: startDate },
          ...endDate === void 0 ? {} : { end_date: endDate }
        }
      };
    },
    apiOf(params) {
      const statement = enumParam(params, "statement", FINANCIAL_STATEMENTS, "income");
      return STATEMENT_API[statement];
    }
  },
  {
    id: FINA_INDICATOR_DATASET,
    api: "fina_indicator",
    title: { zh: "财务指标", en: "Financial indicators" },
    description: {
      zh: "ROE/ROA、毛利率/净利率、周转率、同比增速、每股指标等（百分比字段是百分数，例如 12.3 表示 12.3%）",
      en: "ROE/ROA, margins, turnover, YoY growth and per-share items (percent fields are percentages, e.g. 12.3 means 12.3%)"
    },
    params: {
      ticker: { type: "string", description: "6 位 A 股代码，例如 600519（也认 600519.SH）" },
      exchange: { type: "string", enum: ["sh", "sz", "bj"], description: "交易所；裸码时会自动按号段推断" },
      period: { type: "string", description: "财报期 YYYYMMDD，可选" },
      ...DATE_PARAMS
    },
    build(params) {
      const ticker = requireTicker(params);
      const period = dayParam(params, "period");
      const startDate = dayParam(params, "startDate");
      const endDate = dayParam(params, "endDate");
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...period === void 0 ? {} : { period },
          ...startDate === void 0 ? {} : { start_date: startDate },
          ...endDate === void 0 ? {} : { end_date: endDate }
        }
      };
    }
  },
  {
    id: MONEYFLOW_DATASET,
    api: "moneyflow",
    title: { zh: "个股资金流", en: "Individual money flow" },
    description: {
      zh: "按单笔金额分四档（小/中/大/特大）的买卖量与额（金额单位：万元），以及净流入",
      en: "Buy/sell volume and amount by order size (small/medium/large/extra-large), amounts in CNY 10k, plus net inflow"
    },
    params: {
      ticker: { type: "string", description: "6 位 A 股代码，例如 600519（也认 600519.SH）" },
      exchange: { type: "string", enum: ["sh", "sz", "bj"], description: "交易所；裸码时会自动按号段推断" },
      ...DATE_PARAMS
    },
    build(params) {
      const ticker = requireTicker(params);
      const startDate = dayParam(params, "startDate");
      const endDate = dayParam(params, "endDate");
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...startDate === void 0 ? {} : { start_date: startDate },
          ...endDate === void 0 ? {} : { end_date: endDate }
        }
      };
    }
  },
  {
    id: TOP_LIST_DATASET,
    api: "top_list",
    title: { zh: "龙虎榜", en: "Dragon-tiger list" },
    description: {
      zh: "每日龙虎榜统计单：上榜原因、买卖前五席位合计、净买入、换手与流通市值（金额单位：元）。上游按交易日给全市场，也可只筛一只",
      en: "Daily exchange disclosure list: reason, top-5 buy/sell totals, net buy, turnover and float market cap (amounts in CNY). Upstream serves it per trading day, optionally filtered by symbol"
    },
    params: {
      tradeDate: { type: "string", description: "交易日 YYYY-MM-DD（必填）" },
      ticker: { type: "string", description: "只看这只标的（可选，6 位代码）" },
      limit: DATE_PARAMS.limit
    },
    build(params) {
      const tradeDate = dayParam(params, "tradeDate");
      if (tradeDate === void 0) {
        throw new TushareError("bad-args", "top-list 必须给 tradeDate（龙虎榜是按交易日发布的）");
      }
      const ticker = tickerParam(params);
      return {
        ...ticker === void 0 ? {} : { ticker: ticker.ticker },
        limit: limitParam(params),
        params: {
          trade_date: tradeDate,
          ...ticker === void 0 ? {} : { ts_code: ticker.tsCode }
        }
      };
    }
  },
  {
    id: HOLDER_NUMBER_DATASET,
    api: "stk_holdernumber",
    title: { zh: "股东户数", en: "Holder count" },
    description: {
      zh: "股东户数随公告日的序列（户数下降通常意味着筹码集中）。不是财报字段，公告日可能不对称",
      en: "Shareholder count over disclosure dates (a falling count often means concentration). Disclosure dates are irregular"
    },
    params: {
      ticker: { type: "string", description: "6 位 A 股代码，例如 600519（也认 600519.SH）" },
      exchange: { type: "string", enum: ["sh", "sz", "bj"], description: "交易所；裸码时会自动按号段推断" },
      ...DATE_PARAMS
    },
    build(params) {
      const ticker = requireTicker(params);
      const startDate = dayParam(params, "startDate");
      const endDate = dayParam(params, "endDate");
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...startDate === void 0 ? {} : { start_date: startDate },
          ...endDate === void 0 ? {} : { end_date: endDate }
        }
      };
    }
  },
  {
    id: DIVIDEND_DATASET,
    api: "dividend",
    title: { zh: "分红送股", en: "Dividends & splits" },
    description: {
      zh: "每股送转/派息（税前税后）、除权除息日、股权登记日与实施进度。`div_proc` 为「实施」的行才是真正落地的方案",
      en: "Per-share dividend/split, ex-date, record date and progress. Rows whose div_proc is 实施 are the ones actually carried out"
    },
    params: {
      ticker: { type: "string", description: "6 位 A 股代码，例如 600519（也认 600519.SH）" },
      exchange: { type: "string", enum: ["sh", "sz", "bj"], description: "交易所；裸码时会自动按号段推断" },
      ...DATE_PARAMS
    },
    build(params) {
      const ticker = requireTicker(params);
      const startDate = dayParam(params, "startDate");
      const endDate = dayParam(params, "endDate");
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...startDate === void 0 ? {} : { start_date: startDate },
          ...endDate === void 0 ? {} : { end_date: endDate }
        }
      };
    }
  }
];
function tushareDatasets(options = {}) {
  const client = options.client ?? createTushareClient(
    options.origin === void 0 ? {} : { origin: options.origin }
  );
  return SPECS.map((spec) => ({
    id: spec.id,
    title: spec.title,
    description: spec.description,
    params: spec.params,
    async read(ctx) {
      const token = await resolveToken(options);
      if (token === void 0) throw missingTokenError();
      const built = spec.build(ctx.params);
      const api = spec.apiOf === void 0 ? spec.api : spec.apiOf(ctx.params);
      const table = await client.call(ctx.port, { api, params: built.params, token });
      return {
        api,
        ...built.ticker === void 0 ? {} : { ticker: built.ticker },
        fields: table.fields,
        rows: table.rows.slice(0, built.limit)
      };
    },
    classifyError(error) {
      return error instanceof TushareError && error.code === "rate-limited" ? "rate-limited" : void 0;
    }
  }));
}

// src/host/provider-config.ts
function createProviderConfig(credentials, environment = () => process.env) {
  const fields = [
    {
      key: "token",
      label: { zh: "TuShare Token", en: "TuShare token" },
      kind: "secret",
      required: true,
      env: TOKEN_REF,
      description: {
        zh: `存在 TuShare 用户中心 → 接口 TOKEN。留空保存表示不改；写进 .env 的 ${TOKEN_REF} 也算已配置。目录/周月线/复权/基本面接口需要 ${String(POINTS_NOTE.stockBasic)} 积分（日线 ${String(POINTS_NOTE.daily)} 积分可试用）。`,
        en: `From the TuShare account page (interface TOKEN). Saving an empty value changes nothing; ${TOKEN_REF} in .env counts as configured too. Catalog/weekly/monthly/adjusted/fundamental endpoints need ${String(POINTS_NOTE.stockBasic)} points (daily works from ${String(POINTS_NOTE.daily)}).`
      }
    }
  ];
  const backend = {
    id: "tushare",
    label: { ...SOURCE_LABEL },
    description: {
      zh: "TuShare Pro 的接口 Token。",
      en: "The TuShare Pro API token."
    },
    plugin: PLUGIN_NAME,
    fields,
    async read() {
      return { token: await resolveToken({ credentials, environment }) ?? "" };
    },
    async write(values) {
      const value = typeof values["token"] === "string" ? values["token"].trim() : "";
      if (value !== "") {
        const host = credentials();
        if (host === void 0 || typeof host.set !== "function") {
          throw new Error("当前部署没有可写的凭据域，无法保存 Token（可以改用 .env 的 TUSHARE_TOKEN）。");
        }
        await host.set(TOKEN_REF, value);
      }
      return await backend.read();
    }
  };
  return backend;
}
function registerProviderConfig(ctx, warn) {
  if (typeof ctx.invest.provideProviderConfig !== "function") {
    warn("宿主没有 provider 配置面：TuShare Token 只能从凭据域或 .env 读。");
    return () => {
    };
  }
  const backend = createProviderConfig(() => ctx.invest.credentials, () => process.env);
  try {
    let dispose;
    ctx.effect(() => {
      dispose = ctx.invest.provideProviderConfig(backend);
      return dispose;
    }, "dsh-invest-provider-tushare:provider-config");
    return () => {
      dispose?.();
    };
  } catch (error) {
    warn(`TuShare 配置卡片未注册：${error instanceof Error ? error.message : String(error)}`);
    return () => {
    };
  }
}

// src/host/catalog.ts
var CATALOG_FIELDS = [
  "ts_code",
  "symbol",
  "name",
  "area",
  "industry",
  "market",
  "exchange",
  "list_date"
];
function createTushareCatalog(options) {
  const client = options.client ?? createTushareClient(
    options.origin === void 0 ? {} : { origin: options.origin }
  );
  const { venue } = options;
  return {
    // `names: true`：目录行带中文名。宿主的规则是「有湖的源先读湖，湖里只有代码时
    // 再回头问目录」；本包没有湖，这个声明只影响投影里的能力位。
    caps: { markets: [MARKET_KEY], names: true },
    async list(market, port) {
      if (market !== MARKET_KEY) {
        throw new TushareError("not-covered", `${venue.venue} 只有一个市场（${MARKET_KEY}），没有 ${String(market)}`);
      }
      const token = await resolveToken(options);
      if (token === void 0) throw missingTokenError();
      const table = await client.call(port, {
        api: "stock_basic",
        params: { exchange: venue.upstream, list_status: "L" },
        fields: CATALOG_FIELDS,
        token
      });
      const rows = /* @__PURE__ */ new Map();
      for (const row of table.rows) {
        const symbol = symbolRowOf(row, venue.exchange);
        if (symbol !== void 0 && !rows.has(symbol.ticker)) rows.set(symbol.ticker, symbol);
      }
      return [...rows.values()];
    }
  };
}

// src/host/time.ts
var DAY_MS = 864e5;
function dayOfYmd(ymd) {
  const text = ymd.trim();
  if (!/^\d{8}$/.test(text)) return void 0;
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(4, 6));
  const day = Number(text.slice(6, 8));
  return dayOf(year, month, day);
}
function dayOf(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return void 0;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return void 0;
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return void 0;
  }
  return ms;
}
function ymdOf(ms) {
  const date = new Date(ms);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}
function startOfUtcDay(ms) {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}
function startOfUtcWeek(ms) {
  const day = startOfUtcDay(ms);
  const weekday = new Date(day).getUTCDay();
  const back = weekday === 0 ? 6 : weekday - 1;
  return day - back * DAY_MS;
}
function startOfUtcMonth(ms) {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}
function eventTimeOf(tradeDate, timeframe) {
  const day = dayOfYmd(tradeDate);
  if (day === void 0) return void 0;
  if (timeframe === "1d") return day;
  if (timeframe === "1w") return startOfUtcWeek(day);
  if (timeframe === "1M") return startOfUtcMonth(day);
  return void 0;
}
var ONE_DAY_MS = DAY_MS;

// src/host/history.ts
var ANCHOR_TTL_MS = 6 * 36e5;
var ANCHOR_LOOKBACK_MS = 400 * ONE_DAY_MS;
var FACTOR_SLACK_MS = ANCHOR_LOOKBACK_MS;
var HISTORY_FIELDS = ["ts_code", "trade_date", "open", "high", "low", "close", "vol", "amount"];
var FACTOR_FIELDS = ["ts_code", "trade_date", "adj_factor"];
function spanOf(timeframe) {
  if (timeframe === "1w") return 7 * ONE_DAY_MS;
  if (timeframe === "1M") return 31 * ONE_DAY_MS;
  return ONE_DAY_MS;
}
function rawBarOf(row, timeframe, where) {
  const tradeDate = typeof row["trade_date"] === "string" ? row["trade_date"].trim() : "";
  const eventTime = eventTimeOf(tradeDate, timeframe);
  if (eventTime === void 0) {
    throw new TushareError("upstream-error", `${where} 的 trade_date 不认识：${JSON.stringify(row["trade_date"])}`);
  }
  const tradeDay = dayOfYmd(tradeDate);
  if (tradeDay === void 0) {
    throw new TushareError("upstream-error", `${where} 的 trade_date 不认识：${JSON.stringify(row["trade_date"])}`);
  }
  const volume = optionalNumberOf(row["vol"], `${where} 的 vol`);
  const amountK = optionalNumberOf(row["amount"], `${where} 的 amount`);
  return {
    tradeDate,
    tradeDay,
    eventTime,
    open: numberOf(row["open"], `${where} 的 open`),
    high: numberOf(row["high"], `${where} 的 high`),
    low: numberOf(row["low"], `${where} 的 low`),
    close: numberOf(row["close"], `${where} 的 close`),
    ...volume === void 0 ? {} : { volume },
    ...amountK === void 0 ? {} : { amount: amountK * 1e3 }
  };
}
function factorSeriesOf(rows) {
  const pairs = [];
  for (const row of rows) {
    const day = dayOfYmd(typeof row["trade_date"] === "string" ? row["trade_date"] : "");
    if (day === void 0) continue;
    const factor = optionalNumberOf(row["adj_factor"], "adj_factor");
    if (factor === void 0 || factor <= 0) continue;
    pairs.push({ day, factor });
  }
  pairs.sort((left, right) => left.day - right.day);
  return { days: pairs.map((pair) => pair.day), factors: pairs.map((pair) => pair.factor) };
}
function factorAt(series, day) {
  if (series.days.length === 0) return void 0;
  let low = 0;
  let high = series.days.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = low + high >> 1;
    const middleDay = series.days[middle];
    if (middleDay === void 0) break;
    if (middleDay <= day) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  const index = found === -1 ? 0 : found;
  return series.factors[index];
}
function scaleOf(factor, anchor) {
  return anchor === void 0 ? factor : factor / anchor;
}
function scaledBar(bar, scale) {
  return {
    // 核心没有导出 `epochMs()`，所以这里本地转一次（先例：tencent 的 lake-types）。
    eventTime: Math.floor(bar.eventTime),
    open: bar.open * scale,
    high: bar.high * scale,
    low: bar.low * scale,
    close: bar.close * scale,
    ...bar.volume === void 0 ? {} : { volume: bar.volume },
    ...bar.amount === void 0 ? {} : { amount: bar.amount }
  };
}
function createTushareHistory(options) {
  const client = options.client ?? createTushareClient(
    options.origin === void 0 ? {} : { origin: options.origin }
  );
  const now = options.now ?? (() => Date.now());
  const anchorTtl = options.anchorTtlMs ?? ANCHOR_TTL_MS;
  const warn = options.warn;
  const anchors = /* @__PURE__ */ new Map();
  const anchorOf = async (port, tsCode, token) => {
    const at = now();
    const cached = anchors.get(tsCode);
    if (cached !== void 0 && at - cached.at < anchorTtl) return cached.factor;
    const table = await client.call(port, {
      api: "adj_factor",
      params: {
        ts_code: tsCode,
        start_date: ymdOf(at - ANCHOR_LOOKBACK_MS),
        end_date: ymdOf(at)
      },
      fields: FACTOR_FIELDS,
      token
    });
    let newestDay = -1;
    let newest;
    for (const row of table.rows) {
      const day = dayOfYmd(typeof row["trade_date"] === "string" ? row["trade_date"] : "");
      const factor = optionalNumberOf(row["adj_factor"], "adj_factor");
      if (day === void 0 || factor === void 0 || factor <= 0) continue;
      if (day > newestDay) {
        newestDay = day;
        newest = factor;
      }
    }
    if (newest !== void 0) anchors.set(tsCode, { factor: newest, at });
    return newest;
  };
  return {
    caps: {
      timeframes: [...HISTORY_TIMEFRAMES],
      pageSize: PAGE_SIZE,
      // 不声明 `none`：核心的旧投影按「有 none 就先取 none」挑默认值，声明了它
      // 图表默认就会画未复权价 —— A 股跨除权会有假缺口。第一档就是默认档。
      adjust: [...HISTORY_ADJUST]
    },
    async fetch(q, port) {
      const { venue } = options;
      const parsed = parseTushareTicker(q.series.symbol);
      if (parsed === void 0) {
        throw new TushareError(
          "not-covered",
          `${q.series.symbol} 不是 A 股代码（应形如 600519；也认 600519.SH / sh600519）`
        );
      }
      if (parsed.exchange !== venue.exchange) {
        throw new TushareError(
          "not-covered",
          `${parsed.code} 属于 ${parsed.exchange}，不在 ${venue.venue}；换一个交易所的 TuShare venue 再试`
        );
      }
      const tsCode = tsCodeOf(parsed.code, venue.exchange);
      const timeframe = q.series.timeframe;
      const api = HISTORY_API[timeframe];
      if (api === void 0) {
        throw new TushareError("not-covered", `tushare 不提供周期 ${String(timeframe)}`);
      }
      const asked = q.series.adjust ?? "qfq";
      if (asked !== "qfq" && asked !== "hfq") {
        throw new TushareError(
          "not-covered",
          `tushare 只提供 前复权(qfq) 与 后复权(hfq)；${String(asked)} 不在其中`
        );
      }
      const token = await resolveTokenForQuery(q.credentials, options);
      if (token === void 0) throw missingTokenError();
      const limit = Math.max(1, Math.min(Math.floor(q.limit ?? DEFAULT_LIMIT), PAGE_SIZE));
      const to = Number.isFinite(q.to) ? q.to : now();
      const span = spanOf(timeframe);
      const from = Number.isFinite(q.from) ? q.from : to - limit * span;
      if (to < from) throw new TushareError("bad-args", `窗口起点晚于终点：${String(from)} > ${String(to)}`);
      const startDate = ymdOf(from - (timeframe === "1d" ? 0 : span));
      const endDate = ymdOf(to);
      const table = await client.call(port, {
        api,
        params: { ts_code: tsCode, start_date: startDate, end_date: endDate },
        fields: HISTORY_FIELDS,
        token
      });
      const where = `${tsCode} 的 ${api}`;
      const raws = [];
      for (const row of table.rows) raws.push(rawBarOf(row, timeframe, where));
      if (raws.length === 0) return { bars: [] };
      const factorTable = await client.call(port, {
        api: "adj_factor",
        params: {
          ts_code: tsCode,
          start_date: ymdOf(from - FACTOR_SLACK_MS),
          end_date: endDate
        },
        fields: FACTOR_FIELDS,
        token
      });
      const series = factorSeriesOf(factorTable.rows);
      if (series.days.length === 0) {
        throw new TushareError("upstream-error", `TuShare ${where} 的复权因子为空，无法计算 ${asked}`);
      }
      let anchor;
      if (asked === "qfq") {
        const latest = await anchorOf(port, tsCode, token);
        if (latest === void 0) {
          warn?.(`tushare ${tsCode} 取不到最新复权因子，前复权按本页末根归一（跨页可能不连续）`);
          const newest = raws[raws.length - 1];
          anchor = newest === void 0 ? void 0 : factorAt(series, newest.tradeDay);
        } else {
          anchor = latest;
        }
      }
      const byTime = /* @__PURE__ */ new Map();
      for (const bar of raws) byTime.set(bar.eventTime, bar);
      const ordered = [...byTime.values()].sort((left, right) => left.eventTime - right.eventTime);
      const inside = ordered.filter((bar) => bar.eventTime >= from && bar.eventTime <= to);
      const page = inside.length > limit ? inside.slice(inside.length - limit) : inside;
      return {
        bars: page.map((bar) => {
          const factor = factorAt(series, bar.tradeDay);
          if (factor === void 0) {
            throw new TushareError("upstream-error", `TuShare ${where} 在 ${bar.tradeDate} 没有复权因子`);
          }
          return scaledBar(bar, scaleOf(factor, anchor));
        })
      };
    },
    classifyError: classifyTushareError
  };
}

// src/shared/manifest.ts
function stockMarket(venue) {
  return {
    family: "stock",
    display: venue.marketDisplay,
    symbols: { matches: (symbol) => acceptsOnExchange(venue.exchange, symbol) },
    clock: {
      timezone: "Asia/Shanghai",
      sessions: [
        { open: "09:30", close: "11:30" },
        { open: "13:00", close: "15:00" }
      ],
      holidays: [...A_SHARE_HOLIDAYS]
    }
  };
}
function tushareManifests(options = {}) {
  const client = options.client ?? createTushareClient(
    options.origin === void 0 ? {} : { origin: options.origin }
  );
  return EXCHANGE_VENUES.map((venue) => {
    const common = {
      client,
      venue,
      ...options.credentials === void 0 ? {} : { credentials: options.credentials },
      ...options.environment === void 0 ? {} : { environment: options.environment },
      ...options.warn === void 0 ? {} : { warn: options.warn }
    };
    return {
      id: venue.venue,
      display: venue.display,
      description: venue.description,
      links: [...SOURCE_LINKS],
      // 宿主按工作区解析交易所连接凭据（`HistoryQuery.credentials`）；读不到时
      // 解析器自己退到凭据域 / `.env` / 启动环境。
      requiresApiKey: true,
      assetClass: "equity",
      marketType: "stock",
      order: venue.order,
      defaultMarket: MARKET_KEY,
      defaultInstrument: venue.defaultTicker,
      markets: [stockMarket(venue)],
      facets: {
        catalog: createTushareCatalog(common),
        history: createTushareHistory({
          ...common,
          ...options.now === void 0 ? {} : { now: options.now }
        })
      }
    };
  });
}

// src/index.ts
function logOf(ctx, name2) {
  const source = ctx?.logger;
  let named;
  if (typeof source === "function") {
    try {
      named = source(name2);
    } catch {
      named = void 0;
    }
  }
  return {
    warn: (message) => {
      if (named?.warn) named.warn(message);
      else console.warn(`${LOG_PREFIX} ${message}`);
    },
    info: (message) => {
      if (named?.info) named.info(message);
      else console.info(`${LOG_PREFIX} ${message}`);
    }
  };
}
var name = PLUGIN_NAME;
var inject = ["invest"];
function registerEffect(ctx, label, register) {
  let dispose;
  try {
    ctx.effect(() => {
      dispose = register();
      return dispose;
    }, label);
  } catch (error) {
    if (typeof dispose === "function") dispose();
    throw error;
  }
}
function apply(ctx) {
  const log = logOf(ctx, PLUGIN_NAME);
  const options = () => ({
    credentials: () => ctx.invest.credentials,
    environment: () => process.env,
    warn: (message) => log.warn(message)
  });
  registerEffect(ctx, "tushare:venues", () => ctx.invest.provideVenues(
    tushareManifests(options()).map((manifest) => ({ ...manifest, plugin: PLUGIN_NAME }))
  ));
  ctx.effect(() => {
    if (typeof ctx.invest.provideDatasets !== "function") {
      log.warn("invest 没有 provideDatasets，TuShare 的估值/财务/资金面 dataset 未注册（行情不受影响）。");
      return void 0;
    }
    try {
      return ctx.invest.provideDatasets(
        tushareDatasets(options()).map((provider) => ({ ...provider, plugin: PLUGIN_NAME }))
      );
    } catch (error) {
      log.warn(`TuShare dataset 注册失败：${error instanceof Error ? error.message : String(error)}`);
      return void 0;
    }
  }, "tushare:datasets");
  registerProviderConfig(ctx, (message) => log.warn(message));
  log.info("数据源 tushare 已注册（沪/深/北三份 venue：目录 + 日/周/月 K 线，前复权/后复权；七个基本面 dataset）");
}
export {
  apply,
  inject,
  name,
  tushareDatasets,
  tushareManifests
};
//# sourceMappingURL=index.js.map
