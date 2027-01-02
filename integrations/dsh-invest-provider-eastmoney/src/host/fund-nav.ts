import type { DatasetProvider } from 'dsh-invest';
import { classifyFeedError, FeedError } from './errors.ts';
import { getJson, UA } from './http.ts';
import { numberOf, recordOf, textOf } from './parse.ts';
import { classifyPacing, pacedFetchJson } from './pacing.ts';

const FUND_API = 'https://fundmobapi.eastmoney.com/FundMApi';
export function fundUrl(kind: 'FundDetailInformation' | 'FundBaseTypeInformation', code: string): string {
  return `${FUND_API}/${kind}.ashx?FCODE=${code}&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0`;
}

const fundParams = {
  ticker: { type: 'string', description: '六位基金代码' },
  fund: { type: 'string', description: '场外基金代码，六位数字加 .OF，与 ticker 二选一' },
} as const;

function fundTicker({ ticker, fund }: Record<string, unknown>): string {
  if (fund === undefined && typeof ticker === 'string' && /^\d{6}$/.test(ticker)) return ticker;
  if (ticker === undefined && typeof fund === 'string' && /^\d{6}\.OF$/.test(fund)) return fund.slice(0, 6);
  throw new FeedError('bad-args', '请提供六位基金代码或场外基金代码。');
}

export const fundProfile: DatasetProvider = {
  id: 'eastmoney:fund-profile',
  title: { zh: '基金资料', en: 'Fund profile' },
  minIntervalMs: 60 * 60_000,
  cacheTtlMs: 6 * 60 * 60_000,
  classifyError: (error) => classifyPacing(error) ?? classifyFeedError(error),
  params: fundParams,
  async read({ port, params }) {
    const ticker = fundTicker(params);
    const body = await getJson(port, fundUrl('FundDetailInformation', ticker), '基金资料', 'https://fundf10.eastmoney.com/');
    if (body.Datas === null) throw new FeedError('not-covered', '没有该基金的资料。');
    const fund = recordOf(body.Datas);
    const name = textOf(fund?.FULLNAME) ?? textOf(fund?.SHORTNAME);
    if (!fund || !name || textOf(fund.FCODE) !== ticker) {
      throw new FeedError('upstream-error', '基金资料不完整或返回代码与查询不一致。');
    }
    return {
      ticker, name, shortName: textOf(fund.SHORTNAME), fundType: textOf(fund.FTYPE),
      inceptionDate: textOf(fund.ESTABDATE)?.slice(0, 10), company: textOf(fund.JJGS), manager: textOf(fund.JJJL),
    };
  },
};

/** 只解析单位净值一项的 JSON 数组，不执行脚本。时间戳为北京时间零点。 */
export function navSeries(body: unknown) {
  const text = typeof body === 'string' && /\bData_netWorthTrend\s*=\s*(\[[^;]*?\])\s*;/.exec(body)?.[1];
  if (!text) throw new FeedError('upstream-error', '天天基金缺少单位净值序列。');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new FeedError('upstream-error', '基金单位净值序列不是有效 JSON。');
  }
  if (!Array.isArray(data)) throw new FeedError('upstream-error', '基金单位净值序列无效。');
  const rows = data.flatMap((item, i) => {
    const time = numberOf(item?.x);
    const netValue = numberOf(item?.y);
    if (!time || time < 0 || time > 1e13 || !netValue || netValue < 0) return [];
    // 拆分当天公布的涨跌幅按可比净值计算。
    const previous = numberOf(data[i - 1]?.y);
    const change = numberOf(item.equityReturn);
    const date = new Date(time + 28800000).toISOString().slice(0, 10);
    if (previous && previous > 0 && change !== undefined && change > -100) {
      const ratio = previous * (1 + change / 100) / netValue;
      const marked = typeof item.unitMoney === 'string' && /拆分|折算|分拆/.test(item.unitMoney);
      // 部分早期合并（如 512100）事件文字为空，但可比涨幅正常、单位净值超过可比值的 1.5 倍。
      // 只补这种反向折算。分红会让单位净值下降，上市初重设净值的零涨幅也不采信。
      const reverse = item.unitMoney === '' && change !== 0 && Math.abs(change) < 20 && ratio < 2 / 3;
      if (!marked && !reverse) return [{ date, netValue }];
      // 净值四位、百分数两位小数，整数倍和整份合并在舍入容差内还原。
      const standard = ratio >= 1 ? Math.round(ratio) : 1 / Math.round(1 / ratio);
      const splitFactor = Math.abs(standard / ratio - 1) < 0.0005 ? standard : ratio;
      if (splitFactor !== 1) return [{ date, netValue, splitFactor }];
    }
    return [{ date, netValue }];
  });
  if (data.length && !rows.length) throw new FeedError('upstream-error', '基金单位净值没有可解析的行。');
  return rows;
}

export const fundNav: DatasetProvider = {
  id: 'eastmoney:fund-net-value',
  title: { zh: '基金历史单位净值', en: 'Historical fund NAV per unit' },
  minIntervalMs: 15 * 60_000,
  cacheTtlMs: 15 * 60_000,
  classifyError: (error) => classifyPacing(error) ?? classifyFeedError(error),
  params: {
    ...fundParams,
    days: { type: 'integer', minimum: 1, maximum: 2000, description: '披露日数，默认 120' },
  },
  async read({ port, params }) {
    const ticker = fundTicker(params);
    const { days = params.fund === undefined ? 120 : 1 } = params;
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 2000) {
      throw new FeedError('bad-args', '基金代码须为六位数字，days 为 1–2000。');
    }
    let rows;
    if (days <= 20) {
      const query = new URLSearchParams({ fundCode: ticker, pageIndex: '1', pageSize: String(days) });
      const body = await getJson(port, 'https://api.fund.eastmoney.com/f10/lsjz?' + query, '基金历史净值',
        'https://fundf10.eastmoney.com/jjjz_' + ticker + '.html');
      const data = body.Data as { LSJZList?: unknown } | null;
      if (!Array.isArray(data?.LSJZList)) throw new FeedError('upstream-error', '基金净值缺少 LSJZList。');
      rows = data.LSJZList.flatMap((item) => {
        const date = item?.FSRQ;
        const netValue = numberOf(item?.DWJZ);
        return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
          && netValue && netValue > 0 ? [{ date, netValue }] : [];
      });
      if (data.LSJZList.length && !rows.length) throw new FeedError('upstream-error', '基金近期净值没有可解析的行。');
    } else {
      const response = await pacedFetchJson(port, 'https://fund.eastmoney.com/pingzhongdata/' + ticker + '.js', {
        headers: { 'user-agent': UA, referer: 'https://fund.eastmoney.com/' },
      });
      if (response.status === 429 || response.status === 403) throw new FeedError('rate-limited', '基金净值被限流。');
      if (response.status !== 200) throw new FeedError('upstream-error', '基金净值读取失败。');
      rows = navSeries(response.body).reverse();
    }
    if (!rows.length) throw new FeedError('not-covered', '没有该基金的历史单位净值。');
    return { ticker, rows: rows.slice(0, days) };
  },
};
