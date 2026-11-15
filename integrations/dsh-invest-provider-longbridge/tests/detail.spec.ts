import { describe, expect, test } from 'vitest';
import type { DetailFetchJson, DetailPorts } from 'dsh-invest';
import {
  longbridgeDetailProvider,
  type LongbridgeDetailOptions,
} from '../src/host/detail.ts';
import { longbridgeDetailFacet } from '../src/index.ts';
import type { Call } from './helpers.ts';

const NOW = Date.parse('2026-11-06T10:00:00+08:00');

/** 三项齐全的 Legacy 凭据(值不进断言之外的任何地方)。 */
const ENV: Readonly<Record<string, string>> = {
  LONGBRIDGE_APP_KEY: 'key-1',
  LONGBRIDGE_APP_SECRET: 'secret-1',
  LONGBRIDGE_ACCESS_TOKEN: 'token-1',
};

function ports(fetchJson: DetailFetchJson): DetailPorts {
  return { fetchJson, now: () => NOW, warn: () => {} };
}

/** 网关信封。 */
function envelope(data: unknown): unknown {
  return { code: 0, message: '', data };
}

function providerOf(options: LongbridgeDetailOptions = {}) {
  return longbridgeDetailProvider({ env: ENV, now: () => NOW, ...options });
}

/** 按路径分派的假出站面,并记录调用。 */
function fakeFetch(routes: Record<string, unknown>, options: { status?: number } = {}) {
  const calls: Call[] = [];
  const fetchJson = (async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    calls.push({
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: init?.headers ?? {},
      body: init?.body,
    });
    for (const [path, body] of Object.entries(routes)) {
      if (new URL(url).pathname === path) {
        return { status: options.status ?? 200, body };
      }
    }
    throw new Error(`没有为 ${url} 准备响应`);
  }) as unknown as DetailFetchJson;
  return { fetchJson, calls };
}

/** 一条五档。 */
function level(position: number, price: string, volume: string) {
  return { position, price, volume, order_num: '1' };
}

/** `/quote/quotes` 的响应体。 */
function quotesBody(overrides: Record<string, unknown> = {}): unknown {
  return envelope({
    secu_quote: [{
      symbol: '700.HK',
      last_done: '319.8',
      prev_close: '318.0',
      open: '318.2',
      high: '321.0',
      low: '317.6',
      // 上游是 Unix 秒。
      timestamp: Math.floor(Date.parse('2026-11-06T15:59:00+08:00') / 1000),
      volume: '12345600',
      turnover: '3933000000',
      trade_status: 0,
      ...overrides,
    }],
  });
}

const DEPTH_BODY = envelope({
  symbol: '700.HK',
  ask: [level(1, '320.2', '1000'), level(2, '320.4', '2000')],
  bid: [level(1, '319.6', '1500')],
});

describe('longbridge:stock accepts', () => {
  const provider = providerOf();

  test('认港股/美股/新加坡,大小写与前缀都不影响', () => {
    expect(provider.accepts({ venue: 'longbridge', ticker: '700.HK' })).toBe(true);
    expect(provider.accepts({ venue: 'longbridge', ticker: 'aapl.us' })).toBe(true);
    expect(provider.accepts({ venue: 'LONGBRIDGE', ticker: 'D05.SG' })).toBe(true);
    expect(provider.accepts({ venue: 'longbridge', ticker: 'LONGBRIDGE.HOST:700.HK' })).toBe(true);
  });

  test('不认 A 股代码、别的 venue、与不认识的市场后缀', () => {
    expect(provider.accepts({ venue: 'longbridge', ticker: '600519' })).toBe(false);
    expect(provider.accepts({ venue: 'tencent', ticker: '700.HK' })).toBe(false);
    expect(provider.accepts({ venue: 'longbridge', ticker: '0700.SH' })).toBe(false);
    expect(provider.accepts({ venue: 'longbridge', ticker: '' })).toBe(false);
  });
});

