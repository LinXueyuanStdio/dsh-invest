/**
 * 七个只读 dataset：估值、财务三表、财务指标、个股资金流、龙虎榜、股东户数、分红。
 *
 * ## 为什么全是「字段名 + 行」的透传
 *
 * 上游每张表 15–167 列，加列是常态。把利润表写成 94 列的 TS 接口，等于把「上游加一列」
 * 变成「我们发一个版」；而这些数据的用途是**给 agent / CLI 读原始数字**，不是给某张
 * 卡片画固定列。所以统一载荷是 `{ api, ticker?, fields, rows }`：`fields` 保留上游这一版
 * 的列序，`rows` 是对象数组（键 = 字段名）。位置数组在漏列时会把营收读成成本 —— 而且
 * 没有任何编译期能拦住。
 *
 * ## 交易所从哪来
 *
 * dataset 只注册一次（不像 venue 那样按交易所各一份），所以交易所三级来源：
 * ticker 后缀 → `exchange` 参数 → 号段推断。这一点与行情面不同：行情面的交易所
 * 来自 venue（`tushare.sh.stock`），从不猜。
 *
 * ## 参数为什么都要显式给标的或日期
 *
 * 不给 `ts_code` 也不给 `trade_date` 的请求，在 TuShare 上是「某一天全市场」或
 * 「某只股票全历史」，动辄几万行 —— 会撞承载上限（512 KB）而整份失败。所以每个
 * dataset 都要求至少一个收窄条件，并在缺的时候给一条能照做的报错。
 *
 * ## `limit` 只在本地切，不发给上游
 *
 * TuShare 的输入参数表里没有 `limit`（每张表只列 `ts_code` / 日期 / `period` 这类业务参数），
 * 而「单次最多 N 行」是服务端的固定上限。所以本包**不发明参数**：请求按业务条件收窄，
 * 拿到之后在本地切到 `limit` 行 —— 这样即使某张表真支持 `limit` 也不影响正确性，
 * 而一个没被文档保证的参数不会让整份读取失败。
 *
 * ## 单位跟着上游
 *
 * 不在这里换算：`income`/`balancesheet`/`cashflow` 的金额是**元**，
 * `moneyflow` 的 `*_amount` 是**万元**，`top_list` 的 `amount` 是**元**，
 * `daily_basic` 的 `total_mv`/`circ_mv` 是**万元**。字段名不能表达单位，README 里逐个写清。
 *
 * @module dsh-invest-provider-tushare/host/datasets
 */

import type { DatasetProvider, DatasetReadContext, LocalizedText } from 'dsh-invest';
import type { TushareExchange } from '../shared/descriptor.ts';
import {
  DAILY_BASIC_DATASET,
  DIVIDEND_DATASET,
  FINANCIALS_DATASET,
  FINA_INDICATOR_DATASET,
  HOLDER_NUMBER_DATASET,
  INDEX_VALUATION_DATASET,
  MONEYFLOW_DATASET,
  STATEMENT_API,
  TOP_LIST_DATASET,
  type FinancialStatement,
  type IndexValuationPayload,
  type TushareTablePayload,
} from '../shared/dataset.ts';
import { FINANCIAL_STATEMENTS } from '../shared/dataset.ts';
import { resolveToken, type TokenSourceOptions } from './auth.ts';
import { missingTokenError, TushareError } from './errors.ts';
import { latestTradingRows } from './latest.ts';
import { createTushareClient, type TushareClient } from './http.ts';
import { optionalNumberOf } from './parse.ts';
import { parseTushareTicker, tsCodeOf } from './symbol.ts';

/** 一份 dataset 的缺省行数：够看近期，又不至于撞载荷上限。 */
const DEFAULT_LIMIT = 200;

/** 行数上限（上游对这几张表的单次上限一般是 5000 上下）。 */
const MAX_LIMIT = 5000;

