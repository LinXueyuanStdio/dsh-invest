import { describe, expect, it, vi } from 'vitest';
import type { EgressPort, ExecutorScope, InvestHostCtx } from 'dsh-invest';
import { describeVenue } from 'dsh-invest/testing';
import { loadCcxtNamespace } from '../src/host/discovery.ts';
import { predictionManifests } from '../src/host/prediction.ts';
import { exchangeIdOfVenue } from '../src/shared/descriptor.ts';

const ccxt = await loadCcxtNamespace();
const configs: string[] = [];
const warnings: string[] = [];
const manifests = predictionManifests(ccxt, undefined, (id) => configs.push(id), (message) => warnings.push(message));
const ids = ['binance', 'hyperliquid', 'kalshi', 'limitless', 'myriad', 'opinion', 'polymarket', 'predictfun', 'sxbet'];
const find = (id: string) => manifests.find((m) => m.id === `ccxt.prediction.${id}`)!;

describe('安装的 CCXT 预测市场', () => {
  it('所有预测源都可发现，和普通源、原生源的身份分开', () => {
    expect(warnings).toEqual([]);
    expect(manifests.map((m) => m.id)).toEqual(expect.arrayContaining(ids.map((id) => `ccxt.prediction.${id}`)));
    for (const manifest of manifests) {
      expect(exchangeIdOfVenue(manifest.id)).toBeUndefined();
      expect(manifest.assetClass).toBe('prediction');
      expect(manifest.markets.map((m) => m.family)).toEqual(['prediction']);
      expect(manifest.facets.catalog).toBeDefined();
      expect(manifest.facets.quote?.caps.batch).toBe(1);
      const execution = manifest.facets.execution!;
      expect(execution.caps.modes).toEqual(manifest.facets.history ? ['paper', 'live'] : ['live']);
      expect(execution.adapter?.executorIds).toContain(`live:${manifest.id}:prediction`);
      const live = execution.createIn!('live', 'prediction', { now: Date.now } as ExecutorScope);
      expect(live.orderTypes).toEqual(['limit', 'market']);
      expect(live.liveMarketOrder).toBeDefined();
      expect(execution.caps.methods).toEqual(expect.arrayContaining(['createOrder', 'cancelOrder', 'fetchPositions']));
      expect(execution.caps.methods.includes('fetchBalance')).toBe(!/\.(predictfun|limitless)$/.test(manifest.id));
      expect(execution.credential.length).toBeGreaterThan(0);
      expect(execution.credential.every((field) => field.env?.includes('_LIVE_'))).toBe(true);
    }
    expect(find('kalshi').facets.history?.caps.timeframes).toEqual(['1m', '1h', '1d']);
    for (const id of ['predictfun', 'sxbet', 'binance']) expect(find(id).facets.history).toBeUndefined();
    expect(configs).toEqual(['prediction-binance', 'prediction-predictfun']);
  });

  for (const manifest of manifests) {
    it(`${manifest.id} 通过宿主契约校验`, async () => {
      for (const check of describeVenue(manifest, { existing: [{ id: 'polymarket', markets: [] }, { id: 'kalshi', markets: [] }] })) {
        await check.run();
      }
    });
  }

  it('真实 Hyperliquid 适配器通过宿主出站读取两个结果、单结果报价和 K 线', async () => {
    const { id: venue, facets } = find('hyperliquid');
    const requests: string[] = [];
    const start = 1_704_286_800_000;
    const port: EgressPort = {
      async fetchJson(url, init) {
        expect(url).toBe('https://api.hyperliquid.xyz/info');
        const request = JSON.parse(init!.body!);
        requests.push(request.type);
        if (request.type === 'outcomeMeta') return { status: 200, body: { outcomes: [{
          outcome: 1, name: 'Recurring', sideSpecs: [{ name: 'Yes' }, { name: 'No' }],
          description: 'class:priceBinary|underlying:BTC|expiry:20260513-0300|targetPrice:81023|period:1d',
        }] } };
        if (request.type === 'l2Book') {
          expect(request.coin).toBe('#11');
          return { status: 200, body: { coin: '#11', levels: [[{ px: '0.44', sz: '2' }], [{ px: '0.46', sz: '3' }]], time: start } };
        }
        expect(request.req).toMatchObject({ coin: '#10', interval: '1m', endTime: start + 60_000 });
        return { status: 200, body: [start, start + 60_000].map((t) => ({
          t, o: '0.44', h: '0.47', l: '0.43', c: '0.45', v: '1234.5',
        })) };
      },
    };
    const rows = await facets.catalog!.list('prediction', port);
    expect(rows.map((row) => row.ticker)).toEqual(['BTC_ABOVE_81023_20260513:YES', 'BTC_ABOVE_81023_20260513:NO']);
    expect(rows[1]).toMatchObject({ type: 'prediction', outcomeIndex: 1, mintick: 0.00001 });
    const target = { venue, ticker: rows[1]!.ticker };
    const quote = await facets.quote!.quote([target], port);
    expect(quote.rows[0]?.price).toBeCloseTo(0.45);
    const page = await facets.history!.fetch({
      series: { venue, family: 'prediction', symbol: rows[0]!.ticker, timeframe: '1m' },
      to: start + 60_000, limit: 1,
    }, port);
    expect(page.bars).toEqual([{ eventTime: start + 60_000, open: 0.44, high: 0.47, low: 0.43, close: 0.45, volume: 1234.5 }]);
    expect(requests).toEqual(['outcomeMeta', 'l2Book', 'candleSnapshot']);
  });

  it('缺少行情凭据时保留注册并停止出站', async () => {
    const fetchJson = vi.fn();
    for (const id of ['binance', 'predictfun']) {
      await expect(find(id).facets.catalog!.list('prediction', { fetchJson })).rejects.toMatchObject({ code: 'unconfigured' });
    }
    expect(fetchJson).not.toHaveBeenCalled();
  });
});

