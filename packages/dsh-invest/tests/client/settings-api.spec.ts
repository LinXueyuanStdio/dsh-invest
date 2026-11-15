/**
 * 设置/更新检查的浏览器侧客户端。
 *
 * 断言的是**协议面**:方法、头、以及「宿主返回的形状不对时抛一句人话」。UI 的
 * 状态机在 `preferences-dialog` 的用例里,这一层不重复。
 * @module tests/client/settings-api
 */

import { describe, expect, it } from 'vitest';
import { createSettingsApi } from '../../src/client/settings-api.ts';
import type { FetchInitLike, FetchLike, FetchResponseLike } from '../../src/client/shell.ts';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../src/shared/settings.ts';

/** 一次 fetch 调用。 */
interface Call {
  url: string;
  init?: FetchInitLike;
}

/** 造一个固定响应的 fetch。 */
function fakeFetch(response: FetchResponseLike | Error): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, ...(init === undefined ? {} : { init }) });
      if (response instanceof Error) throw response;
      return response;
    },
  };
}

/** JSON 响应。 */
function ok(body: unknown): FetchResponseLike {
  return { ok: true, status: 200, json: async () => body };
}

/** 失败响应。 */
function fail(status: number, body: unknown): FetchResponseLike {
  return { ok: false, status, json: async () => body };
}

describe('read', () => {
  it('GET /dsh-invest/settings,带会话头与时限,返回规整后的设置', async () => {
    const { fetch, calls } = fakeFetch(ok({ settings: { ...DEFAULT_SETTINGS, proxy: { enabled: true, url: 'http://127.0.0.1:7890' } } }));
    const api = createSettingsApi({ fetchImpl: fetch });
    const settings = await api.read();
    expect(settings.proxy.enabled).toBe(true);
    expect(calls[0]?.url).toBe('/dsh-invest/settings');
    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('响应里没有 settings → 形状错误(不把默认值说成当前设置)', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(ok({ document: {} })).fetch });
    await expect(api.read()).rejects.toThrow(/缺 settings/);
  });

  it('settings 不是对象 → 形状错误', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(ok({ settings: [] })).fetch });
    await expect(api.read()).rejects.toThrow(/缺 settings/);
  });

  it('HTTP 失败:优先用响应里的说明', async () => {
    const api = createSettingsApi({
      fetchImpl: fakeFetch(fail(503, { code: 'not-implemented', message: '没有接上 settings.json' })).fetch,
    });
    await expect(api.read()).rejects.toThrow('没有接上 settings.json');
  });

  it('HTTP 失败且没有说明 → 用状态码', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(fail(500, {})).fetch });
    await expect(api.read()).rejects.toThrow(/HTTP 500/);
  });

  it('嵌套错误信封也认', async () => {
    const api = createSettingsApi({
      fetchImpl: fakeFetch(fail(403, { error: { message: '只允许本机' } })).fetch,
    });
    await expect(api.read()).rejects.toThrow('只允许本机');
  });

  it('响应不是 JSON → 失败,不是空设置', async () => {
    const api = createSettingsApi({
      fetchImpl: fakeFetch({ ok: true, status: 200, json: async () => { throw new Error('bad'); } }).fetch,
    });
    await expect(api.read()).rejects.toThrow(/缺 settings/);
  });
});

describe('write', () => {
  it('PUT 整份设置,返回宿主规整后的那份', async () => {
    const { fetch, calls } = fakeFetch(ok({ settings: { ...DEFAULT_SETTINGS, proxy: { enabled: true, url: 'http://127.0.0.1:7890' } } }));
    const api = createSettingsApi({ fetchImpl: fetch });
    const sent = normalizeSettings({ proxy: { enabled: false, url: '' } });
    const saved = await api.write(sent);
    expect(saved.proxy.enabled).toBe(true);
    expect(calls[0]?.init?.method).toBe('PUT');
    expect(calls[0]?.init?.headers?.['content-type']).toBe('application/json');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(sent);
  });

  it('保存失败 → 一句可读的 Error', async () => {
    const api = createSettingsApi({
      fetchImpl: fakeFetch(fail(500, { message: '设置保存失败:磁盘满' })).fetch,
    });
    await expect(api.write(DEFAULT_SETTINGS)).rejects.toThrow('磁盘满');
  });

  it('成功但形状不对 → 形状错误', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(ok({})).fetch });
    await expect(api.write(DEFAULT_SETTINGS)).rejects.toThrow(/缺 settings/);
  });
});

