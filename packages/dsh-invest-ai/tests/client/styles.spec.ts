import { describe, expect, it } from 'vitest';
import { AI_CSS, AI_STYLE_ID } from '../../src/client/styles.ts';

describe('样式表', () => {
  it('每个顶层选择器都以 .dsh-invest-ai- 开头', () => {
    const selectors = [...AI_CSS.matchAll(/^([^\n{]+)\{/gm)]
      .map((match) => (match[1] ?? '').trim())
      .filter((selector) => selector !== '');
    const offenders = selectors.filter((selector) => {
      if (selector.startsWith('@')) return false;
      if (selector.startsWith('.dsh-invest-ai-')) return false;
      if (selector === 'from' || selector === 'to') return false;
      if (/^\d+%$/.test(selector)) return false;
      return true;
    });
    expect(offenders).toEqual([]);
  });

  it('主题令牌都有 fallback', () => {
    expect(AI_CSS).not.toMatch(/var\(--dsw-[^,)]+\)/);
    expect(AI_CSS).toContain('var(--dsw-alias-label-primary,');
    expect(AI_CSS).toContain('var(--dsw-alias-state-warn-primary,');
  });

  it('响应式走容器查询,不用视口宽度', () => {
    expect(AI_CSS).toContain('container-type: inline-size');
    expect(AI_CSS).toContain('@container (max-width: 480px)');
    expect(AI_CSS).not.toMatch(/@media\s*\([^)]*max-width/);
  });

  it('样式表 id 稳定', () => {
    expect(AI_STYLE_ID).toBe('dsh-invest-ai-styles');
  });
});
