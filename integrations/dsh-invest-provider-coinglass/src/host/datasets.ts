/**
 * CoinGlass 的四个只读 dataset。
 *
 * 每次读先解析 `COINGLASS_API_KEY`，再取令牌闸的配额，然后经 `EgressPort` 请求；
 * HTTP 200 也要看 JSON 的业务 `code`。错误按 `CoinglassError.code` 折成核心的数据面
 * 错误码（`bad-args` → `bad-request`，其余同名）。
 *
 * @module dsh-invest-provider-coinglass/host/datasets
 */

import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import { ATTRIBUTION } from '../shared/descriptor.ts';
import {
  ETF_FLOWS_DATASET,
  FUNDING_RATE_DATASET,
  HISTORY_CACHE_TTL_MS,
  HISTORY_MIN_INTERVAL_MS,
  INTERVALS,
  LIQUIDATION_DATASET,
  OPEN_INTEREST_DATASET,
  type EtfFlowsPayload,
  type FundingRatePayload,
  type LiquidationHistoryPayload,
  type OpenInterestPayload,
} from '../shared/datasets.ts';
import { requestHeaders, resolveKey, type CoinglassAuthOptions } from './auth.ts';
import { CoinglassError } from './errors.ts';
import { createCoinglassGate, type RateGate } from './gate.ts';
import {
  etfFlowsHistoryUrl,
  etfFlowsParamsOf,
  fundingRateHistoryUrl,
  fundingRateParamsOf,
  liquidationHistoryUrl,
  liquidationParamsOf,
  openInterestHistoryUrl,
  openInterestParamsOf,
} from './params.ts';
import {
  businessCodeOf,
  recordOf,
  parseEtfFlowPoints,
  parseFundingRatePoints,
  parseLiquidationPoints,
  parseOpenInterestPoints,
} from './parse.ts';

/** 造 dataset 列表的选项。 */
export interface CoinglassDatasetOptions {
  readonly auth: CoinglassAuthOptions;
  /** 基础和扩展 dataset 共用的闸；缺省按 Hobbyist 的 30 次/分。 */
  readonly gate?: RateGate;
}

/** 业务码 → 数据面错误。 */
export function errorOfBusinessCode(code: string, message: string): CoinglassError {
  const suffix = message === '' ? '' : `：${message}`;
  if (code === '401') return new CoinglassError('unconfigured', 'CoinGlass API Key 缺失或无效（code=401）。');
  if (code === '403') {
    return new CoinglassError('not-covered', `CoinGlass 的套餐或权限不支持这个请求（code=403）${suffix}`);
  }
  if (code === '429') return new CoinglassError('rate-limited', 'CoinGlass 限流（code=429），请稍后再读。');
  if (code === '400') {
    if (/api[\s_-]?key/iu.test(message)) return new CoinglassError('unconfigured', 'CoinGlass API Key 无效（code=400）。');
    return new CoinglassError('bad-args', `CoinGlass 参数错误（code=400）${suffix}`);
  }
  return new CoinglassError('upstream-error', `CoinGlass 返回业务码 ${code}${suffix}`);
}

/** 取 Key、过闸、请求、判业务码，返回 `data` 数组。 */
export async function readData(
  ctx: DatasetReadContext,
  url: string,
  options: CoinglassDatasetOptions,
  gate: RateGate,
): Promise<unknown> {
  const key = await resolveKey({
    ...options.auth,
    ...(ctx.workspace === undefined ? {} : { workspaceRoot: ctx.workspace }),
  });
  if (key === undefined) {
    throw new CoinglassError('unconfigured', '未配置 CoinGlass API Key（COINGLASS_API_KEY）。');
  }

  const release = await gate.take(ctx.signal);
  try {
    ctx.signal.throwIfAborted();
    return await fetchData(ctx.port, url, key, gate);
  } finally {
    release();
  }
}

async function fetchData(port: EgressPort, url: string, key: string, gate: RateGate): Promise<unknown> {
  let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
  try {
    response = await port.fetchJson(url, { headers: requestHeaders(key) });
  } catch {
    throw new CoinglassError('upstream-error', 'CoinGlass 请求失败，请检查网络或代理。');
  }

  if (response.status === 429) {
    gate.coolDown();
    throw new CoinglassError('rate-limited', 'CoinGlass 限流（HTTP 429），请稍后再读。');
  }

  const business = businessCodeOf(response.body);
  if (business !== undefined && business.code !== '0') {
    if (business.code === '429') gate.coolDown();
    throw errorOfBusinessCode(business.code, business.message);
  }
  if (response.status === 401 || response.status === 403) {
    throw errorOfBusinessCode(String(response.status), '');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new CoinglassError('upstream-error', `CoinGlass 返回 HTTP ${response.status}。`);
  }
  if (business === undefined) {
    throw new CoinglassError('upstream-error', 'CoinGlass 响应缺少 code，接口可能已变。');
  }
  const record = recordOf(response.body);
  if (record === undefined || !('data' in record)) {
    throw new CoinglassError('upstream-error', 'CoinGlass 响应缺少 data，接口可能已变。');
  }
  return record['data'];
}

/** 取 Key、过闸、请求、判业务码，返回 `data` 数组。 */
export async function readRows(
  ctx: DatasetReadContext,
  url: string,
  options: CoinglassDatasetOptions,
  gate: RateGate,
): Promise<readonly unknown[]> {
  const data = await readData(ctx, url, options, gate);
  if (!Array.isArray(data)) {
    throw new CoinglassError('upstream-error', 'CoinGlass 响应的 data 不是数组，接口可能已变。');
  }
  return data as readonly unknown[];
}

