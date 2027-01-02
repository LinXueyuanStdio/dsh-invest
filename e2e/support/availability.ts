import WebSocket from 'ws';

// 探针直连公开服务，独立于被测 provider、宿主路由和行情缓存。
const endpoints = {
  spotData: 'https://data-api.binance.vision/api/v3/time',
  linearData: 'https://fapi.binance.com/fapi/v1/time',
  inverseData: 'https://dapi.binance.com/dapi/v1/time',
  spotArchive: 'https://data.binance.vision/data/spot/daily/trades/AVAXUSDT/AVAXUSDT-trades-2025-01-14.zip',
  inverseArchive: 'https://data.binance.vision/data/futures/cm/daily/trades/AVAXUSD_PERP/AVAXUSD_PERP-trades-2025-01-15.zip',
  linearArchive: 'https://data.binance.vision/data/futures/um/daily/trades/AVAXUSDT/AVAXUSDT-trades-2025-01-15.zip',
  spotStream: 'wss://data-stream.binance.vision/stream?streams=btcusdt@trade',
  linearBook: 'wss://fstream.binance.com/public/stream?streams=btcusdt@depth5',
  linearStream: 'wss://fstream.binance.com/market/stream?streams=btcusdt@aggTrade',
  inverseBook: 'wss://dstream.binance.com/stream?streams=btcusd_perp@depth5',
};
export type Service = keyof typeof endpoints;
const timeout = 8_000;

// 只检查握手。行情帧、订阅协议、数据是否新鲜都必须由真实用例验证。
function handshake(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      reject(new DOMException('WebSocket handshake', 'TimeoutError'));
      socket.terminate();
    }, timeout);
    socket.once('open', () => {
      clearTimeout(timer);
      resolve(101);
      socket.terminate();
    });
    socket.once('unexpected-response', (request, response) => {
      clearTimeout(timer);
      resolve(response.statusCode ?? 0);
      request.destroy();
    });
    socket.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function probe(service: Service): Promise<number> {
  const url = endpoints[service];
  if (url.startsWith('wss:')) return handshake(url);
  const archive = service.endsWith('Archive');
  const response = await fetch(url, {
    method: archive ? 'HEAD' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeout),
  });
  if (!archive && response.status === 200) {
    const clock = await response.json() as { serverTime?: number };
    if (!Number.isFinite(clock.serverTime)) throw new Error(`${service} 时间接口缺少 serverTime`);
  } else {
    await response.body?.cancel();
  }
  return response.status;
}

function networkFailure(error: unknown): string | undefined {
  if (!(error instanceof Error)) return;
  if (error.name === 'TimeoutError') return 'timeout';
  const code = (error.cause ?? error) as NodeJS.ErrnoException;
  if (code.code && /^(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/.test(code.code)) return code.code;
}

/** 同一 worker 合并并发探测。短暂断网复查一次，协议异常和非预期状态始终失败。 */
export function createAvailability(check = probe, now = Date.now) {
  const cache = new Map<Service, { expires: number; result: Promise<string | undefined> }>();
  async function verify(service: Service): Promise<string | undefined> {
    const host = new URL(endpoints[service]).host;
    for (let attempt = 0; ; attempt++) {
      let status: number;
      try {
        status = await check(service);
      } catch (error) {
        const reason = networkFailure(error);
        if (!reason) throw error;
        if (attempt === 0) continue;
        return `${service} (${host}) ${reason} ×2`;
      }
      if (status === (endpoints[service].startsWith('wss:') ? 101 : 200)) return;
      const message = `${service} (${host}) HTTP ${status}`;
      if ([403, 418, 429, 451, 502, 503, 504].includes(status)) return message;
      throw new Error(message);
    }
  }
  return (service: Service): Promise<string | undefined> => {
    const cached = cache.get(service);
    if (cached && cached.expires > now()) return cached.result;
    const result = verify(service);
    cache.set(service, { expires: now() + 60_000, result });
    return result;
  };
}

export const unavailable = createAvailability();