it('行情配置只读专用凭据，密钥变化后替换客户端，过滤已结算和无效结果', async () => {
  let apiKey = 'key1';
  const keys: string[] = [];
  const credentials = { resolve: async (ref: string) => ({ value: ref.endsWith('_KEY') ? apiKey : 'secret' }) } as InvestHostCtx['invest']['credentials'];
  class Fake {
    has = { fetchTicker: true };
    constructor(readonly options: Record<string, unknown>) {}
    async loadMarkets() {
      expect(this.options['secret']).toBe('secret');
      keys.push(String(this.options['apiKey']));
      return {
        closed: { resolved: true, outcomes: [{ outcome: 'CLOSED:YES' }] },
        live: { id: 'a', info: { question: 'Question?' }, outcomes: [
          { outcome: 'LIVE:A', label: 'A', price: 0 }, { outcome: 'LIVE:B', active: false }, { outcome: 'LIVE:A' },
        ] },
      };
    }
    async fetchTicker(outcome: string) {
      if (outcome === 'LIVE:B') throw Object.assign(new Error(), { name: 'BadSymbol' });
      return { last: 0 };
    }
  }
  const [manifest] = predictionManifests({ prediction: { exchanges: ['binance'], binance: Fake } }, credentials, vi.fn(), vi.fn());
  const port = { fetchJson: vi.fn() };
  const rows = await manifest!.facets.catalog!.list('prediction', port);
  expect(rows).toMatchObject([{ ticker: 'LIVE:A', description: 'Question? · A', price: 0 }]);
  apiKey = 'key2';
  const targets = ['LIVE:A', 'LIVE:B'].map((ticker) => ({ venue: manifest!.id, ticker }));
  const result = await manifest!.facets.quote!.quote(targets, port);
  expect(result).toMatchObject({ rows: [{ ticker: 'LIVE:A', price: 0 }], missing: [targets[1]] });
  expect(keys).toEqual(['key1', 'key2']);
});

it('Kalshi 启动时排除组合市场，NO 的高低价与 YES 互补', async () => {
  const { facets, id: venue } = find('kalshi');
  const at = Date.UTC(2026, 0, 1);
  const urls: string[] = [];
  const port: EgressPort = {
    async fetchJson(url) {
      urls.push(url);
      if (url.includes('candlesticks')) return { status: 200, body: { candlesticks: [{
        end_period_ts: at / 1000 + 3600, volume_fp: '20',
        price: { open_dollars: '0.25', high_dollars: '0.75', low_dollars: '0.125', close_dollars: '0.5' },
      }] } };
      return { status: 200, body: { markets: [{
        ticker: 'KXTEST-26-ABC', event_ticker: 'KXTEST-26', title: 'Test event', status: 'active',
      }] } };
    },
  };
  const rows = await facets.catalog!.list('prediction', port);
  expect(urls[0]).toContain('mve_filter=exclude');
  const symbol = rows.find((row) => row.ticker.endsWith(':NO'))!.ticker;
  const page = await facets.history!.fetch({
    series: { venue, family: 'prediction', timeframe: '1h', symbol }, from: at, to: at + 3600_000,
  }, port);
  expect(page.bars).toEqual([{ eventTime: at, open: 0.75, high: 0.875, low: 0.25, close: 0.5, volume: 20 }]);
});

