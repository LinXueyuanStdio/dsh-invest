/**
 * A 股个股估值与历史分位（`lixinger:company-fundamental`）。
 *
 * 上游按**财报类型**把估值拆成多个端点（非金融/银行/证券/保险/REIT/其它金融）。
 * 用错一支不会报错，只会把银行股的 PE 算成非金融口径 —— 所以先查一次
 * `/api/cn/company` 的 `fsTableType`，再拼端点；两种都认不出来时如实说「不覆盖」，
 * 不猜。
 *
 * @module dsh-invest-provider-lixinger/host/company-fundamental
 */

import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { COMPANY_FUNDAMENTAL_PATH, COMPANY_INFO_PATH, PLUGIN_NAME } from '../shared/descriptor.ts';
import {
  COMPANY_FUNDAMENTAL_DATASET,
  type CompanyFundamentalPayload,
} from '../shared/dataset.ts';
import { latestWindow } from './clock.ts';
import { LixingerError, classifyLixingerError } from './errors.ts';
import { callLixinger } from './http.ts';
import { dateOf, isRecord, numberOf, percentOf, textOf } from './parse.ts';

/** A 股代码：6 位数字。 */
const STOCK_CODE = /^\d{6}$/;

/**
 * 财报类型 → 端点后缀。
 *
 * 与上游文档的取值一致；`hybrid` 只出现在指数上，公司侧没有对应的端点，
 * 所以不在这张表里。
 */
const FS_SEGMENTS: Readonly<Record<string, string>> = {
  non_financial: 'non_financial',
  bank: 'bank',
  security: 'security',
  insurance: 'insurance',
  reit: 'reit',
  other_financial: 'other_financial',
};

/**
 * 要哪些指标。
 *
 * 个股的分位点写法比指数少一段 `metricsType`（个股没有加权口径），是
 * `[metricsName].[granularity].[statisticsDataType]`。
 */
const METRICS = [
  'pe_ttm',
  'pe_ttm.y10.cvpos',
  'pb',
  'pb.y10.cvpos',
  'ps_ttm',
  'dyr',
  'dyr.y10.cvpos',
  'mc',
  'sp',
] as const;

/** 查财报类型时真正用到的那几个字段。 */
interface CompanyInfo {
  readonly name?: string;
  readonly fsTableType: string;
}

/**
 * 查一次基础信息，拿 `fsTableType`。
 * @param ctx - dataset 读取上下文。
 * @param ticker - 6 位代码。
 * @param token - 已解析的 Token。
 * @returns 名称与财报类型。
 */
async function infoOf(
  ctx: DatasetReadContext,
  ticker: string,
  token: string,
): Promise<CompanyInfo> {
  const data = await callLixinger(ctx, {
    path: COMPANY_INFO_PATH,
    body: { stockCodes: [ticker] },
    token,
    what: '理杏仁公司信息',
  });
  if (!Array.isArray(data)) {
    throw new LixingerError('upstream-error', '理杏仁公司信息缺少 data 数组。');
  }
  const first = data[0];
  if (first === undefined) {
    throw new LixingerError('not-covered', `理杏仁没有 ${ticker} 这只股票的基础信息。`);
  }
  if (!isRecord(first)) {
    throw new LixingerError('upstream-error', '理杏仁公司信息返回了非对象行。');
  }
  const fsTableType = textOf(first['fsTableType']);
  if (fsTableType === undefined) {
    throw new LixingerError('not-covered', `理杏仁没有 ${ticker} 的财报类型，无法选估值口径。`);
  }
  const name = textOf(first['name']);
  return { ...(name === undefined ? {} : { name }), fsTableType };
}

/**
 * 最新一行 → 载荷。
 * @param ticker - 6 位代码。
 * @param info - 基础信息。
 * @param row - 上游 `data[0]`。
 * @returns 载荷。
 */
