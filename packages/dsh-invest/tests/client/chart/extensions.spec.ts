/**
 * Vela contribution 面:按钮、面板、图例动作。
 * @module tests/client/chart/extensions
 */
import { describe, expect, it, vi } from 'vitest';
import { EditorView } from '@codemirror/view';

const captured = vi.hoisted(() => ({
  icons: [] as Array<[string, string]>,
  actions: [] as any[],
  panels: [] as any[],
  legends: [] as any[],
  attachments: [] as any[],
  natives: [] as any[],
}));

vi.mock('@luxalgo/vela/plugin', () => ({
  registerIcon: (id: string, svg: string) => { captured.icons.push([id, svg]); },
  registerWidgetAction: (action: unknown) => { captured.actions.push(action); return () => {}; },
  registerSidePanel: (panel: unknown) => { captured.panels.push(panel); return () => {}; },
  registerLegendAction: (action: unknown) => { captured.legends.push(action); return () => {}; },
  registerWidgetAttachment: (att: unknown) => { captured.attachments.push(att); return () => {}; },
  registerNativeIndicator: (desc: unknown) => { captured.natives.push(desc); return () => {}; },
  registerChartType: () => () => {},
  registerRendererLayer: () => () => {},
  registerLocale: () => () => {},
  msg: (id: string, defaultMessage: string) => ({ id, defaultMessage }),
}));

import { setWatchlistPanelProvider } from '../../../src/client/invest/panel-host.ts';
import { chartContributionRegistry } from '../../../src/client/chart/contributions/registry.ts';
import { applyPanel } from '../../../src/client/chart/contributions/adapters/panels.ts';
import { PREDICTION_PANEL_ID } from '../../../src/client/chart/prediction-panel.ts';
import { panelApiOf } from '../../../src/client/chart/contributions/api.ts';
import {
  configureVelaExtensions,
  configureVelaReplay,
  installVelaExtensions,
  OPEN_LAYOUT_EVENT,
  VELA_PANELS,
} from '../../../src/client/chart/extensions.ts';

/** 假 context。 */
function fakeContext(overrides: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  const replay = {
    active: false,
    state: {
      active: false, playing: false, cursorTime: null as number | null,
      remaining: 0, intervalMs: 1000,
    },
    bounds: { first: 100, last: 200 } as { first: number; last: number } | null,
    start: vi.fn(async () => { replay.state.active = true; replay.active = true; }),
    stop: vi.fn(() => { replay.state.active = false; replay.active = false; }),
    step: vi.fn(() => { replay.state.cursorTime = 101; }),
    play: vi.fn(() => { replay.state.playing = true; }),
    pause: vi.fn(() => { replay.state.playing = false; }),
    on: vi.fn((event: string, cb: (payload?: unknown) => void) => {
      const set = listeners.get(event) ?? new Set<(payload?: unknown) => void>();
      set.add(cb);
      listeners.set(event, set);
      return () => { set.delete(cb); };
    }),
    emit(event: string, payload?: unknown) {
      for (const cb of listeners.get(event) ?? []) cb(payload);
    },
  };
  const clickHandlers: Array<(event: { time: number | null }) => void> = [];
  const chart = {
    renderer: {
      onClick: (cb: (event: { time: number | null }) => void) => {
        clickHandlers.push(cb);
        return () => {};
      },
    },
    indicators: () => [] as any[],
  };
  const ctx = {
    symbol: 'binance:BTCUSDT',
    host: document.createElement('div'),
    pointer: { time: 123 },
    replay,
    togglePanel: vi.fn(),
    toast: vi.fn(),
    setSymbol: vi.fn(),
    addIndicator: vi.fn(),
    dockStrip: vi.fn(() => () => {}),
    chart,
    cells: [{ chart }],
    click(time: number | null) { for (const cb of clickHandlers) cb({ time }); },
    ...overrides,
  };
  return { ctx, replay };
}

/** Pine 面板里的按钮(按文案找,顺序变化不影响用例)。 */
function pineButton(body: HTMLElement, label: string): HTMLButtonElement {
  return [...body.querySelectorAll<HTMLButtonElement>('.dsh-invest-ext-button')]
    .find((one) => one.textContent === label)!;
}

/** 让图表自选面板读到一份真实形状的文档。 */
function stubWatchlist(items: string[]): void {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ document: { schemaVersion: 2, revision: 1, items: items.map((instrumentId) => ({ instrumentId })) } }),
  })));
}

