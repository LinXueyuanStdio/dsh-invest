import { describe, expect, it } from 'vitest';
import { WORLD_CSS, ensureStyles } from '../../src/client/styles.ts';

describe('样式表', () => {
  it('每个顶层选择器都在 .dsh-invest-world-* 命名空间内', () => {
    const errors: string[] = [];
    let inKeyframes = false;
    for (const rawLine of WORLD_CSS.split('\n')) {
      const line = rawLine.trim();
      if (line === '' || line.startsWith('/*') || line.startsWith('*') || line.startsWith('@')) {
        if (line.startsWith('@keyframes')) inKeyframes = true;
        continue;
      }
      if (inKeyframes) {
        if (line === '}') inKeyframes = false;
        continue;
      }
      if (line.startsWith('--') || line.startsWith('}') || line.startsWith(')')) continue;
      if (!line.includes('{')) continue;
      const selectorText = line.slice(0, line.indexOf('{')).trim();
      if (selectorText === '' || selectorText.startsWith('from') || selectorText.startsWith('to')) continue;
      for (const selector of selectorText.split(',')) {
        const one = selector.trim();
        if (one === '' || one.startsWith('@')) continue;
        if (!one.startsWith('.dsh-invest-world-')) errors.push(one);
      }
    }
    expect(errors).toEqual([]);
  });

  it('响应式走容器查询，不用视口宽度 media query', () => {
    expect(WORLD_CSS).toContain('@container');
    expect(WORLD_CSS).not.toMatch(/@media[^{]*\((?:min-|max-)?width\s*:/);
    expect(WORLD_CSS).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('主题令牌都带 fallback', () => {
    const bare = [...WORLD_CSS.matchAll(/var\((--dsw-[a-z0-9-]+)\)/g)].map((match) => match[1]);
    expect(bare).toEqual([]);
    expect([...WORLD_CSS.matchAll(/var\((--dsw-[a-z0-9-]+),\s*[^)]+\)/g)].length).toBeGreaterThan(5);
  });

  it('没有游离反引号', () => {
    expect(WORLD_CSS).not.toContain('`');
  });

  it('根容器拥有容器查询、全屏占位与导航几何让位', () => {
    const block = WORLD_CSS.match(/\.dsh-invest-world-root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
    expect(block).toContain('container-type: inline-size');
    expect(block).toContain('padding-left: var(--dsh-invest-nav-inset-left, 0px)');
    expect(block).toContain('padding-bottom: var(--dsh-invest-nav-inset-bottom, 0px)');
    expect(WORLD_CSS).toContain('.dsh-invest-world-root:fullscreen');
    expect(WORLD_CSS).toContain('.dsh-invest-world-root[data-deck-open=\'true\'] .dsh-invest-world-side');
  });
});

describe('ensureStyles', () => {
  it('只注入一份 style；重复调用不重复注入', () => {
    document.head.innerHTML = '';
    ensureStyles();
    expect(document.getElementById('dsh-invest-app-world-styles')).not.toBeNull();
    ensureStyles();
    expect(document.querySelectorAll('style')).toHaveLength(1);
  });
});
