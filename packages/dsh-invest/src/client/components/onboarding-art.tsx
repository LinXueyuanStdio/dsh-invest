/**
 * 首跑弹窗左栏的插画：六块地图（首页/行情/自选/图表/资产/策略）围着一组 K 线。
 *
 * 纯内联 SVG + 样式表里的 token 颜色，不引图片、不新增依赖；所有动效都在
 * `prefers-reduced-motion` 下关掉。装饰性元素一律 `aria-hidden`——屏幕阅读器
 * 需要的是标题、问题和按钮，不是这张图。
 *
 * @module dsh-invest/client/components/onboarding-art
 */

import { createElement, type ReactElement } from 'react';

/** 六个方向上的节点（相对 180×150 画布）；accent 是默认落点（首页）。 */
const NODES = [
  { x: 90, y: 16, accent: true },
  { x: 152, y: 48, accent: false },
  { x: 152, y: 112, accent: false },
  { x: 90, y: 140, accent: false },
  { x: 28, y: 112, accent: false },
  { x: 28, y: 48, accent: false },
] as const;

/**
 * 插画。
 * @returns 180×150 的内联 SVG。
 */
export function OnboardingArt(): ReactElement {
  return createElement('svg', {
    className: 'dsh-invest-onboarding-art',
    viewBox: '0 0 180 150',
    role: 'presentation',
    'aria-hidden': 'true',
    focusable: 'false',
    'data-testid': 'onboarding-art',
  },
  createElement('path', {
    className: 'dsh-invest-onboarding-art-grid',
    d: 'M0 30H180M0 60H180M0 90H180M0 120H180M45 0V150M90 0V150M135 0V150',
  }),
  ...NODES.map((node) => createElement('line', {
    key: `link-${node.x}-${node.y}`,
    className: 'dsh-invest-onboarding-art-link',
    x1: 90, y1: 80, x2: node.x, y2: node.y,
  })),
  createElement('g', { className: 'dsh-invest-onboarding-art-candles' },
    createElement('line', { className: 'dsh-invest-onboarding-art-wick', x1: 68, y1: 52, x2: 68, y2: 112 }),
    createElement('rect', { className: 'dsh-invest-onboarding-art-candle', x: 62, y: 66, width: 12, height: 30, rx: 2 }),
    createElement('line', { className: 'dsh-invest-onboarding-art-wick', x1: 90, y1: 44, x2: 90, y2: 118 }),
    createElement('rect', { className: 'dsh-invest-onboarding-art-candle is-up', x: 84, y: 56, width: 12, height: 48, rx: 2 }),
    createElement('line', { className: 'dsh-invest-onboarding-art-wick', x1: 112, y1: 60, x2: 112, y2: 116 }),
    createElement('rect', { className: 'dsh-invest-onboarding-art-candle', x: 106, y: 74, width: 12, height: 26, rx: 2 })),
  ...NODES.map((node) => createElement('circle', {
    key: `node-${node.x}-${node.y}`,
    className: node.accent
      ? 'dsh-invest-onboarding-art-node is-accent'
      : 'dsh-invest-onboarding-art-node',
    cx: node.x, cy: node.y, r: node.accent ? 5 : 4.5,
  })));
}
