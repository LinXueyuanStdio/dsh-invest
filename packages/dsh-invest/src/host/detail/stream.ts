/**
 * 标的详情的宿主推送中心：一条 WS 上复用多个 `(venue, ticker, section)` 订阅。
 *
 * 浏览器只发订阅帧；取数、节流、工作区出站面仍在宿主。现有 provider 都是 REST，
 * 所以这里按固定间隔轮询（默认 5 分钟），把 `DetailResponse` 原样推回。将来某个
 * provider 有 WebSocket 时，替换这里的取数循环即可，浏览器协议不变。
 *
 * 三条约束：
 *  1. **初始数据不在这里抢**：面板打开时先走一次 HTTP 读，WS 只负责后续快照；
 *     这样首屏不需要等一个轮询周期，也不会把「首屏」和「后台推送」混成两种状态。
 *  2. **同一订阅只打一次上游**：多个页面/单元格共用一个 key，最后一个退订才停。
 *  3. **失败是帧**：读取失败推 `snapshot` 的失败信封，连接级错误只断这一条连接。
 *
 * @module dsh-invest/host/detail/stream
 */

import type { DetailLive, DetailResponse, DetailResult, DetailSection } from '../../shared/detail.ts';
import type { DetailStreamHostFrame } from '../../shared/detail-stream.ts';
import { parseDetailClientFrame, serializeDetailHostFrame } from '../../shared/detail-stream.ts';
import type { ChannelSocket } from '../channel/server.ts';
import type { WorkspaceHints } from '../workspace.ts';

/** 默认轮询间隔：REST 源统一 5 分钟（用户可感知的自动刷新）。 */
export const DETAIL_POLL_MS: Readonly<Record<DetailSection, number>> = {
  news: 5 * 60_000,
  // 公告按天才变，轮询间隔与 profile 同级。
  announcements: 5 * 60_000,
  profile: 5 * 60_000,
  // 盘口是行情面：REST 回退用 3s，而不是 5 分钟。新闻/简况才用 5 分钟。
  depth: 3_000,
};

/** 宿主读取面；生产实现是 `DetailService.read`。 */
export interface DetailStreamRead {
  (
    section: DetailSection,
    query: { readonly venue: string; readonly ticker: string; readonly locale: 'zh' | 'en' },
    hints: WorkspaceHints,
  ): Promise<DetailResponse<unknown>>;
}

/** 推送中心构造参数。 */
export interface DetailStreamOptions {
  readonly read: DetailStreamRead;
  /** 尝试拿 provider 的上游推送；返回 undefined 时回退 REST 轮询。 */
  readonly live?: (
    section: DetailSection,
    query: { readonly venue: string; readonly ticker: string; readonly locale: 'zh' | 'en' },
    hints: WorkspaceHints,
    onResult: (result: DetailResult<unknown>) => void,
  ) => Promise<DetailLive | undefined>;
  readonly resolveRoot: (sessionId: string | undefined) => Promise<string>;
  /** 轮询间隔；测试可压缩。 */
  readonly pollMs?: Partial<Record<DetailSection, number>>;
  readonly warn?: (message: string) => void;
}

/** 一条浏览器连接。 */
interface Client {
  readonly socket: ChannelSocket;
  readonly subscriptions: Map<string, string>;
  root: Promise<string> | undefined;
  closed: boolean;
}

/** 一条共享订阅。 */
interface Shared {
  readonly key: string;
  readonly clientIds: Map<Client, Set<string>>;
  readonly mode: 'poll' | 'stream';
  readonly timer?: ReturnType<typeof setInterval>;
  readonly live?: DetailLive;
  last?: DetailResponse<unknown>;
}

/** 推送中心面。 */
export interface DetailStreams {
  attach(socket: ChannelSocket): () => void;
  stop(): void;
  stats(): { clients: number; subscriptions: number };
}

/** 订阅 key：工作区必须进 key，代理/设置才不会被串用。 */
function keyOf(root: string, query: { venue: string; ticker: string; section: DetailSection; locale: string }): string {
  return [root, query.venue, query.ticker, query.section, query.locale].join('\u0000');
}

