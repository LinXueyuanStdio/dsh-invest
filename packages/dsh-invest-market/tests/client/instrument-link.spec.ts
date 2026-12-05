/**
 * 行情页 → 标的详情的身份映射：全球指数与 ETF 的 venue 选择。
 *
 * @module dsh-invest-market/tests/client/instrument-link
 */

import { describe, expect, it } from 'vitest';
import {
  convertibleInstrumentOf,
  aShareParamsOf,
  etfInstrumentOf,
  futuresInstrumentOf,
  indexCodeOfInstrument,
  lixingerCompanyOf,
  optionUnderlyingOf,
  worldIndexIdOf,
  worldIndexTargetOf,
} from '../../src/client/instrument-link.ts';
import { DETAIL_TABS } from '../../src/client/detail-tabs/registry.ts';

describe('worldIndexIdOf', () => {
  it('sina:world-indices:<id> 原样取 id', () => {
    expect(worldIndexIdOf('sina:world-indices:hsi')).toBe('hsi');
    expect(worldIndexIdOf('sina:world-indices:nikkei')).toBe('nikkei');
  });

  it('tencent.index.world:<CODE> 经反表回到全球指数 id', () => {
    expect(worldIndexIdOf('tencent.index.world:hkHSI')).toBe('hsi');
    expect(worldIndexIdOf('tencent.index.world:hkHSCEI')).toBe('hscei');
    expect(worldIndexIdOf('tencent.index.world:usINX')).toBe('sp500');
    expect(worldIndexIdOf('tencent.index.world:usIXIC')).toBe('nasdaq');
    expect(worldIndexIdOf('tencent.index.world:usDJI')).toBe('dji');
  });

  it('旧写法 tencent.index:<CODE> 仍能反查（已存图表里的 id）', () => {
    expect(worldIndexIdOf('tencent.index:hkHSI')).toBe('hsi');
    expect(worldIndexIdOf('tencent.index:usINX')).toBe('sp500');
  });

  it('eastmoney.world:<CODE> 经反表回到全球指数 id', () => {
    expect(worldIndexIdOf('eastmoney.world:N225')).toBe('nikkei');
    expect(worldIndexIdOf('eastmoney.world:FTSE')).toBe('ftse');
    expect(worldIndexIdOf('eastmoney.world:GDAXI')).toBe('dax');
    expect(worldIndexIdOf('eastmoney.world:FCHI')).toBe('cac');
  });

  it('世界指数 target：腾讯六个 + 东财四个都走有图模板', () => {
    expect(worldIndexTargetOf('hsi')).toEqual({ instrumentId: 'tencent.index.world:hkHSI', template: 'market:index' });
    expect(worldIndexTargetOf('nikkei')).toEqual({ instrumentId: 'eastmoney.world:N225', template: 'market:index' });
    expect(worldIndexTargetOf('dax')).toEqual({ instrumentId: 'eastmoney.world:GDAXI', template: 'market:index' });
    expect(worldIndexTargetOf('unknown')).toEqual({ instrumentId: 'sina:world-indices:unknown', template: 'market:quote' });
  });

  it('其它 venue 不是全球指数', () => {
    expect(worldIndexIdOf('sina:hk:00700')).toBeUndefined();
    expect(worldIndexIdOf('eastmoney.index:000001')).toBeUndefined();
    expect(worldIndexIdOf('tencent.index.world:jpN225')).toBeUndefined();
  });
});

describe('结构化 target 的详情 helper', () => {
  it('指数/板块/理杏仁/期权只读 target 字段', () => {
    expect(indexCodeOfInstrument({ instrumentId: 'eastmoney.index:000001', venue: 'eastmoney.index', ticker: '000001' })).toBe('000001');
    expect(indexCodeOfInstrument({ instrumentId: 'tencent:sh000001', venue: 'tencent', ticker: 'sh000001' })).toBe('000001');
    expect(lixingerCompanyOf({ instrumentId: 'fmp:stock:AAPL', venue: 'fmp', ticker: 'AAPL', market: 'stock' }))
      .toEqual({ market: 'us', ticker: 'AAPL' });
    expect(optionUnderlyingOf({ ticker: '510050' })).toBe('510050');
  });

  it('缺结构化字段时不从 instrumentId 再拆', () => {
    expect(indexCodeOfInstrument({ instrumentId: 'eastmoney.index:000001' })).toBeUndefined();
    expect(lixingerCompanyOf({ instrumentId: 'fmp:stock:AAPL' })).toBeUndefined();
  });
});

describe('etfInstrumentOf', () => {
  it('沪市 ETF 走 tencent:sh，深市走 tencent:sz（图表用腾讯）', () => {
    expect(etfInstrumentOf('510300')).toBe('tencent:sh510300');
    expect(etfInstrumentOf('588000')).toBe('tencent:sh588000');
    expect(etfInstrumentOf('159915')).toBe('tencent:sz159915');
    expect(etfInstrumentOf('161226')).toBe('tencent:sz161226');
  });

  it('不是 6 位代码时 undefined', () => {
    expect(etfInstrumentOf('51030')).toBeUndefined();
    expect(etfInstrumentOf('sh510300')).toBeUndefined();
  });
});

describe('期货与可转债的 venue', () => {
  it('期货/贵金属统一走 sina.futures', () => {
    expect(futuresInstrumentOf('if')).toBe('sina.futures:if');
    expect(futuresInstrumentOf('gc')).toBe('sina.futures:gc');
  });

  it('转债按沪深分段进东财股票 venue', () => {
    expect(convertibleInstrumentOf('111012')).toBe('eastmoney.sh.stock:111012');
    expect(convertibleInstrumentOf('118075')).toBe('eastmoney.sh.stock:118075');
    expect(convertibleInstrumentOf('123275')).toBe('eastmoney.sz.stock:123275');
    expect(convertibleInstrumentOf('600519')).toBeUndefined();
    expect(convertibleInstrumentOf('510300')).toBeUndefined();
  });
});

describe('详情 tab 的归属', () => {
  it('world-quote 同时挂在 quote-only 与 market:index 模板上', () => {
    const tab = DETAIL_TABS.find((one) => one.id === 'market:world-quote');
    expect(tab?.templates).toEqual(['market:quote', 'market:index']);
    const when = tab!.when as (ctx: unknown) => boolean;
    expect(when({ target: { instrumentId: 'sina:world-indices:nikkei' } })).toBe(true);
    expect(when({ target: { instrumentId: 'tencent.index:hkHSI' } })).toBe(true);
    expect(when({ target: { instrumentId: 'sina:hk:00700' } })).toBe(false);
  });
});
