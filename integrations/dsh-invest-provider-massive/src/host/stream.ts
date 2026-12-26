/** 一次连接对应一个资产类别。代理、超时、重连与订阅重放由 Hub 管理。 */
import type { ConnectionDriver, ConnectionInit, ConnectionSocket, StreamChannel, StreamFacet, StreamFrame, StreamSpec } from 'dsh-invest';
import type { MassiveFeed } from '../config.ts';
import { resolveKey, type MassiveAuthOptions } from './auth.ts';
import { channelOf, channels, eventChannel, payloadOf } from './channels.ts';
import { MassiveError, tokenlessError } from './http.ts';
import { recordOf } from './parse.ts';
import { instruments, type MassiveInstrumentKind } from './symbols.ts';

/**
 * 上游把 Key 错误和未订阅 WebSocket 都报成 auth_failed。
 * 只用 message 消歧，不能把可能含有凭据的原文交给 Hub。
 */
function rejection(status: string, message: unknown): MassiveError {
  const hint = typeof message === 'string' ? message : '';
  if (status === 'max_connections' || /(?:maximum|max|too many) (?:concurrent )?connections|connection limit/i.test(hint)) {
    return new MassiveError('rate-limited', 'Massive 推送连接数已达上限，请检查是否有其他连接占用同一市场。');
  }
  if (status === 'not_authorized' || /\b(?:plan|subscription|upgrade|entitlement)\b/i.test(hint)) {
    return new MassiveError('forbidden', '当前 Massive 套餐没有此 WebSocket 权限，请核对市场和实时或延迟订阅。可将 stream 设为 off 使用 REST。');
  }
  if (status === 'auth_failed') {
    return new MassiveError('unauthorized', 'Massive 推送认证失败，请检查当前工作区的 MASSIVE_API_KEY。');
  }
  return new MassiveError('upstream', 'Massive 拒绝推送请求，请检查订阅频道和标的。');
}

export function massiveStreamFacet(
  auth: MassiveAuthOptions, kind: MassiveInstrumentKind, feed: Exclude<MassiveFeed, 'off'>,
): StreamFacet {
  const { market, feed: asset } = instruments[kind];
  // 货币只有实时入口。
  const delayed = feed === 'delayed' && kind !== 'fx' && kind !== 'crypto';
  const url = `wss://${delayed ? 'delayed' : 'socket'}.massive.com/${asset}`;
  return {
    caps: {
      channels: Object.keys(channels[kind]) as StreamChannel[],
      markets: [market], timeframes: ['1m'], push: true, unwatch: true,
      connKey: (spec) => JSON.stringify([asset, spec.workspace ?? '']),
    },
    async connect(init) {
      if (!init.openSocket) throw new MassiveError('upstream', '宿主没有提供 WebSocket 端口。');
      const workspace = init.specs[0]?.workspace;
      if (!init.specs.length || init.specs.some((spec) => spec.workspace !== workspace)) {
        throw new RangeError('Massive 连接需要同一工作区的订阅。');
      }
      const initial = init.specs.map((spec) => ({ spec, name: channelOf(kind, spec) }));
      const key = await resolveKey({ ...auth, workspaceRoot: workspace ?? auth.workspaceRoot });
      if (!key) throw tokenlessError();
      init.signal.throwIfAborted();
      const socket = await init.openSocket(url, { workspace });
      return driverOf(socket, init, kind, key, initial);
    },
  };
}

function driverOf(
  socket: ConnectionSocket, init: ConnectionInit, kind: MassiveInstrumentKind, key: string,
  initial: readonly { spec: StreamSpec; name: string }[],
): ConnectionDriver {
  const topics = new Map<string, Map<string, StreamChannel>>();
  const queue: StreamFrame[] = [];
  let wake: (() => void) | undefined;
  let authenticated = false;
  let confirmed = false;
  let ended = false;
  let failure: MassiveError | undefined;
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });

  function confirm() {
    if (confirmed) return;
    confirmed = true;
    resolveReady();
  }

  function abort() { finish(); }
  function finish(error?: MassiveError) {
    if (ended) return;
    ended = true;
    failure = error;
    init.signal.removeEventListener('abort', abort);
    if (!confirmed) rejectReady(error ?? new MassiveError('upstream', 'Massive 推送连接已关闭。'));
    wake?.();
    socket.close();
  }

  function send(action: string, params: string) {
    if (ended || !params) return;
    try {
      socket.send(JSON.stringify({ action, params }));
    } catch {
      // 发送异常可能带认证原文。
      finish(new MassiveError('upstream', 'Massive 推送消息发送失败。'));
    }
  }

  function subscribe(spec: StreamSpec, name = channelOf(kind, spec)) {
    if (ended) return;
    if (spec.workspace !== init.specs[0]?.workspace) throw new RangeError('Massive 不允许跨工作区订阅。');
    const keys = topics.get(name) ?? new Map<string, StreamChannel>();
    keys.set(spec.key, spec.channel);
    const first = !topics.has(name);
    topics.set(name, keys);
    if (first && authenticated) send('subscribe', name);
  }
  for (const { spec, name } of initial) subscribe(spec, name);

  function receive(row: Record<string, unknown>) {
    if (ended) return;
    if (row['ev'] === 'status') {
      switch (row['status']) {
        case 'auth_success':
          if (!authenticated) {
            authenticated = true;
            send('subscribe', [...topics.keys()].join(','));
          }
          break;
        case 'success':
          if (authenticated) confirm();
          break;
        case 'auth_failed':
        case 'error':
        case 'not_authorized':
        case 'max_connections':
          finish(rejection(row['status'], row['message']));
      }
      return;
    }
    if (!authenticated) return;
    const keys = topics.get(eventChannel(row) ?? '');
    if (!keys) return;
    for (const [topic, channel] of keys) {
      const payload = payloadOf(row, channel);
      if (!payload) continue;
      confirm();
      if (queue.length >= 1024) queue.shift();
      queue.push({ kind: 'frame', key: topic, payload });
      wake?.();
      wake = undefined;
    }
  }

  socket.onOpen(() => send('auth', key));
  socket.onMessage((data) => {
    let packet: unknown;
    try { packet = JSON.parse(data); } catch { return; }
    for (const item of Array.isArray(packet) ? packet : [packet]) {
      const row = recordOf(item);
      if (row) receive(row);
    }
  });
  socket.onError(() => finish(new MassiveError('upstream', 'Massive 推送连接出错。')));
  socket.onClose(() => finish());
  init.signal.addEventListener('abort', abort, { once: true });
  if (init.signal.aborted) abort();

  async function* frames(): AsyncGenerator<StreamFrame> {
    while (!ended || queue.length) {
      const frame = queue.shift();
      if (frame) yield frame;
      else await new Promise<void>((resolve) => { wake = resolve; });
    }
    if (failure) throw failure;
  }

  return {
    ready,
    frames: frames(),
    subscribe,
    unsubscribe(spec) {
      const name = channelOf(kind, spec);
      const keys = topics.get(name);
      if (!keys?.delete(spec.key) || keys.size) return;
      topics.delete(name);
      if (authenticated) send('unsubscribe', name);
    },
    async close() { finish(); },
  };
}