function payloadOf(
  ticker: string,
  info: CompanyInfo,
  row: Record<string, unknown>,
): CompanyFundamentalPayload {
  const asOf = dateOf(row['date']);
  return {
    ticker,
    ...(info.name === undefined ? {} : { name: info.name }),
    fsTableType: info.fsTableType,
    ...(asOf === undefined ? {} : { asOf }),
    ...(numberOf(row['pe_ttm']) === undefined ? {} : { peTtm: numberOf(row['pe_ttm']) }),
    ...(percentOf(row['pe_ttm.y10.cvpos']) === undefined
      ? {}
      : { peTtmPercentile10y: percentOf(row['pe_ttm.y10.cvpos']) }),
    ...(numberOf(row['pb']) === undefined ? {} : { pb: numberOf(row['pb']) }),
    ...(percentOf(row['pb.y10.cvpos']) === undefined
      ? {}
      : { pbPercentile10y: percentOf(row['pb.y10.cvpos']) }),
    ...(numberOf(row['ps_ttm']) === undefined ? {} : { psTtm: numberOf(row['ps_ttm']) }),
    ...(percentOf(row['dyr']) === undefined
      ? {}
      : { dividendYieldPercent: percentOf(row['dyr']) }),
    ...(percentOf(row['dyr.y10.cvpos']) === undefined
      ? {}
      : { dividendYieldPercentile10y: percentOf(row['dyr.y10.cvpos']) }),
    ...(numberOf(row['mc']) === undefined ? {} : { marketCap: numberOf(row['mc']) }),
    ...(numberOf(row['sp']) === undefined ? {} : { price: numberOf(row['sp']) }),
  };
}

/**
 * 造 `lixinger:company-fundamental`。
 * @param token - 每次读取现解一次 Token。
 * @param now - 毫秒时间戳（测试注入）。
 * @returns dataset。
 */
export function companyFundamentalDataset(token: () => Promise<string>, now: () => number): DatasetProvider {
  return {
    id: COMPANY_FUNDAMENTAL_DATASET,
    plugin: PLUGIN_NAME,
    title: { zh: '个股估值', en: 'Company valuation' },
    description: {
      zh: '理杏仁 A 股估值：PE-TTM / PB / PS-TTM / 股息率与 10 年分位（需 Token）',
      en: 'Lixinger A-share valuation: PE-TTM / PB / PS-TTM / dividend yield with 10-year percentiles (token required)',
    },
    params: { ticker: { type: 'string', description: '6 位 A 股代码，如 600519' } },
    minIntervalMs: 3_600_000,
    cacheTtlMs: 21_600_000,
    classifyError: classifyLixingerError,
    async read(ctx: DatasetReadContext): Promise<CompanyFundamentalPayload> {
      const raw = ctx.params['ticker'];
      const ticker = typeof raw === 'string' ? raw.trim() : '';
      if (!STOCK_CODE.test(ticker)) {
        throw new LixingerError('bad-args', 'ticker 必须是 6 位 A 股代码（如 600519）。');
      }
      // 一次读取只解一次 Token：两次调用之间用户改设置，不该出现半新半旧。
      const accessToken = await token();
      const info = await infoOf(ctx, ticker, accessToken);
      const segment = FS_SEGMENTS[info.fsTableType];
      if (segment === undefined) {
        throw new LixingerError(
          'not-covered',
          `理杏仁没有为财报类型 ${info.fsTableType} 提供估值端点。`,
        );
      }
      const data = await callLixinger(ctx, {
        path: `${COMPANY_FUNDAMENTAL_PATH}/${segment}`,
        body: {
          stockCodes: [ticker],
          ...latestWindow(now()),
          limit: 1,
          metricsList: [...METRICS],
        },
        token: accessToken,
        what: '理杏仁个股估值',
      });
      if (!Array.isArray(data)) {
        throw new LixingerError('upstream-error', '理杏仁个股估值缺少 data 数组。');
      }
      const latest = data[0];
      // 窗口里没有交易日：仍然回显身份，让界面画「暂无」而不是错误。
      if (latest === undefined) {
        return {
          ticker,
          ...(info.name === undefined ? {} : { name: info.name }),
          fsTableType: info.fsTableType,
        };
      }
      if (!isRecord(latest)) {
        throw new LixingerError('upstream-error', '理杏仁个股估值返回了非对象行。');
      }
      const code = textOf(latest['stockCode']);
      if (code !== undefined && code !== ticker) {
        throw new LixingerError('upstream-error', `理杏仁个股估值返回了不同股票（${code}）。`);
      }
      return payloadOf(ticker, info, latest);
    },
  };
}
