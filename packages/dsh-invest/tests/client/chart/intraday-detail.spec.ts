import { describe, expect, it, vi } from 'vitest';
import { openIntradayDetailPanel, VELA_PANELS } from '../../../src/client/chart/extensions.ts';

function context(host: HTMLElement, openId: string | null = null) {
  const togglePanel = vi.fn();
  return { host, panels: { openId: () => openId }, togglePanel };
}

describe('分时自动打开标的详情', () => {
  it('宽屏打开详情面板', () => {
    const host = document.createElement('div');
    host.dataset['layout'] = 'desktop';
    const ctx = context(host);
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).toHaveBeenCalledWith(VELA_PANELS.detail, true);
  });

  it('窄屏不打开', () => {
    const host = document.createElement('div');
    host.dataset['layout'] = 'mobile';
    const ctx = context(host);
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).not.toHaveBeenCalled();
  });

  it('详情已经打开时不重复请求', () => {
    const host = document.createElement('div');
    host.dataset['layout'] = 'desktop';
    const ctx = context(host, VELA_PANELS.detail);
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).not.toHaveBeenCalled();
  });

  it('详情页内嵌图不打开侧栏详情', () => {
    const block = document.createElement('div');
    block.className = 'dsh-invest-instrument-chart-block';
    const host = document.createElement('div');
    host.dataset['layout'] = 'desktop';
    block.append(host);
    const ctx = context(host);
    openIntradayDetailPanel(ctx as never);
    expect(ctx.togglePanel).not.toHaveBeenCalled();
  });
});
