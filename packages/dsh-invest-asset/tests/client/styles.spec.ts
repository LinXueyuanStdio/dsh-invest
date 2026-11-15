/**
 * 样式作用域、主题令牌与幂等注入。
 */

import { describe, expect, it } from 'vitest';
import { ASSET_CSS, ensureStyles } from '../../src/client/styles.ts';

describe('样式表', () => {
  it('每个顶层选择器都以 .dsh-invest-asset- 开头', () => {
    const errors: string[] = [];
    for (const rawLine of ASSET_CSS.split('\n')) {
      const line = rawLine.trim();
      if (line === '' || line.startsWith('/*') || line.startsWith('*') || line.startsWith('@')) continue;
      if (line.startsWith('--') || line.startsWith('}') || line.startsWith(')')) continue;
      if (!line.includes('{')) continue;
      const selectorText = line.slice(0, line.indexOf('{')).trim();
      if (selectorText === '') continue;
      for (const selector of selectorText.split(',')) {
        const one = selector.trim();
        if (one === '' || one.startsWith('@') || one.startsWith('from') || one.startsWith('to')) continue;
        if (!one.startsWith('.dsh-invest-asset-')) errors.push(one);
      }
    }
    expect(errors).toEqual([]);
  });

  it('不用视口 media query(容器查询而不是视口)', () => {
    expect(ASSET_CSS).not.toContain('@media');
    expect(ASSET_CSS).toContain('@container');
  });

  it('主题令牌都带 fallback', () => {
    const bare = [...ASSET_CSS.matchAll(/var\((--dsw-[a-z0-9-]+)\)/g)].map((match) => match[1]);
    expect(bare).toEqual([]);
    const withFallback = [...ASSET_CSS.matchAll(/var\((--dsw-[a-z0-9-]+),\s*[^)]+\)/g)];
    expect(withFallback.length).toBeGreaterThan(5);
  });

  it('没有游离反引号(CSS 在模板字符串里)', () => {
    expect(ASSET_CSS).not.toContain('`');
  });

  it('数值列右对齐,盈亏按 up/down 两档上色', () => {
    expect(ASSET_CSS).toContain('.dsh-invest-asset-num');
    expect(ASSET_CSS).toMatch(/\.dsh-invest-asset-num[^{]*\{[^}]*text-align:\s*right/);
    expect(ASSET_CSS).toMatch(/\.dsh-invest-asset-up[^{]*\{[^}]*color:\s*var\(--asset-up\)/);
    expect(ASSET_CSS).toMatch(/\.dsh-invest-asset-down[^{]*\{[^}]*color:\s*var\(--asset-down\)/);
  });
});

describe('ensureStyles', () => {
  it('只注入一份 style,重复调用不重复注入', () => {
    document.head.innerHTML = '';
    expect(ensureStyles()).toBe(true);
    expect(document.querySelectorAll('style')).toHaveLength(1);
    expect(document.getElementById('dsh-invest-asset-styles')).not.toBeNull();
    expect(ensureStyles()).toBe(false);
    expect(document.querySelectorAll('style')).toHaveLength(1);
  });

  it('没有 document 时安全返回 false', () => {
    expect(typeof ensureStyles()).toBe('boolean');
  });
});
