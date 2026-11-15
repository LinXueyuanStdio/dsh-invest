/**
 * Hub 的浏览器通道：一条 WS 上复用多个逻辑订阅。
 *
 * 协议（JSON 文本帧）:
 *  客户端 → `{op:'subscribe', id, venue, family, symbol, timeframe, channel, depth?, limit?}`
 *          `{op:'unsubscribe', id}`
 *  服务端 → `{op:'subscribed', id}` / `{op:'unsubscribed', id}`
 *          `{op:'frame', id, payload, closed?}` / `{op:'status', id, state}`
 *          `{op:'error', id?, code, message}`
 *
 * 失败是帧不是断开：坏参数/源不存在只回 `error`，连接保留；连接关闭时停掉全部订阅。
 * 工作区不在这条通道上：M3 只推公共行情，凭据/私有流走各自计划。
 *
 * @module dsh-invest/host/invest/hub/stream-channel
 */

import { FeedError } from '../../feed/index.ts';
import type { ChannelSocket } from '../../channel/server.ts';
import type { ContractSpec, MarketFamily } from '../../../shared/invest/identity.ts';
import type { StreamChannel, StreamRequest, StreamSpec } from '../../../shared/invest/stream.ts';
import type { HubSubscription, InvestHub } from './index.ts';

/** 构造参数。 */
export interface HubStreamChannelOptions {
  readonly hub: InvestHub;
  /** 把浏览器会话 id 解析成工作区根；用于按工作区选代理。 */
  readonly workspaceOf?: (sessionId: string) => Promise<string | undefined> | string | undefined;
  readonly warn?: (message: string) => void;
}

/** 通道面：`createUpgradeHandler` 只要 `attach`。 */
export interface HubStreamChannel {
  attach(socket: ChannelSocket): () => void;
  /** 当前挂在这条通道上的浏览器连接数（`/health` 的 `clients`）。 */
  stats(): { readonly clients: number };
}

/** 浏览器连接的工作区声明。 */
interface HelloFrame {
  readonly op: 'hello';
  readonly sessionId?: string;
}

/** 一条订阅的入参。 */
interface SubscribeFrame {
  readonly op: 'subscribe';
  readonly id: string;
  readonly venue: string;
  readonly family?: MarketFamily;
  readonly symbol: string;
  readonly timeframe: string;
  readonly channel?: StreamChannel;
  /** 合约条款；`perp`/`future`/`option` 必须在帧里带全，否则 Hub 拒为 bad-args。 */
  readonly contract?: unknown;
  /** 常规/扩展时段；缺省 regular。 */
  readonly session?: unknown;
  readonly depth?: number;
  readonly limit?: number;
}

/** 写缓冲高水位：超过它就先不写，交给 topic 层的「只留最新」兜住。 */
const HIGH_WATER_BYTES = 1 << 20;

/**
 * 校验订阅帧里的合约条款。
 *
 * 按 `family` 判**必填**，而不是只查「给了的字段形状对不对」：`future` 没有
 * expiry、`option` 没有 strike/right 时，Hub 的 `marketKey` 会抛一个原始 TypeError
 * —— 浏览器只能看到一条没有码的异常，而它其实是订阅参数错。
 *
 * @param value - 原始 JSON 值。
 * @param family - 帧里的市场族；缺省按 `spot` 调用方已经补过。
 * @returns `undefined` = 没给；`null` = 形状不合法；否则规整后的合约。
 */
function contractOf(value: unknown, family: MarketFamily): ContractSpec | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const margin = row['margin'];
  if (margin !== 'linear' && margin !== 'inverse') return null;
  const settle = row['settle'];
  if (typeof settle !== 'string' || settle.trim() === '') return null;
  const expiry = row['expiry'];
  if (expiry !== undefined && (typeof expiry !== 'number' || !Number.isFinite(expiry))) return null;
  const strike = row['strike'];
  if (strike !== undefined && (typeof strike !== 'number' || !Number.isFinite(strike) || strike <= 0)) return null;
  const right = row['right'];
  if (right !== undefined && right !== 'call' && right !== 'put') return null;
  if (family === 'future' && expiry === undefined) return null;
  if (family === 'option' && (strike === undefined || right === undefined)) return null;
  return {
    margin,
    settle: settle.trim(),
    ...(expiry === undefined ? {} : { expiry }),
    ...(strike === undefined ? {} : { strike }),
    ...(right === undefined ? {} : { right }),
  };
}

