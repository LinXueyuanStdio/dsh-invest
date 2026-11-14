/**
 * 图表实时推送的**线协议**(浏览器 ⇄ 宿主)。
 *
 * 为什么要有这一层:Vela 的 `DataProvider.subscribe` 需要一条「交易所 → 浏览器」的
 * 推送。浏览器不能直连交易所(代理、凭据、限速都在宿主侧),所以宿主开一条 WS 把
 * 已经在跑的实时源(`host/feed/live.ts`)复用到浏览器。这个文件只放**帧的形状与
 * 校验** —— 两半共用一份,谁也别猜对方在发什么。
 *
 * 形状刻意与动作通道(`shared/frames.ts`)同构:`{ topic, ... }` 的判别联合 + 严格
 * 解析(读不懂就返回 undefined,由调用方断开或忽略)。区别是这里**没有请求/回复的
 * 关联**:订阅是长命的,事件按 `id` 路由。
 *
 * @module dsh-invest/shared/market-stream
 */

/** WS 端点路径(与 `src/index.ts` 注册的 upgrade 路由一致);会话在 `hello` 帧里给。 */
export const MARKET_STREAM_PATH = '/dsh-invest/market';

/** 推送的三种传输状态(与 host/feed/live 的 `LiveTransport` 同一套取值)。 */
export type StreamTransport = 'connecting' | 'websocket' | 'polling';

/** 浏览器 → 宿主。 */
export type MarketClientFrame =
  /** 声明本连接属于哪个会话;缺席按「无会话」解析(退回 env/cwd,与 HTTP 路由一致)。 */
  | { topic: 'hello'; sessionId?: string }
  | { topic: 'subscribe'; id: string; venue: string; ticker: string; timeframe: string; session?: 'regular' | 'extended' }
  | { topic: 'unsubscribe'; id: string };

/** 宿主 → 浏览器。 */
export type MarketHostFrame =
  /** 订阅已建立;`transport` 是**此刻**的传输方式(之后可能从 polling 回到 websocket)。 */
  | { topic: 'subscribed'; id: string; transport: StreamTransport }
  /** 一根形成中/刚收盘的 K 线。 */
  | {
    topic: 'bar';
    id: string;
    bar: { time: number; open: number; high: number; low: number; close: number; volume?: number };
    closed: boolean;
    transport: StreamTransport;
  }
  /** 订阅失败(源不可用/参数不合法)。订阅方应回退自己的轮询。 */
  | { topic: 'error'; id: string; code: 'bad-args' | 'not-covered' | 'unavailable'; message: string };

/** 一帧里字符串字段的长度上限:帧来自网络,不能让它把内存交出去。 */
const MAX_TEXT = 200;

/** 取一个非空字符串字段;不合格时 undefined。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' || text.length > MAX_TEXT ? undefined : text;
}

/** 取一个有限数字段。 */
function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 一个普通对象(排除 null/数组)。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

/**
 * 解析一帧浏览器发来的文本。
 * @param raw - socket 收到的数据(字符串或 Buffer/Uint8Array)。
 * @returns 合法帧;读不懂时 undefined(调用方断开连接)。
 */
export function parseMarketClientFrame(raw: unknown): MarketClientFrame | undefined {
  let text: string;
  if (typeof raw === 'string') text = raw;
  else if (raw instanceof Uint8Array) text = new TextDecoder().decode(raw);
  else return undefined;
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return undefined;
  }
  const frame = recordOf(payload);
  if (frame === undefined) return undefined;
  switch (frame['topic']) {
    case 'hello': {
      const sessionId = textOf(frame['sessionId']);
      return sessionId === undefined ? { topic: 'hello' } : { topic: 'hello', sessionId };
    }
    case 'subscribe': {
      const id = textOf(frame['id']);
      const venue = textOf(frame['venue']);
      const ticker = textOf(frame['ticker']);
      const timeframe = textOf(frame['timeframe']);
      if (id === undefined || venue === undefined || ticker === undefined || timeframe === undefined) {
        return undefined;
      }
      const session = frame['session'];
      if (session !== undefined && session !== 'regular' && session !== 'extended') {
        return undefined;
      }
      return {
        topic: 'subscribe',
        id,
        venue,
        ticker,
        timeframe,
        ...(session === undefined ? {} : { session }),
      };
    }
    case 'unsubscribe': {
      const id = textOf(frame['id']);
      return id === undefined ? undefined : { topic: 'unsubscribe', id };
    }
    default:
      return undefined;
  }
}

/** 序列化一帧宿主发来的文本。 */
export function serializeMarketHostFrame(frame: MarketHostFrame): string {
  return JSON.stringify(frame);
}

/**
 * 解析一帧宿主发来的文本(浏览器半用;测试也拿它钉协议)。
 * @param raw - socket 收到的数据。
 * @returns 合法帧;读不懂时 undefined(忽略这一帧,不断连接)。
 */
export function parseMarketHostFrame(raw: unknown): MarketHostFrame | undefined {
  let text: string;
  if (typeof raw === 'string') text = raw;
  else if (raw instanceof Uint8Array) text = new TextDecoder().decode(raw);
  else return undefined;
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return undefined;
  }
  const frame = recordOf(payload);
  if (frame === undefined) return undefined;
  const id = textOf(frame['id']);
  if (id === undefined) return undefined;
  switch (frame['topic']) {
    case 'subscribed': {
      const transport = transportOf(frame['transport']);
      return transport === undefined ? undefined : { topic: 'subscribed', id, transport };
    }
    case 'bar': {
      const bar = recordOf(frame['bar']);
      if (bar === undefined) return undefined;
      const time = numberOf(bar['time']);
      const open = numberOf(bar['open']);
      const high = numberOf(bar['high']);
      const low = numberOf(bar['low']);
      const close = numberOf(bar['close']);
      if (time === undefined || open === undefined || high === undefined || low === undefined || close === undefined) {
        return undefined;
      }
      const volume = numberOf(bar['volume']);
      const transport = transportOf(frame['transport']);
      return {
        topic: 'bar',
        id,
        bar: {
          time,
          open,
          high,
          low,
          close,
          ...(volume === undefined ? {} : { volume }),
        },
        closed: frame['closed'] === true,
        transport: transport ?? 'polling',
      };
    }
    case 'error': {
      const code = frame['code'];
      const message = typeof frame['message'] === 'string' ? frame['message'] : '';
      if (code !== 'bad-args' && code !== 'not-covered' && code !== 'unavailable') return undefined;
      return { topic: 'error', id, code, message };
    }
    default:
      return undefined;
  }
}

/** 传输方式的封闭集合。 */
function transportOf(value: unknown): StreamTransport | undefined {
  return value === 'connecting' || value === 'websocket' || value === 'polling' ? value : undefined;
}