it('Polymarket 用结果 token 读 Data API，按窗口右端切片并按时间聚合', async () => {
  const { facets, id: venue } = find('polymarket');
  const at = Date.UTC(2026, 0, 1);
  const urls: URL[] = [];
  const port: EgressPort = {
    async fetchJson(url) {
      urls.push(new URL(url));
      if (url.includes('/events?')) return { status: 200, body: [{
        id: '1', slug: 'election', title: 'Election', markets: [{
          id: '2', conditionId: 'abc', slug: 'candidate', question: 'Who wins?', active: true,
          outcomes: '["Yes","No"]', clobTokenIds: '["123","456"]', outcomePrices: '["0.4","0.6"]',
        }],
      }] };
      return { status: 200, body: { data: [
        { timestamp: at / 1000 + 120, price: '0.55' }, { timestamp: at / 1000, price: '0.6' },
      ] } };
    },
  };
  const rows = await facets.catalog!.list('prediction', port);
  expect(rows[1]).toMatchObject({ price: 0.6, description: 'Who wins? · No' });
  const page = await facets.history!.fetch({
    series: { venue, family: 'prediction', timeframe: '1h', symbol: rows[1]!.ticker }, to: at + 3600_000, limit: 500,
  }, port);
  const request = urls.at(-1)!;
  expect(request.origin + request.pathname).toBe('https://data-api.polymarket.com/v2/prices-history');
  expect(request.searchParams.get('tokenId')).toBe('456');
  expect(Number(request.searchParams.get('start'))).toBe((at + 3600_000) / 1000 - 15 * 86400);
  expect(page.bars).toMatchObject([{ eventTime: at, open: 0.6, close: 0.55 }]);
});

it('需认证的两个适配器分别用专用 Key，拒绝时不回传上游的敏感错误', async () => {
  const refs: string[] = [];
  const credentials = {
    async resolve(ref: string) {
      refs.push(ref);
      return { value: 'test-only-value' };
    },
  } as InvestHostCtx['invest']['credentials'];
  const venues = predictionManifests(ccxt, credentials, vi.fn(), vi.fn());
  for (const [id, header] of [['binance', 'X-MBX-APIKEY'], ['predictfun', 'x-api-key']] as const) {
    const venue = venues.find((one) => one.id === `ccxt.prediction.${id}`)!;
    const fetchJson = vi.fn<EgressPort['fetchJson']>(async () => ({ status: 401, body: { message: 'test-only-value' } }));
    await expect(venue.facets.catalog!.list('prediction', { fetchJson })).rejects.toMatchObject({
      code: 'unauthorized', message: expect.not.stringContaining('test-only-value'),
    });
    expect(fetchJson.mock.calls[0]?.[1]?.headers?.[header]).toBe('test-only-value');
  }
  expect(refs).toEqual(['CCXT_PREDICTION_BINANCE_API_KEY', 'CCXT_PREDICTION_BINANCE_API_SECRET', 'CCXT_PREDICTION_PREDICTFUN_API_KEY']);
});

it('无交易且无挂单时返回 missing，不把缺失的概率当作零', async () => {
  class EmptyBook {
    has = { fetchTicker: true };
    async loadMarkets() { return {}; }
    async fetchTicker() { return { last: undefined, bid: undefined, ask: undefined }; }
  }
  const [venue] = predictionManifests({ prediction: { exchanges: ['sxbet'], sxbet: EmptyBook } }, undefined, vi.fn(), vi.fn());
  const target = { venue: venue!.id, ticker: 'GAME:HOME' };
  expect(await venue!.facets.quote!.quote([target], { fetchJson: vi.fn() })).toMatchObject({
    rows: [], missing: [target],
  });
});