/** 核心自己也是新接缝的消费者:面板由 install 时登记、由适配器落到 seam 上。 */
function applyCorePanels(): void {
  const marks = { add() {}, set() {}, remove() {}, clear() {}, defineGroup() {} };
  for (const contribution of chartContributionRegistry.list('panel')) {
    applyPanel(contribution as never, {
      seam: {
        registerSidePanel: (desc) => { captured.panels.push(desc); return () => {}; },
      },
      dockStripFor: () => () => () => {},
      apiFor: (ctx, header) => panelApiOf(
        (contribution as { id: string }).id,
        ctx as never,
        {
          locale: () => 'zh',
          market: {} as never,
          marks: marks as never,
          marketChanges: { subscribe: () => () => {} },
        },
        {
          ...(header?.slot === undefined ? {} : { headerSlot: header.slot }),
          dockStrip: (el) => (ctx as { dockStrip?: (e: HTMLElement) => () => void }).dockStrip?.(el) ?? (() => {}),
          setMaximized: (v) => { header?.setMaximized?.(v); },
        },
      ),
      warn: () => {},
    });
  }
}

describe('installVelaExtensions', () => {
  it('注册图标/按钮/面板/图例动作,并能驱动回放、面板与图例', async () => {
    configureVelaReplay({ intervalMs: 500, autoPlay: true });
    installVelaExtensions();
    installVelaExtensions();
    applyCorePanels();
    expect(captured.icons.length).toBe(11);
    expect(captured.actions.map((a) => a.id)).toEqual(['dsh-invest.intraday', 'dsh-invest.kline', 'dsh-invest.layout', 'dsh-invest.replay', 'dsh-invest.replay-from-here']);
    expect(captured.panels.map((p) => p.id)).toContain(VELA_PANELS.pine);
    expect(captured.panels.map((p) => p.id)).toContain(VELA_PANELS.detail);
    expect(captured.panels.map((p) => p.id)).toContain(VELA_PANELS.overlay);
    expect(captured.panels.map((p) => p.id)).toContain(PREDICTION_PANEL_ID);
    expect(captured.natives.map((n) => (n as { type?: string }).type)).toContain('dsh-invest-candle-overlay');
    expect(captured.legends[0]?.id).toBe('dsh-invest.indicator-source');
    expect(captured.attachments[0]?.id).toBe('dsh-invest.replay-bar');
    const layoutAction = captured.actions.find((a) => a.id === 'dsh-invest.layout');
    const onLayout = vi.fn();
    window.addEventListener(OPEN_LAYOUT_EVENT, onLayout);
    layoutAction.run(fakeContext().ctx);
    expect(onLayout).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_LAYOUT_EVENT, onLayout);
    const replayAction = captured.actions.find((a) => a.id === 'dsh-invest.replay');
    const { ctx, replay } = fakeContext();
    const noHistory = fakeContext();
    noHistory.replay.bounds = null;
    replayAction.run(noHistory.ctx);
    expect(noHistory.ctx.toast).toHaveBeenCalledWith('当前标的没有可回放的历史。', 'error');

    replay.state.active = true;
    replayAction.run(ctx);
    expect(replay.stop).toHaveBeenCalled();

    const legend = captured.legends[0];
    legend.run(ctx, { source: 'plot(close)' });
    expect(ctx.togglePanel).toHaveBeenCalledWith(VELA_PANELS.pine, true);

    const contextReplay = captured.actions.find((a) => a.id === 'dsh-invest.replay-from-here');
    contextReplay.run(ctx);
    expect(ctx.toast).toHaveBeenCalledWith('已选开始,再选择结束日期。');

    const attachment = captured.attachments[0];
    const barCtx = fakeContext().ctx;
    const dispose = attachment.mount({
      ...barCtx,
      dockStrip: (node: HTMLElement) => { document.body.append(node); return () => { node.remove(); }; },
    });
    const strip = document.querySelector('.dsh-invest-ext-replaybar') as HTMLElement;
    barCtx.replay.emit('replay:end');
    expect(strip.hidden).toBe(true);
    void barCtx.replay.start();
    barCtx.replay.state.remaining = 2;
    barCtx.replay.state.cursorTime = 100;
    barCtx.replay.emit('replay:start');
    expect(strip.hidden).toBe(false);
    dispose();

    const byId = (id: string) => captured.panels.find((p) => p.id === id);

    stubWatchlist(['binance:BTCUSDT']);
    const watchBody = document.createElement('div');
    const watch = byId(VELA_PANELS.watchlist)!.mount(ctx, watchBody, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    (watchBody.querySelector('.dsh-invest-ext-list-row') as HTMLButtonElement).click();
    expect(ctx.setSymbol).toHaveBeenCalledWith('binance:BTCUSDT');
    watch?.onChart?.({});

    const orderBody = document.createElement('div');
    byId(VELA_PANELS.orders)!.mount(ctx, orderBody, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(orderBody.textContent).toContain('交易服务不可用');

    const pineBody = document.createElement('div');
    const pine = byId(VELA_PANELS.pine)!.mount(ctx, pineBody, {});
    expect(pineBody.querySelector('.cm-content')).not.toBeNull();
    (pineBody.querySelector('.dsh-invest-ext-button') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ctx.addIndicator).toHaveBeenCalled();
    ctx.addIndicator.mockImplementationOnce(() => { throw new Error('引擎拒绝'); });
    (pineBody.querySelector('.dsh-invest-ext-button') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pineBody.textContent).toContain('引擎拒绝');
    pine?.onOpen?.();
    pine?.destroy?.();
  });

  it('切 cell 时 onChart 把面板改绑到新的 Vela', async () => {
    const panel = captured.panels.find((p) => p.id === VELA_PANELS.pine)!;
    const first = { renderer: {}, indicators: () => [{ id: 'a', title: 'A', source: 'plot(1)' }] };
    const second = { renderer: {}, indicators: () => [{ id: 'b', title: 'B', source: 'plot(2)' }] };
    const ctx = fakeContext().ctx as any;
    ctx.chart = first;
    const body = document.createElement('div');
    const mounted = panel.mount(ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Array.from(body.querySelector('select')!.options).map((one) => one.textContent))
      .toEqual(['新建脚本', 'A']);

    mounted?.onChart?.(second);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Array.from(body.querySelector('select')!.options).map((one) => one.textContent))
      .toEqual(['新建脚本', 'B']);
    mounted?.destroy?.();
  });

  it('切 cell 时在途校验被 abort,旧格的编辑不再 apply', async () => {
    const byId = (id: string) => captured.panels.find((p) => p.id === id)!;
    const updated: string[] = [];
    let resolveValidate: ((result: { ok: true }) => void) | undefined;
    let seen: AbortSignal | undefined;
    configureVelaExtensions({
      async read() { return { extensions: {}, revision: 1 }; },
      async update() {},
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
      validateScript(_source, signal) {
        seen = signal;
        return new Promise((resolve) => { resolveValidate = resolve; });
      },
    });
    const first = {
      id: 'ind-1',
      renderer: {},
      indicators: () => [{ id: 'ind-1', title: 'A', source: 'plot(1)' }],
      updateCode: async (source: string) => {
        updated.push(source);
        return { ok: true, error: null };
      },
    };
    const second = { renderer: {}, indicators: () => [] as any[] };
    const ctx = fakeContext().ctx as any;
    ctx.chart = first;
    const body = document.createElement('div');
    const mounted = byId(VELA_PANELS.pine).mount(ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    captured.legends[0].run(ctx, { id: 'ind-1', source: 'plot(1)' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const view = EditorView.findFromDOM(body.querySelector('.cm-editor')!)!;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'plot(2)' } });
    await new Promise((resolve) => setTimeout(resolve, 750));
    expect(seen?.aborted).toBe(false);

    mounted?.onChart?.(second);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen?.aborted).toBe(true);
    resolveValidate?.({ ok: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updated).toEqual([]);
    mounted?.destroy?.();
  });

  it('Pine 面板已经打开时,再看另一条指标的源码会直接换掉编辑器', async () => {
    installVelaExtensions();
    applyCorePanels();
    const legend = captured.legends[0];
    const panel = captured.panels.find((p) => p.id === VELA_PANELS.pine)!;
    const ctx = fakeContext().ctx as any;
    ctx.chart = {
      renderer: {},
      indicators: () => [
        { id: 'a', title: 'A', source: 'plot(111)' },
        { id: 'b', title: 'B', source: 'plot(222)' },
      ],
    };
    const body = document.createElement('div');
    const mounted = panel.mount(ctx, body, {});

    legend.run(ctx, { id: 'a', source: 'plot(111)' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(body.textContent).toContain('plot(111)');
    legend.run(ctx, { id: 'b', source: 'plot(222)' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(body.textContent).toContain('plot(222)');
    mounted?.destroy?.();
  });

  it('回放六态:loading/paused/playing/finished/error 与重试/关闭', async () => {
    configureVelaReplay({ intervalMs: 1000, autoPlay: false });
    const { ctx, replay } = fakeContext();
    replay.state.remaining = 2;
    replay.state.cursorTime = 100;
    const host = document.createElement('div');
    const dispose = captured.attachments[0].mount({
      ...ctx,
      dockStrip: (node: HTMLElement) => { host.append(node); return () => {}; },
    });
    const strip = host.querySelector('.dsh-invest-ext-replaybar') as HTMLElement;
    const action = captured.actions.find((a) => a.id === 'dsh-invest.replay');
    replay.emit('replay:end', { reason: 'stopped' });
    action.run(ctx);
    const picker = ctx.host.querySelector('.dsh-invest-ext-replay-picker') as HTMLElement;
    expect(picker.textContent).toContain('选择回放开始');
    expect(strip.hidden).toBe(true);
    ctx.click(100);
    expect(picker.textContent).toContain('再选择结束日期');
    ctx.click(200);
    expect(picker.textContent).toContain('区间');
    (picker.querySelector('.dsh-invest-ext-button-primary') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(strip.textContent).toContain('回放已暂停');

    const buttons = strip.querySelectorAll<HTMLButtonElement>('.dsh-invest-ext-button');
    buttons[2]!.click();
    replay.emit('replay:play');
    expect(strip.textContent).toContain('回放中');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(replay.pause).toHaveBeenCalled();
    replay.state.playing = false;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(replay.play).toHaveBeenCalled();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(replay.step).toHaveBeenCalled();

    replay.emit('replay:end', { reason: 'finished' });
    expect(strip.textContent).toContain('回放结束。');
    replay.emit('replay:end', { reason: 'market' });
    expect(ctx.toast).toHaveBeenCalledWith('已切换标的,回放结束。');

    const failing = fakeContext();
    failing.replay.start.mockRejectedValueOnce(new Error('加载失败'));
    const failingHost = document.createElement('div');
    captured.attachments[0].mount({
      ...failing.ctx,
      dockStrip: (node: HTMLElement) => { failingHost.append(node); return () => {}; },
    });
    failing.replay.state.active = false;
    failing.replay.emit('replay:end', { reason: 'stopped' });
    action.run(failing.ctx);
    failing.ctx.click(100);
    failing.ctx.click(200);
    (failing.ctx.host.querySelector('.dsh-invest-ext-button-primary') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(failingHost.textContent).toContain('加载失败');
    const failStrip = failingHost.querySelector('.dsh-invest-ext-replaybar') as HTMLElement;
    const failButtons = failStrip.querySelectorAll<HTMLButtonElement>('.dsh-invest-ext-button');
    failButtons[4]!.click();
    expect(failing.ctx.replay.start).toHaveBeenCalledTimes(2);
    failButtons[5]!.click();
    expect(failStrip.hidden).toBe(true);
    dispose();
  });

  it('Watchlist 空列表/读取失败/筛选,Order Panel 非回放 gate', async () => {
    const byId = (id: string) => captured.panels.find((p) => p.id === id);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ document: { items: [] } }) })));
    const empty = document.createElement('div');
    byId(VELA_PANELS.watchlist)!.mount(fakeContext().ctx, empty, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(empty.textContent).toContain('自选为空');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('索引坏了'); }));
    const bad = document.createElement('div');
    byId(VELA_PANELS.watchlist)!.mount(fakeContext().ctx, bad, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bad.textContent).toContain('自选读取失败');
    expect(bad.textContent).toContain('索引坏了');

    stubWatchlist(['binance:BTCUSDT', 'binance:ETHUSDT']);
    const filtered = document.createElement('div');
    byId(VELA_PANELS.watchlist)!.mount(fakeContext().ctx, filtered, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    const filterInput = filtered.querySelector('input')!;
    filterInput.value = 'NOPE';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(filtered.textContent).toContain('没有匹配的标的');

    const inactive = fakeContext();
    inactive.replay.state.active = false;
    const order = document.createElement('div');
    byId(VELA_PANELS.orders)!.mount(inactive.ctx, order, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order.textContent).toContain('交易服务不可用');
  });

  it('顶栏 Replay 图标随 selecting/loading/paused/playing/finished/error 切换', async () => {
    configureVelaReplay({ intervalMs: 1000, autoPlay: false });
    const top = document.createElement('button');
    top.setAttribute('aria-label', '回放');
    document.body.append(top);
    const { ctx, replay } = fakeContext();
    replay.state.remaining = 2;
    replay.state.cursorTime = 100;
    const host = document.createElement('div');
    captured.attachments[0].mount({
      ...ctx,
      dockStrip: (node: HTMLElement) => { host.append(node); return () => {}; },
    });
    replay.state.active = false;
    replay.emit('replay:end', { reason: 'stopped' });
    const action = captured.actions.find((a) => a.id === 'dsh-invest.replay');
    action.run(ctx);
    expect(top.dataset['replayState']).toBe('selecting-start');
    ctx.click(100);
    expect(top.dataset['replayState']).toBe('selecting-end');
    ctx.click(200);
    expect(top.dataset['replayState']).toBe('ready');
    (ctx.host.querySelector('.dsh-invest-ext-button-primary') as HTMLButtonElement).click();
    expect(top.dataset['replayState']).toBe('loading');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(top.dataset['replayState']).toBe('paused');
    replay.emit('replay:play');
    expect(top.dataset['replayState']).toBe('playing');
    replay.emit('replay:end', { reason: 'finished' });
    expect(top.dataset['replayState']).toBe('finished');
    replay.start.mockRejectedValueOnce(new Error('坏了'));
    replay.state.active = false;
    action.run(ctx);
    ctx.click(100);
    ctx.click(200);
    (ctx.host.querySelector('.dsh-invest-ext-button-primary') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(top.dataset['replayState']).toBe('error');
    top.remove();
  });

  it('区间输入/到最新/键盘/结束暂停与订单 gate', async () => {
    configureVelaReplay({ intervalMs: 1000, autoPlay: true });
    const { ctx, replay } = fakeContext();
    replay.bounds = { first: 100, last: Date.parse('2024-01-02T00:00') };
    replay.state.remaining = 2;
    replay.state.cursorTime = 100;
    const host = document.createElement('div');
    captured.attachments[0].mount({
      ...ctx,
      dockStrip: (node: HTMLElement) => { host.append(node); return () => {}; },
    });
    const picker = ctx.host.querySelector('.dsh-invest-ext-replay-picker') as HTMLElement;
    const action = captured.actions.find((a) => a.id === 'dsh-invest.replay');
    replay.state.active = false;
    replay.emit('replay:end', { reason: 'stopped' });
    action.run(ctx);
    const inputs = picker.querySelectorAll<HTMLInputElement>('input');
    const buttons = picker.querySelectorAll<HTMLButtonElement>('.dsh-invest-ext-button');
    buttons[0]!.click();
    expect(picker.textContent).toContain('先选择开始 bar');
    buttons[2]!.click();
    action.run(ctx);
    const strip = host.querySelector('.dsh-invest-ext-replaybar') as HTMLElement;
    strip.querySelectorAll<HTMLButtonElement>('.dsh-invest-ext-button')[0]!.click();
    expect(replay.start).not.toHaveBeenCalled();

    inputs[1]!.value = '2024-01-02T00:00';
    inputs[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    inputs[0]!.value = '2024-01-01T00:00';
    inputs[0]!.dispatchEvent(new Event('change', { bubbles: true }));
    buttons[0]!.click();
    inputs[1]!.value = '2023-12-31T00:00';
    inputs[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(picker.textContent).toContain('结束必须晚于开始');
    inputs[1]!.value = '2024-01-02T00:00';
    inputs[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(picker.textContent).toContain('区间');
    buttons[1]!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(replay.play).toHaveBeenCalled();
    const speed = strip.querySelector<HTMLSelectElement>('.dsh-invest-ext-speed')!;
    replay.state.playing = true;
    speed.value = '2000';
    speed.dispatchEvent(new Event('change', { bubbles: true }));
    expect(replay.play).toHaveBeenLastCalledWith(2000);
    strip.querySelectorAll<HTMLButtonElement>('.dsh-invest-ext-button')[0]!.click();
    expect(replay.start).toHaveBeenCalled();

    const end = Date.parse('2024-01-02T00:00');
    replay.state.cursorTime = end;
    replay.emit('replay:step');
    expect(replay.pause).toHaveBeenCalled();
    expect(ctx.toast).toHaveBeenCalledWith('到达区间结束,已暂停。');

    replay.state.active = false;
    action.run(ctx);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(picker.hidden).toBe(true);

    action.run(ctx);
    inputs[0]!.value = '2024-01-01T00:00';
    inputs[0]!.dispatchEvent(new Event('change', { bubbles: true }));
    inputs[1]!.value = '2024-01-02T00:00';
    inputs[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(replay.start).toHaveBeenCalled();

    const noCells = fakeContext();
    delete (noCells.ctx as unknown as { cells?: unknown }).cells;
    const noCellsDispose = captured.attachments[0].mount({
      ...noCells.ctx,
      dockStrip: () => () => {},
    });
    noCellsDispose();

    const orderCtx = fakeContext();
    orderCtx.replay.state.active = true;
    const order = document.createElement('div');
    captured.panels.find((p) => p.id === VELA_PANELS.orders)!.mount(orderCtx.ctx, order, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order.textContent).toContain('回放中不能下单。');
  });

  it('Pine 草稿保存/保存失败/读取失败与清空', async () => {
    const byId = (id: string) => captured.panels.find((p) => p.id === id);
    const updates: any[] = [];
    configureVelaExtensions({
      async read() { return { extensions: {}, revision: 1 }; },
      async update(mutator) { updates.push(mutator({})); },
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
    });
    const body = document.createElement('div');
    byId(VELA_PANELS.pine)!.mount(fakeContext().ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    pineButton(body, '清空').click();
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(updates.length).toBeGreaterThan(0);
    expect(body.textContent).toContain('草稿已保存');

    configureVelaExtensions({
      async read() { return { extensions: {}, revision: 1 }; },
      async update() { throw new Error('写不进'); },
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
    });
    const failBody = document.createElement('div');
    byId(VELA_PANELS.pine)!.mount(fakeContext().ctx, failBody, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    pineButton(failBody, '清空').click();
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(failBody.textContent).toContain('写不进');

    configureVelaExtensions({
      async read() { throw new Error('读不到草稿'); },
      async update() {},
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
    });
    const readFail = document.createElement('div');
    byId(VELA_PANELS.pine)!.mount(fakeContext().ctx, readFail, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readFail.textContent).toContain('草稿读取失败');

    const clearBody = document.createElement('div');
    byId(VELA_PANELS.pine)!.mount(fakeContext().ctx, clearBody, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    pineButton(clearBody, '清空').click();
    pineButton(clearBody, '添加到图表').click();
    expect(clearBody.textContent).toContain('先写一段 Pine 脚本');
  });

  it('看源码不落草稿;关面板把防抖里的改动落下去', async () => {
    const byId = (id: string) => captured.panels.find((p) => p.id === id)!;
    const updates: any[] = [];
    configureVelaExtensions({
      async read() { return { extensions: {}, revision: 1 }; },
      async update(mutator) { updates.push(mutator({})); },
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
    });
    const ctx = fakeContext().ctx as any;
    ctx.chart = {
      renderer: {},
      indicators: () => [{ id: 'ind-1', title: 'Indicator', source: 'plot(123)' }],
    };
    const body = document.createElement('div');
    const handle = byId(VELA_PANELS.pine).mount(ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    captured.legends[0].run(ctx, { id: 'ind-1', source: 'plot(123)' });
    await new Promise((resolve) => setTimeout(resolve, 600));
    // 别的用例的防抖保存可能落在同一个桥上,只看这份源码有没有被当成草稿。
    expect(updates.some((one) => one.pine?.draft === 'plot(123)')).toBe(false);
    expect(body.textContent).toContain('已载入指标源码');

    const picker = body.querySelector('select')!;
    picker.value = '';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    pineButton(body, '清空').click();
    handle?.destroy?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(updates.some((one) => one.pine?.draft === '')).toBe(true);
  });

  it('下拉框列出图上的脚本指标;选已有指标时隐藏「添加到图表」', async () => {
    const byId = (id: string) => captured.panels.find((p) => p.id === id)!;
    const ctx = fakeContext().ctx as any;
    ctx.chart = {
      renderer: {},
      indicators: () => [
        { id: 'a', title: 'EMA', source: 'plot(1)' },
        { id: 'b', title: 'RSI', source: 'plot(2)' },
      ],
    };
    const body = document.createElement('div');
    const mounted = byId(VELA_PANELS.pine).mount(ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    const picker = body.querySelector('select')!;
    expect(Array.from(picker.options).map((one) => one.textContent)).toEqual(['新建脚本', 'EMA', 'RSI']);

    picker.value = 'b';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(body.textContent).toContain('plot(2)');
    expect(pineButton(body, '添加到图表').hidden).toBe(true);

    picker.value = '';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pineButton(body, '添加到图表').hidden).toBe(false);
    mounted?.destroy?.();
  });

  it('改源码先前端校验,通过后才 apply', async () => {
    const byId = (id: string) => captured.panels.find((p) => p.id === id)!;
    const updated: string[] = [];
    const validated: string[] = [];
    configureVelaExtensions({
      async read() { return { extensions: {}, revision: 1 }; },
      async update() {},
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
      async validateScript(source) { validated.push(source); return { ok: true }; },
    });
    const handle = {
      id: 'ind-1',
      title: 'Indicator',
      source: 'plot(9)',
      updateCode: async (source: string) => {
        updated.push(source);
        return { ok: true, error: null };
      },
    };
    const ctx = fakeContext().ctx as any;
    ctx.chart = { renderer: {}, indicators: () => [handle] };
    const body = document.createElement('div');
    const mounted = byId(VELA_PANELS.pine).mount(ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    captured.legends[0].run(ctx, { id: 'ind-1', source: 'plot(9)' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const view = EditorView.findFromDOM(body.querySelector('.cm-editor')!)!;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'plot(42)' } });
    await new Promise((resolve) => setTimeout(resolve, 750));

    expect(validated).toEqual(['plot(42)']);
    expect(updated).toEqual(['plot(42)']);
    expect(body.textContent).toContain('已保存');
    mounted?.destroy?.();
  });

  it('前端校验失败时不 apply,画布保持上一版', async () => {
    const byId = (id: string) => captured.panels.find((p) => p.id === id)!;
    const updated: string[] = [];
    configureVelaExtensions({
      async read() { return { extensions: {}, revision: 1 }; },
      async update() {},
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
      async validateScript() { return { ok: false, message: '第 2 行:未声明变量' }; },
    });
    const handle = {
      id: 'ind-1',
      title: 'Indicator',
      source: 'plot(9)',
      updateCode: async (source: string) => {
        updated.push(source);
        return { ok: true, error: null };
      },
    };
    const ctx = fakeContext().ctx as any;
    ctx.chart = { renderer: {}, indicators: () => [handle] };
    const body = document.createElement('div');
    const mounted = byId(VELA_PANELS.pine).mount(ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    captured.legends[0].run(ctx, { id: 'ind-1', source: 'plot(9)' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const view = EditorView.findFromDOM(body.querySelector('.cm-editor')!)!;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'plot(43)' } });
    await new Promise((resolve) => setTimeout(resolve, 750));

    expect(updated).toEqual([]);
    expect(body.textContent).toContain('第 2 行');
    mounted?.destroy?.();
  });

  it('Pine 恢复草稿,Watchlist 使用 provider 列表,回放失败进入 error', async () => {
    let ext: any = { pine: { draft: '//@version=5\nindicator("Draft")' } };
    configureVelaExtensions({
      async read() { return { extensions: ext, revision: 1 }; },
      async update(mutator) { ext = mutator(ext); },
      saveReplayInterval: vi.fn(),
      locale: () => 'zh',
    });
    const byId = (id: string) => captured.panels.find((p) => p.id === id);
    const ctx: any = fakeContext().ctx;
    ctx.chart = {
      renderer: {},
      indicators: () => [],
      data: {
        ready: async () => {},
        resolve: () => ({ provider: 'binance', ticker: 'BTCUSDT' }),
        symbols: () => [{ ticker: 'ETHUSDT' }, { ticker: 'SOLUSDT' }],
      },
    };
    const warm = document.createElement('div');
    byId(VELA_PANELS.pine)!.mount(ctx, warm, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    const body = document.createElement('div');
    byId(VELA_PANELS.pine)!.mount(ctx, body, {});
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(body.textContent).toContain('已恢复上次未添加的草稿。');

    stubWatchlist(['binance:ETHUSDT', 'binance:SOLUSDT']);
    const watchBody = document.createElement('div');
    byId(VELA_PANELS.watchlist)!.mount(ctx, watchBody, {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(watchBody.textContent).toContain('ETHUSDT');

    const layoutAction = captured.actions.find((a) => a.id === 'dsh-invest.layout');
    const onLayout = vi.fn();
    window.addEventListener(OPEN_LAYOUT_EVENT, onLayout);
    layoutAction.run(fakeContext().ctx);
    expect(onLayout).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_LAYOUT_EVENT, onLayout);
    const replayAction = captured.actions.find((a) => a.id === 'dsh-invest.replay');
    const failing = fakeContext();
    const barBody = document.createElement('div');
    captured.attachments[0].mount({
      ...failing.ctx,
      dockStrip: (node: HTMLElement) => { barBody.append(node); return () => {}; },
    });
    failing.replay.start.mockRejectedValueOnce(new Error('加载失败'));
    failing.replay.state.active = false;
    failing.replay.emit('replay:end', { reason: 'stopped' });
    replayAction.run(failing.ctx);
    failing.ctx.click(100);
    failing.ctx.click(200);
    (failing.ctx.host.querySelector('.dsh-invest-ext-button-primary') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(barBody.textContent).toContain('加载失败');
  });
});


describe('富自选视图宿主', () => {
  it('宽屏打开不自动最大化,窄屏首次打开才铺满;点击行走 onSelectSymbol', () => {
    installVelaExtensions();
    applyCorePanels();
    const dispose = vi.fn();
    const mount = vi.fn((host: HTMLElement, api: { onSelectSymbol(symbol: string): void }) => {
      host.dataset['rich'] = 'yes';
      api.onSelectSymbol('BINANCE:ETHUSDT');
      return dispose;
    });
    const off = setWatchlistPanelProvider(() => ({ id: 'test:panel', mount }));

    const root = document.createElement('div');
    root.className = 'dsh-invest-chart-root';
    const width = { value: 1200 };
    root.getBoundingClientRect = () => ({ width: width.value, height: 800 }) as DOMRect;
    document.body.append(root);

    const panel = captured.panels.find((one) => one.id === VELA_PANELS.watchlist)!;
    try {
      const wideBody = document.createElement('div');
      root.append(wideBody);
      const wideMaximize = vi.fn();
      const wide = panel.mount(fakeContext().ctx, wideBody, { setMaximized: wideMaximize } as never);
      wide?.onOpen?.();
      wide?.onOpen?.();
      // 宽屏并排就够用,自动铺满会把图表整个遮掉。
      expect(wideMaximize).not.toHaveBeenCalled();

      width.value = 700;
      const narrowBody = document.createElement('div');
      root.append(narrowBody);
      const narrowMaximize = vi.fn();
      const narrow = panel.mount(fakeContext().ctx, narrowBody, { setMaximized: narrowMaximize } as never);
      expect(mount).toHaveBeenCalledTimes(2);
      narrow?.onOpen?.();
      narrow?.onOpen?.();
      expect(narrowMaximize).toHaveBeenCalledTimes(1);
      expect(narrowMaximize).toHaveBeenCalledWith(true);
      expect(narrowBody.querySelector('[data-rich="yes"]')).not.toBeNull();
      // Vela 的 .vela-panel-body 默认 8px 内边距 + overflow:auto;富表要铺满、自己滚动。
      expect(narrowBody.style.padding).toBe('0px');
      expect(narrowBody.style.overflow).toBe('hidden');

      narrow?.destroy?.();
      wide?.destroy?.();
      expect(dispose).toHaveBeenCalledTimes(2);
      // 内联样式属于宿主元素,销毁后还回去。
      expect(narrowBody.style.padding).toBe('');
      expect(narrowBody.style.overflow).toBe('');
    } finally {
      off();
      root.remove();
    }
  });
});

describe('自选简表的搜索入口', () => {
  it('把当前场馆带进作用域', async () => {
    installVelaExtensions();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ document: { items: [] } }) })));
    const restore = setWatchlistPanelProvider(undefined);
    try {
      const byId = (id: string) => captured.panels.find((p) => p.id === id)!;
      const search = vi.fn();
      const body = document.createElement('div');
      byId(VELA_PANELS.watchlist).mount(fakeContext({ openSymbolSearch: search }).ctx, body, {});
      await new Promise((resolve) => setTimeout(resolve, 0));
      const button = [...body.querySelectorAll('button')].find((el) => el.textContent === '搜索全部标的')!;
      button.click();
      expect(search).toHaveBeenCalledWith('binance:', expect.objectContaining({ watchlist: [], onAdd: expect.any(Function) }));
    } finally {
      restore();
    }
  });
});