/** 数据集的可注入面。 */
export interface DatasetOptions extends TokenSourceOptions {
  /** 源站；测试/镜像可换。 */
  readonly origin?: string;
  /** 时钟；测试注入固定值（「最近一个交易日」的回退按它算）。 */
  readonly now?: () => number;
  /** 上游客户端；测试注入一个带假端口的实例。 */
  readonly client?: TushareClient;
}

/** 参数里的日期：接受 `YYYYMMDD` 与 `YYYY-MM-DD`，统一成上游要的 `YYYYMMDD`。 */
function dayParam(params: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const raw = params[key];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') throw new TushareError('bad-args', `${key} 必须是日期字符串`);
  const text = raw.trim();
  if (text === '') return undefined;
  const compact = text.replace(/-/g, '');
  if (!/^\d{8}$/.test(compact)) throw new TushareError('bad-args', `${key} 必须是 YYYYMMDD 或 YYYY-MM-DD`);
  return compact;
}

/**
 * 参数里的标的：主名是 `ticker`（与 lixinger / fmp / eastmoney 的 dataset 同名），
 * 也认上游写法 `tsCode` / `ts_code`（agent 常常直接抄上游文档）。
 *
 * 值可以是裸码 `600519`，也可以带交易所（`600519.SH` / `sh600519`）。
 */
function tickerParamValue(params: Readonly<Record<string, unknown>>): unknown {
  return params['ticker'] ?? params['tsCode'] ?? params['ts_code'];
}

/** 参数里的交易所：`sh` / `sz` / `bj`（大小写不敏感），也认 `SSE` / `SZSE` / `BSE`。 */
function exchangeParam(params: Readonly<Record<string, unknown>>): TushareExchange | undefined {
  const raw = params['exchange'] ?? params['market'];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') throw new TushareError('bad-args', 'exchange 必须是字符串');
  const text = raw.trim().toUpperCase();
  if (text === '') return undefined;
  const alias: Readonly<Record<string, TushareExchange>> = {
    SH: 'SH', SSE: 'SH', SZ: 'SZ', SZSE: 'SZ', BJ: 'BJ', BSE: 'BJ',
  };
  const exchange = alias[text];
  if (exchange === undefined) {
    throw new TushareError('bad-args', `exchange 只能是 sh / sz / bj；收到 ${JSON.stringify(raw)}`);
  }
  return exchange;
}

/**
 * 解析可选标的。
 *
 * dataset 没有 venue 上下文（一份 dataset 只注册一次），所以交易所的来源是三级：
 * ticker 自带的后缀 → `exchange` 参数 → **号段推断**。号段推断只用于这里与
 * `accepts`；行情请求的交易所来自 venue 本身，从不猜。
 *
 * @param params - dataset 参数。
 * @returns 裸码与上游 `ts_code`；没给时 undefined。
 */
function tickerParam(
  params: Readonly<Record<string, unknown>>,
): { readonly ticker: string; readonly tsCode: string } | undefined {
  const raw = tickerParamValue(params);
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') throw new TushareError('bad-args', 'ticker 必须是字符串');
  const text = raw.trim();
  if (text === '') return undefined;
  const explicit = exchangeParam(params);
  const parsed = parseTushareTicker(text);
  if (parsed === undefined) {
    throw new TushareError(
      'bad-args',
      `ticker 必须是 6 位 A 股代码（例如 600519），也认 600519.SH / sh600519；收到 ${JSON.stringify(raw)}`,
    );
  }
  if (explicit !== undefined && explicit !== parsed.exchange) {
    throw new TushareError(
      'bad-args',
      `ticker ${parsed.code} 的号段属于 ${parsed.exchange}，与 exchange=${explicit} 冲突`,
    );
  }
  const exchange = explicit ?? parsed.exchange;
  return { ticker: parsed.code, tsCode: tsCodeOf(parsed.code, exchange) };
}

/** 必填标的。 */
function requireTicker(
  params: Readonly<Record<string, unknown>>,
): { readonly ticker: string; readonly tsCode: string } {
  const value = tickerParam(params);
  if (value === undefined) throw new TushareError('bad-args', '需要 ticker（例如 600519）');
  return value;
}

