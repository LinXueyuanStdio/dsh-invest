/**
 * 单执行体接管:同一 workspace 只认 epoch 最大的页面,旧页面转只读。
 *
 * 这一组用**真的**宿主 `createChannel` + 真的客户端通道,中间只隔一条内存桥。
 * 这样断言的是两侧真的按同一套 epoch 语义对话,而不是各自对着替身自说自话。
 * @module tests/client/supersede
 */

import { EventEmitter } from 'node:events';
import { createElement } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createClientChannel,
  type ClientChannel,
  type WebSocketLike,
} from '../../src/client/channel/client.ts';
import { InvestTab } from '../../src/client/components/invest-tab.tsx';
import { DICT_EN } from '../../src/client/i18n.ts';
import { createLocaleSource } from '../../src/client/locale-source.ts';
import { createInvestSettings } from '../../src/client/settings.ts';
import { getShell, mountShell, type FetchResponseLike } from '../../src/client/shell.ts';
import { createChannel, type Channel, type ChannelSocket } from '../../src/host/channel/server.ts';
import { createInvestHandler } from '../../src/index.ts';
import { DEFAULT_CHART_DOCUMENT } from '../../src/shared/document.ts';
import { DEFAULT_PREFS } from '../../src/shared/prefs.ts';
import type { ActionResult } from '../../src/shared/actions.ts';
import { TestCtx } from './helpers/harness.ts';
import { flush, mount } from './helpers/kit.ts';

/** 浏览器一侧的 socket(客户端通道看到的那个)。 */
class ClientSide implements WebSocketLike {
  readonly url: string;
  /** 客户端→宿主帧。 */
  readonly frames: Array<Record<string, unknown>> = [];
  /** 宿主→客户端帧。 */
  readonly received: Array<Record<string, unknown>> = [];
  private readonly listeners = new Map<string, Array<(event: any) => void>>();
  host?: HostSide;

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: any) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  send(data: string): void {
    this.frames.push(JSON.parse(data) as Record<string, unknown>);
    this.host?.deliver(data);
  }

  close(): void {
    this.host?.drop();
  }

  /** 模拟握手完成。 */
  open(): void {
    this.emit('open', {});
  }

  /** 从宿主收一帧。 */
  deliver(data: string): void {
    this.received.push(JSON.parse(data) as Record<string, unknown>);
    this.emit('message', { data });
  }

  /** 连上宿主一侧。 */
  attachHost(host: HostSide): void {
    this.host = host;
  }

  /** 收到的客户端→宿主帧。 */
  only(topic: string): Array<Record<string, unknown>> {
    return this.frames.filter((frame) => frame.topic === topic);
  }

  private emit(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
}

/** 宿主一侧的 socket。 */
class HostSide implements ChannelSocket {
  readonly sent: string[] = [];
  private readonly listeners = new Map<string, Array<(value?: unknown) => void>>();
  private readonly client: ClientSide;

  constructor(client: ClientSide) {
    this.client = client;
  }

  send(data: string): void {
    this.sent.push(data);
    this.client.deliver(data);
  }

  close(): void {
    this.client.close();
  }

  on(event: 'message', listener: (data: unknown) => void): void;
  on(event: 'close', listener: () => void): void;
  on(event: 'error', listener: (error: unknown) => void): void;
  on(event: string, listener: (value?: unknown) => void): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
  }

  /** 从客户端收一帧。 */
  deliver(data: string): void {
    for (const listener of [...(this.listeners.get('message') ?? [])]) listener(data);
  }

  /** 模拟连接断开。 */
  drop(): void {
    for (const listener of [...(this.listeners.get('close') ?? [])]) listener();
  }
}

/** 造一个把客户端通道接到宿主通道上的 socket 类。 */
function bridgeFactory(host: Channel, sockets: ClientSide[]): new (url: string) => WebSocketLike {
  return class Bridge extends ClientSide {
    constructor(url: string) {
      super(url);
      const hostSide = new HostSide(this);
      this.attachHost(hostSide);
      host.attach(hostSide);
      sockets.push(this);
    }
  };
}

