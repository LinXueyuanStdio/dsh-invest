/**
 * 场景二的全栈:一条 EMA 从 agent 工具一路走到磁盘上的 `chart.json`。
 *
 * 这一支与 `first-paint.spec.tsx` 的分工:那边把页面的行为串起来(真壳 + 真动作),
 * 但文档客户端是**替身 fetch**;这边把 fetch 也换成**真的** `createInvestHandler`
 * 与真的临时目录里的 `createDocumentStore`,中间只保留两条替身:Vela 的端口
 * (jsdom 里跑不起真图表)与传输层(内存桥,`./helpers/bridge.ts`)。
 *
 * 于是这一条断言回答的是「整条链有没有接上」:agent 看到的工具 → broker → 真宿主
 * WebSocket 通道 → 真客户端通道 → 真 shell 的动作分发 → 真 `chart.apply_script`
 * → 真 HTTP 处理器 → 真磁盘存储(原子写 + CAS)。任何一处形状不一致都会在这里断,
 * 而不是只对着某一层的替身自说自话。
 *
 * @module tests/client/scenarios/apply-ema
 */

import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/*
 * 真 Vela 不进 jsdom(WebGL/Canvas/尺寸测量)。被替换的只有端口实现;动作、通道、
 * 路由与磁盘全部是真的。
 */
vi.mock('../../../src/client/chart/vela-controller.ts', () => import('../chart/fake-vela.ts'));

import { ChartPage } from '../../../src/client/components/chart-page.tsx';
import { InvestTab } from '../../../src/client/components/invest-tab.tsx';
import { createLocaleSource } from '../../../src/client/locale-source.ts';
import { createInvestSettings } from '../../../src/client/settings.ts';
import {
  getShell,
  mountShell,
  type FetchLike,
  type FetchResponseLike,
} from '../../../src/client/shell.ts';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry } from '../../../src/host/actions/registry.ts';
import { invoke } from '../../../src/host/actions/tool.ts';
import { createChannel, type Channel } from '../../../src/host/channel/server.ts';
import { createDocumentStore } from '../../../src/host/document/index.ts';
import { createInvestHandler } from '../../../src/index.ts';
import type { EngineBar, EngineOutput } from '../../../src/shared/engines.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';
import { oneChartCharts } from '../../host/helpers/charts.ts';
import { TestCtx } from '../helpers/harness.ts';
import { bridgeFactory, type ClientSide } from '../helpers/bridge.ts';
import { flush, mount } from '../helpers/kit.ts';
import { fake, lastController } from '../chart/fake-vela.ts';

/** 两根 K 线:动作在空 bars 上会拒绝,所以必须真有数据。 */
const BARS: EngineBar[] = [
  { time: 1000, open: 1, high: 2, low: 1, close: 2 },
  { time: 2000, open: 2, high: 3, low: 2, close: 3 },
];

/** 处理器宽类型(形参 `never` 见 `tests/host/document/routes.spec.ts` 的说明)。 */
type Handler = (req: never, res: never) => void | Promise<void>;

/** 一次处理器调用的结果。 */
interface HttpResult {
  status: number;
  body: string;
}

/**
 * 把 `fetch` 接到真的 HTTP 处理器上。
 *
 * 请求/响应都是最小替身(与 `tests/host/document/routes.spec.ts` 同一个形状):
 * GET 直接 await 处理器(它自己要写响应);POST 的 body 必须在处理器**注册监听之后**
 * 才 emit,所以先调用处理器(同步注册并返回 pending promise),再灌数据。
 * @param handler - `createInvestHandler` 的返回值。
 * @returns 可交给 `mountShell` 的 `fetchImpl`。
 */
function httpFetch(handler: Handler): FetchLike {
  return async (input, init) => {
    const result: HttpResult = { status: 0, body: '' };
    const response = {
      set statusCode(value: number) { result.status = value; },
      get statusCode() { return result.status; },
      setHeader() { /* 响应头不是这一层的断言对象 */ },
      end(text?: string) { result.body = text ?? ''; },
    };
    const method = init?.method ?? 'GET';
    const request: {
      method: string;
      url: string;
      socket: { remoteAddress: string };
      headers: Record<string, string>;
      on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
      destroy?: () => void;
    } = {
      method,
      url: input,
      socket: { remoteAddress: '127.0.0.1' },
      headers: init?.headers ?? {},
    };
    if (method === 'POST') {
      const emitter = new EventEmitter();
      request.on = (event, listener) => {
        emitter.on(event, listener);
        return request;
      };
      request.destroy = () => { /* 用例不会触发 1 MB 上限 */ };
      const outcome = handler(request as never, response as never);
      emitter.emit('data', init?.body ?? '');
      emitter.emit('end');
      await outcome;
    } else {
      await handler(request as never, response as never);
    }
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      json: async () => JSON.parse(result.body) as unknown,
    } satisfies FetchResponseLike;
  };
}