describe('longbridge:stock depth', () => {
  test('五档/最新价/昨收/时间与时区', async () => {
    const { fetchJson, calls } = fakeFetch({
      '/quote/depth': DEPTH_BODY,
      '/quote/quotes': quotesBody(),
    });
    const result = await providerOf().depth!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.asks).toEqual([
      { price: 320.2, volume: 1000 },
      { price: 320.4, volume: 2000 },
    ]);
    expect(result.data.bids).toEqual([{ price: 319.6, volume: 1500 }]);
    expect(result.data).toMatchObject({
      last: 319.8,
      prevClose: 318,
      open: 318.2,
      high: 321,
      low: 317.6,
      volume: 12345600,
      turnover: 3933000000,
      currency: 'HKD',
      timezone: 'Asia/Hong_Kong',
    });
    expect(result.data.change).toBeCloseTo(1.8, 6);
    expect(result.data.changePct).toBeCloseTo(0.566, 3);
    // 数据点是行情时间,不是取数时间。
    expect(result.asOf).toBe(Date.parse('2026-11-06T15:59:00+08:00'));

    expect(calls.map((call) => new URL(call.url).pathname).sort())
      .toEqual(['/quote/depth', '/quote/quotes']);
    for (const call of calls) {
      expect(call.method).toBe('POST');
      // 走宿主凭据缝:签名头由 rest.ts 生成,值不落进 URL。
      expect(call.headers['x-api-key']).toBe('key-1');
      expect(call.headers['x-api-signature']).toBeTruthy();
      expect(call.url).not.toContain('secret-1');
    }
    expect(JSON.parse(calls.find((call) => call.url.includes('/quote/depth'))!.body!))
      .toEqual({ symbol: '700.HK' });
    expect(JSON.parse(calls.find((call) => call.url.includes('/quote/quotes'))!.body!))
      .toEqual({ symbol: ['700.HK'] });
  });

  test('美股用美东时区与美元', async () => {
    const { fetchJson } = fakeFetch({
      '/quote/depth': envelope({ symbol: 'AAPL.US', ask: [], bid: [] }),
      '/quote/quotes': envelope({
        secu_quote: [{ symbol: 'AAPL.US', last_done: '270.1', prev_close: '269.0', open: '269.5', high: '271', low: '268.8', timestamp: 1_760_000_000, volume: '100', turnover: '27010' }],
      }),
    });
    const result = await providerOf().depth!({
      venue: 'longbridge', ticker: 'AAPL.US', locale: 'en',
    }, ports(fetchJson));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.timezone).toBe('America/New_York');
    expect(result.data.currency).toBe('USD');
    expect(result.data.asks).toEqual([]);
    expect(result.data.bids).toEqual([]);
    expect(result.asOf).toBe(1_760_000_000 * 1000);
  });

  test('缺档不补 0,零价/零量的一档直接丢掉', async () => {
    const { fetchJson } = fakeFetch({
      '/quote/depth': envelope({
        symbol: '700.HK',
        ask: [level(1, '0', '0'), level(3, '320.4', '200')],
        bid: [],
      }),
      '/quote/quotes': quotesBody(),
    });
    const result = await providerOf().depth!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.asks).toEqual([{ price: 320.4, volume: 200 }]);
    expect(result.data.bids).toEqual([]);
  });

  test('五档为空但快照在:返回空数组 + note,不是错误', async () => {
    const { fetchJson } = fakeFetch({
      '/quote/depth': envelope({ symbol: '700.HK', ask: [], bid: [] }),
      '/quote/quotes': quotesBody(),
    });
    const result = await providerOf().depth!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.last).toBe(319.8);
    expect(result.data.note).toBeTruthy();
  });

  test('429 折成 rate-limited,可重试', async () => {
    const fetchJson = (async () => ({ status: 429, body: { message: 'too many' } })) as unknown as DetailFetchJson;
    const result = await providerOf().depth!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result).toMatchObject({ ok: false, code: 'rate-limited', retryable: true });
  });

  test('上游 500 折成 upstream-error,可重试;不抛', async () => {
    const fetchJson = (async () => ({ status: 500, body: {} })) as unknown as DetailFetchJson;
    const result = await providerOf().depth!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result).toMatchObject({ ok: false, code: 'upstream-error', retryable: true });
  });

  test('认不了的标的返回 not-covered,且不发请求', async () => {
    const { fetchJson, calls } = fakeFetch({});
    const result = await providerOf().depth!({
      venue: 'longbridge', ticker: '600519', locale: 'zh',
    }, ports(fetchJson));
    expect(result).toMatchObject({ ok: false, code: 'not-covered' });
    expect(calls).toHaveLength(0);
  });

  test('缺凭据 → unavailable,message 指路环境变量,不抛也不发请求', async () => {
    const { fetchJson, calls } = fakeFetch({});
    const result = await longbridgeDetailProvider({ env: {}, now: () => NOW }).depth!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result).toMatchObject({ ok: false, code: 'unavailable' });
    if (result.ok) return;
    expect(result.message).toContain('LONGBRIDGE_APP_KEY');
    expect(calls).toHaveLength(0);
  });
});

