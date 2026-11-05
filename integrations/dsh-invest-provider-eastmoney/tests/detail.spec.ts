import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { DetailFetchJson, DetailPorts } from 'dsh-invest';
import {
  eastmoneyDetailProvider,
  parseEastmoneyNews,
  resetEastmoneyDetailQueue,
} from '../src/host/detail.ts';

const NOW = Date.parse('2026-11-05T12:00:00+08:00');

function bodyOf(rows: unknown[], hitsTotal = rows.length) {
  return { result: { cmsArticleWebOld: rows }, hitsTotal };
}

function newsRow(index: number) {
  return {
    code: `n${index}`,
    title: `<em>标题</em>${index}`,
    content: `<p>摘要 ${index}</p>`,
    date: '2026-11-05 10:30:00',
    mediaName: '证券时报',
    url: `https://example.com/${index}`,
  };
}

function ports(fetchJson: DetailFetchJson): DetailPorts {
  return { fetchJson, now: () => NOW, warn: () => {} };
}

beforeEach(() => { resetEastmoneyDetailQueue(); });

describe('eastmoney news provider', () => {
  test('解析标题/摘要/来源/时间/URL，pageSize+nextCursor', async () => {
    const mock = vi.fn(async () => ({ status: 200, body: bodyOf([newsRow(1), newsRow(2)], 5) }));
    const fetchJson = mock as unknown as DetailFetchJson;
    const result = await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh', limit: 2 },
      ports(fetchJson),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toHaveLength(2);
    expect(result.data.items[0]).toMatchObject({
      id: 'n1',
      title: '标题1',
      summary: '摘要 1',
      source: '证券时报',
      url: 'https://example.com/1',
      kind: 'news',
    });
    expect(result.data.nextCursor).toBe('2');
    expect(result.asOf).toBe(Date.parse('2026-11-05T10:30:00+08:00'));
    const [url] = mock.mock.calls[0] as unknown as [string];
    expect(decodeURIComponent(url)).toContain('"pageIndex":1');
    expect(decodeURIComponent(url)).toContain('"pageSize":2');
  });

  test('空列表是 ok:true 空 items，不是 error', async () => {
    const fetchJson = vi.fn(async () => ({ status: 200, body: bodyOf([], 0) })) as unknown as DetailFetchJson;
    const result = await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(fetchJson),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toEqual([]);
    expect(result.data.nextCursor).toBeUndefined();
  });

  test('404 → not-covered；429 → rate-limited', async () => {
    const missing = vi.fn(async () => ({ status: 404, body: {} })) as unknown as DetailFetchJson;
    expect(await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(missing),
    )).toMatchObject({ ok: false, code: 'not-covered' });

    resetEastmoneyDetailQueue();
    const limited = vi.fn(async () => ({ status: 429, body: {} })) as unknown as DetailFetchJson;
    expect(await eastmoneyDetailProvider().news!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(limited),
    )).toMatchObject({ ok: false, code: 'rate-limited', retryable: true });
  });

  test('只认沪深 A 股', () => {
    const provider = eastmoneyDetailProvider();
    expect(provider.accepts({ venue: 'tencent', ticker: '600519' })).toBe(true);
    expect(provider.accepts({ venue: 'tencent', ticker: '510300' })).toBe(false);
    expect(provider.accepts({ venue: 'tencent', ticker: '700.HK' })).toBe(false);
  });

  test('东财请求串行：两次调用至少隔 1s', async () => {
    vi.useFakeTimers();
    try {
      const times: number[] = [];
      const fetchJson = vi.fn(async () => {
        times.push(Date.now());
        return { status: 200, body: bodyOf([newsRow(1)]) };
      }) as unknown as DetailFetchJson;
      const provider = eastmoneyDetailProvider();
      const first = provider.news!({ venue: 'tencent', ticker: '600519', locale: 'zh' }, ports(fetchJson));
      const second = provider.news!({ venue: 'tencent', ticker: '600519', locale: 'zh' }, ports(fetchJson));
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(1_500);
      await Promise.all([first, second]);
      expect(times).toHaveLength(2);
      expect((times[1] as number) - (times[0] as number)).toBeGreaterThanOrEqual(1_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('parseEastmoneyNews', () => {
  test('坏行被跳过，URL 只留 http(s)', () => {
    const parsed = parseEastmoneyNews({
      result: { cmsArticleWebOld: [
        { title: '', url: 'https://x' },
        { title: 'ok', content: '', mediaName: '', date: 'bad', url: 'javascript:alert(1)' },
      ] },
      hitsTotal: 1,
    }, NOW);
    expect(parsed.feed.items).toHaveLength(1);
    expect(parsed.feed.items[0]?.url).toBeUndefined();
    expect(parsed.feed.items[0]?.source).toBe('东方财富');
  });
});

describe('eastmoney profile (F10)', () => {
  const survey = {
    jbzl: [{
      SECURITY_NAME_ABBR: '贵州茅台', SECURITY_CODE: '600519', ORG_NAME: '贵州茅台酒股份有限公司',
      TRADE_MARKET: '上海证券交易所', SECURITY_TYPE: '上交所主板A股', EM2016: '食品饮料-白酒',
      INDUSTRYCSRC1: '制造业-酒', REG_ADDRESS: '贵州', ADDRESS: '茅台镇', ORG_WEB: 'www.moutaichina.com',
      ORG_EMAIL: 'x@example.com', ORG_TEL: '0851', CHAIRMAN: '陈华', PRESIDENT: '王莉', SECRETARY: '余思明',
      LEGAL_PERSON: '陈华', EMP_NUM: 34992, REG_CAPITAL: 125008.1601, ORG_PROFILE: '公司简介', BUSINESS_SCOPE: '经营范围',
    }],
    fxxg: [{ FOUND_DATE: '1999-11-20', LISTING_DATE: '2001-08-27', ISSUE_PRICE: 31.39, TOTAL_ISSUE_NUM: 7150,
      AFTER_ISSUE_PE: 23.93, NET_RAISE_FUNDS: 1996000000, OPEN_PRICE: 34.51, CLOSE_PRICE: 35.55, HIGH_PRICE: 37.78,
      TURNOVERRATE: 56.74 }],
  };
  const operations = {
    ssbk: [{ BOARD_NAME: '食品饮料', BOARD_RANK: 1 }, { BOARD_NAME: '白酒', BOARD_RANK: 2 }],
    hxtc: [{ KEYWORD: '茅台酒', MAINPOINT_CONTENT: '主营茅台酒' }],
    zyzb: [{ REPORT_DATE_NAME: '2026三季报', TOTALOPERATEREVE: 133283652508, TOTALOPERATEREVETZ: 1.81,
      PARENTNETPROFIT: 64467425981, PARENTNETPROFITTZ: -0.24, KCFJCXSYJLR: 64324824599, EPSJB: 51.53,
      ROEJQ: 24.47, XSMLL: 89.58, XSJLL: 50.94, ZCFZL: 11.9, MGJYXJJE: 67.24 }],
    yctj_chart: [{ YEAR: 2026, EPS: 66.85, PE: 21.7, PARENT_NETPROFIT: 84000000000, PARENT_NETPROFIT_RATIO: 5.2 }],
    ybzy: [{ publish_time: '2026-11-04', source: '国信证券', em_rating_name: '增持', title: '三季报点评' }],
    zxgg: [{ notice_date: '2026-11-03', title: '第三季度报告' }],
    tszb: [{ INDICATOR_NAME: '53度飞天茅台价格', VALUE: 1822, UNIT: '元', SOURCE: '京东' }],
  };
  const shareholders = {
    gdrs: [{ HOLDER_TOTAL_NUM: 220000, AVG_FREE_SHARES: 5600 }],
    sjkzr: [{ HOLDER_NAME: '茅台集团' }],
    sdltgd: [{ HOLDER_RANK: 1, HOLDER_NAME: '茅台集团', HOLD_NUM: 700000000, FREE_HOLDNUM_RATIO: 55.6, HOLD_NUM_CHANGE: 0 }],
  };
  const business = {
    zygcfx: [{ REPORT_DATE: '2026-09-30', MAINOP_TYPE: '产品', ITEM_NAME: '茅台酒', MAIN_BUSINESS_INCOME: 100000000000, MBI_RATIO: 85, GROSS_RPOFIT_RATIO: 94 }],
    jyps: [{ BUSINESS_REVIEW: '经营评述文本' }],
    zyfw: [{ BUSINESS_SCOPE: '经营范围文本' }],
  };
  const bonus = { fhyx: [{ NOTICE_DATE: '2026-06-20', IMPL_PLAN_PROFILE: '10派300元', ASSIGN_PROGRESS: '实施', EQUITY_RECORD_DATE: '2026-06-25', EX_DIVIDEND_DATE: '2026-06-26' }] };

  function profileFetch(failPath?: string) {
    return vi.fn(async (url: string) => {
      if (failPath !== undefined && url.includes(failPath)) return { status: 500, body: {} };
      if (url.includes('CompanySurvey')) return { status: 200, body: survey };
      if (url.includes('OperationsRequired')) return { status: 200, body: operations };
      if (url.includes('ShareholderResearch')) return { status: 200, body: shareholders };
      if (url.includes('BusinessAnalysis')) return { status: 200, body: business };
      if (url.includes('BonusFinancing')) return { status: 200, body: bonus };
      return { status: 404, body: {} };
    });
  }

  test('15 段：概况/发行/板块/题材/财务/预测/观点/股东/分红/主营/评述/公告/简介/范围/特色', async () => {
    const mock = profileFetch();
    const result = await eastmoneyDetailProvider().profile!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      { ...ports(mock as unknown as DetailFetchJson) },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.title).toBe('贵州茅台');
    expect(result.data.sections.length).toBe(15);
    const ids = result.data.sections.map((one) => one.id);
    expect(ids).toEqual(expect.arrayContaining(['overview', 'ipo', 'sectors', 'themes', 'financials', 'forecast', 'opinions', 'shareholders', 'dividends', 'business', 'review', 'notices', 'profile', 'scope', 'features']));
    const financials = result.data.sections.find((one) => one.id === 'financials');
    expect(financials?.kind).toBe('table');
    expect(result.data.sections.find((one) => one.id === 'overview')?.kind).toBe('facts');
    expect(result.data.warnings).toBeUndefined();
  });

  test('可选段失败 → ok + warnings；公司概况失败 → error', async () => {
    const optional = await eastmoneyDetailProvider().profile!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(profileFetch('OperationsRequired') as unknown as DetailFetchJson),
    );
    expect(optional.ok).toBe(true);
    if (optional.ok) {
      expect(optional.data.warnings?.length).toBeGreaterThan(0);
      expect(optional.data.sections.some((one) => one.id === 'overview')).toBe(true);
    }

    resetEastmoneyDetailQueue();
    const required = await eastmoneyDetailProvider().profile!(
      { venue: 'tencent', ticker: '600519', locale: 'zh' },
      ports(profileFetch('CompanySurvey') as unknown as DetailFetchJson),
    );
    expect(required).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
  });
});
