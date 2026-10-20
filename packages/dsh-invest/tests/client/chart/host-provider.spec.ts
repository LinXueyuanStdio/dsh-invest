/**
 * 客户端 `DataProvider` 适配器的单测。
 *
 * 适配器只做三件事:拼 URL、把宿主的 `{bars, asOf}` 映射成 Vela 的 `OHLCV[]`、
 * 把失败码折成一句可读的 reject。所以这里不 mock Vela,只 mock `fetch` —— 适配器
 * 对 `@luxalgo/vela` 的依赖是**纯类型**的,运行期不该拉起整个图表库。
 * @module tests/client/chart/host-provider
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostProvider, registerHostTimeframes, type FetchLike } from '../../../src/client/chart/host-provider.ts';
import { setSessionId } from '../../../src/client/session.ts';
import { VENUES } from '../../../src/host/feed/index.ts';

afterEach(() => {
  // provider 是模块单例,会话持有者也是:不重置会让下一条用例带上上一条的会话。
  setSessionId(undefined);
});

/** 一次 fetch 调用的记录。 */
interface Call {
  url: string;
  init?: { method?: string; headers?: Record<string, string>; body?: string };
}

/** 一次替身响应的内容。 */
interface StubResponse {
  status?: number;
  body?: unknown;
  /** 模拟 5xx 时常见的 HTML 错误页(JSON 解析失败)。 */
  jsonThrows?: boolean;
}

/** 造一个 fetch 替身,并记录调用。 */
function stubFetch(response: StubResponse = {}): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const status = response.status ?? 200;
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, ...(init === undefined ? {} : { init }) });
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() {
        if (response.jsonThrows === true) throw new Error('not json');
        return response.body;
      },
    };
  };
  return { fetchImpl, calls };
}

/** 一次成功响应体。 */
const SUCCESS = {
  bars: [{
    time: 1_600_000_000_000,
    open: 1,
    high: 2,
    low: 0.5,
    close: 1.5,
    volume: 100,
  }],
  asOf: 1_700_000_000_000,
};

describe('URL 与查询参数', () => {
  it('打宿主路由,ticker/venue 做 URL 编码,from/to/limit 原样带上', async () => {
    const { fetchImpl, calls } = stubFetch({ body: SUCCESS });
    const provider = createHostProvider('binance', fetchImpl);
    await provider.getBars('BTC/USDT', '60', { from: 1000, to: 2000, limit: 50 });

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]?.url ?? '', 'http://localhost');
    expect(url.pathname).toBe('/dsh-invest/data/binance/bars');
    expect(url.searchParams.get('ticker')).toBe('BTC/USDT');
    expect(url.searchParams.get('timeframe')).toBe('60');
    expect(url.searchParams.get('from')).toBe('1000');
    expect(url.searchParams.get('to')).toBe('2000');
    expect(url.searchParams.get('limit')).toBe('50');
    expect(calls[0]?.init?.method).toBe('GET');
  });

  it('没给的 from/to 不写进 query,limit 缺省 300', async () => {
    const { fetchImpl, calls } = stubFetch({ body: SUCCESS });
    await createHostProvider('coinbase', fetchImpl).getBars('BTC-USD', '60', {});
    const url = new URL(calls[0]?.url ?? '', 'http://localhost');
    expect(url.pathname).toBe('/dsh-invest/data/coinbase/bars');
    expect(url.searchParams.has('from')).toBe(false);
    expect(url.searchParams.has('to')).toBe(false);
    expect(url.searchParams.get('limit')).toBe('300');
  });

  it('带当前会话的请求头(provider 是模块单例,id 在请求时读)', async () => {
    setSessionId('session-a');
    const { fetchImpl, calls } = stubFetch({ body: SUCCESS });
    await createHostProvider('binance', fetchImpl).getBars('BTCUSDT', '60', {});
    expect(calls[0]?.init?.headers).toEqual({ 'x-dsh-invest-session': 'session-a' });
  });
});

describe('成功映射', () => {
  it('把 {bars, asOf} 映射成 OHLCV[],并记住 asOf', async () => {
    const { fetchImpl } = stubFetch({ body: SUCCESS });
    const provider = createHostProvider('binance', fetchImpl);
    expect(provider.lastAsOf()).toBeUndefined();

    const bars = await provider.getBars('BTCUSDT', '60', {});
    expect(bars).toEqual([{
      time: 1_600_000_000_000,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 100,
    }]);
    expect(provider.lastAsOf()).toBe(1_700_000_000_000);
  });

  it('失败的响应不推进 lastAsOf(先映射,后记录)', async () => {
    let call = 0;
    const fetchImpl: FetchLike = async () => {
      call += 1;
      return {
        ok: true,
        status: 200,
        async json() {
          if (call === 1) return SUCCESS;
          // 第二次:asOf 更新了,但一根 bar 的 close 是坏的 —— 整次读取失败。
          return {
            bars: [{ time: 1, open: 1, high: 1, low: 1, close: 'bad' }],
            asOf: 1_900_000_000_000,
          };
        },
      };
    };
    const provider = createHostProvider('binance', fetchImpl);
    await provider.getBars('BTCUSDT', '60', {});
    expect(provider.lastAsOf()).toBe(1_700_000_000_000);
    await expect(provider.getBars('BTCUSDT', '60', {})).rejects.toThrow();
    expect(provider.lastAsOf()).toBe(1_700_000_000_000);
  });

  it('没有 volume 的 bar 不凭空补 0', async () => {
    const { fetchImpl } = stubFetch({
      body: {
        bars: [{ time: 1, open: 1, high: 2, low: 0.5, close: 1.5 }],
        asOf: 1,
      },
    });
    const bars = await createHostProvider('binance', fetchImpl).getBars('BTCUSDT', '60', {});
    expect('volume' in (bars[0] as object)).toBe(false);
  });
});