describe('checkUpdate', () => {
  it('成功:带上版本、发布页与结论', async () => {
    const { fetch, calls } = fakeFetch(ok({
      ok: true,
      current: '0.1.0',
      latest: 'v0.2.0',
      url: 'https://github.com/x/releases/v0.2.0',
      upToDate: false,
      checkedAt: 5,
    }));
    const api = createSettingsApi({ fetchImpl: fetch });
    await expect(api.checkUpdate()).resolves.toEqual({
      ok: true,
      current: '0.1.0',
      latest: 'v0.2.0',
      url: 'https://github.com/x/releases/v0.2.0',
      upToDate: false,
      checkedAt: 5,
    });
    expect(calls[0]?.url).toBe('/dsh-invest/update-check');
    expect(calls[0]?.init?.method).toBe('GET');
  });

  it('检查本身失败(ok:false)是结果,不是异常', async () => {
    const api = createSettingsApi({
      fetchImpl: fakeFetch(ok({ ok: false, current: '0.1.0', message: 'GitHub 返回 HTTP 503' })).fetch,
    });
    await expect(api.checkUpdate()).resolves.toMatchObject({
      ok: false,
      current: '0.1.0',
      message: 'GitHub 返回 HTTP 503',
    });
  });

  it('ok:false 且没有说明 → 给一句兜底', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(ok({ ok: false })).fetch });
    await expect(api.checkUpdate()).resolves.toMatchObject({ ok: false, message: '检查更新失败。' });
  });

  it('upToDate 只认 true;缺字段不崩', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(ok({ ok: true, current: '0.1.0' })).fetch });
    await expect(api.checkUpdate()).resolves.toEqual({
      ok: true,
      current: '0.1.0',
      upToDate: false,
    });
  });

  it('网络失败 → reject(与「检查有结论」区分开)', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(new Error('offline')).fetch });
    await expect(api.checkUpdate()).rejects.toThrow('offline');
  });

  it('HTTP 失败 → reject,带状态码', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(fail(503, {})).fetch });
    await expect(api.checkUpdate()).rejects.toThrow(/HTTP 503/);
  });

  it('响应不是 JSON 对象 → reject', async () => {
    const api = createSettingsApi({
      fetchImpl: fakeFetch({ ok: true, status: 200, json: async () => [] }).fetch,
    });
    await expect(api.checkUpdate()).rejects.toThrow(/不是 JSON 对象/);
  });
});

describe('listSources', () => {
  it('GET /dsh-invest/sources,过滤坏条目', async () => {
    const { fetch, calls } = fakeFetch(ok({
      sources: [
        { id: 'plugin-x', label: { zh: 'Plugin X', en: 'Plugin X' }, description: { zh: '插件行情', en: 'Plugin quote' } },
        { id: 'binance', label: { zh: 'Binance', en: 'Binance' }, builtin: true, dynamicScreen: true, assetClass: 'crypto', marketType: 'spot', order: 0 },
        { id: '', label: { zh: 'bad', en: 'bad' } },
        { id: 123, label: null },
        null,
      ],
    }));
    const api = createSettingsApi({ fetchImpl: fetch });
    await expect(api.listSources()).resolves.toEqual([
      { id: 'plugin-x', label: { zh: 'Plugin X', en: 'Plugin X' }, description: { zh: '插件行情', en: 'Plugin quote' } },
      {
        id: 'binance', label: { zh: 'Binance', en: 'Binance' }, builtin: true, dynamicScreen: true,
        assetClass: 'crypto', marketType: 'spot', order: 0,
      },
    ]);
    expect(calls[0]?.url).toBe('/dsh-invest/sources');
  });

  it('HTTP 失败:优先说明,否则状态码', async () => {
    const withMessage = createSettingsApi({
      fetchImpl: fakeFetch(fail(503, { message: '没有接上插件' })).fetch,
    });
    await expect(withMessage.listSources()).rejects.toThrow('没有接上插件');
    const bare = createSettingsApi({ fetchImpl: fakeFetch(fail(500, {})).fetch });
    await expect(bare.listSources()).rejects.toThrow(/HTTP 500/);
  });

  it('缺 sources 数组 → 形状错误', async () => {
    const api = createSettingsApi({ fetchImpl: fakeFetch(ok({})).fetch });
    await expect(api.listSources()).rejects.toThrow(/sources/);
  });
});