/** 一个永不失败的客户端动作。 */
function ok(result: unknown): Promise<ActionResult> {
  return Promise.resolve({ ok: true, result });
}

/** 挂一个已经 ready 的客户端通道。 */
function openChannel(
  host: Channel,
  sockets: ClientSide[],
  options: {
    epoch: number;
    onRequest?: () => Promise<ActionResult>;
    onNavigate?: (path: string) => void;
    onSuperseded?: () => void;
    paths?: string[];
  },
): ClientChannel {
  const channel = createClientChannel({
    url: 'ws://localhost:3000/dsh-invest/ws',
    WebSocketImpl: bridgeFactory(host, sockets),
    onRequest: () => (options.onRequest ?? (() => ok(null)))(),
    onNavigate: options.onNavigate ?? (() => {}),
    ...(options.onSuperseded === undefined ? {} : { onSuperseded: options.onSuperseded }),
  });
  channel.connect();
  sockets.at(-1)!.open();
  channel.ready('chart', [], { paths: options.paths ?? ['chart'], epoch: options.epoch });
  return channel;
}

/** POST /chart 的请求替身(带 header 与 body 事件流)。 */
async function postChart(
  handler: (req: never, res: never) => void | Promise<void>,
  epoch: string | undefined,
  body: unknown,
): Promise<{ statusCode: number; body: unknown }> {
  const emitter = new EventEmitter();
  const result = { statusCode: 0, body: undefined as unknown };
  const req = {
    method: 'POST',
    url: '/chart',
    socket: { remoteAddress: '127.0.0.1' },
    headers: epoch === undefined ? {} : { 'x-dsh-invest-epoch': epoch },
    on(event: string, listener: (...args: unknown[]) => void) {
      emitter.on(event, listener);
      return req;
    },
  };
  const res = {
    set statusCode(value: number) { result.statusCode = value; },
    get statusCode() { return result.statusCode; },
    setHeader() {},
    end(text?: string) { result.body = text === undefined ? undefined : JSON.parse(text); },
  };
  const outcome = (handler as unknown as (req: unknown, res: unknown) => void | Promise<void>)(req, res);
  emitter.emit('data', JSON.stringify(body));
  emitter.emit('end');
  await outcome;
  return result;
}

afterEach(() => {
  getShell()?.dispose();
  vi.restoreAllMocks();
});

