/** 一次连接对应一个资产类别。代理、超时、重连与订阅重放由 Hub 管理。 */
import type { ConnectionDriver, ConnectionInit, ConnectionSocket, StreamChannel, StreamFacet, StreamFrame, StreamSpec } from 'dsh-invest';
import type { MassiveFeed } from '../config.ts';
import { resolveKey, type MassiveAuthOptions } from './auth.ts';
import { channelOf, channels, eventChannel, payloadOf } from './channels.ts';
import { MassiveError, tokenlessError } from './http.ts';
import { recordOf } from './parse.ts';
import { instruments, type MassiveInstrumentKind } from './symbols.ts';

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
        case 'auth_failed':
          finish(new MassiveError('unauthorized', 'Massive 推送认证失败，请检查 API Key 和套餐。'));
          break;
        case 'success':
          if (authenticated) confirm();
          break;
        case 'error':
        case 'not_authorized':
        case 'max_connections':
          finish(new MassiveError('forbidden', 'Massive 拒绝推送订阅，请检查频道权限与连接数。'));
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
