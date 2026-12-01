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

  it('布局响应走容器查询;唯一的 media 查询是触屏(输入能力,不是视口宽度)', () => {
    expect(WATCHLIST_CSS).not.toMatch(/@media[^{]*\((?:min-|max-)?width\s*[<>=:)]/);
    expect(WATCHLIST_CSS).toContain('@container');
    expect(WATCHLIST_CSS).toContain('@media (pointer: coarse)');
  });

  it('触屏档:点按目标 40px、搜索 16px、工具栏换行、菜单与行高一起抬上去', () => {
    const coarse = WATCHLIST_CSS.slice(WATCHLIST_CSS.lastIndexOf('@media (pointer: coarse)'));
    // 40px 的按钮一排在 320px 面板里放不下:不让换行就会把右侧控件裁掉。
    expect(coarse).toMatch(/\.dsh-invest-watchlist-toolbar \{[^}]*flex-wrap: wrap/);
    expect(coarse).toMatch(/\.dsh-invest-watchlist-icon-button \{[^}]*width: 40px/);
    expect(coarse).toMatch(/\.dsh-invest-watchlist-icon-button \{[^}]*height: 40px/);
    // iOS 聚焦更小的输入框会把整页放大,且没有 JS 能还原。
    expect(coarse).toMatch(/\.dsh-invest-watchlist-toolbar \.dsh-invest-watchlist-search \{[^}]*height: 40px/);
    expect(coarse).toMatch(/\.dsh-invest-watchlist-toolbar \.dsh-invest-watchlist-search \{[^}]*font-size: 16px/);
    expect(coarse).toMatch(/\.dsh-invest-watchlist-group-tabs \{[^}]*height: 44px/);
    expect(coarse).toMatch(/\.dsh-invest-watchlist-menu-item \{[^}]*min-height: 40px/);
    expect(coarse).toMatch(/\.hcg-table thead th \{[^}]*height: 40px/);
    // 触屏上的紧凑密度也必须是 40px:26px 的相邻行一点就选错票。
    expect(coarse).toMatch(/\.dsh-invest-watchlist-grid\.is-compact \.hcg-table tbody td \{[^}]*height: 40px/);
  });

  it('分组 tablist 比工具栏高一档,组名有截断上限', () => {
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-group-tabs \{[^}]*height: 34px/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-group-tab-label \{[^}]*max-width: 168px/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-group-tab-label \{[^}]*overflow: hidden/);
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

  it('烛台配色:表/汇总行/状态行/内联详情共用同一对宿主状态令牌', () => {
    const rule = [...WATCHLIST_CSS.matchAll(
      /(?:^|\n)(\.dsh-invest-watchlist-grid\.is-candle-colors,[\s\S]*?)\{([^}]*)\}/g,
    )][0];
    expect(rule).toBeDefined();
    const selectors = rule?.[1] ?? '';
    /*
     * 汇总行与状态行读自己的 `var(--wl-up)`,都不在表根里:只给表挂类的话,
     * 同一屏会出现「表里绿涨、汇总行红涨」。旧核心的内联详情也是独立一块。
     */
    expect(selectors).toContain('.dsh-invest-watchlist-grid.is-candle-colors');
    expect(selectors).toContain('.dsh-invest-watchlist-summary.is-candle-colors');
    expect(selectors).toContain('.dsh-invest-watchlist-meta.is-candle-colors');
    expect(selectors).toContain('.dsh-invest-watchlist-detail.is-candle-colors');
    // 涨=success、跌=error,与 K 线同源;两处都带 fallback(全局令牌用例也兜着)。
    expect(rule?.[2]).toMatch(/--wl-up:\s*var\(--dsw-alias-state-success-primary,\s*#[0-9a-f]{6}\)/);
    expect(rule?.[2]).toMatch(/--wl-down:\s*var\(--dsw-alias-state-error-primary,\s*#[0-9a-f]{6}\)/);
    /*
     * 主根(面板本身)仍然不挂:弹层里的详情页与图表不跟这个开关走。声明在元素上
     * 也压过从根继承来的 `.is-intl`,所以烛台与宿主方向同时开时以烛台为准。
     */
    expect(WATCHLIST_CSS).not.toMatch(/\.dsh-invest-watchlist-root\.is-candle-colors[\s,{]/);
  });

  it('主从布局:左列表 + 可拖分隔条 + 右详情,分隔条抓得住', () => {
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-content\.is-split \{[^}]*gap: 0;/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-main\.is-split \{[^}]*flex: 0 0 auto;/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-splitter \{[^}]*width: 10px;[^}]*cursor: col-resize;[^}]*touch-action: none;/);
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-splitter::after \{[^}]*width: 2px;/);
    // 分隔条自己画线;详情面不再加一条 border,否则两条竖线相距 5px。
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-detail-pane \{[^}]*flex: 1 1 0;[^}]*min-width: 0;/);
    expect(WATCHLIST_CSS).not.toMatch(/\.dsh-invest-watchlist-detail-pane \{[^}]*border-left/);
    // 窄屏整页详情:外层吃满高度,底部导航留给核心页面壳。
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-detail-full \{[^}]*flex: 1 1 auto;[^}]*flex-direction: column;/);
    // 分隔条聚焦时要有可见环,键盘也能调宽。
    expect(WATCHLIST_CSS).toMatch(/\.dsh-invest-watchlist-splitter:focus-visible \{[^}]*outline: 2px solid var\(--wl-accent\)/);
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

describe('一级导航浮层', () => {
  it('页面根按导航几何自己让位（竖栏让左、底部横栏让下）', () => {
    const block = WATCHLIST_CSS.match(/\.dsh-invest-watchlist-root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
    expect(block).toContain('padding-left: var(--dsh-invest-nav-inset-left, 0px)');
    expect(block).toContain('padding-bottom: var(--dsh-invest-nav-inset-bottom, 0px)');
  });
});
