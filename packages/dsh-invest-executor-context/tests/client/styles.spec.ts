import { describe, expect, it } from 'vitest';
import { DYNAMICS_CSS } from '../../src/client/styles.ts';

/** 去掉注释后的样式;注释里允许出现中文与反引号。 */
const CSS = DYNAMICS_CSS.replace(/\/\*[\s\S]*?\*\//g, '');

describe('交易动态样式', () => {
  it('每个顶层选择器都以本插件命名空间开头,不碰裸元素', () => {
    const bare = /(^|\n)\s*(?:html|body|button|div|section|h1|h2|h3|p|span|time|code|ol|li|ul|a)\s*[,{.:#[]/u;
    expect(CSS).not.toMatch(bare);
    for (const line of CSS.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.endsWith('{') || trimmed.startsWith('@') || trimmed.startsWith('0%') || trimmed.startsWith('70%') || trimmed.startsWith('100%')) continue;
      for (const part of trimmed.slice(0, -1).split(',')) {
        const selector = part.trim();
        if (selector === '') continue;
        expect(selector.startsWith('.dsh-invest-executor-context')).toBe(true);
      }
    }
  });

  it('根是容器查询容器,只有 reduced-motion 用 @media', () => {
    expect(CSS).toContain('container-type: inline-size');
    expect(CSS).toContain('container-name: dsh-invest-act-root');
    expect(CSS).toContain('container: dsh-invest-act-card / inline-size');
    expect(CSS).toMatch(/\.dsh-invest-executor-context\.dsh-invest-executor-context-actions\s*\{[^}]*height: auto;[^}]*overflow: visible;/s);
    expect(CSS).toMatch(/\.dsh-invest-executor-context-act-card-kpi[^}]*max-height: none/s);
    expect(CSS).toMatch(/\.dsh-invest-executor-context-act-card-events[^}]*max-height: 420px/s);
    expect(CSS).toContain('@container dsh-invest-act-root (max-width: 1000px)');
    expect(CSS).toContain('@container dsh-invest-act-root (max-width: 720px)');
    expect(CSS).toContain('@container dsh-invest-act-root (max-width: 520px)');
    expect(CSS.match(/@media/gu)).toHaveLength(1);
    expect(CSS).toContain('@media (prefers-reduced-motion: reduce)');
    expect(CSS).not.toMatch(/@media\s*\(max-width/u);
  });

  it('主题令牌都带 fallback', () => {
    for (const match of CSS.matchAll(/var\((--dsw-alias-[a-z0-9-]+)\)/gu)) {
      expect(match[0]).not.toBe(match[1]);
    }
    expect(CSS).toContain('var(--dsw-alias-label-primary, #101827)');
  });

  it('只对打开的面板设置网格，宽度跟随页签容器', () => {
    const wide = CSS.slice(CSS.indexOf('@container dsh-invest-act-root (min-width: 850px)'));
    expect(wide).toContain('.dsh-invest-executor-context-act-directory:not([hidden])');
    expect(wide).toContain('.dsh-invest-executor-context-act-monitor:not([hidden])');
    expect(wide).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(wide).toContain('grid-template-columns: minmax(0, 1fr) clamp(310px, 33%, 450px)');
  });

  it('可辨认激活的面板和 Agent，键盘焦点有轮廓', () => {
    expect(CSS).toContain('act-switch button[aria-pressed="true"]');
    expect(CSS).toContain('act-callers button[aria-pressed="true"]');
    expect(CSS).toContain('act-dashboard button:focus-visible');
  });
});

it('盈亏涨跌色取宿主的配色变量', () => {
  expect(CSS).toContain('--ctx-up: var(--dsh-invest-up,');
  expect(CSS).toContain('--ctx-down: var(--dsh-invest-down,');
  expect(CSS).toMatch(/\.dsh-invest-executor-context-pos-pnl\[data-tone="up"\] \{ color: var\(--ctx-up\); \}/);
  expect(CSS).toMatch(/\.dsh-invest-executor-context-pos-pnl\[data-tone="down"\] \{ color: var\(--ctx-down\); \}/);
});
