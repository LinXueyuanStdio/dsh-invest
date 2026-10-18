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
}));

vi.mock('@luxalgo/vela/plugin', () => ({
  registerIcon: (id: string, svg: string) => { captured.icons.push([id, svg]); },
  registerWidgetAction: (action: unknown) => { captured.actions.push(action); return () => {}; },
  registerSidePanel: (panel: unknown) => { captured.panels.push(panel); return () => {}; },
  registerLegendAction: (action: unknown) => { captured.legends.push(action); return () => {}; },
}));

import { installVelaExtensions, VELA_PANELS } from '../../../src/client/chart/extensions.ts';

/** 假 context。 */
function fakeContext(overrides: Record<string, unknown> = {}) {
  const replay = {
    active: false,
    state: { active: false },
    bounds: { first: 100 } as { first: number } | null,
    start: vi.fn(async () => { replay.active = true; replay.state.active = true; }),
    stop: vi.fn(() => { replay.active = false; replay.state.active = false; }),
  };
  const ctx = {
    symbol: 'BINANCE:BTCUSDT',
    pointer: { time: 123 },
    replay,
    togglePanel: vi.fn(),
    toast: vi.fn(),
    setSymbol: vi.fn(),
    addIndicator: vi.fn(),
    ...overrides,
  };
  return { ctx, replay };
}

describe('installVelaExtensions', () => {
  it('注册图标/按钮/面板/图例动作,并能驱动回放、面板与图例', async () => {
    installVelaExtensions();
    installVelaExtensions();
    expect(captured.icons.length).toBe(5);
    expect(captured.actions.map((a) => a.id)).toContain('dsh-invest.replay');
    expect(captured.panels.map((p) => p.id)).toContain(VELA_PANELS.pine);
    expect(captured.legends[0]?.id).toBe('dsh-invest.indicator-source');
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
    (pineBody.querySelector('.dsh-invest-ext-button') as HTMLButtonElement).click();
    expect(ctx.addIndicator).toHaveBeenCalled();
    ctx.addIndicator.mockImplementationOnce(() => { throw new Error('引擎拒绝'); });
    (pineBody.querySelector('.dsh-invest-ext-button') as HTMLButtonElement).click();
    expect(pineBody.textContent).toContain('引擎拒绝');
    pine?.onOpen?.();
  });
});