describe('info', () => {
  it('声明不支持枚举/流/标的元数据', () => {
    const info = createHostProvider('binance', stubFetch().fetchImpl).info();
    expect(info.name).toBe('binance');
    expect(info.displayName).toBe('binance');
    expect(info.supportedTimeframes).toEqual(['1', '5', '15', '30', '60', '240', 'D', 'W', 'M']);
    expect(info.capabilities).toEqual({ enumerate: false, stream: false, symbolInfo: false });
    expect(info.capabilities.stream).toBe(false);
  });

  it('未知 venue 声明空周期表(Vela 仍可注册,只是解析不到)', () => {
    const info = createHostProvider('kraken', stubFetch().fetchImpl).info();
    expect(info.supportedTimeframes).toEqual([]);
  });

  it('Binance 永续声明与现货相同的周期表', () => {
    const info = createHostProvider('binancefutures', stubFetch().fetchImpl).info();
    expect(info.name).toBe('binancefutures');
    expect(info.supportedTimeframes).toEqual(['1', '5', '15', '30', '60', '240', 'D', 'W', 'M']);
  });

  it('三个 venue 的周期表与宿主一致(跨半漂移守卫)', () => {
    expect(VENUES.map((venue) => venue.id)).toEqual(['binance', 'coinbase', 'hyperliquid']);
    for (const venue of VENUES) {
      const info = createHostProvider(venue.id, stubFetch().fetchImpl).info();
      expect(info.supportedTimeframes, venue.id).toEqual([...venue.timeframes]);
    }
  });
});

describe('失败映射', () => {
  it('非 2xx 时把 {code,message} 拼进 reject 的 message', async () => {
    const { fetchImpl } = stubFetch({
      status: 404,
      body: { code: 'not-covered', message: '没有这个 venue。' },
    });
    const provider = createHostProvider('kraken', fetchImpl);
    await expect(provider.getBars('BTCUSDT', '60', {}))
      .rejects.toThrow('not-covered: 没有这个 venue。');
    expect(provider.lastAsOf()).toBeUndefined();
  });

  it('429 同样带 code', async () => {
    const { fetchImpl } = stubFetch({ status: 429, body: { code: 'rate-limited', message: '太快了' } });
    await expect(createHostProvider('binance', fetchImpl).getBars('BTCUSDT', '60', {}))
      .rejects.toThrow(/rate-limited/);
  });

  it('响应体不是 JSON 时仍给出可读的 HTTP 状态', async () => {
    const { fetchImpl } = stubFetch({ status: 500, jsonThrows: true });
    await expect(createHostProvider('binance', fetchImpl).getBars('BTCUSDT', '60', {}))
      .rejects.toThrow(/HTTP 500/);
  });

  it('响应体缺 message 时用 HTTP 状态补一句', async () => {
    const { fetchImpl } = stubFetch({ status: 429, body: { code: 'rate-limited' } });
    await expect(createHostProvider('binance', fetchImpl).getBars('BTCUSDT', '60', {}))
      .rejects.toThrow('rate-limited: HTTP 429');
  });

  it('网络 reject 原样露出,fetch 层不吞', async () => {
    const { fetchImpl } = stubFetch({ body: SUCCESS });
    const failing: FetchLike = async () => { throw new Error('offline'); };
    await expect(createHostProvider('binance', fetchImpl).getBars('BTCUSDT', '60', {}))
      .resolves.toBeDefined();
    await expect(createHostProvider('binance', failing).getBars('BTCUSDT', '60', {}))
      .rejects.toThrow('offline');
  });

  it('成功响应形状不符时逐项报错', async () => {
    const cases: unknown[] = [
      null,
      {},
      { bars: [], asOf: 'someday' },
      { bars: [1], asOf: 1 },
      { bars: [{ time: 1, open: 1, high: 1, low: 1, close: 'x' }], asOf: 1 },
      { bars: [{ time: 1, open: 1, high: 1, low: 1 }], asOf: 1 },
    ];
    for (const body of cases) {
      const { fetchImpl } = stubFetch({ body });
      await expect(createHostProvider('binance', fetchImpl).getBars('BTCUSDT', '60', {}))
        .rejects.toThrow();
    }
  });
});

describe('缺省 fetch', () => {
  it('不传 fetchImpl 时用全局 fetch', async () => {
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      status: 200,
      json: async () => SUCCESS,
    }));
    try {
      const bars = await createHostProvider('binance').getBars('BTCUSDT', '60', {});
      expect(bars).toHaveLength(1);
    } finally {
      vi.stubGlobal('fetch', original);
    }
  });
});

describe('插件 venue 的周期表', () => {
  it('后注册的周期表能被 info() 读到', () => {
    registerHostTimeframes('tencent-test', ['1', 'D']);
    const info = createHostProvider('tencent-test', stubFetch().fetchImpl).info();
    expect(info.supportedTimeframes).toEqual(['1', 'D']);
  });

  it('内置表优先:插件登记不能覆盖 binance 的能力', () => {
    registerHostTimeframes('binance', ['D']);
    const info = createHostProvider('binance', stubFetch().fetchImpl).info();
    expect(info.supportedTimeframes).toEqual(['1', '5', '15', '30', '60', '240', 'D', 'W', 'M']);
  });
});