describe('longbridge:stock news', () => {
  const NEWS_BODY = envelope({
    items: [
      {
        id: 'n-2',
        title: '腾讯控股回购',
        description: '公司公告回购 100 万股。',
        url: 'https://longbridge.com/news/2',
        published_at: '1762390000',
        comments_count: 0,
        likes_count: 0,
        shares_count: 0,
      },
      {
        id: 'n-1',
        title: '旧闻',
        description: '',
        url: 'javascript:alert(1)',
        published_at: '1762300000',
      },
    ],
  });

  test('标题/摘要/时间/可读外链,来源是本平台', async () => {
    const { fetchJson, calls } = fakeFetch({ '/v1/content/700.HK/news': NEWS_BODY });
    const result = await providerOf().news!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toHaveLength(2);
    expect(result.data.items[0]).toMatchObject({
      id: 'n-2',
      title: '腾讯控股回购',
      summary: '公司公告回购 100 万股。',
      source: '长桥',
      url: 'https://longbridge.com/news/2',
      publishedAt: 1_762_390_000_000,
      kind: 'news',
    });
    // 非 http(s) 外链直接丢掉,不把它交给面板。
    expect(result.data.items[1]!.url).toBeUndefined();
    expect(result.asOf).toBe(1_762_390_000_000);
    expect(calls[0]!.url).toContain('/v1/content/700.HK/news');
    expect(calls[0]!.method).toBe('GET');
  });

  test('limit 截断,cursor 不出现在契约里', async () => {
    const { fetchJson } = fakeFetch({ '/v1/content/700.HK/news': NEWS_BODY });
    const result = await providerOf().news!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh', limit: 1,
    }, ports(fetchJson));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toHaveLength(1);
    expect(result.data.nextCursor).toBeUndefined();
  });

  test('空列表是 ok:true 空 items', async () => {
    const { fetchJson } = fakeFetch({ '/v1/content/700.HK/news': envelope({ items: [] }) });
    const result = await providerOf().news!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items).toEqual([]);
  });
});

describe('longbridge:stock profile', () => {
  const PROFILE_BODY = envelope({
    name: '腾讯控股',
    company_name: '腾讯控股有限公司',
    founded: '1998-11-11',
    listing_date: '2004-06-16',
    market: '香港交易所',
    region: 'HK',
    address: '开曼群岛',
    office_address: '深圳市南山区',
    website: 'https://www.tencent.com',
    issue_price: '3.70',
    shares_offered: '420160000',
    chairman: '马化腾',
    secretary: '劉熾平',
    audit_inst: '罗兵咸永道',
    category: '资讯科技业',
    year_end: '12 月 31 日',
    employees: '105000',
    Phone: '+86 755 8601 3388',
    fax: '',
    email: 'ir@tencent.com',
    legal_repr: '马化腾',
    manager: '马化腾',
    zip_code: '518057',
    ticker: '00700',
    icon: 'https://example.com/icon.png',
  });

  test('公司名/上市日/联系方式都进 facts,空字段不占一行', async () => {
    const { fetchJson, calls } = fakeFetch({ '/v1/quote/comp-overview': PROFILE_BODY });
    const result = await providerOf().profile!({
      venue: 'longbridge', ticker: '700.HK', locale: 'zh',
    }, ports(fetchJson));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const document = result.data;
    expect(document.title).toBe('腾讯控股');
    expect(document.subtitle).toContain('700.HK');
    const facts = document.sections.flatMap((section) => section.kind === 'facts' ? section.facts : []);
    const byLabel = new Map(facts.map((fact) => [fact.label, fact.value]));
    expect(byLabel.get('公司全称')).toBe('腾讯控股有限公司');
    expect(byLabel.get('上市日期')).toBe('2004-06-16');
    expect(byLabel.get('公司网址')).toBe('https://www.tencent.com');
    expect(byLabel.get('董事长')).toBe('马化腾');
    // 空字符串不占一行。
    expect(byLabel.has('传真')).toBe(false);
    // updatedAt 没有上游时间戳,用取数时刻。
    expect(result.asOf).toBe(NOW);
    expect(calls[0]!.url).toContain('/v1/quote/comp-overview');
    expect(calls[0]!.url).toContain('symbol=700.HK');
  });

  test('上游没有这只票(404)→ not-covered', async () => {
    const fetchJson = (async () => ({ status: 404, body: {} })) as unknown as DetailFetchJson;
    const result = await providerOf().profile!({
      venue: 'longbridge', ticker: 'AAPL.US', locale: 'zh',
    }, ports(fetchJson));
    expect(result).toMatchObject({ ok: false, code: 'not-covered' });
  });
});

describe('longbridge detail 切面的凭据透传', () => {
  test('facet 收到的工作区凭据能一路到签名头（不丢 DetailPorts.credentials）', async () => {
    const facet = longbridgeDetailFacet();
    const { fetchJson, calls } = fakeFetch({
      '/quote/depth': DEPTH_BODY,
      '/quote/quotes': quotesBody(),
    });
    const port: DetailPorts = {
      fetchJson,
      now: () => NOW,
      warn: () => {},
      credentials: { appKey: 'facet-key', appSecret: 'facet-secret', accessToken: 'facet-token' },
    };

    const result = await facet.depth!({ venue: 'longbridge', ticker: '700.HK', locale: 'zh' }, port);

    expect(result.ok).toBe(true);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.headers['x-api-key']).toBe('facet-key');
      expect(call.headers['authorization']).toBe('facet-token');
      expect(call.headers['x-api-signature']).toMatch(/^HMAC-SHA256 /);
    }
  });
});
