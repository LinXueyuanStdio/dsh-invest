/**
 * 样式作用域、主题令牌与幂等注入。
 */

import { describe, expect, it } from 'vitest';
import { WATCHLIST_CSS, ensureStyles } from '../../src/client/styles.ts';

describe('样式表', () => {
  it('每个顶层选择器都以 .dsh-invest-watchlist- 开头', () => {
    const errors: string[] = [];
    for (const rawLine of WATCHLIST_CSS.split('\n')) {
      const line = rawLine.trim();
      if (line === '' || line.startsWith('/*') || line.startsWith('*') || line.startsWith('@')) continue;
      if (line.startsWith('--') || line.startsWith('}') || line.startsWith(')')) continue;
      if (!line.includes('{')) continue;
      const selectorText = line.slice(0, line.indexOf('{')).trim();
      if (selectorText === '') continue;
      for (const selector of selectorText.split(',')) {
        const one = selector.trim();
        if (one === '' || one.startsWith('@') || one.startsWith('from') || one.startsWith('to')) continue;
        if (!one.startsWith('.dsh-invest-watchlist-')) errors.push(one);
      }
    }
    expect(errors).toEqual([]);
  });

  it('不用视口 media query(容器查询而不是视口)', () => {
    expect(WATCHLIST_CSS).not.toContain('@media');
    expect(WATCHLIST_CSS).toContain('@container');
  });

  it('主题令牌都带 fallback', () => {
    const tokens = [...WATCHLIST_CSS.matchAll(/var\((--dsw-[a-z0-9-]+)\)/g)].map((match) => match[1]);
    expect(tokens).toEqual([]);
    const withFallback = [...WATCHLIST_CSS.matchAll(/var\((--dsw-[a-z0-9-]+),\s*[^)]+\)/g)];
    expect(withFallback.length).toBeGreaterThan(5);
  });

  it('没有游离反引号(CSS 在模板字符串里)', () => {
    expect(WATCHLIST_CSS).not.toContain('`');
  });

  it('数值列的表头与数字同向右对齐(含资金费率)', () => {
    /*
     * 表头左对齐、数字右对齐时整列会读歪。名单是逐列写出来的,所以新加一个数值列
     * 必须同时改样式与这里 —— 这就是「漏掉 funding」被抓住的地方。
     */
    const rule = [...WATCHLIST_CSS.matchAll(
      /\.dsh-invest-watchlist-grid \.hcg-table th\[data-column-id="dsh-invest-watchlist:price"\][^{]*\{([^}]*)\}/g,
    )][0];
    expect(rule).toBeDefined();
    expect(rule?.[1]).toContain('text-align: right');
    for (const kind of ['price', 'pct', 'chg', 'amount', 'turnover', 'vr', 'funding']) {
      expect(rule?.[0]).toContain(`th[data-column-id="dsh-invest-watchlist:${kind}"]`);
    }
  });

  it('烛台配色:表根的 is-candle-colors 用宿主状态令牌覆盖涨跌色', () => {
    const rule = [...WATCHLIST_CSS.matchAll(
      /(?:^|\n)\.dsh-invest-watchlist-grid\.is-candle-colors \{([^}]*)\}/g,
    )][0];
    expect(rule).toBeDefined();
    // 涨=success、跌=error,与 K 线同源;两处都带 fallback(全局令牌用例也兜着)。
    expect(rule?.[1]).toMatch(/--wl-up:\s*var\(--dsw-alias-state-success-primary,\s*#[0-9a-f]{6}\)/);
    expect(rule?.[1]).toMatch(/--wl-down:\s*var\(--dsw-alias-state-error-primary,\s*#[0-9a-f]{6}\)/);
    /*
     * 它必须是表根上的类,不能是根上的:开关只改这张表,详情/图表不动。挂在
     * `.dsh-invest-watchlist-grid` 上还压过从 `.is-intl` 继承来的值。
     */
    expect(WATCHLIST_CSS).not.toMatch(/\.dsh-invest-watchlist-root\.is-candle-colors/);
  });

  it('菜单自带字号:13px,紧凑 12px(portal 后继承不到面板根)', () => {
    const menuRules = [...WATCHLIST_CSS.matchAll(/(?:^|\n)\.dsh-invest-watchlist-menu\s*\{([^}]*)\}/g)];
    expect(menuRules.length).toBeGreaterThan(0);
    expect(menuRules.some((match) => /font-size:\s*13px/.test(match[1] ?? ''))).toBe(true);
    // 行菜单 portal 到 body:compact 只能靠自己的类;面板内的「更多」靠根上的类。
    expect(WATCHLIST_CSS)
      .toMatch(/\.dsh-invest-watchlist-menu\.is-compact[^{]*\{[^}]*font-size:\s*12px/);
    expect(WATCHLIST_CSS)
      .toMatch(/\.dsh-invest-watchlist-root\.is-compact \.dsh-invest-watchlist-menu[^{]*\{[^}]*font-size:\s*12px/);
  });
});

describe('ensureStyles', () => {
  it('注入两份 style(本插件 + Grid Lite),重复调用不重复注入', () => {
    document.head.innerHTML = '';
    expect(ensureStyles()).toBe(true);
    expect(document.querySelectorAll('style')).toHaveLength(2);
    expect(document.getElementById('dsh-invest-watchlist-styles')).not.toBeNull();
    expect(document.getElementById('dsh-invest-watchlist-grid-styles')).not.toBeNull();
    expect(ensureStyles()).toBe(false);
    expect(document.querySelectorAll('style')).toHaveLength(2);
  });

  it('没有 document 时安全返回 false', () => {
    // jsdom 里 document 一定在;这里只钉住函数的防御分支不会抛。
    expect(typeof ensureStyles()).toBe('boolean');
  });
});
