import type { DatasetProvider } from 'dsh-invest';
import { classifyFeedError, FeedError } from './errors.ts';
import { getJson, UA } from './http.ts';
import { numberOf } from './parse.ts';
import { classifyPacing, pacedFetchJson } from './pacing.ts';

/** 只解析单位净值一项的 JSON 数组，不执行脚本。时间戳为北京时间零点。 */
export function navSeries(body: unknown) {
  const text = typeof body === 'string' && /\bData_netWorthTrend\s*=\s*(\[[^;]*?\])\s*;/.exec(body)?.[1];
  if (!text) throw new FeedError('upstream-error', '天天基金缺少单位净值序列。');
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) throw new FeedError('upstream-error', '基金单位净值序列无效。');
  return data.flatMap((item, i) => {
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
}

export const fundNav: DatasetProvider = {
  id: 'eastmoney:fund-net-value',
  title: { zh: '基金历史单位净值', en: 'Historical fund NAV per unit' },
  minIntervalMs: 15 * 60_000,
  cacheTtlMs: 15 * 60_000,
  classifyError: (error) => classifyPacing(error) ?? classifyFeedError(error),
  params: {
    ticker: { type: 'string', description: '六位基金代码' },
    days: { type: 'integer', minimum: 1, maximum: 2000, description: '披露日数，默认 120' },
  },
  async read({ port, params }) {
    const { ticker, days = 120 } = params;
    if (typeof ticker !== 'string' || !/^\d{6}$/.test(ticker)
      || typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 2000) {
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
