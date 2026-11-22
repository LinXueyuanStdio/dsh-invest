import { describe, expect, it } from 'vitest';
import { UI_PRIMITIVES_CSS, ensureUiPrimitivesStyles } from '../src/styles.ts';

describe('UI primitives stylesheet', () => {
  it('ships named container queries and no width media queries', () => {
    expect(UI_PRIMITIVES_CSS).toContain('container: dsh-invest-ui-tabs / inline-size');
    expect(UI_PRIMITIVES_CSS).toContain('container: dsh-invest-ui-pager / inline-size');
    expect(UI_PRIMITIVES_CSS).toContain('@container dsh-invest-ui-tabs');
    expect(UI_PRIMITIVES_CSS).toContain('@container dsh-invest-ui-pager');
    expect(UI_PRIMITIVES_CSS).not.toMatch(/@media[^{]*\((?:max|min)-width/);
  });

  it('keeps feature font weight <= 500 and guards hover by capability', () => {
    const weights = [...UI_PRIMITIVES_CSS.matchAll(/font-weight:\s*(\d+)/g)].map((match) => Number(match[1]));
    expect(weights.length).toBeGreaterThan(0);
    expect(Math.max(...weights)).toBeLessThanOrEqual(500);
    expect(UI_PRIMITIVES_CSS).toContain('@media (hover: hover)');
  });

  it('keeps coarse-pointer touch targets and input floor', () => {
    const coarse = UI_PRIMITIVES_CSS.slice(UI_PRIMITIVES_CSS.indexOf('@media (pointer: coarse)'));
    expect(coarse).toContain('font-size: 16px');
    expect(coarse).toContain('min-height: 40px');
    expect(coarse).toContain('height: 40px');
  });

  it('only targets .dsh-invest-ui-* selectors', () => {
    const selectors = [...UI_PRIMITIVES_CSS.matchAll(/^\s*([^{@\n][^{\n]*)\{/gm)]
      .flatMap((match) => (match[1] ?? '').split(','))
      .map((selector) => selector.trim())
      .filter((selector) => selector !== '');
    expect(selectors.length).toBeGreaterThan(20);
    for (const selector of selectors) {
      expect(selector.startsWith('.dsh-invest-ui-'), `selector: ${selector}`).toBe(true);
    }
  });

  it('injects once and removes only its own tag', () => {
    const dispose = ensureUiPrimitivesStyles(document);
    const first = document.getElementById('dsh-invest-ui-primitives-styles');
    expect(first).not.toBeNull();
    const secondDispose = ensureUiPrimitivesStyles(document);
    expect(document.querySelectorAll('#dsh-invest-ui-primitives-styles')).toHaveLength(1);
    secondDispose();
    expect(document.getElementById('dsh-invest-ui-primitives-styles')).toBe(first);
    dispose();
    expect(document.getElementById('dsh-invest-ui-primitives-styles')).toBeNull();
  });
});
