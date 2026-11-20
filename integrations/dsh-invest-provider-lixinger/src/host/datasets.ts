/**
 * 理杏仁的 dataset 面：指数 → 跟踪它的场内 ETF。
 *
 * 这不是 venue：它没有 symbol / timeframe 轴，只是「某一刻的一张表」，
 * 正好是 `DatasetProvider` 的形状（`(id, params) → JSON`）。
 *
 * 四条约定：
 * 1. **空是空，不是故障**：指数还没有跟踪基金时返回 `{ index, rows: [] }`，
 *    让 tab 画「暂无」而不是错误态；
 * 2. **429 是限速**：折成 `rate-limited`，别让页面按 5s 地板一直重试；
 * 3. **只保留 ETF**：上游的 tracking-fund 里混着普通指数基金/增强基金，
 *    它们不能进 `eastmoney.*.etf` 这类 venue，否则点开就是「标的不存在」；
 * 4. **Token 每次现解**：用户在设置里换完 Token，下一次读取就生效，不用重启。
 *
 * @module dsh-invest-provider-lixinger/host/datasets
 */

import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import { API_ORIGIN, PLUGIN_NAME, TRACKING_FUND_PATH } from '../shared/descriptor.ts';
import {
  TRACKING_FUND_DATASET,
  type TrackingFundPayload,
  type TrackingFundRow,
} from '../shared/dataset.ts';
import { resolveToken, type CredentialSeamLike } from './auth.ts';
import { LixingerError, classifyLixingerError, missingTokenError } from './errors.ts';

/** 指数是 6 位数字（沪深指数、国证指数都是）。 */
const INDEX_CODE = /^\d{6}$/;

