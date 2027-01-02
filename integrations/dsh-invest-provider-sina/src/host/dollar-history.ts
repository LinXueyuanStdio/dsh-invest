import type { Bar, HistoryFacet } from 'dsh-invest';
import { SINA_REFERER, USER_AGENT } from '../shared/datasets.ts';
import { dailyPage } from './futures-history.ts';

const url = 'https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20_dsh=/NewForexService.getDayKLine?symbol=DINIW';

export function isDollarIndex(symbol: string) {
  return symbol.trim().toUpperCase() === 'DINIW';
}

// 外汇日线用竖线分隔，列序是日期、开、低、高、收。只解析 JSON 字符串，不执行包装脚本。
function dailyBars(body: unknown): Bar[] {
  const match = typeof body === 'string' && /\bvar\s+_dsh\s*=\s*\(\s*("[^"]*")\s*\)\s*;?\s*$/.exec(body);
  if (!match) throw new Error('新浪美元指数日线响应格式不符');
  const series: string = JSON.parse(match[1]!);
  const rows = new Map<number, Bar>();
  for (const row of series.split('|')) {
    const [date, ...fields] = row.split(',');
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const time = Date.parse(date + 'T00:00:00Z');
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) continue;
    const [open, low, high, close] = fields.map(Number);
    if (open == null || low == null || high == null || close == null ||
      ![open, low, high, close].every(n => Number.isFinite(n) && n > 0) ||
      low > Math.min(open, close) || high < Math.max(open, close)) continue;
    rows.set(time, { eventTime: time as Bar['eventTime'], open, low, high, close });
  }
  if (!rows.size) throw new Error('新浪美元指数没有有效日线');
  return [...rows.values()].sort((a, b) => a.eventTime - b.eventTime);
}

export function dollarHistory(): HistoryFacet {
  return {
    caps: {
      markets: ['stock'], timeframes: ['1d', '1w', '1M'], pageSize: 2000, adjust: ['none'],
      planes: { stock: 'index:world' },
    },
    async fetch(q, port) {
      if (!isDollarIndex(q.series.symbol) || !['1d', '1w', '1M'].includes(q.series.timeframe)) {
        throw new Error('新浪美元指数只支持 DINIW 日、周、月线');
      }
      const response = await port.fetchJson(url, { headers: { referer: SINA_REFERER, 'user-agent': USER_AGENT } });
      if (response.status !== 200) throw new Error('新浪美元指数日线 HTTP ' + response.status);
      return dailyPage(dailyBars(response.body), q);
    },
    classifyError: error => error instanceof Error && /HTTP 429/.test(error.message) ? 'rate-limited' : undefined,
  };
}