/** 造一个详情推送中心。 */
export function createDetailStreams(options: DetailStreamOptions): DetailStreams {
  const warn = options.warn ?? (() => {});
  const pollMs = { ...DETAIL_POLL_MS, ...options.pollMs };
  const clients = new Set<Client>();
  const shared = new Map<string, Shared>();
  const creating = new Map<string, Promise<Shared>>();

  const send = (client: Client, frame: DetailStreamHostFrame): void => {
    if (client.closed) return;
    try {
      client.socket.send(serializeDetailHostFrame(frame));
    } catch (error) {
      warn(`详情推送发送失败(已断开):${String(error)}`);
      closeClient(client);
    }
  };

  const closeClient = (client: Client): void => {
    if (client.closed) return;
    client.closed = true;
    for (const id of [...client.subscriptions.keys()]) release(client, id);
    clients.delete(client);
    try { client.socket.close(); } catch { /* 已关闭 */ }
  };

  const release = (client: Client, id: string): void => {
    const key = client.subscriptions.get(id);
    if (key === undefined) return;
    client.subscriptions.delete(id);
    const entry = shared.get(key);
    if (entry === undefined) return;
    const ids = entry.clientIds.get(client);
    ids?.delete(id);
    if (ids === undefined || ids.size === 0) entry.clientIds.delete(client);
    if (entry.clientIds.size === 0) {
      if (entry.timer !== undefined) clearInterval(entry.timer);
      entry.live?.close();
      shared.delete(key);
    }
  };

  const sharedFor = async (
    client: Client,
    id: string,
    query: { venue: string; ticker: string; section: DetailSection; locale: 'zh' | 'en' },
    root: string,
  ): Promise<Shared> => {
    const key = keyOf(root, query);
    const existing = shared.get(key);
    if (existing !== undefined) return existing;
    const pending = creating.get(key);
    if (pending !== undefined) return pending;

    const create = (async (): Promise<Shared> => {
      const hints = { workspace: root };
      let liveSource: DetailLive['source'] | undefined;
      const broadcast = (result: DetailResult<unknown>): void => {
        const response: DetailResponse<unknown> = result.ok === true
          ? {
            ok: true,
            section: query.section,
            source: liveSource ?? { id: 'live', label: { zh: '实时', en: 'Live' } },
            asOf: result.asOf,
            fetchedAt: Date.now(),
            ...(result.stale === true ? { stale: true } : {}),
            data: result.data,
          }
          : { ok: false, code: result.code, message: result.message, retryable: result.retryable ?? true };
        const current = shared.get(key);
        if (current === undefined) return;
        current.last = response;
        for (const [target, ids] of current.clientIds) {
          for (const clientId of ids) send(target, { topic: 'snapshot', id: clientId, response });
        }
      };

      let live: DetailLive | undefined;
      if (options.live !== undefined) {
        try {
          live = await options.live(
            query.section,
            { venue: query.venue, ticker: query.ticker, locale: query.locale },
            hints,
            broadcast,
          );
        } catch (error) {
          warn(`详情推送 ${key} 订阅失败，回退轮询：${String(error)}`);
        }
      }
      if (live !== undefined) {
        liveSource = live.source;
        const entry: Shared = { key, clientIds: new Map(), mode: 'stream', live };
        shared.set(key, entry);
        return entry;
      }
      const timer = setInterval(() => {
        const current = shared.get(key);
        if (current === undefined) return;
        void options.read(query.section, { venue: query.venue, ticker: query.ticker, locale: query.locale }, hints)
          .then((response) => {
            current.last = response;
            for (const [target, ids] of current.clientIds) {
              for (const clientId of ids) send(target, { topic: 'snapshot', id: clientId, response });
            }
          })
          .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            for (const [target, ids] of current.clientIds) {
              for (const clientId of ids) send(target, { topic: 'error', id: clientId, code: 'upstream-error', message });
            }
          });
      }, pollMs[query.section]);
      const entry: Shared = { key, clientIds: new Map(), mode: 'poll', timer };
      shared.set(key, entry);
      return entry;
    })();

    creating.set(key, create);
    try {
      return await create;
    } finally {
      creating.delete(key);
    }
  };

  const handle = (client: Client, raw: unknown): void => {
    const frame = parseDetailClientFrame(raw);
    if (frame === undefined) {
      warn('详情推送收到读不懂的帧，已断开这条连接。');
      closeClient(client);
      return;
    }
    if (frame.topic === 'hello') {
      client.root = options.resolveRoot(frame.sessionId);
      return;
    }
    if (frame.topic === 'unsubscribe') {
      release(client, frame.id);
      return;
    }
    const root = client.root ?? options.resolveRoot(undefined);
    client.root = root;
    void root.then(async (resolved) => {
      if (client.closed) return;
      release(client, frame.id);
      const entry = await sharedFor(client, frame.id, {
        venue: frame.venue,
        ticker: frame.ticker,
        section: frame.section,
        locale: frame.locale,
      }, resolved);
      if (client.closed) return;
      const ids = entry.clientIds.get(client) ?? new Set<string>();
      ids.add(frame.id);
      entry.clientIds.set(client, ids);
      client.subscriptions.set(frame.id, entry.key);
      send(client, { topic: 'subscribed', id: frame.id, mode: entry.mode, intervalMs: entry.mode === 'stream' ? 0 : pollMs[frame.section] });
    }, (error: unknown) => {
      send(client, { topic: 'error', id: frame.id, code: 'unavailable', message: `解析工作区失败:${String(error)}` });
    });
  };

  return {
    attach(socket) {
      const client: Client = { socket, subscriptions: new Map(), root: undefined, closed: false };
      clients.add(client);
      socket.on('message', (data) => { handle(client, data); });
      socket.on('close', () => { closeClient(client); });
      socket.on('error', (error) => { warn(`详情推送连接出错:${String(error)}`); closeClient(client); });
      return () => { closeClient(client); };
    },
    stop() {
      for (const client of [...clients]) closeClient(client);
      for (const entry of shared.values()) {
        if (entry.timer !== undefined) clearInterval(entry.timer);
        entry.live?.close();
      }
      shared.clear();
    },
    stats() {
      return { clients: clients.size, subscriptions: shared.size };
    },
  };
}