/** 参数里的行数。 */
function limitParam(params: Readonly<Record<string, unknown>>): number {
  const raw = params['limit'];
  if (raw === undefined || raw === null) return DEFAULT_LIMIT;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > MAX_LIMIT) {
    throw new TushareError('bad-args', `limit 必须是 1–${String(MAX_LIMIT)} 的整数`);
  }
  return raw;
}

/** 参数里的枚举。 */
function enumParam<T extends string>(
  params: Readonly<Record<string, unknown>>,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = params[key];
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string') throw new TushareError('bad-args', `${key} 必须是字符串`);
  const text = raw.trim() as T;
  if (!allowed.includes(text)) {
    throw new TushareError('bad-args', `${key} 只能是 ${allowed.join(' / ')}`);
  }
  return text;
}

/** 一个 dataset 的静态描述 + 参数映射。 */
interface TableSpec {
  readonly id: string;
  /** 缺省接口名；一张 dataset 对应多个接口时用 `apiOf` 覆盖。 */
  readonly api: string;
  /** 从参数决定接口名（财务三表用）。 */
  readonly apiOf?: (params: Readonly<Record<string, unknown>>) => string;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly params: Readonly<Record<string, unknown>>;
  /**
   * 把 dataset 参数翻成上游参数。
   * @param params - 已规范化的 dataset 参数。
   * @returns 上游参数与回显用的标的。
   */
  build(params: Readonly<Record<string, unknown>>): {
    readonly params?: Readonly<Record<string, string | number>>;
    readonly ticker?: string;
    /** 本地要切到多少行（上游不认这个参数）。 */
    readonly limit: number;
    /** 日期由「最近一个交易日」决定（上游按交易日发布，当天可能是空的）。 */
    readonly latest?: true;
  };
}

/** 通用日期/行数参数说明（七份 dataset 共用同一套写法，避免各写一份措辞）。 */
const DATE_PARAMS = {
  startDate: { type: 'string', description: '起始日期 YYYY-MM-DD（缺省由上游决定）' },
  endDate: { type: 'string', description: '结束日期 YYYY-MM-DD' },
  limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `行数，缺省 ${DEFAULT_LIMIT}` },
} as const;