/** 造 dataset 的可注入面（测试用；生产用缺省值）。 */
export interface DatasetOptions {
  /** 晚绑定读取的凭据缝。 */
  readonly credentials?: () => CredentialSeamLike | undefined;
  /** 启动环境；缺省 `process.env`。 */
  readonly environment?: () => Record<string, string | undefined>;
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/** 对象（不是数组）。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 异常 → 一句可读文本。 */
function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 代码 → 交易所（上游不给 `exchange` 时的退路）。
 *
 * 15/16 开头是深市（15 是 ETF，16 是 LOF），50–59 是沪市。推断不出来的就留空，
 * 让调用方别把它点进一个不存在的 venue。
 * @param code - 6 位代码。
 * @returns `sh` / `sz`，或 undefined。
 */
function marketOf(code: string): 'sh' | 'sz' | undefined {
  if (/^(15|16)/.test(code)) return 'sz';
  if (/^5[0-9]/.test(code)) return 'sh';
  return undefined;
}

/**
 * 上游的一行 → ETF 行。
 *
 * 两个判据都要过：
 *
 * 1. **场内**：上游的 `exchange` 是 `sh` / `sz`；`jj` 是场外基金。`jj` 这一档经常
 *    带着「ETF」字样（`嘉实沪深300ETF联接(LOF)C`、`华夏沪深300ETF联接A`），
 *    但它们是申购赎回的联接基金，没有场内价格 —— 放进列表点开就是「标的不存在」。
 *    只在没有 `exchange` 的老响应里退到代码前缀推断。
 * 2. **是 ETF**：名称里带 `ETF` / `交易型开放式`。这一条挡的是挂在交易所的
 *    普通指数基金与 LOF（`汇添富沪深300指数（LOF）A`、`银华沪深300指数A`）——
 *    它们能交易，但不是 ETF，`eastmoney.*.etf` 里没有它们。
 * 3. **不是联接基金**：名称里带 `联接` 的是 ETF 的场外复制品（`鹏华沪深300ETF联接
 *    (LOF)A` 就挂在深交所），它的代码不在场内 ETF 的名单里。
 *
 * @param value - `data[]` 的一项。
 * @returns 是场内 ETF 时返回行，否则 undefined。
 */
function etfRowOf(value: unknown): TrackingFundRow | undefined {
  if (!isRecord(value)) return undefined;
  const code = textOf(value['stockCode']);
  const name = textOf(value['name']) ?? textOf(value['shortName']);
  if (code === undefined || name === undefined) return undefined;
  const exchange = textOf(value['exchange']);
  // 有 exchange 就只信它；`jj`（场外）与不认识的值一律丢弃，不退回前缀猜。
  const market = exchange === undefined
    ? marketOf(code)
    : (exchange === 'sh' || exchange === 'sz' ? exchange : undefined);
  if (market === undefined) return undefined;
  if (!/ETF|交易型开放式/i.test(name)) return undefined;
  // 联接基金是「买 ETF 的场外基金」，名字里必然有 ETF，只有这一个词能把它摘出来。
  if (/联接/.test(name)) return undefined;
  const shortName = textOf(value['shortName']);
  return {
    code,
    name,
    ...(shortName === undefined ? {} : { shortName }),
    market,
  };
}

/**
 * 追踪基金的 dataset 本体。
 * @param options - 凭据缝与启动环境。
 * @returns dataset。
 */
function trackingFund(options: DatasetOptions): DatasetProvider {
  return {
    id: TRACKING_FUND_DATASET,
    plugin: PLUGIN_NAME,
    title: { zh: '相关 ETF', en: 'Related ETFs' },
    description: {
      zh: '理杏仁 tracking-fund：跟踪该指数的场内 ETF（需 Token）',
      en: 'Lixinger tracking funds: on-exchange ETFs tracking this index (token required)',
    },
    params: { index: { type: 'string', description: '6 位指数代码，如 000300' } },
    /*
     * 跟踪关系按季度调整，不是行情：1h 的轮询地板 + 6h 的读缓存已经足够，
     * 别把它塞进 5s 的行情轮询。
     */
    minIntervalMs: 3_600_000,
    cacheTtlMs: 21_600_000,
    classifyError: classifyLixingerError,
    async read(ctx: DatasetReadContext): Promise<TrackingFundPayload> {
      const raw = ctx.params['index'];
      const index = typeof raw === 'string' ? raw.trim() : '';
      if (!INDEX_CODE.test(index)) {
        throw new LixingerError('bad-args', 'index 必须是 6 位指数代码（如 000300）。');
      }
      const token = await resolveToken(options);
      if (token === undefined) throw missingTokenError();

      let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
      try {
        response = await ctx.port.fetchJson(`${API_ORIGIN}${TRACKING_FUND_PATH}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
          },
          // 理杏仁只收 POST + body；token 不进 URL，所以不会被 URL 日志带走。
          body: JSON.stringify({ token, stockCode: index }),
        });
      } catch (error) {
        throw new LixingerError('upstream-error', `理杏仁请求失败：${describe(error)}`);
      }
      if (response.status === 429) {
        throw new LixingerError('rate-limited', '理杏仁限速，请稍后重试。');
      }
      if (response.status < 200 || response.status >= 300) {
        throw new LixingerError('upstream-error', `理杏仁返回 HTTP ${response.status}。`);
      }

      const body = response.body;
      if (!isRecord(body)) throw new LixingerError('upstream-error', '理杏仁返回的不是对象。');
      if (body['code'] !== 1) {
        throw new LixingerError('upstream-error', `理杏仁返回失败：${failureMessageOf(body)}`);
      }
      const list = body['data'];
      if (!Array.isArray(list)) {
        throw new LixingerError('upstream-error', '理杏仁返回缺少 data 数组。');
      }
      const rows = list
        .map(etfRowOf)
        .filter((row): row is TrackingFundRow => row !== undefined);
      return { index, rows };
    },
  };
}

/**
 * 上游失败时的可读原因。
 *
 * 公开 API 的失败形状有两种：`{ message }` 与 `{ error: { message } }`。取到哪个用哪个，
 * 别把整个 body 拼进消息（里面可能回显 token）。
 * @param body - 上游响应体。
 * @returns 一句原因。
 */
function failureMessageOf(body: Record<string, unknown>): string {
  const direct = textOf(body['message']);
  if (direct !== undefined) return direct;
  const nested = body['error'];
  if (isRecord(nested)) {
    const message = textOf(nested['message']);
    if (message !== undefined) return message;
  }
  return '未知错误';
}

/**
 * 本包全部 dataset（注册边界；`plugin` 在工厂里已写好）。
 * @param options - 凭据缝与启动环境。
 * @returns dataset 列表。
 */
export function lixingerDatasetProviders(options: DatasetOptions = {}): DatasetProvider[] {
  return [trackingFund(options)];
}
