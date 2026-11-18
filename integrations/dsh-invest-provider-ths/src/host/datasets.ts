/**
 * 同花顺人气热榜 → `ths:hot-list`。
 *
 * 这是**唯一**一个本包接的同花顺端点：它是 UTF-8 JSON。同花顺的 K 线 / 一致预期 /
 * F10 都是 GBK 页面，而宿主的出站口把响应体按 UTF-8 解码 —— 中文表头必然是乱码，
 * 按列位猜解析规则不属于我们愿意背的技术债（见 README）。
 *
 * @module dsh-invest-provider-ths/host/datasets
 */

import type { DatasetProvider, EgressPort } from 'dsh-invest';
import {
  DATASET_LIMIT_MAX,
  DATASET_LIMIT_MIN,
  DATASET_MIN_INTERVAL_MS,
  HOT_LIST_DATASET,
  HOT_LIST_URL,
  NORTHBOUND_DATASET,
  NORTHBOUND_URL,
  USER_AGENT,
  type HotListRow,
  type NorthboundChannel,
  type NorthboundPayload,
  type NorthboundPoint,
} from '../shared/datasets.ts';

/** 失败原因；`code` 会被 `datasetErrorOf` 折成客户端错误码。 */
export class DatasetError extends Error {
  readonly code: 'not-covered' | 'bad-args' | 'upstream-error';