/** 七张表的规格。 */
const SPECS: readonly TableSpec[] = [
  {
    id: DAILY_BASIC_DATASET,
    api: 'daily_basic',
    title: { zh: '每日指标（估值）', en: 'Daily valuation' },
    description: {
      zh: 'PE/PB/PS/股息率、换手率、量比、总市值/流通市值与股本。给 ticker 看单只的时间序列，给 tradeDate 看某天全市场',
      en: 'PE/PB/PS/dividend yield, turnover, volume ratio, market cap and share counts. Pass ticker for one symbol over time or tradeDate for the whole market on one day',
    },
    params: {
      ticker: { type: 'string', description: '6 位 A 股代码，例如 600519（也认 600519.SH）' },
      exchange: { type: 'string', enum: ['sh', 'sz', 'bj'], description: '交易所；裸码时会自动按号段推断' },
      tradeDate: { type: 'string', description: '交易日 YYYY-MM-DD（与 ticker 二选一）' },
      ...DATE_PARAMS,
    },
    build(params) {
      const ticker = tickerParam(params);
      const tradeDate = dayParam(params, 'tradeDate');
      const startDate = dayParam(params, 'startDate');
      const endDate = dayParam(params, 'endDate');
      if (ticker === undefined && tradeDate === undefined) {
        throw new TushareError('bad-args', 'daily-basic 需要 ticker 或 tradeDate 之一（否则是一次全市场全历史的请求）');
      }
      return {
        ...(ticker === undefined ? {} : { ticker: ticker.ticker }),
        limit: limitParam(params),
        params: {
          ...(ticker === undefined ? {} : { ts_code: ticker.tsCode }),
          ...(tradeDate === undefined ? {} : { trade_date: tradeDate }),
          ...(startDate === undefined ? {} : { start_date: startDate }),
          ...(endDate === undefined ? {} : { end_date: endDate }),
        },
      };
    },
  },
  {
    id: FINANCIALS_DATASET,
    api: 'income',
    title: { zh: '财务三表', en: 'Financial statements' },
    description: {
      zh: '利润表 / 资产负债表 / 现金流量表（金额单位：元）。按 statement 选表，按 ticker 取该股的报表期',
      en: 'Income statement / balance sheet / cash flow (amounts in CNY). Pick the statement and the symbol',
    },
    params: {
      ticker: { type: 'string', description: '6 位 A 股代码，例如 600519（也认 600519.SH）' },
      exchange: { type: 'string', enum: ['sh', 'sz', 'bj'], description: '交易所；裸码时会自动按号段推断' },
      statement: { type: 'string', enum: [...FINANCIAL_STATEMENTS], description: 'income / balancesheet / cashflow，缺省 income' },
      period: { type: 'string', description: '财报期 YYYYMMDD（如 20251231），可选' },
      ...DATE_PARAMS,
    },
    build(params) {
      const ticker = requireTicker(params);
      const statement = enumParam<FinancialStatement>(params, 'statement', FINANCIAL_STATEMENTS, 'income');
      const period = dayParam(params, 'period');
      const startDate = dayParam(params, 'startDate');
      const endDate = dayParam(params, 'endDate');
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...(period === undefined ? {} : { period }),
          ...(startDate === undefined ? {} : { start_date: startDate }),
          ...(endDate === undefined ? {} : { end_date: endDate }),
        },
      };
    },
    apiOf(params) {
      const statement = enumParam<FinancialStatement>(params, 'statement', FINANCIAL_STATEMENTS, 'income');
      return STATEMENT_API[statement];
    },
  },
  {
    id: FINA_INDICATOR_DATASET,
    api: 'fina_indicator',
    title: { zh: '财务指标', en: 'Financial indicators' },
    description: {
      zh: 'ROE/ROA、毛利率/净利率、周转率、同比增速、每股指标等（百分比字段是百分数，例如 12.3 表示 12.3%）',
      en: 'ROE/ROA, margins, turnover, YoY growth and per-share items (percent fields are percentages, e.g. 12.3 means 12.3%)',
    },
    params: {
      ticker: { type: 'string', description: '6 位 A 股代码，例如 600519（也认 600519.SH）' },
      exchange: { type: 'string', enum: ['sh', 'sz', 'bj'], description: '交易所；裸码时会自动按号段推断' },
      period: { type: 'string', description: '财报期 YYYYMMDD，可选' },
      ...DATE_PARAMS,
    },
    build(params) {
      const ticker = requireTicker(params);
      const period = dayParam(params, 'period');
      const startDate = dayParam(params, 'startDate');
      const endDate = dayParam(params, 'endDate');
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...(period === undefined ? {} : { period }),
          ...(startDate === undefined ? {} : { start_date: startDate }),
          ...(endDate === undefined ? {} : { end_date: endDate }),
        },
      };
    },
  },
  {
    id: MONEYFLOW_DATASET,
    api: 'moneyflow',
    title: { zh: '个股资金流', en: 'Individual money flow' },
    description: {
      zh: '按单笔金额分四档（小/中/大/特大）的买卖量与额（金额单位：万元），以及净流入',
      en: 'Buy/sell volume and amount by order size (small/medium/large/extra-large), amounts in CNY 10k, plus net inflow',
    },
    params: {
      ticker: { type: 'string', description: '6 位 A 股代码，例如 600519（也认 600519.SH）' },
      exchange: { type: 'string', enum: ['sh', 'sz', 'bj'], description: '交易所；裸码时会自动按号段推断' },
      ...DATE_PARAMS,
    },
    build(params) {
      const ticker = requireTicker(params);
      const startDate = dayParam(params, 'startDate');
      const endDate = dayParam(params, 'endDate');
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...(startDate === undefined ? {} : { start_date: startDate }),
          ...(endDate === undefined ? {} : { end_date: endDate }),
        },
      };
    },
  },
  {
    id: TOP_LIST_DATASET,
    api: 'top_list',
    title: { zh: '龙虎榜', en: 'Dragon-tiger list' },
    description: {
      zh: '每日龙虎榜统计单：上榜原因、买卖前五席位合计、净买入、换手与流通市值（金额单位：元）。上游按交易日给全市场，也可只筛一只',
      en: 'Daily exchange disclosure list: reason, top-5 buy/sell totals, net buy, turnover and float market cap (amounts in CNY). Upstream serves it per trading day, optionally filtered by symbol',
    },
    params: {
      tradeDate: { type: 'string', description: '交易日 YYYY-MM-DD（缺省取最近一个交易日）' },
      ticker: { type: 'string', description: '只看这只标的（可选，6 位代码）' },
      limit: DATE_PARAMS.limit,
    },
    build(params) {
      const tradeDate = dayParam(params, 'tradeDate');
      const ticker = tickerParam(params);
      if (tradeDate === undefined && ticker === undefined) {
        // 龙虎榜按交易日发布：不指定就落到最近一个交易日，而不是今天。
        return { latest: true, limit: limitParam(params) };
      }
      return {
        ...(ticker === undefined ? {} : { ticker: ticker.ticker }),
        limit: limitParam(params),
        params: {
          ...(tradeDate === undefined ? {} : { trade_date: tradeDate }),
          ...(ticker === undefined ? {} : { ts_code: ticker.tsCode }),
        },
      };
    },
  },
  {
    id: HOLDER_NUMBER_DATASET,
    api: 'stk_holdernumber',
    title: { zh: '股东户数', en: 'Holder count' },
    description: {
      zh: '股东户数随公告日的序列（户数下降通常意味着筹码集中）。不是财报字段，公告日可能不对称',
      en: 'Shareholder count over disclosure dates (a falling count often means concentration). Disclosure dates are irregular',
    },
    params: {
      ticker: { type: 'string', description: '6 位 A 股代码，例如 600519（也认 600519.SH）' },
      exchange: { type: 'string', enum: ['sh', 'sz', 'bj'], description: '交易所；裸码时会自动按号段推断' },
      ...DATE_PARAMS,
    },
    build(params) {
      const ticker = requireTicker(params);
      const startDate = dayParam(params, 'startDate');
      const endDate = dayParam(params, 'endDate');
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...(startDate === undefined ? {} : { start_date: startDate }),
          ...(endDate === undefined ? {} : { end_date: endDate }),
        },
      };
    },
  },
  {
    id: DIVIDEND_DATASET,
    api: 'dividend',
    title: { zh: '分红送股', en: 'Dividends & splits' },
    description: {
      zh: '每股送转/派息（税前税后）、除权除息日、股权登记日与实施进度。`div_proc` 为「实施」的行才是真正落地的方案',
      en: 'Per-share dividend/split, ex-date, record date and progress. Rows whose div_proc is 实施 are the ones actually carried out',
    },
    params: {
      ticker: { type: 'string', description: '6 位 A 股代码，例如 600519（也认 600519.SH）' },
      exchange: { type: 'string', enum: ['sh', 'sz', 'bj'], description: '交易所；裸码时会自动按号段推断' },
      ...DATE_PARAMS,
    },
    build(params) {
      const ticker = requireTicker(params);
      const startDate = dayParam(params, 'startDate');
      const endDate = dayParam(params, 'endDate');
      return {
        ticker: ticker.ticker,
        limit: limitParam(params),
        params: {
          ts_code: ticker.tsCode,
          ...(startDate === undefined ? {} : { start_date: startDate }),
          ...(endDate === undefined ? {} : { end_date: endDate }),
        },
      };
    },
  },
];

