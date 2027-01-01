/** 2027-01-01 会话 2a79476d 的研究链。仅模拟底层网络，经过正式动作、broker、读取器与 provider。 */
import { expect, it, onTestFinished, vi } from 'vitest';
import { createDatasetGate } from '../../../../../integrations/dsh-invest-provider-binance/src/host/dataset-http.ts';
import { instrumentDatasets } from '../../../../../integrations/dsh-invest-provider-binance/src/host/instrument-context.ts';
import sample from '../../../../../integrations/dsh-invest-provider-binance/tests/fixtures/tsla-usdm.json';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { invoke } from '../../../src/host/actions/tool.ts';
import { createActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerCatalogActions } from '../../../src/host/catalog/actions.ts';
import { registerResourceActions } from '../../../src/host/data/resources.ts';
import { registerDataSearch } from '../../../src/host/data/search.ts';
import { readUnderlyings } from '../../../src/host/data/underlyings.ts';
import { registerDetailActions } from '../../../src/host/detail/actions.ts';
import { createDetailService } from '../../../src/host/detail/service.ts';
import { createDatasetReader } from '../../../src/host/invest/datasets/read.ts';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { createSceneRuntime } from '../../../src/host/invest/scenes/runtime.ts';
import { createSceneStatsStore } from '../../../src/host/invest/scenes/stats.ts';
import { registerTradingActions } from '../../../src/host/trading/actions.ts';
import { registerExecutorBridgeActions } from '../../../src/host/trading/executor-actions.ts';
import { registerQuoteActions } from '../../../src/host/quotes/actions.ts';
import { instrumentRefKey } from '../../../src/shared/invest/identity.ts';
import { createTestDetails } from '../../helpers/detail-catalog.ts';

const tsla = { venue: 'binance', market: 'linear-usdt', ticker: 'TSLA/USDT:USDT' };

function setup() {
  const registry = createActionRegistry();
  const runtime = createInvestRuntime();
  const stats = createSceneStatsStore({ file: ':memory:' });
  const fetchJson = vi.fn(async (url: string) => {
    const key = new URL(url).pathname.split('/').pop()!;
    if (!Object.hasOwn(sample, key)) throw new Error('unexpected endpoint');
    return { status: 200, body: sample[key as keyof typeof sample] };
  });
  const reader = createDatasetReader({ port: { fetchJson } });
  const scenes = createSceneRuntime({
    registry: runtime.sceneRegistry(),
    stats,
    reader,
    providerOf: (id) => runtime.datasetOf(id),
  });
  const deps = { runtime, reader, scenes };
  runtime.provideDatasets(instrumentDatasets().map(createDatasetGate()));
  const details = createTestDetails();
  const service = createDetailService({ registry: details, fetchJsonFor: async () => fetchJson });
  registerDetailActions(registry, service, details, { resources: deps });
  registerCatalogActions(
    registry,
    () => {
      throw new Error('no local catalog');
    },
    (venue, context) => readUnderlyings(deps, venue, context),
  );
  registerQuoteActions(registry, {
    readRows: async () => ({
      ok: true,
      quotes: [
        {
          ...tsla,
          key: instrumentRefKey(tsla),
          price: 388.59,
          prevClose: 385.21,
          pct: 0.877,
          chg: 3.38,
          providerId: 'binance',
          asOf: 1798738475083,
          fetchedAt: 1798738475084,
          stale: false,
        },
      ],
    }),
  });
  registerResourceActions(registry, deps);
  registerTradingActions(registry, () => { throw new Error('unexpected strategy read'); });
  registerExecutorBridgeActions(registry, async () => {
    throw new Error('unexpected executor access');
  });
  const dispose = registerDataSearch(registry, deps);
  const broker = createBroker({ hostActions: registry, clientActions: () => [] });
  onTestFinished(() => {
    dispose();
    reader.dispose();
    stats.dispose();
    runtime.dispose();
  });
  const call = (name: string, args: unknown) =>
    invoke(broker, { name, args }, { cwd: '/workspace', sessionId: 'research' });
  return { call, fetchJson, runtime };
}

it('股票永续研究从搜索到合约、报价与费用，无交易会话，未证实的主题与强平价保持未知', async () => {
  const { call, fetchJson } = setup();
  const discovered = await call('data.search', {
    query: 'binance 上人形机器人股票的永续合约有哪些？我想去做空，给我找个高杠杆的',
  });
  expect(discovered).toMatchObject({
    ok: true,
    result: {
      items: expect.arrayContaining([
        expect.objectContaining({ actionName: 'data.view_instrument' }),
        expect.objectContaining({ actionName: 'data.search_instrument' }),
        expect.objectContaining({ datasetId: 'binance:underlyings' }),
      ]),
    },
  });
  expect(fetchJson).not.toHaveBeenCalled();
  const result = await call('data.search_instrument', {
    venue: 'binance',
    market: 'linear-usdt',
    underlyingType: 'EQUITY',
  });
  expect(result).toMatchObject({
    ok: true,
    result: { total: 1, underlyingTypes: expect.arrayContaining(['EQUITY']), rows: [{ instrument: tsla }] },
  });
  if (!result.ok) throw new Error(result.message);
  const instrument = (result.result as { rows: { instrument: typeof tsla }[] }).rows[0]!.instrument;
  await expect(call('data.read_quotes', { instruments: [instrument], fields: ['funding'] })).resolves.toMatchObject({
    ok: true,
    result: {
      quotes: [
        { instrument, price: 388.59, missingFields: [{ field: 'funding', next: { name: 'data.view_instrument' } }] },
      ],
    },
  });
  await expect(
    call('data.view_instrument', {
      instrument,
      sections: ['specification', 'underlying', 'themes', 'leverage', 'funding', 'margin'],
      notional: 5000,
      leverage: 25,
      side: 'sell',
      limit: 2,
    }),
  ).resolves.toMatchObject({
    ok: true,
    result: {
      instrument,
      sections: {
        specification: { ok: true, data: { minNotional: 5, stepSize: 0.01 } },
        underlying: { ok: true, data: { underlyingType: 'EQUITY' } },
        themes: { ok: false, code: 'not-covered' },
        leverage: {
          datasetId: 'binance:instrument-context',
          data: { selectedTier: { maxLeverage: 25, cap: 150000 } },
        },
        funding: { data: { reference: { rate: 0 }, settlements: { items: [{ rate: 0 }, { rate: 0 }] } } },
        margin: { data: { initialMargin: 200, liquidationPrice: { available: false } } },
      },
    },
  });
  expect(fetchJson).toHaveBeenCalledTimes(5);
});

