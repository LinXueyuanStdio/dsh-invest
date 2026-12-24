import { describe, expect, it, vi } from 'vitest';
import { openIntradayDetailPanel, VELA_PANELS } from '../../../src/client/chart/extensions.ts';

function context(host: HTMLElement, openId: string | null = null) {
  const togglePanel = vi.fn();
  return { host, panels: { openId: () => openId }, togglePanel };
}

function hostOf(width: number, layout = 'desktop'): HTMLElement {
  const host = document.createElement('div');
  host.dataset['layout'] = layout;
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ width } as DOMRect);
  return host;
}

describe('分时自动打开标的详情', () => {
  it('宽屏打开详情面板', () => {
    const ctx = context(hostOf(1200));
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).toHaveBeenCalledWith(VELA_PANELS.detail, true);
  });

  it('中等宽度不打开', () => {
    const ctx = context(hostOf(900));
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).not.toHaveBeenCalled();
  });

  it('窄屏不打开', () => {
    const ctx = context(hostOf(390, 'mobile'));
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).not.toHaveBeenCalled();
  });

  it('详情已经打开时不重复请求', () => {
    const ctx = context(hostOf(1200), VELA_PANELS.detail);
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).not.toHaveBeenCalled();
  });

  it('详情页内嵌图不打开侧栏详情', () => {
    const block = document.createElement('div');
    block.className = 'dsh-invest-instrument-chart-block';
    const host = hostOf(1200);
    block.append(host);
    const ctx = context(host);
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).not.toHaveBeenCalled();
  });
});