/**
 * 造七份只读 dataset。
 * @param options - 凭据、源站与客户端。
 * @returns dataset 列表（顺序即 SPECS 的顺序）。
 */
export function tushareDatasets(options: DatasetOptions = {}): readonly DatasetProvider[] {
  const client = options.client ?? createTushareClient(
    options.origin === undefined ? {} : { origin: options.origin },
  );

  const indexValuation: DatasetProvider = {
    id: INDEX_VALUATION_DATASET,
    title: { zh: '指数估值（TuShare）', en: 'Index valuation (TuShare)' },
    description: {
      zh: '中证/上证/深证指数的 PE-TTM/PB/PS-TTM/股息率/总市值（index_dailybasic；需 Token）',
      en: 'PE-TTM/PB/PS-TTM/dividend yield/market cap for CSI/SSE/SZSE indices (index_dailybasic; token required)',
    },
    params: {
      index: { type: 'string', description: '6 位指数代码，例如 000300' },
    },
    async read(ctx: DatasetReadContext): Promise<IndexValuationPayload> {
      const token = await resolveToken(options);
      if (token === undefined) throw missingTokenError();
      const raw = ctx.params['index'];
      const index = typeof raw === 'string' ? raw.trim() : '';
      if (!/^\d{6}$/u.test(index)) throw new TushareError('bad-args', 'index 必须是 6 位指数代码');
      const tsCode = `${index}.${index.startsWith('399') ? 'SZ' : 'SH'}`;
      // 只取最近 90 天：指数日频表不带日期条件会回整段历史，容易撞载荷上限。
      const end = new Date();
      const start = new Date(end.getTime() - 90 * 24 * 60 * 60 * 1_000);
      const ymd = (date: Date): string =>
        `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
      const table = await client.call(ctx.port, {
        api: 'index_dailybasic',
        params: { ts_code: tsCode, start_date: ymd(start), end_date: ymd(end) },
        token,
      });
      const latest = [...table.rows].sort((left, right) =>
        String(right['trade_date'] ?? '').localeCompare(String(left['trade_date'] ?? '')))[0];
      if (latest === undefined) return { market: 'cn', index };
      const day = String(latest['trade_date'] ?? '');
      const asOf = /^\d{8}$/u.test(day) ? `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}` : undefined;
      const number = (field: string): number | undefined => optionalNumberOf(latest[field], `${tsCode} 的 ${field}`);
      const totalMv = number('total_mv');
      return {
        market: 'cn',
        index,
        ...(asOf === undefined ? {} : { asOf }),
        ...(number('pe_ttm') === undefined ? {} : { peTtm: number('pe_ttm') }),
        ...(number('pb') === undefined ? {} : { pb: number('pb') }),
        ...(number('ps_ttm') === undefined ? {} : { psTtm: number('ps_ttm') }),
        ...(number('dv_ttm') === undefined ? {} : { dividendYieldPercent: number('dv_ttm') }),
        ...(totalMv === undefined ? {} : { marketCap: totalMv * 10_000 }),
      };
    },
    classifyError(error: unknown) {
      if (!(error instanceof TushareError)) return undefined;
      if (error.code === 'unconfigured' || error.code === 'rate-limited' || error.code === 'not-covered') {
        return error.code;
      }
      return undefined;
    },
  };

  return [...SPECS.map((spec) => ({
    id: spec.id,
    title: spec.title,
    description: spec.description,
    params: spec.params,
    async read(ctx: DatasetReadContext): Promise<TushareTablePayload> {
      const token = await resolveToken(options);
      if (token === undefined) throw missingTokenError();
      const built = spec.build(ctx.params);
      const api = spec.apiOf === undefined ? spec.api : spec.apiOf(ctx.params);
      const table = built.latest === true
        ? await latestTradingRows(client, ctx.port, {
          api,
          token,
          ...(options.now === undefined ? {} : { now: options.now }),
        })
        : await client.call(ctx.port, { api, params: built.params ?? {}, token });
      return {
        api,
        ...(built.ticker === undefined ? {} : { ticker: built.ticker }),
        fields: table.fields,
        rows: table.rows.slice(0, built.limit),
      };
    },
    classifyError(error: unknown) {
      if (!(error instanceof TushareError)) return undefined;
      if (error.code === 'unconfigured' || error.code === 'rate-limited' || error.code === 'not-covered') {
        return error.code;
      }
      return undefined;
    },
  })), indexValuation];
}