describe('单执行体(真宿主通道)', () => {
  test('更高 epoch 接管;旧连接收到 superseded,且收不到 req', async () => {
    const host = createChannel();
    const firstSockets: ClientSide[] = [];
    const secondSockets: ClientSide[] = [];
    const firstRequest = vi.fn(async () => ok('first'));
    const secondRequest = vi.fn(async () => ok('second'));
    let firstSuperseded = false;

    const first = openChannel(host, firstSockets, {
      epoch: 1,
      onRequest: firstRequest,
      onSuperseded: () => { firstSuperseded = true; },
    });
    const second = openChannel(host, secondSockets, { epoch: 2, onRequest: secondRequest });

    expect(firstSuperseded).toBe(true);
    expect(host.isCurrentEpoch(1)).toBe(false);
    expect(host.isCurrentEpoch(2)).toBe(true);
    expect(host.isCurrentEpoch(3)).toBe(true);
    expect(firstSockets[0]!.received).toEqual([{ ch: 'evt', topic: 'superseded' }]);
    expect(secondSockets[0]!.received).toEqual([]);

    expect(await host.request('chart.get_state', {})).toEqual({ ok: true, result: 'second' });
    expect(secondRequest).toHaveBeenCalledTimes(1);
    expect(firstRequest).not.toHaveBeenCalled();
    // 请求只落在新连接上。
    expect(firstSockets[0]!.frames.filter((frame) => frame.ch === 'req')).toEqual([]);

    first.dispose();
    second.dispose();
    host.dispose();
  });

  test('notReady 清空 readyPath;navigate 之后同一 epoch 的 ready 被接受', () => {
    const host = createChannel();
    const firstSockets: ClientSide[] = [];
    const secondSockets: ClientSide[] = [];
    const navigated: string[] = [];

    const first = openChannel(host, firstSockets, { epoch: 1 });
    const second = openChannel(host, secondSockets, {
      epoch: 2,
      onNavigate: (path) => navigated.push(path),
    });
    expect(host.readyPath()).toBe('chart');

    second.notReady();
    expect(host.readyPath()).toBeUndefined();
    // 高水位不清:旧 epoch 仍被拒,但同一 epoch(刷新后的自己)可以重新 ready。
    expect(host.isCurrentEpoch(1)).toBe(false);
    expect(host.isCurrentEpoch(2)).toBe(true);

    host.navigate('chart');
    expect(navigated).toEqual(['chart']);
    second.ready('chart', [], { paths: ['chart'], epoch: 2 });
    expect(host.readyPath()).toBe('chart');

    first.dispose();
    second.dispose();
    host.dispose();
  });

  test('旧 epoch 的提交被宿主路由拒绝(409 superseded),当前 epoch 放行', async () => {
    const host = createChannel();
    const sockets: ClientSide[] = [];
    const channel = openChannel(host, sockets, { epoch: 2 });
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => ({
        load: async () => ({ ok: true, doc: DEFAULT_CHART_DOCUMENT, source: 'default' }),
        commit: async () => ({ ok: true, revision: 1 }),
      }),
      isCurrentEpoch: (epoch) => host.isCurrentEpoch(epoch),
    });

    const stale = await postChart(handler, '1', { patch: { symbol: 'ETH' }, baseRevision: 0 });
    expect(stale.statusCode).toBe(409);
    expect(stale.body).toMatchObject({ code: 'superseded' });

    const current = await postChart(handler, '2', { patch: { symbol: 'ETH' }, baseRevision: 0 });
    expect(current.statusCode).toBe(200);
    expect(current.body).toEqual({ revision: 1 });

    channel.dispose();
    host.dispose();
  });
});

describe('客户端的只读面(真 shell + 真 React)', () => {
  test('被接管后 shell 转只读、界面提示,并且 commit 不再发请求', async () => {
    const host = createChannel();
    const shellSockets: ClientSide[] = [];
    const fetchCalls: string[] = [];
    const shell = mountShell(new TestCtx(), {
      WebSocketImpl: bridgeFactory(host, shellSockets),
      epoch: 1,
      fetchImpl: async (input): Promise<FetchResponseLike> => {
        fetchCalls.push(input);
        return { ok: true, status: 200, json: async () => ({ revision: 1 }) };
      },
    });
    shellSockets[0]!.open();
    shell.setPage('chart', () => createElement('div', null, 'chart body'));
    const view = mount(createElement(InvestTab, {
      localeSource: createLocaleSource(),
      settings: createInvestSettings(),
    }));
    expect(host.readyPath()).toBe('chart');

    // 另一个标签页(更高 epoch)接管。openTab 的只读通知会触发 React 更新,所以包在 act 里。
    const secondSockets: ClientSide[] = [];
    let second!: ClientChannel;
    await flush(() => { second = openChannel(host, secondSockets, { epoch: 2 }); });

    expect(shell.getSnapshot().readonly).toBe(true);
    expect(view.text()).toContain(DICT_EN['page.readonly']);

    expect(await shell.documents.commit({ symbol: 'ETH' }, 0)).toMatchObject({
      ok: false,
      code: 'superseded',
    });
    expect(fetchCalls).toEqual([]);

    view.unmount();
    second.dispose();
    host.dispose();
  });

  test('旧页面绕不过宿主的 epoch 门:直接 POST 旧 epoch 仍是 409', async () => {
    const host = createChannel();
    const sockets: ClientSide[] = [];
    openChannel(host, sockets, { epoch: 2 });
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      documents: () => ({
        load: async () => ({ ok: true, doc: DEFAULT_CHART_DOCUMENT, source: 'default' }),
        commit: async () => ({ ok: true, revision: 1 }),
      }),
      isCurrentEpoch: (epoch) => host.isCurrentEpoch(epoch),
    });

    const response = await postChart(handler, '1', { patch: {}, baseRevision: 0 });
    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ code: 'superseded' });
    host.dispose();
  });
});