describe('listSources 的 venue 投影', () => {
  it('带 venue 的源解析出 id/timeframes/maxLimit;坏 venue 被丢掉', async () => {
    const { fetch } = fakeFetch(ok({
      sources: [
        {
          id: 'tencent',
          label: '腾讯行情',
          venue: { id: 'tencent', timeframes: ['1', 'D'], maxLimit: 320 },
        },
        { id: 'broken', label: 'Broken', venue: { id: 'broken', timeframes: 'D' } },
        { id: 'no-max', label: 'No max', venue: { id: 'no-max', timeframes: ['D'] } },
        { id: 'bad-id', label: 'Bad id', venue: { id: 123, timeframes: ['D'] } },
        { id: 'empty-times', label: 'Empty', venue: { id: 'empty-times', timeframes: [] } },
        { id: 'mixed', label: 'Mixed', venue: { id: 'mixed', timeframes: [1, 'D', ' '] } },
      ],
    }));
    const sources = await createSettingsApi({ fetchImpl: fetch }).listSources();
    expect(sources[0]?.venue).toEqual({ id: 'tencent', timeframes: ['1', 'D'], maxLimit: 320 });
    expect(sources[1]?.venue).toBeUndefined();
    expect(sources[2]?.venue).toEqual({ id: 'no-max', timeframes: ['D'], maxLimit: 0 });
    expect(sources[3]?.venue).toBeUndefined();
    expect(sources[4]?.venue).toBeUndefined();
    expect(sources[5]?.venue).toEqual({ id: 'mixed', timeframes: ['D'], maxLimit: 0 });
  });

  it('保留 markets/defaultMarket(多市场 venue 的 family 来源);坏项逐条丢', async () => {
    const { fetch } = fakeFetch(ok({
      sources: [
        {
          id: 'merged',
          label: 'Merged',
          venue: {
            id: 'merged',
            timeframes: ['60'],
            maxLimit: 500,
            markets: ['spot', '', 7, 'linear-usdt'],
            defaultMarket: 'linear-usdt',
            ticks: { spot: { price: 0.01, amount: 0.001 }, bad: { price: 0, amount: 1 } },
          },
        },
        {
          id: 'bad-default',
          label: 'Bad default',
          venue: { id: 'bad-default', timeframes: ['60'], markets: 'spot', defaultMarket: 7 },
        },
      ],
    }));
    const sources = await createSettingsApi({ fetchImpl: fetch }).listSources();
    expect(sources[0]?.venue).toEqual({
      id: 'merged',
      timeframes: ['60'],
      maxLimit: 500,
      markets: ['spot', 'linear-usdt'],
      defaultMarket: 'linear-usdt',
      ticks: { spot: { price: 0.01, amount: 0.001 } },
    });
    // 形状不对的字段只是缺席,不连累整条 venue。
    expect(sources[1]?.venue).toEqual({ id: 'bad-default', timeframes: ['60'], maxLimit: 0 });
  });

  it('保留 clock/symbolIcon/capabilities;坏 clock 只丢时钟,不丢整条源', async () => {
    const { fetch } = fakeFetch(ok({
      sources: [
        {
          id: 'tencent',
          label: '腾讯行情',
          venue: {
            id: 'tencent',
            timeframes: ['1', 'D'],
            maxLimit: 320,
            displayName: { zh: '腾讯行情', en: 'Tencent Finance' },
            requiresApiKey: true,
            clock: {
              timezone: 'Asia/Shanghai',
              sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
            },
            symbolIcon: 'https://example.test/{ticker}.png',
            capabilities: { enumerate: true, stream: true, symbolInfo: true },
            caps: {
              catalog: { markets: ['stock'] },
              history: { markets: ['stock'], timeframes: ['1d'], pageSize: 320, adjust: ['none'] },
              stream: { channels: ['bars'], markets: ['stock'], unwatch: true },
            },
          },
        },
        {
          id: 'broken-clock',
          label: 'Broken clock',
          venue: {
            id: 'broken-clock',
            timeframes: ['D'],
            clock: { timezone: 'Asia/Shanghia', sessions: [{ open: '09:30', close: '15:00' }] },
          },
        },
        {
          id: 'broken-caps',
          label: 'Broken caps',
          venue: {
            id: 'broken-caps',
            timeframes: ['D'],
            capabilities: { enumerate: 'yes', stream: true, symbolInfo: true },
            caps: { history: 'nope', catalog: [] },
          },
        },
      ],
    }));
    const sources = await createSettingsApi({ fetchImpl: fetch }).listSources();
    expect(sources[0]?.venue).toEqual({
      id: 'tencent',
      timeframes: ['1', 'D'],
      maxLimit: 320,
      displayName: { zh: '腾讯行情', en: 'Tencent Finance' },
      requiresApiKey: true,
      clock: {
        timezone: 'Asia/Shanghai',
        sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
        holidays: [],
      },
      symbolIcon: 'https://example.test/{ticker}.png',
      capabilities: { enumerate: true, stream: true, symbolInfo: true },
      caps: {
        catalog: { markets: ['stock'] },
        history: { markets: ['stock'], timeframes: ['1d'], pageSize: 320, adjust: ['none'] },
        stream: { channels: ['bars'], markets: ['stock'], unwatch: true },
      },
    });
    expect(sources[1]?.venue).toEqual({ id: 'broken-clock', timeframes: ['D'], maxLimit: 0 });
    expect(sources[2]?.venue).toEqual({ id: 'broken-caps', timeframes: ['D'], maxLimit: 0 });
  });
});