it('应用动态注册研报场景后，统一搜索、专用查询和标的档案指向同一来源', async () => {
  const { runtime, call } = setup();
  const title = { zh: '研报', en: 'Reports' };
  const datasetId = 'sample:research',
    sceneId = 'instrument:research';
  const read = vi.fn(async () => ({ items: [{ title: '行业研究' }] }));
  runtime.provideDataset({ id: datasetId, title, read });
  runtime.provideScene({
    id: sceneId,
    title,
    version: 1,
    validate: () => true,
    instrumentSections: { reports: (ref) => (ref.market === 'stock' ? { ticker: ref.ticker } : undefined) },
  });
  runtime.provideSceneBinding({ scene: sceneId, sceneVersion: 1, source: datasetId });
  const params = { ticker: '600519' };
  await expect(call('data.search', { query: '研报', types: ['scene'] })).resolves.toMatchObject({
    ok: true,
    result: { items: [{ sceneId, next: { name: 'data.view_scene', args: { sceneId } } }] },
  });
  await expect(call('data.read_scene', { sceneId, params })).resolves.toMatchObject({
    ok: true,
    result: { datasetId },
  });
  await expect(
    call('data.view_instrument', {
      instruments: [{ venue: 'tencent', market: 'stock', ...params }, tsla],
      sections: ['reports'],
    }),
  ).resolves.toMatchObject({
    ok: true,
    result: {
      items: [
        { sections: { reports: { datasetId, data: { items: [{ title: '行业研究' }] } } } },
        { sections: { reports: { code: 'not-covered' } } },
      ],
    },
  });
  expect(read).toHaveBeenCalledTimes(1);
});

it('查实盘余额、持仓和流水时，搜索只发现执行会话入口，不读取账户', async () => {
  const { call, fetchJson } = setup();
  await expect(call('data.search', { query: '实盘账户余额 持仓 资金流水' })).resolves.toMatchObject({
    ok: true,
    result: {
      items: expect.arrayContaining([
        expect.objectContaining({ actionName: 'executor.list_accounts' }),
        expect.objectContaining({ actionName: 'executor.read_account' }),
        expect.objectContaining({ actionName: 'executor.list_positions' }),
        expect.objectContaining({ actionName: 'executor.list_ledger_entries' }),
      ]),
    },
  });
  expect(fetchJson).not.toHaveBeenCalled();
});

it('自然语言发现策略归因和账户敞口，无需连接交易所', async () => {
  const { call, fetchJson } = setup();
  await expect(call('data.search', { query: '策略归因 账户敞口 持仓权重 净值', types: ['action'] })).resolves.toMatchObject({
    ok: true, result: { items: expect.arrayContaining([
      'strategy.list', 'strategy.status', 'strategy.nav', 'executor.read_account', 'executor.list_positions',
    ].map(name => expect.objectContaining({ actionName: name }))) },
  });
  expect(fetchJson).not.toHaveBeenCalled();
});

it('档案仅展示当前市场和公开场景可读的分区', async () => {
  const { runtime, call, fetchJson } = setup();
  const title = { zh: '控制', en: 'Control' };
  const read = vi.fn(async () => ({}));
  runtime.provideDataset({ id: 'sample:control', title, control: true, read });
  runtime.provideScene({
    id: 'instrument:control', title, version: 1, validate: () => true,
    instrumentSections: { themes: () => ({}) },
  });
  runtime.provideSceneBinding({ scene: 'instrument:control', sceneVersion: 1, source: 'sample:control' });
  const instrument = { venue: 'binance', market: 'spot', ticker: 'BTC/USDT' };
  await expect(call('data.view_instrument', { instrument, sections: ['themes', 'leverage', 'datasets'] }))
    .resolves.toMatchObject({
      ok: true, result: { sections: {
        themes: { code: 'not-covered' }, leverage: { code: 'not-covered' }, datasets: [],
      } },
    });
  expect(read).not.toHaveBeenCalled();
  expect(fetchJson).not.toHaveBeenCalled();
});

it.each([
  ['跨市场换源', 'data.view_instrument'],
  ['市场目录覆盖', 'data.list_catalogs'],
  ['按市值筛选', 'data.screen_instruments'],
  ['最新报价', 'data.read_quotes'],
  ['历史K线', 'data.read_bars'],
  ['公开逐笔成交', 'data.read_trades'],
  ['盘口深度', 'data.read_orderbook'],
])('金融搜索“%s”给出可展开的 %s 定义', async (query, name) => {
  const { call, fetchJson } = setup();
  await expect(call('data.search', { query, types: ['action'] })).resolves.toMatchObject({
    ok: true,
    result: { items: expect.arrayContaining([
      expect.objectContaining({ actionName: name, next: { name: 'view_action', args: { actionName: name } } }),
    ]) },
  });
  expect(fetchJson).not.toHaveBeenCalled();
});
