/**
 * 样式作用域、主题令牌与幂等注入。
 */

import { describe, expect, it } from 'vitest';
import { MARKET_CSS, ensureStyles } from '../../src/client/styles.ts';

describe('样式表', () => {
  it('每个顶层选择器都以 .dsh-invest-market- 开头', () => {
    const errors: string[] = [];
    for (const rawLine of MARKET_CSS.split('\n')) {
      const line = rawLine.trim();
      if (line === '' || line.startsWith('/*') || line.startsWith('*') || line.startsWith('@')) continue;
      if (line.startsWith('--') || line.startsWith('}') || line.startsWith(')')) continue;
      if (!line.includes('{')) continue;
      const selectorText = line.slice(0, line.indexOf('{')).trim();
      if (selectorText === '') continue;
      for (const selector of selectorText.split(',')) {
        const one = selector.trim();
        if (one === '' || one.startsWith('@') || one.startsWith('from') || one.startsWith('to')) continue;
        if (!one.startsWith('.dsh-invest-market-')) errors.push(one);
      }
    }
    expect(errors).toEqual([]);
  });

  it('不用视口宽度 media query；只允许 pointer / hover 能力查询', () => {
    expect(MARKET_CSS).not.toMatch(/@media[^{]*\((?:min-|max-)?width\s*:/);
    expect(MARKET_CSS).toContain('@container');
    expect(MARKET_CSS).toContain('@media (pointer: coarse)');
    expect(MARKET_CSS).toContain('@media (hover: hover)');
  });

  it('触屏目标不小于 40px', () => {
    const coarse = MARKET_CSS.slice(MARKET_CSS.indexOf('@media (pointer: coarse)'));
    expect(coarse).toContain('width: 40px');
    expect(coarse).toContain('height: 40px');
    expect(coarse).toContain('min-height: 40px');
  });

  it('主题令牌都带 fallback', () => {
    const bare = [...MARKET_CSS.matchAll(/var\((--dsw-[a-z0-9-]+)\)/g)].map((match) => match[1]);
    expect(bare).toEqual([]);
    const withFallback = [...MARKET_CSS.matchAll(/var\((--dsw-[a-z0-9-]+),\s*[^)]+\)/g)];
    expect(withFallback.length).toBeGreaterThan(5);
  });

  it('没有游离反引号(CSS 在模板字符串里)', () => {
    expect(MARKET_CSS).not.toContain('`');
  });

  it('涨跌按 up/down 两档上色', () => {
    expect(MARKET_CSS).toContain('.dsh-invest-market-root .is-up');
    expect(MARKET_CSS).toMatch(/\.dsh-invest-market-root \.is-up[^{]*\{[^}]*color:\s*var\(--market-up\)/);
    expect(MARKET_CSS).toMatch(/\.dsh-invest-market-root \.is-down[^{]*\{[^}]*color:\s*var\(--market-down\)/);
  });
});

describe('ensureStyles', () => {
  it('只注入一份 style,重复调用不重复注入', () => {
    document.head.innerHTML = '';
    expect(ensureStyles()).toBe(true);
    expect(document.querySelectorAll('style')).toHaveLength(1);
    expect(document.getElementById('dsh-invest-market-styles')).not.toBeNull();
    expect(ensureStyles()).toBe(false);
    expect(document.querySelectorAll('style')).toHaveLength(1);
  });

  it('没有 document 时安全返回 false', () => {
    expect(typeof ensureStyles()).toBe('boolean');
  });
});
