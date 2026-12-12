/**
 * 窄档抽屉的高度抓手。
 *
 * 面板由 Vela 按注册顺序创建；这里钉住三件事：只在抽屉模式（`position:absolute`）
 * 出现、拖动/键盘改的高度按图按面板记在本地、右栏模式清掉内联高度。
 *
 * @module tests/client/chart/panel-height
 */

import { afterEach, describe, expect, it } from 'vitest';
import { installPanelHeightControls } from '../../../src/client/chart/panel-height.ts';

const SLUG = 'panel-height-spec';
const KEY = `dsh-invest:chart-panel-height:${SLUG}:dsh-invest-orders`;

/** 一块可测的面板：位置、量出来的高度都写死。 */
function panelOf(position: 'absolute' | 'relative', height = 300): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'vela-panel vela-panel-dsh-invest-orders';
  panel.style.position = position;
  // 真浏览器里 rect 跟着内联高度走；jsdom 不会排版，这里让替身也读回内联值。
  panel.getBoundingClientRect = () => {
    const current = Number.parseFloat(panel.style.height) || height;
    return { x: 0, y: 0, width: 640, height: current, top: 0, left: 0, right: 640, bottom: current, toJSON: () => ({}) };
  };
  return panel;
}

function canvasOf(...panels: readonly HTMLElement[]): HTMLElement {
  const canvas = document.createElement('div');
  Object.defineProperty(canvas, 'clientHeight', { value: 800, configurable: true });
  for (const panel of panels) canvas.append(panel);
  document.body.append(canvas);
  return canvas;
}

afterEach(() => {
  window.localStorage.clear();
  document.body.innerHTML = '';
});

describe('图表面板高度抓手', () => {
  it('抽屉模式挂抓手，并套用记住的高度', () => {
    window.localStorage.setItem(KEY, '360');
    const panel = panelOf('absolute');
    const dispose = installPanelHeightControls(canvasOf(panel), { slug: SLUG, label: '调整高度' });
    const handle = panel.querySelector<HTMLButtonElement>('.dsh-invest-panel-height-resizer');
    expect(handle).not.toBeNull();
    expect(handle!.hidden).toBe(false);
    expect(handle!.getAttribute('aria-label')).toBe('调整高度');
    expect(panel.style.height).toBe('360px');
    dispose();
  });

  it('方向键按 24px 调高度并落盘', () => {
    const panel = panelOf('absolute');
    const dispose = installPanelHeightControls(canvasOf(panel), { slug: SLUG, label: '调整高度' });
    const handle = panel.querySelector<HTMLButtonElement>('.dsh-invest-panel-height-resizer')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(panel.style.height).toBe('324px');
    expect(window.localStorage.getItem(KEY)).toBe('324');
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(panel.style.height).toBe('300px');
    // 下限 190：连续向下不会掉出抽屉的最小高度。
    for (let index = 0; index < 10; index += 1) {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    }
    expect(panel.style.height).toBe('190px');
    dispose();
  });

  it('右栏模式不挂抓手也不套内联高度', () => {
    window.localStorage.setItem(KEY, '360');
    const panel = panelOf('relative');
    const dispose = installPanelHeightControls(canvasOf(panel), { slug: SLUG, label: '调整高度' });
    expect(panel.querySelector('.dsh-invest-panel-height-resizer')!.hidden).toBe(true);
    expect(panel.style.height).toBe('');
    dispose();
  });

  it('Pine 面板自带抓手，这里不重复挂', () => {
    const panel = panelOf('absolute');
    panel.classList.add('dsh-invest-pine-panel');
    const dispose = installPanelHeightControls(canvasOf(panel), { slug: SLUG, label: '调整高度' });
    expect(panel.querySelector('.dsh-invest-panel-height-resizer')).toBeNull();
    dispose();
  });

  it('后登记的面板也被接管；拆卸时清掉抓手与内联高度', () => {
    const canvas = canvasOf();
    const dispose = installPanelHeightControls(canvas, { slug: SLUG, label: '调整高度' });
    const panel = panelOf('absolute');
    canvas.append(panel);
    // MutationObserver 是微任务；等它跑完。
    return Promise.resolve().then(() => {
      expect(panel.querySelector('.dsh-invest-panel-height-resizer')).not.toBeNull();
      panel.style.height = '280px';
      dispose();
      expect(panel.querySelector('.dsh-invest-panel-height-resizer')).toBeNull();
      expect(panel.style.height).toBe('');
    });
  });
});
