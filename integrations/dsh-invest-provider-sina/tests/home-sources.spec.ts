/**
 * 首页第二源：新闻、资金流三榜、行业板块的解析、适配与 dataset 读路径。
 *
 * @module tests/home-sources
 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import {
  parseMoneyFlow,
  parseNewsRoll,
  parseSectorBoards,
  shanghaiStampOf,
} from '../src/host/home-sources.ts';
import {
  aShareGainersOf,
  losersOf,
  netOutflowOf,
  sectorIndustryOf,
} from '../src/host/rankings.ts';
import {
  SINA_A_SHARE_INFLOW_DATASET,
  SINA_A_SHARE_LOSERS_DATASET,
  SINA_A_SHARE_OUTFLOW_DATASET,
  SINA_NEWS_ROLL_DATASET,
  SINA_SECTOR_BOARDS_DATASET,
} from '../src/shared/datasets.ts';
import { homeSourceDatasets } from '../src/host/home-sources.ts';

/** 一帧新闻。 */
const NEWS_BODY = {
  result: {
    data: [
      {
        docid: 'comos:1',
        title: '沪指午后翻红',
        ctime: '1796700474',
        intro: '银行与券商走强。',
        url: 'https://finance.sina.com.cn/a.shtml',
      },
      { docid: 'comos:2', title: '无摘要的一条', mtime: '1796700000', summary: '' },
      { title: '缺 id 的行', ctime: '1796700000' },
    ],
  },
};

/** 一帧资金流；含 ETF 与缺字段的行。 */
const FLOW_BODY = [
  {
    symbol: 'sh603893', name: '瑞芯微', trade: '243.06', changeratio: '0.100018',
    amount: '3620291132', netamount: '1094273824.9', ratioamount: '0.302261',
  },
  {
    symbol: 'sh511360', name: '短融ETF', trade: '114.27', changeratio: '-0.001',
    amount: '18357478606', netamount: '-5973733552', ratioamount: '-0.325411',
  },
  {
    symbol: 'sz000001', name: '平安银行', trade: '12.34', changeratio: '-0.05',
    amount: '1000', netamount: '-500', ratioamount: '-0.5',
  },
  { symbol: 'sz000002', name: '缺净额', trade: '10' },
];

/** 行业板块：GBK 解码后的文本（名称在这里已是 UTF-8）。 */
const SECTOR_TEXT = 'var S_Finance_bankuai_sinaindustry = {'
  + '"new_blhy":"new_blhy,玻璃行业,19,12.59,0.27,2.2128,205664946,3035201863,sh603601,4.748,7.060,0.320,旗滨集团",'
  + '"new_bdt":"new_bdt,半导体,100,30.1,-0.2,-1.5,1000,2000,sh688001,50,1.2,-0.1,中芯国际"'
  + '};';

describe('滚动新闻', () => {
  it('docid/标题/北京时间/摘要/原文地址', () => {
    const payload = parseNewsRoll(NEWS_BODY);
    expect(payload.items).toHaveLength(2);
    expect(payload.items[0]).toEqual({
      id: 'comos:1',
      title: '沪指午后翻红',
      time: shanghaiStampOf(1796700474),
      summary: '银行与券商走强。',
      url: 'https://finance.sina.com.cn/a.shtml',
    });
    expect(payload.items[1]?.summary).toBe('');
  });

  it('结构不对时抛 upstream-error', () => {
    expect(() => parseNewsRoll({})).toThrow(/result/);
    expect(() => parseNewsRoll({ result: { data: 'no' } })).toThrow(/data/);
  });
});

describe('A 股资金流', () => {
  it('过滤 ETF/债券，比例折成百分数', () => {
    const payload = parseMoneyFlow(FLOW_BODY, 4);
    expect(payload.rows.map((one) => one.ticker)).toEqual(['603893', '000001']);
    const first = payload.rows[0]!;
    expect(first.changePct).toBeCloseTo(10.0018);
    expect(first.netPct).toBeCloseTo(30.2261);
    expect(first.netAmount).toBe(1094273824.9);
  });

  it('一行都解析不出时抛 upstream-error', () => {
    expect(() => parseMoneyFlow([{ symbol: 'sh511360', name: 'ETF' }], 1)).toThrow(/接口可能已变/);
    expect(() => parseMoneyFlow({ __ERROR: 1 }, 1)).toThrow(/错误/);
  });
});