  constructor(code: 'not-covered' | 'bad-args' | 'upstream-error', message: string) {
    super(message);
    this.name = 'DatasetError';
    this.code = code;
  }
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/** 有限数（上游把人气值给成字符串）。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 上游 `market`：17 = 沪、33 = 深。其它值不猜。 */
function marketOf(value: unknown): 'sh' | 'sz' | undefined {
  const number = numberOf(value);
  if (number === 17) return 'sh';
  if (number === 33) return 'sz';
  return undefined;
}

/** 读 `limit` / `period` 参数。 */
export interface HotListParams {
  readonly limit: number;
  readonly period: 'hour' | 'day';
}

/**
 * 校验参数。
 * @param params - 调用方参数（已过 `canonicalParams`）。
 * @returns 规范化后的参数。
 * @throws DatasetError `bad-args`。
 */
export function paramsOf(params: Readonly<Record<string, unknown>>): HotListParams {
  const rawLimit = params['limit'];
  const limit = rawLimit === undefined
    ? 50
    : (typeof rawLimit === 'number' && Number.isInteger(rawLimit)
      && rawLimit >= DATASET_LIMIT_MIN && rawLimit <= DATASET_LIMIT_MAX)
      ? rawLimit
      : undefined;
  if (limit === undefined) {
    throw new DatasetError('bad-args', `limit 必须是 ${DATASET_LIMIT_MIN}–${DATASET_LIMIT_MAX} 的整数。`);
  }
  const rawPeriod = params['period'];
  if (rawPeriod !== undefined && rawPeriod !== 'hour' && rawPeriod !== 'day') {
    throw new DatasetError('bad-args', "period 只能是 'hour' 或 'day'。");
  }
  return { limit, period: rawPeriod ?? 'hour' };
}

/**
 * 解析热榜载荷。
 *
 * `stock_list` 必须是数组；缺代码/名称的行跳过（榜单里缺一格不该整表失败）。
 * @param body - 上游 JSON。
 * @param limit - 最多保留几行。
 * @returns 行；结构不符时 undefined。
 */
export function parseHotList(body: unknown, limit: number): HotListRow[] | undefined {
  const root = recordOf(body);
  if (root === undefined || String(root['status_code']) !== '0') return undefined;
  const data = recordOf(root['data']);
  const list = data?.['stock_list'];
  if (!Array.isArray(list)) return undefined;

  const rows: HotListRow[] = [];
  for (const item of list) {
    const record = recordOf(item);
    if (record === undefined) continue;
    const ticker = textOf(record['code']);
    const name = textOf(record['name']);
    const rank = numberOf(record['order']);
    if (ticker === undefined || name === undefined || rank === undefined) continue;
    if (!/^\d{6}$/.test(ticker)) continue;

    const tag = recordOf(record['tag']);
    const concepts = Array.isArray(tag?.['concept_tag'])
      ? (tag['concept_tag'] as readonly unknown[]).map(textOf).filter((one): one is string => one !== undefined)
      : [];
    const heat = numberOf(record['rate']);
    const changePct = numberOf(record['rise_and_fall']);
    const rankChange = numberOf(record['hot_rank_chg']);
    const reason = textOf(record['analyse_title']);
    const popularity = textOf(tag?.['popularity_tag']);
    const market = marketOf(record['market']);
    rows.push({
      ticker,
      name,
      rank,
      ...(heat === undefined ? {} : { heat }),
      ...(changePct === undefined ? {} : { changePct }),
      ...(rankChange === undefined ? {} : { rankChange }),
      ...(reason === undefined ? {} : { reason }),
      ...(concepts.length === 0 ? {} : { concepts }),
      ...(popularity === undefined ? {} : { tag: popularity }),
      ...(market === undefined ? {} : { market }),
    });
    if (rows.length >= limit) break;
  }
  return rows;
}

/**
 * 解析北向分钟载荷。
 *
 * 三条数组的**长度可以不同**，这是上游的真实状态（深股通盘中披露收紧后只回很短的
 * 一段），不是缺陷：`time` 是格点、两条通道各自取自己的前缀。所以这里不放宽成
 * 「长度不等就当坏数据」，只拒绝「通道比格点还长」这种真的错位。
 *
 * @param body - 上游 JSON。
 * @returns 两条通道 + 格点数；结构不符时 undefined。
 */
export function parseNorthbound(body: unknown): NorthboundPayload | undefined {
  const root = recordOf(body);
  if (root === undefined) return undefined;
  const time = root['time'];
  if (!Array.isArray(time) || time.length === 0) return undefined;

  const labels: string[] = [];
  for (const label of time) {
    if (typeof label !== 'string' || !/^\d{2}:\d{2}$/.test(label)) return undefined;
    labels.push(label);
  }

  const channelOf = (name: 'hgt' | 'sgt'): NorthboundChannel | undefined => {
    const values = root[name];
    // 两条通道都可以整体缺席（非交易日 / 未发布），按空序列处理。
    if (values === undefined || values === null) return { points: [], partial: true };
    if (!Array.isArray(values)) return undefined;
    if (values.length > labels.length) return undefined;
    const points: NorthboundPoint[] = [];
    for (let index = 0; index < values.length; index += 1) {
      const value = numberOf(values[index]);
      if (value === undefined) return undefined;
      points.push({ time: labels[index]!, value });
    }
    return { points, partial: points.length < labels.length };
  };

  const hgt = channelOf('hgt');
  const sgt = channelOf('sgt');
  if (hgt === undefined || sgt === undefined) return undefined;
  return { channels: { hgt, sgt }, slots: labels.length };
}

/** 造出站 URL（`type` 是上游的 hour/day）。 */
export function hotListUrl(period: 'hour' | 'day'): string {
  return `${HOT_LIST_URL}?stock_type=a&type=${period}&list_type=normal`;
}

/**
 * 造 dataset 面。
 *
 * 只有一个 dataset；`minIntervalMs` 显式声明与核心地板一致（不声明也会被抬到
 * 同一值，声明出来是为了让 `/datasets` 的投影可读）。
 * @param options - 出站可注入（测试）。
 * @returns dataset 列表。
 */
export function thsDatasets(options: { readonly fetch?: EgressPort['fetchJson'] } = {}): readonly DatasetProvider[] {
  /**
   * 出站 + 状态码检查。
   *
   * 两个 dataset 共用一条：失败信息里的名字由调用方补，出站端口只在这里出现一次 ——
   * 否则「有注入走注入、没注入走 ctx」这句话会被抄两遍，抄第二遍时总会漏一处。
   */
  const fetchBody = async (
    ctx: { readonly port: EgressPort },
    url: string,
    what: string,
  ): Promise<unknown> => {
    let response: { readonly status: number; readonly body: unknown };
    try {
      response = options.fetch === undefined
        ? await ctx.port.fetchJson(url, { headers: { 'user-agent': USER_AGENT } })
        : await options.fetch(url, { headers: { 'user-agent': USER_AGENT } });
    } catch (error) {
      throw new DatasetError('upstream-error', `${what}请求失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new DatasetError('upstream-error', `${what}返回 HTTP ${response.status}。`);
    }
    return response.body;
  };

  const hotList: DatasetProvider = {
    id: HOT_LIST_DATASET,
    title: { zh: '同花顺热榜', en: 'THS hot list' },
    description: { zh: '人气排名 + 题材归因（同花顺）', en: 'Popularity ranking with reason tags (THS)' },
    minIntervalMs: DATASET_MIN_INTERVAL_MS,
    params: {
      limit: { type: 'integer', minimum: DATASET_LIMIT_MIN, maximum: DATASET_LIMIT_MAX, description: '行数，缺省 50' },
      period: { type: 'string', enum: ['hour', 'day'], description: '榜单周期，缺省 hour' },
    },
    async read(ctx) {
      const { limit, period } = paramsOf(ctx.params);
      const body = await fetchBody(ctx, hotListUrl(period), '同花顺热榜');
      const items = parseHotList(body, limit);
      if (items === undefined) {
        throw new DatasetError('upstream-error', '同花顺热榜响应不认识，接口可能已变。');
      }
      // 空榜是「确实没有」，不是故障；空数组原样交给卡片。
      return items.length === 0 ? { items: [] } : { period, items };
    },
  };

  const northbound: DatasetProvider = {
    id: NORTHBOUND_DATASET,
    title: { zh: '北向资金', en: 'Northbound flow' },
    description: { zh: '沪股通/深股通分钟累计净买入（亿元；深股通上游只回很短一段）', en: 'Minute cumulative northbound net buying in CNY 100m; the Shenzhen channel is partial upstream' },
    minIntervalMs: DATASET_MIN_INTERVAL_MS,
    async read(ctx) {
      const body = await fetchBody(ctx, NORTHBOUND_URL, '同花顺北向资金');
      const payload = parseNorthbound(body);
      if (payload === undefined) {
        throw new DatasetError('upstream-error', '同花顺北向资金响应不认识，接口可能已变。');
      }
      // 两条通道都空（盘前 / 非交易日）是「确实没有」，不是故障。
      return payload;
    },
  };

  return [hotList, northbound];
}