/**
 * 在 act 作用域里等到某个条件成立。
 *
 * 这一层会碰真实磁盘(`store.load()` 的 mkdir/read/write),所以不能只排微任务 ——
 * 必须让出真实的事件循环;而状态更新仍要发生在 act 里。
 * @param predicate - 条件。
 * @param label - 超时时的说明。
 */
async function settleUntil(predicate: () => boolean, label: string): Promise<void> {
  await flush(async () => {
    const deadline = Date.now() + 5000;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error(`等待超时:${label}`);
      await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
  });
}

let host: Channel | undefined;
let dir: string | undefined;

beforeEach(() => {
  fake.reset();
  fake.bars = BARS;
});

afterEach(async () => {
  getShell()?.dispose();
  host?.dispose();
  host = undefined;
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  dir = undefined;
  vi.restoreAllMocks();
});

describe('场景二全栈:agent 说「加一条 EMA」', () => {
  test('invest_action → broker → WS → 页面 → 动作 → HTTP → 临时 chart.json', async () => {
    dir = await mkdtemp(join(tmpdir(), 'dsh-invest-apply-ema-'));
    const file = join(dir, '.dsh-invest', 'chart.json');
    const store = createDocumentStore({ file });

    host = createChannel();
    const hostActions = createActionRegistry();
    const broker = createBroker({
      hostActions,
      client: host,
      clientActions: () => host!.actions(),
    });
    const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
      charts: () => oneChartCharts(store),
      isCurrentEpoch: (epoch) => host!.isCurrentEpoch(epoch),
    }) as unknown as Handler;

    // 真壳 + 真客户端通道;只有传输层是内存桥。
    const sockets: ClientSide[] = [];
    const shell = mountShell(new TestCtx(), {
      WebSocketImpl: bridgeFactory(host, sockets),
      fetchImpl: httpFetch(handler),
      epoch: 1,
    });
    sockets[0]!.open();
    // 壳只传 t/locale；这里包一层补上 slug，等价于 ChartTabsPage 里挂当前那张图。
    const Page = (props: { t?: never; locale?: never }): ReturnType<typeof createElement> =>
      createElement(ChartPage, { ...props, slug: 'main' } as never);
    shell.setPage('chart', Page);

    // 客户端 pine 引擎:执行体在浏览器侧,这里只替身它的产出。
    const output: EngineOutput = { plots: [{ title: 'EMA', values: [1, 2] }] };
    shell.engines.register({
      language: 'pine',
      side: 'client',
      capabilities: { incremental: false, visibleRange: false, inputs: false },
      run: async () => output,
    });

    const view = mount(createElement(InvestTab, {
      localeSource: createLocaleSource(),
      settings: createInvestSettings(),
    }));
    // 首屏:文档由**真**存储从磁盘读到(第一次读会建默认文档),页面随后 ready。
    await settleUntil(
      () => host?.readyPath() === 'chart' && fake.created.length === 1,
      '页面 ready 且控制器已挂载',
    );

    // agent 能发现这个动作,靠的是页面 ready 时 self-report 的清单 —— 也就是说
    // 下面这一步真的跨了 WebSocket,而不是直接引用动作对象。
    expect(host.actions().map((action) => action.name)).toContain('chart.apply_script');

    const before = await store.load();
    if (!before.ok) throw new Error(`初始文档读不出来:${before.message}`);

    // 「agent 说加一条 EMA」= 一次工具调用。之后全是产品代码。
    const result = await invoke(broker, {
      name: 'chart.apply_script',
      args: { source: 'plot(ta.ema(close, 20))', title: 'EMA' },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(`动作失败:${String(result.code)} ${result.message}`);

    // 磁盘上的 chart.json 是真的被改过:studies +1、revision 推进一格。
    const written = JSON.parse(await readFile(file, 'utf8')) as {
      revision: number;
      studies: Array<{ language: string; title: string; source: string }>;
    };
    expect(written.revision).toBe(before.doc.revision + 1);
    expect(written.studies).toHaveLength(before.doc.studies.length + 1);
    expect(written.studies.at(-1)).toMatchObject({
      language: 'pine',
      title: 'EMA',
      source: 'plot(ta.ema(close, 20))',
    });

    // 文档落盘之后,画布也真的被要求挂上这条指标(端口上恰好一次)。
    expect(lastController().calls.addStudy).toHaveLength(1);
    expect(lastController().calls.addStudy[0]?.title).toBe('EMA');

    view.unmount();
  });
});
