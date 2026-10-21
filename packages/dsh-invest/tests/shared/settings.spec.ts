/**
 * 设置模型的规整规则。
 *
 * 这一层是**唯一**的输入闸门(磁盘文件、HTTP 请求体、表单都经过它),所以每条断言
 * 都在钉「坏输入不会让界面或宿主炸」:未知/非法值逐字段退回默认,而合法覆盖值必须
 * 原样保留 —— 后者更重要,一个「全都退回默认」的 normalize 也能让测试全绿。
 * @module tests/shared/settings
 */

import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PROVIDERS,
  DIRECT_PROVIDERS,
  providerSymbol,
  DEFAULT_SETTINGS,
  MAX_CUSTOM_PROVIDERS,
  SETTINGS_SCHEMA_VERSION,
  hostProviderLabel,
  isCustomProviderId,
  isExchangeSource,
  isHttpUrl,
  normalizeSettings,
  hostProviderOf,
  providerProxyOf,
  exchangeSourcesOf,
} from '../../src/shared/settings.ts';

describe('出厂设置', () => {
  it('三个内置源默认启用,当前源是第一个', () => {
    expect(DEFAULT_SETTINGS.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(DEFAULT_SETTINGS.builtins.map((one) => one.id))
      .toEqual(BUILTIN_PROVIDERS.map((one) => one.id));
    expect(DEFAULT_SETTINGS.builtins.every((one) => one.enabled)).toBe(true);
    expect(DEFAULT_SETTINGS.activeProvider).toBe('binance');
    expect(DEFAULT_SETTINGS.custom).toEqual([]);
    expect(DEFAULT_SETTINGS.proxy.enabled).toBe(false);
  });

  it('每次规整都给新数组(表单原地改不能污染下一份)', () => {
    const first = normalizeSettings(undefined);
    first.builtins[0]!.label = '改了';
    first.custom.push({ id: 'x', label: 'X', urlTemplate: 'https://x.test', enabled: true, proxy: { mode: 'global', url: '' } });
    const second = normalizeSettings(undefined);
    expect(second.builtins[0]!.label).not.toBe('改了');
    expect(second.custom).toEqual([]);
  });
});

describe('非对象输入', () => {
  it('undefined / null / 原始值 / 数组 / 函数 → 出厂设置', () => {
    for (const raw of [undefined, null, 0, '', 'x', true, [], [1, 2], () => {}]) {
      expect(normalizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });
});

describe('内置源', () => {
  it('合法覆盖值原样保留', () => {
    const settings = normalizeSettings({
      builtins: [
        { id: 'binance', label: '  我的 Binance  ', baseUrl: 'https://proxy.test/  ', enabled: false },
        { id: 'coinbase', label: '', baseUrl: 'http://localhost:1234', enabled: true },
      ],
    });
    const binance = settings.builtins.find((one) => one.id === 'binance')!;
    expect(binance.label).toBe('我的 Binance');
    expect(binance.baseUrl).toBe('https://proxy.test');
    expect(binance.enabled).toBe(false);
    const coinbase = settings.builtins.find((one) => one.id === 'coinbase')!;
    // 空 label 退回出厂名,而不是留下一个空按钮。
    expect(coinbase.label).toBe('Coinbase');
    expect(coinbase.baseUrl).toBe('http://localhost:1234');
  });

  it('非法 baseUrl / 非布尔 enabled / 未知 id 都退回默认', () => {
    const settings = normalizeSettings({
      builtins: [
        { id: 'binance', baseUrl: 'ftp://nope', enabled: 'yes' },
        { id: 'kraken', baseUrl: 'https://kraken.test', enabled: true },
        { id: 'coinbase', baseUrl: '', label: 42 },
        'not-an-object',
      ],
    });
    expect(settings.builtins.map((one) => one.id)).toEqual(['binance', 'binance-testnet', 'binancefutures', 'coinbase', 'hyperliquid']);
    for (const provider of settings.builtins) {
      expect(provider.baseUrl).toBe(BUILTIN_PROVIDERS.find((one) => one.id === provider.id)!.baseUrl);
      expect(provider.enabled).toBe(true);
      expect(provider.label).toBe(BUILTIN_PROVIDERS.find((one) => one.id === provider.id)!.label);
    }
  });

  it('builtins 不是数组 → 全部出厂值', () => {
    expect(normalizeSettings({ builtins: 'nope' }).builtins).toEqual(DEFAULT_SETTINGS.builtins);
  });

  it('同一 id 出现多次时取第一条', () => {
    const settings = normalizeSettings({
      builtins: [
        { id: 'binance', label: '第一条' },
        { id: 'binance', label: '第二条' },
      ],
    });
    expect(settings.builtins[0]!.label).toBe('第一条');
  });
});

describe('自定义源', () => {
  it('合法条目保留,id 转小写,空 label 用 id', () => {
    const settings = normalizeSettings({
      custom: [
        { id: 'MYAPI', label: '  ', urlTemplate: 'https://example.test/bars?symbol={ticker}', enabled: true },
        { id: 'second-api', label: 'Second', urlTemplate: 'http://localhost:9/bars' },
      ],
    });
    expect(settings.custom).toEqual([
      { id: 'myapi', label: 'myapi', urlTemplate: 'https://example.test/bars?symbol={ticker}', enabled: true, proxy: { mode: 'global', url: '' } },
      { id: 'second-api', label: 'Second', urlTemplate: 'http://localhost:9/bars', enabled: true, proxy: { mode: 'global', url: '' } },
    ]);
  });

  it('非法 id / 与内置重名 / 重复 id / 非法 URL / 非对象全部丢弃', () => {
    const settings = normalizeSettings({
      custom: [
        { id: 'Binance', urlTemplate: 'https://a.test' },       // 与内置重名(大小写无关)
        { id: 'bad id', urlTemplate: 'https://a.test' },        // 含空格
        { id: '1abc', urlTemplate: 'https://a.test' },          // 不以字母开头
        { id: 'x'.repeat(25), urlTemplate: 'https://a.test' },  // 超长
        { id: 'ok', urlTemplate: 'ftp://a.test' },              // 非 http(s)
        { id: 'ok2' },                                          // 没有模板
        { id: 'ok3', urlTemplate: 'https://a.test' },
        { id: 'ok3', urlTemplate: 'https://b.test' },           // 重复:保留第一条
        'nope',
      ],
    });
    expect(settings.custom).toEqual([
      { id: 'ok3', label: 'ok3', urlTemplate: 'https://a.test', enabled: true, proxy: { mode: 'global', url: '' } },
    ]);
  });

  it(`最多保留 ${MAX_CUSTOM_PROVIDERS} 个`, () => {
    const custom = Array.from({ length: MAX_CUSTOM_PROVIDERS + 3 }, (_unused, index) => ({
      id: `p${index}`,
      urlTemplate: 'https://a.test',
    }));
    expect(normalizeSettings({ custom }).custom).toHaveLength(MAX_CUSTOM_PROVIDERS);
  });

  it('custom 不是数组 → 空列表', () => {
    expect(normalizeSettings({ custom: {} }).custom).toEqual([]);
  });

  it('尾部斜杠被去掉(拼路径时不会出现双斜杠)', () => {
    const settings = normalizeSettings({
      custom: [{ id: 'a', urlTemplate: 'https://example.test/bars//' }],
    });
    expect(settings.custom[0]!.urlTemplate).toBe('https://example.test/bars');
  });
});

describe('当前数据源', () => {
  const custom = [{ id: 'myapi', label: 'Mine', urlTemplate: 'https://a.test', enabled: true }];

  it('合法的已启用 id 原样保留(含自定义源)', () => {
    expect(normalizeSettings({ activeProvider: 'myapi', custom }).activeProvider).toBe('myapi');
    expect(normalizeSettings({ activeProvider: 'COINBASE', custom }).activeProvider).toBe('coinbase');
    expect(normalizeSettings({ activeProvider: 'binance-testnet', custom }).activeProvider).toBe('binance-testnet');
  });

  it('指向已禁用的源 → 第一个启用的源', () => {
    const settings = normalizeSettings({
      activeProvider: 'binance',
      builtins: [{ id: 'binance', enabled: false }],
      custom,
    });
    expect(settings.activeProvider).toBe('binance-testnet');
  });

  it('指向不存在的源 → 第一个启用的源', () => {
    expect(normalizeSettings({ activeProvider: 'nope' }).activeProvider).toBe('binance');
  });

  it('全部禁用时保留一个合法 id(界面仍能显示「当前」)', () => {
    const settings = normalizeSettings({
      activeProvider: 'binance',
      builtins: BUILTIN_PROVIDERS.map((preset) => ({ id: preset.id, enabled: false })),
    });
    expect(settings.activeProvider).toBe('direct:binance');
  });

  it('全部禁用且指认一个不存在的 id → 内置第一个', () => {
    const settings = normalizeSettings({
      activeProvider: 'nope',
      builtins: BUILTIN_PROVIDERS.map((preset) => ({ id: preset.id, enabled: false })),
    });
    expect(settings.activeProvider).toBe('direct:binance');
  });
});

describe('代理', () => {
  it('enabled 只认布尔;url 去空白', () => {
    expect(normalizeSettings({ proxy: { enabled: true, url: '  http://127.0.0.1:7890 ' } }).proxy)
      .toEqual({ enabled: true, url: 'http://127.0.0.1:7890' });
    expect(normalizeSettings({ proxy: { enabled: 'yes', url: 42 } }).proxy)
      .toEqual({ enabled: false, url: '' });
  });

  it('proxy 不是对象 → 出厂值', () => {
    expect(normalizeSettings({ proxy: 'nope' }).proxy).toEqual(DEFAULT_SETTINGS.proxy);
  });
});

describe('schemaVersion', () => {
  it('由代码决定:输入里的版本号被忽略', () => {
    expect(normalizeSettings({ schemaVersion: 99 }).schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
  });
});

describe('isHttpUrl / isCustomProviderId / hostProviderLabel', () => {
  it('只认 http 与 https 绝对地址', () => {
    expect(isHttpUrl('http://x.test')).toBe(true);
    expect(isHttpUrl('https://x.test/a?b=c')).toBe(true);
    expect(isHttpUrl('ftp://x.test')).toBe(false);
    expect(isHttpUrl('not-a-url')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
  });

  it('自定义 id 的形状', () => {
    expect(isCustomProviderId('myapi')).toBe(true);
    expect(isCustomProviderId('a')).toBe(true);
    expect(isCustomProviderId('a_b-c9')).toBe(true);
    expect(isCustomProviderId('A')).toBe(false);
    expect(isCustomProviderId('')).toBe(false);
    expect(isCustomProviderId('a'.repeat(25))).toBe(false);
  });

  it('provider 标签是 `<ID>.HOST`', () => {
    expect(hostProviderLabel('binance')).toBe('BINANCE.HOST');
    expect(hostProviderLabel('myapi')).toBe('MYAPI.HOST');
  });
});


describe('providerSymbol', () => {
  it('host 加 .HOST,direct 不加', () => {
    expect(providerSymbol('binance')).toBe('BINANCE.HOST');
    expect(providerSymbol('direct:binance')).toBe('BINANCE');
  });
});

describe('全部源(含直连)都禁用', () => {
  it('保留请求的那个合法 id', () => {
    const settings = normalizeSettings({
      activeProvider: 'coinbase',
      builtins: BUILTIN_PROVIDERS.map((preset) => ({ id: preset.id, enabled: false })),
      direct: DIRECT_PROVIDERS.map((preset) => ({ id: preset.id, enabled: false })),
    });
    expect(settings.activeProvider).toBe('coinbase');
  });

  it('全部禁用且 id 不存在 → 回内置第一个', () => {
    const settings = normalizeSettings({
      activeProvider: 'nope',
      builtins: BUILTIN_PROVIDERS.map((preset) => ({ id: preset.id, enabled: false })),
      direct: DIRECT_PROVIDERS.map((preset) => ({ id: preset.id, enabled: false })),
    });
    expect(settings.activeProvider).toBe('binance');
  });
});


describe('general / replay', () => {
  it('非法回放间隔回到出厂值,compact 只认布尔', () => {
    expect(normalizeSettings({ general: { compact: 'yes' } }).general).toEqual({ compact: false });
    expect(normalizeSettings({ replay: { intervalMs: 'x' } }).replay.intervalMs).toBe(1000);
    expect(normalizeSettings({ replay: { intervalMs: 99999 } }).replay.intervalMs).toBe(5000);
  });

  it('旧文件的 general.replayIntervalMs 迁到 replay', () => {
    expect(normalizeSettings({ general: { replayIntervalMs: 2000, compact: true } }).replay.intervalMs)
      .toBe(2000);
  });
});

describe('交易所 Key 派生的数据源', () => {
  const connection = {
    id: 'binance-live-abc123',
    exchange: 'binance',
    mode: 'live',
    label: '主账户',
    createdAt: 1,
    updatedAt: 2,
    apiKeyHint: '5678',
    proxy: { mode: 'custom', url: 'http://127.0.0.1:7891' },
    capabilities: [
      { id: 'spot-data', available: true, state: 'connected' },
      { id: 'futures-account', available: false, state: 'unauthorized', message: 'no permission' },
      { id: 'Bad Id', available: true },
    ],
    accountIds: ['binance-live-abc123-spot'],
    sourceIds: ['binance_spot_liveliveabc123'],
  };

  it('合法连接与派生源原样保留(能力 id 收敛)', () => {
    const settings = normalizeSettings({
      exchanges: [connection],
      exchangeSources: [{
        id: 'binance_spot_liveliveabc123',
        label: '主账户 · Spot',
        baseUrl: 'https://data-api.binance.vision',
        enabled: true,
        proxy: { mode: 'global', url: '' },
        connectionId: connection.id,
        market: 'spot',
      }],
    });
    expect(settings.exchanges).toHaveLength(1);
    expect(settings.exchanges[0]!.capabilities.map((capability) => capability.id))
      .toEqual(['spot-data', 'futures-account']);
    expect(settings.exchangeSources).toHaveLength(1);
    expect(isExchangeSource(settings, 'binance_spot_liveliveabc123')).toBe(true);
    expect(exchangeSourcesOf(settings, connection.id)).toHaveLength(1);
    expect(hostProviderOf(settings, 'binance_spot_liveliveabc123')?.id)
      .toBe('binance_spot_liveliveabc123');
  });

  it('旧档案里的 degraded 能力状态并回 connected,而不是丢掉这条连接', () => {
    // 曾经把「Key 还能提现」记成 degraded。它既不是降级,也不该让读档失败。
    const settings = normalizeSettings({
      exchanges: [{
        ...connection,
        capabilities: [{ id: 'spot-account', available: true, state: 'degraded' }],
      }],
    });
    expect(settings.exchanges).toHaveLength(1);
    expect(settings.exchanges[0]!.capabilities[0]).toMatchObject({ id: 'spot-account', state: 'connected' });
  });

  it('孤儿源 / 带连字符的源 id / 未知连接一律丢弃', () => {
    const settings = normalizeSettings({
      exchanges: [connection],
      exchangeSources: [
        { id: 'binance-spot-x', connectionId: connection.id, market: 'spot', baseUrl: 'https://x.test' },
        { id: 'binance_spot_orphan', connectionId: 'missing', market: 'spot', baseUrl: 'https://x.test' },
        { id: 'binance_spot_liveliveabc123', connectionId: connection.id, market: 'perp', baseUrl: 'https://x.test' },
      ],
    });
    expect(settings.exchangeSources).toHaveLength(1);
    expect(settings.exchangeSources[0]!.market).toBe('perp');
  });

  it('当前源可以指向派生源;标的用它的 id 作 provider 段', () => {
    const settings = normalizeSettings({
      activeProvider: 'binance_spot_liveliveabc123',
      exchanges: [connection],
      exchangeSources: [{
        id: 'binance_spot_liveliveabc123',
        connectionId: connection.id,
        market: 'spot',
        baseUrl: 'https://data-api.binance.vision',
        enabled: true,
      }],
    });
    expect(settings.activeProvider).toBe('binance_spot_liveliveabc123');
    expect(providerSymbol(settings.activeProvider)).toBe('BINANCE_SPOT_LIVELIVEABC123.HOST');
    expect(providerProxyOf(settings, hostProviderOf(settings, 'binance_spot_liveliveabc123')!))
      .toEqual(settings.proxy);
  });
});
