/**
 * 单执行体接管:同一 workspace 只认 epoch 最大的页面,旧页面转只读。
 *
 * 这一组用**真的**宿主 `createChannel` + 真的客户端通道,中间只隔一条内存桥。
 * 这样断言的是两侧真的按同一套 epoch 语义对话,而不是各自对着替身自说自话。
 * @module tests/client/supersede
 */

import { createElement } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createClientChannel,
  type ClientChannel,
} from '../../src/client/channel/client.ts';
import { InvestTab } from '../../src/client/components/invest-tab.tsx';
import { DICT_EN } from '../../src/client/i18n.ts';
import { createLocaleSource } from '../../src/client/locale-source.ts';
import { getShell, mountShell, type FetchResponseLike } from '../../src/client/shell.ts';
import { createChannel, type Channel } from '../../src/host/channel/server.ts';
import type { ActionResult } from '../../src/shared/actions.ts';
import { TestCtx } from './helpers/harness.ts';
import { bridgeFactory, type ClientSide } from './helpers/bridge.ts';
import { flush, mount } from './helpers/kit.ts';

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
    url: 'ws://localhost:3000/dsh-invest/mux',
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
    }));
    expect(host.readyPath()).toBe('chart');

    // 另一个标签页(更高 epoch)接管。openTab 的只读通知会触发 React 更新,所以包在 act 里。
    const secondSockets: ClientSide[] = [];
    let second!: ClientChannel;
    await flush(() => { second = openChannel(host, secondSockets, { epoch: 2 }); });

    expect(shell.getSnapshot().readonly).toBe(true);
    expect(view.text()).toContain(DICT_EN['page.readonly']);

    expect(await shell.documentsFor('main').commit({ symbol: 'ETH' }, 0)).toMatchObject({
      ok: false,
      code: 'superseded',
    });
    expect(fetchCalls).toEqual([]);

    view.unmount();
    second.dispose();
    host.dispose();
  });
});
