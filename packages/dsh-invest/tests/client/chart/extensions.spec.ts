/**
 * Vela contribution 面:按钮、面板、图例动作。
 * @module tests/client/chart/extensions
 */
import { describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({
  icons: [] as Array<[string, string]>,
  actions: [] as any[],
  panels: [] as any[],
  legends: [] as any[],
  attachments: [] as any[],
}));

vi.mock('@luxalgo/vela/plugin', () => ({
  registerIcon: (id: string, svg: string) => { captured.icons.push([id, svg]); },
  registerWidgetAction: (action: unknown) => { captured.actions.push(action); return () => {}; },
  registerSidePanel: (panel: unknown) => { captured.panels.push(panel); return () => {}; },
  registerLegendAction: (action: unknown) => { captured.legends.push(action); return () => {}; },
  registerWidgetAttachment: (att: unknown) => { captured.attachments.push(att); return () => {}; },
}));

import { configureVelaReplay, installVelaExtensions, VELA_PANELS } from '../../../src/client/chart/extensions.ts';

/** 假 context。 */
function fakeContext(overrides: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<() => void>>();
  const replay = {
    active: false,
    state: {
      active: false, playing: false, cursorTime: null as number | null,
      remaining: 0, intervalMs: 1000,
    },
    bounds: { first: 100 } as { first: number } | null,
    start: vi.fn(async () => { replay.state.active = true; replay.active = true; }),
    stop: vi.fn(() => { replay.state.active = false; replay.active = false; }),
    step: vi.fn(() => { replay.state.cursorTime = 101; }),
    play: vi.fn(() => { replay.state.playing = true; }),
    pause: vi.fn(() => { replay.state.playing = false; }),
    on: vi.fn((event: string, cb: () => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(cb);
      listeners.set(event, set);
      return () => { set.delete(cb); };
    }),
    emit(event: string) { for (const cb of listeners.get(event) ?? []) cb(); },
  };
  const ctx = {
    symbol: 'BINANCE:BTCUSDT',
    pointer: { time: 123 },
    replay,
    togglePanel: vi.fn(),
    toast: vi.fn(),
    setSymbol: vi.fn(),
    addIndicator: vi.fn(),
    dockStrip: vi.fn(() => () => {}),
    ...overrides,
  };
  return { ctx, replay };
}