/** 把 ws 的消息（string/Buffer/ArrayBuffer）读成文本。 */
function textOf(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw instanceof Uint8Array) return new TextDecoder().decode(raw);
  return String(raw);
}

/**
 * 从异常里取稳定错误码。
 *
 * 非 `FeedError`（ready 超时、驱动内部抛错）默认 **upstream-error**：这是客户端
 * 会退避重试的一类。折成 `bad-args` 等于告诉浏览器「参数永远不对、别试了」，
 * 一次握手抖动从此变成永久轮询。
 */
function codeOf(error: unknown): string {
  if (error instanceof FeedError) return error.code;
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'upstream-error';
}

/** 校验过的一帧。 */
interface ValidSubscription extends Omit<SubscribeFrame, 'contract' | 'session'> {
  readonly contract?: ContractSpec;
  readonly session?: 'regular' | 'extended';
}

/**
 * 造一条 Hub 浏览器通道。
 * @param options - Hub 与诊断出口。
 * @returns 可按连接 `attach` 的通道。
 */
export function createHubStreamChannel(options: HubStreamChannelOptions): HubStreamChannel {
  const { hub, warn } = options;
  let clients = 0;

  return {
    stats() {
      return { clients };
    },

    attach(socket) {
      clients += 1;
      const subscriptions = new Map<string, Promise<HubSubscription>>();
      let closed = false;
      let workspace: Promise<string | undefined> = Promise.resolve(undefined);

      const send = (payload: unknown): void => {
        if (closed) return;
        try {
          socket.send(JSON.stringify(payload));
        } catch (error) {
          warn?.(`[hub] 发送失败:${error instanceof Error ? error.message : String(error)}`);
        }
      };

      const stopAll = (): void => {
        if (closed) return;
        closed = true;
        clients = Math.max(0, clients - 1);
        for (const pending of subscriptions.values()) {
          void pending.then((subscription) => subscription.stop()).catch(() => {});
        }
        subscriptions.clear();
      };

      const subscribe = async (frame: ValidSubscription): Promise<void> => {
        const resolvedWorkspace = await workspace;
        const request: StreamRequest = {
          ...(resolvedWorkspace === undefined ? {} : { workspace: resolvedWorkspace }),
          series: {
            venue: frame.venue,
            family: frame.family ?? 'spot',
            ...(frame.contract === undefined ? {} : { contract: frame.contract }),
            symbol: frame.symbol,
            timeframe: frame.timeframe as StreamSpec['series']['timeframe'],
          },
          channel: frame.channel ?? 'bars',
          ...(frame.session === undefined ? {} : { session: frame.session }),
          ...(frame.depth === undefined ? {} : { depth: frame.depth }),
          ...(frame.limit === undefined ? {} : { limit: frame.limit }),
        };
        const pending = hub.subscribe(request.series.venue, request, {
          /*
           * 慢消费者必须被**记为没接住**，而不是让 `socket.send` 排进无界缓冲。
           * 返回 false 时 topic 层只保留一个待发值（latest）或触发 reset（journal），
           * 这是唯一能阻止一个卡住的标签页把宿主内存吃满的地方。
           */
          push: (payload) => {
            const buffered = (socket as { readonly bufferedAmount?: number }).bufferedAmount ?? 0;
            if (buffered > HIGH_WATER_BYTES) return false;
            send({ op: 'frame', id: frame.id, ...(payload as Record<string, unknown>) });
            return true;
          },
          status: (state) => send({ op: 'status', id: frame.id, state }),
        });
        subscriptions.set(frame.id, pending);
        try {
          await pending;
          /*
           * ack 之前客户端可能已经 `unsubscribe`（或断开）：那时条目已被删掉，
           * 再补一个 `subscribed` 会让客户端以为订阅还活着。只回仍然在册的那条。
           */
          if (subscriptions.get(frame.id) === pending) send({ op: 'subscribed', id: frame.id });
        } catch (error) {
          if (subscriptions.get(frame.id) !== pending) return;
          subscriptions.delete(frame.id);
          send({ op: 'error', id: frame.id, code: codeOf(error), message: error instanceof Error ? error.message : String(error) });
        }
      };

      const handle = (raw: unknown): void => {
        let frame: { op?: unknown; id?: unknown };
        try {
          frame = JSON.parse(textOf(raw)) as { op?: unknown; id?: unknown };
        } catch {
          send({ op: 'error', code: 'bad-args', message: '帧不是合法 JSON' });
          return;
        }
        if (frame.op === 'hello') {
          const hello = frame as unknown as HelloFrame;
          if (typeof hello.sessionId === 'string' && options.workspaceOf !== undefined) {
            workspace = Promise.resolve(options.workspaceOf(hello.sessionId)).catch(() => undefined);
          }
          return;
        }
        if (frame.op === 'subscribe') {
          const one = frame as unknown as SubscribeFrame;
          if (typeof one.id !== 'string' || one.id.trim() === ''
            || typeof one.venue !== 'string' || one.venue.trim() === ''
            || typeof one.symbol !== 'string' || one.symbol.trim() === ''
            || typeof one.timeframe !== 'string' || one.timeframe.trim() === '') {
            send({ op: 'error', code: 'bad-args', message: 'subscribe 缺 id/venue/symbol/timeframe' });
            return;
          }
          if (one.session !== undefined && one.session !== 'regular' && one.session !== 'extended') {
            send({ op: 'error', id: one.id, code: 'bad-args', message: `session 只能是 regular 或 extended` });
            return;
          }
          const contract = contractOf(one.contract, one.family ?? 'spot');
          if (contract === null) {
            send({ op: 'error', id: one.id, code: 'bad-args', message: 'contract 需要 margin/settle，可选 expiry/strike/right' });
            return;
          }
          if (subscriptions.has(one.id)) {
            send({ op: 'error', id: one.id, code: 'bad-args', message: `订阅 id '${one.id}' 重复` });
            return;
          }
          void subscribe({
            op: 'subscribe',
            id: one.id,
            venue: one.venue,
            symbol: one.symbol,
            timeframe: one.timeframe,
            ...(one.family === undefined ? {} : { family: one.family }),
            ...(one.channel === undefined ? {} : { channel: one.channel }),
            ...(one.depth === undefined ? {} : { depth: one.depth }),
            ...(one.limit === undefined ? {} : { limit: one.limit }),
            ...(contract === undefined ? {} : { contract }),
            ...(one.session === undefined ? {} : { session: one.session }),
          });
          return;
        }
        if (frame.op === 'unsubscribe') {
          if (typeof frame.id !== 'string') {
            send({ op: 'error', code: 'bad-args', message: 'unsubscribe 缺 id' });
            return;
          }
          const pending = subscriptions.get(frame.id);
          subscriptions.delete(frame.id);
          void pending?.then((subscription) => subscription.stop()).catch(() => {});
          send({ op: 'unsubscribed', id: frame.id });
          return;
        }
        send({ op: 'error', code: 'bad-args', message: `未知 op '${String(frame.op)}'` });
      };

      socket.on('message', handle);
      socket.on('close', stopAll);
      socket.on('error', (error) => {
        // 错误也走 stopAll；`closed` 守卫保证 clients 只减一次。
        warn?.(`[hub] 连接错误:${error instanceof Error ? error.message : String(error)}`);
        stopAll();
      });

      return stopAll;
    },
  };
}