/** 周期参数的文档形状。 */
function intervalSchema(): Record<string, unknown> {
  return {
    type: 'string',
    enum: [...INTERVALS],
    description: `区间周期，缺省 1d；可用值 ${INTERVALS.join(' / ')}。最短可用周期取决于 CoinGlass 套餐（Hobbyist 4h 起）`,
  };
}

/** 历史数据共用的轮询与缓存声明。 */
const HISTORY = {
  minIntervalMs: HISTORY_MIN_INTERVAL_MS,
  cacheTtlMs: HISTORY_CACHE_TTL_MS,
} as const;

/**
 * 造 CoinGlass 的四个 dataset。
 * @param options - 认证与共享闸。
 * @returns dataset 列表。
 */
export function coinglassDatasets(options: CoinglassDatasetOptions): readonly DatasetProvider[] {
  const gate = options.gate ?? createCoinglassGate();

  const liquidation: DatasetProvider = {
    id: LIQUIDATION_DATASET,
    title: { zh: 'CoinGlass 清算历史', en: 'CoinGlass liquidation history' },
    description: {
      zh: `按币种聚合多个交易所的多头 / 空头清算金额（USD）；${ATTRIBUTION}`,
      en: `Long and short liquidation amounts aggregated by coin across exchanges (USD); ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
      exchanges: {
        type: 'string',
        description: '逗号分隔的交易所，例如 Binance,OKX,Bybit；缺省 Binance,OKX,Bybit',
      },
      interval: intervalSchema(),
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: '最多回多少条，缺省 90' },
    },
    async read(ctx) {
      const params = liquidationParamsOf(ctx.params);
      const rows = await readRows(ctx, liquidationHistoryUrl(params), options, gate);
      const points = parseLiquidationPoints(rows);
      if (points === undefined) {
        throw new CoinglassError('upstream-error', 'CoinGlass 清算历史响应不认识，接口可能已变。');
      }
      const payload: LiquidationHistoryPayload = {
        coin: params.coin,
        interval: params.interval,
        exchanges: params.exchanges,
        points: points.slice(-params.limit),
      };
      return payload;
    },
  };

  const openInterest: DatasetProvider = {
    id: OPEN_INTEREST_DATASET,
    title: { zh: 'CoinGlass 未平仓合约', en: 'CoinGlass open interest' },
    description: {
      zh: `按币种聚合的未平仓合约开高低收；${ATTRIBUTION}`,
      en: `Open interest OHLC aggregated by coin; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
      interval: intervalSchema(),
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: '最多回多少条，缺省 365' },
      unit: { type: 'string', enum: ['usd', 'coin'], description: '计价单位，缺省 usd' },
    },
    async read(ctx) {
      const params = openInterestParamsOf(ctx.params);
      const rows = await readRows(ctx, openInterestHistoryUrl(params), options, gate);
      const points = parseOpenInterestPoints(rows);
      if (points === undefined) {
        throw new CoinglassError('upstream-error', 'CoinGlass 未平仓合约响应不认识，接口可能已变。');
      }
      const payload: OpenInterestPayload = {
        coin: params.coin,
        interval: params.interval,
        unit: params.unit,
        points: points.slice(-params.limit),
      };
      return payload;
    },
  };

  const fundingRate: DatasetProvider = {
    id: FUNDING_RATE_DATASET,
    title: { zh: 'CoinGlass 资金费率', en: 'CoinGlass funding rate' },
    description: {
      zh: `交易所 / 交易对的资金费率开高低收（百分数）；${ATTRIBUTION}`,
      en: `Funding rate OHLC for an exchange trading pair (percentage); ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      exchange: { type: 'string', description: '交易所名，例如 Binance、OKX' },
      symbol: { type: 'string', description: '交易所的交易对写法，例如 BTCUSDT' },
      interval: intervalSchema(),
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: '最多回多少条，缺省 90' },
    },
    async read(ctx) {
      const params = fundingRateParamsOf(ctx.params);
      const rows = await readRows(ctx, fundingRateHistoryUrl(params), options, gate);
      const points = parseFundingRatePoints(rows);
      if (points === undefined) {
        throw new CoinglassError('upstream-error', 'CoinGlass 资金费率响应不认识，接口可能已变。');
      }
      const payload: FundingRatePayload = {
        exchange: params.exchange,
        symbol: params.symbol,
        interval: params.interval,
        points: points.slice(-params.limit),
      };
      return payload;
    },
  };

  const etfFlows: DatasetProvider = {
    id: ETF_FLOWS_DATASET,
    title: { zh: 'CoinGlass 加密 ETF 流量', en: 'CoinGlass crypto ETF flows' },
    description: {
      zh: `加密 ETF 的每日净流入与逐只 ETF 明细；${ATTRIBUTION}`,
      en: `Daily net flows and per-ETF breakdown for crypto ETFs; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      asset: { type: 'string', enum: ['bitcoin', 'ethereum', 'solana', 'xrp', 'hype'], description: '缺省 bitcoin' },
      days: { type: 'integer', minimum: 1, maximum: 365, description: '最多回最近多少天，缺省 90' },
    },
    async read(ctx) {
      const params = etfFlowsParamsOf(ctx.params);
      const rows = await readRows(ctx, etfFlowsHistoryUrl(params), options, gate);
      const points = parseEtfFlowPoints(rows, params.days);
      if (points === undefined) {
        throw new CoinglassError('upstream-error', 'CoinGlass ETF 流量响应不认识，接口可能已变。');
      }
      const payload: EtfFlowsPayload = {
        asset: params.asset,
        days: params.days,
        points,
      };
      return payload;
    },
  };

  return [liquidation, openInterest, fundingRate, etfFlows];
}