describe('installVelaExtensions', () => {
  it('注册图标/按钮/面板/图例动作,并能驱动回放、面板与图例', async () => {
    configureVelaReplay({ intervalMs: 500, autoPlay: true });
    installVelaExtensions();
    installVelaExtensions();
    expect(captured.icons.length).toBe(5);
    expect(captured.actions.map((a) => a.id)).toEqual(['dsh-invest.replay', 'dsh-invest.replay-from-here']);
    expect(captured.panels.map((p) => p.id)).toContain(VELA_PANELS.pine);
    expect(captured.legends[0]?.id).toBe('dsh-invest.indicator-source');
    expect(captured.attachments[0]?.id).toBe('dsh-invest.replay-bar');
    const replayAction = captured.actions.find((a) => a.id === 'dsh-invest.replay');
    const { ctx, replay } = fakeContext();
    const noHistory = fakeContext();
    noHistory.replay.bounds = null;
    replayAction.run(noHistory.ctx);
    expect(noHistory.ctx.toast).toHaveBeenCalledWith('No history to replay yet', 'error');

    replayAction.run(ctx);
    expect(replay.start).toHaveBeenCalledWith({ from: 100 });
    replay.state.active = true;
    replayAction.run(ctx);
    expect(replay.stop).toHaveBeenCalled();

    const legend = captured.legends[0];
    legend.run(ctx, { source: 'plot(close)' });
    expect(ctx.togglePanel).toHaveBeenCalledWith(VELA_PANELS.pine, true);

    const contextReplay = captured.actions.find((a) => a.id === 'dsh-invest.replay-from-here');
    contextReplay.run(ctx);
    expect(replay.start).toHaveBeenCalledWith({ from: 123 });

    const attachment = captured.attachments[0];
    const barCtx = fakeContext().ctx;
    const dispose = attachment.mount({
      ...barCtx,
      dockStrip: (node: HTMLElement) => { document.body.append(node); return () => { node.remove(); }; },
    });
    const strip = document.querySelector('.dsh-invest-ext-replaybar') as HTMLElement;
    expect(strip.hidden).toBe(true);
    void barCtx.replay.start();
    barCtx.replay.state.remaining = 2;
    barCtx.replay.state.cursorTime = 100;
    barCtx.replay.emit('replay:start');
    expect(strip.hidden).toBe(false);
    const replayButtons = strip.querySelectorAll<HTMLButtonElement>('.dsh-invest-ext-button');
    replayButtons[0]!.click();
    expect(barCtx.replay.start).toHaveBeenCalledWith({ from: 100 });
    replayButtons[1]!.click();
    expect(barCtx.replay.step).toHaveBeenCalled();
    replayButtons[2]!.click();
    expect(barCtx.replay.play).toHaveBeenCalled();
    replayButtons[4]!.click();
    expect(barCtx.replay.stop).toHaveBeenCalled();

    const jump = strip.querySelector<HTMLInputElement>('.dsh-invest-ext-jump')!;
    jump.value = '2024-01-01T00:00';
    replayButtons[3]!.click();
    expect(barCtx.replay.start).toHaveBeenCalledWith({ from: Date.parse(jump.value) });

    barCtx.replay.state.active = true;
    barCtx.replay.state.playing = false;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(barCtx.replay.play).toHaveBeenCalled();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(barCtx.replay.step).toHaveBeenCalled();
    const input = document.createElement('input');
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    input.remove();

    const select = strip.querySelector<HTMLSelectElement>('.dsh-invest-ext-speed')!;
    barCtx.replay.state.playing = true;
    select.value = '2000';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(barCtx.replay.play).toHaveBeenLastCalledWith(2000);
    dispose();

    const byId = (id: string) => captured.panels.find((p) => p.id === id);

    const watchBody = document.createElement('div');
    const watch = byId(VELA_PANELS.watchlist)!.mount(ctx, watchBody, {});
    (watchBody.querySelector('.dsh-invest-ext-row-button') as HTMLButtonElement).click();
    expect(ctx.setSymbol).toHaveBeenCalledWith('BTCUSDT');
    watch?.onChart?.({});

    const orderBody = document.createElement('div');
    byId(VELA_PANELS.orders)!.mount(ctx, orderBody, {});
    const inputs = orderBody.querySelectorAll<HTMLInputElement>('input');
    inputs[0]!.value = '1';
    inputs[1]!.value = '100';
    (orderBody.querySelector('.dsh-invest-ext-button') as HTMLButtonElement).click();
    expect(orderBody.textContent).toContain('BUY');

    const journalBody = document.createElement('div');
    byId(VELA_PANELS.journal)!.mount(ctx, journalBody, {});
    const area = journalBody.querySelector('textarea')!;
    area.value = 'note';
    area.dispatchEvent(new Event('input', { bubbles: true }));

    const pineBody = document.createElement('div');
    const pine = byId(VELA_PANELS.pine)!.mount(ctx, pineBody, {});
    expect(pineBody.querySelector('.cm-content')).not.toBeNull();
    (pineBody.querySelector('.dsh-invest-ext-button') as HTMLButtonElement).click();
    expect(ctx.addIndicator).toHaveBeenCalled();
    ctx.addIndicator.mockImplementationOnce(() => { throw new Error('引擎拒绝'); });
    (pineBody.querySelector('.dsh-invest-ext-button') as HTMLButtonElement).click();
    expect(pineBody.textContent).toContain('引擎拒绝');
    pine?.onOpen?.();
    expect(pineBody.textContent).toContain('plot(close)');
    pine?.destroy?.();
  });
});