describe('行业板块', () => {
  it('按涨跌幅降序，取名称/领涨股/成交额', () => {
    const payload = parseSectorBoards(SECTOR_TEXT, 10);
    expect(payload.rows.map((one) => one.name)).toEqual(['玻璃行业', '半导体']);
    expect(payload.rows[0]).toMatchObject({ code: 'new_blhy', changePct: 2.2128, leader: '旗滨集团' });
    expect(payload.rows[1]?.amount).toBe(2000);
  });
});

describe('适配器', () => {
  it('热门股票复用涨幅榜映射：code→ticker、amount→turnover', () => {
    const payload = aShareGainersOf({
      rows: [{ code: '600519', name: '贵州茅台', price: 1500, changePct: 1.2, amount: 1e9 }],
    });
    expect(payload.rows[0]).toMatchObject({
      ticker: '600519', name: '贵州茅台', price: 1500, changePct: 1.2, turnover: 1e9,
    });
  });

  it('跌幅榜与净流出榜把 rows 换成本场景的键', () => {
    const rows = [{ ticker: '000001' }];
    expect(losersOf({ rows })).toEqual({ losers: rows });
    expect(netOutflowOf({ rows })).toEqual({ netOutflow: rows });
  });

  it('行业热点补出 industry 数组', () => {
    const rows = [{ code: 'new_blhy', name: '玻璃行业', changePct: 1 }];
    expect(sectorIndustryOf({ rows })).toEqual({ industry: rows, unavailable: [] });
  });
});

/** 一个只回 fixture 的出站替身。 */
function fetchOf(handler: (url: string) => { readonly status?: number; readonly body?: unknown; readonly bytes?: Uint8Array }) {
  return async (url: string) => {
    const { status = 200, body, bytes } = handler(url);
    return { status, body, bytes };
  };
}

function provider(id: string, handler: (url: string) => { readonly status?: number; readonly body?: unknown; readonly bytes?: Uint8Array }): DatasetProvider {
  const found = homeSourceDatasets({ fetch: fetchOf(handler) as never }).find((one) => one.id === id);
  if (found === undefined) throw new Error(`没有 dataset ${id}`);
  return found;
}

function read(one: DatasetProvider, params: Record<string, unknown>): Promise<unknown> {
  const ctx: DatasetReadContext = { params, port: {} as EgressPort, signal: new AbortController().signal };
  return one.read(ctx);
}

describe('dataset 读路径', () => {
  it('新闻：num 走 limit，最多 50 条', async () => {
    let seen = '';
    const payload = await read(provider(SINA_NEWS_ROLL_DATASET, (url) => {
      seen = url;
      return { body: NEWS_BODY };
    }), { limit: 5 });
    expect(seen).toContain('num=5');
    expect((payload as { items: unknown[] }).items).toHaveLength(2);
  });

  it('资金流三榜各用自己的 sort/asc', async () => {
    const urls: string[] = [];
    const body = [{
      symbol: 'sz000001', name: '平安银行', trade: '12.34', changeratio: '-0.05',
      amount: '1000', netamount: '-500', ratioamount: '-0.5',
    }];
    for (const id of [SINA_A_SHARE_LOSERS_DATASET, SINA_A_SHARE_INFLOW_DATASET, SINA_A_SHARE_OUTFLOW_DATASET]) {
      await read(provider(id, (url) => { urls.push(url); return { body }; }), { limit: 10 });
    }
    expect(urls[0]).toContain('sort=changeratio&asc=1');
    expect(urls[1]).toContain('sort=netamount&asc=0');
    expect(urls[2]).toContain('sort=netamount&asc=1');
  });

  it('行业板块：二进制响应按 GBK 解码后再解析', async () => {
    const text = SECTOR_TEXT.replaceAll('玻璃行业', 'Glass');
    const bytes = new TextEncoder().encode(text);
    const payload = await read(provider(SINA_SECTOR_BOARDS_DATASET, () => ({ bytes })), { limit: 10 });
    expect((payload as { rows: Array<{ name: string }> }).rows[0]?.name).toBe('Glass');
  });
});
