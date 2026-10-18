/**
 * 样式表的注入路径(三种宿主环境)。
 * @module tests/client/styles
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { STYLE_TEXT, ensureStyles } from '../../src/client/styles.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('STYLE_TEXT', () => {
  test('每个顶层选择器都落在 dsh-invest- 类命名空间里(不污染宿主界面)', () => {
    /*
     * 判据是**扁平命名空间**而不是字面上的嵌套:效果等价(不会有裸元素选择器,
     * 也不会与宿主或别的插件撞名),而且能用一条正则可判。
     * 嵌套(缩进)的规则由外层的命名空间约束,不需要各自再判一次。
     */
    const topLevel = STYLE_TEXT
      .split('\n')
      .filter((line) => line.includes('{') && !/^\s/.test(line))
      .map((line) => line.slice(0, line.indexOf('{')).trim())
      .filter((selector) => selector !== '' && !selector.startsWith('@') && !selector.startsWith('/*'));
    expect(topLevel.length).toBeGreaterThan(0);
    for (const selector of topLevel) {
      // 逗号分隔的选择器组里每一项都要合规。
      for (const one of selector.split(',')) {
        expect(one.trim(), one).toMatch(/^\.dsh-invest-[a-z0-9-]+/);
      }
    }
    // 反向夹具:证明这条判据真的会拒绝违规写法,而不是恒真。
    expect('body').not.toMatch(/^\.dsh-invest-[a-z0-9-]+/);
    expect('.lc-rogue').not.toMatch(/^\.dsh-invest-[a-z0-9-]+/);
  });

  test('响应式走容器查询而不是视口 media query', () => {
    // 面板宽度跟随侧栏折叠/拖拽,而视口宽度在这个过程中不动 —— media query 会漏掉它。
    expect(STYLE_TEXT).toContain('@container dsh-invest');
    expect(STYLE_TEXT).not.toContain('@media');
  });

  test('根元素是查询容器', () => {
    expect(STYLE_TEXT).toContain('container: dsh-invest / inline-size');
  });

  test('第一行的说明在窄屏也会换行显示,不被藏掉', () => {
    // 降级/初始化失败/没保存都只在这一行里说;藏掉它等于把失败说成正常。
    expect(STYLE_TEXT).not.toMatch(/\.dsh-invest-chart-guide\s*\{[^}]*display:\s*none/);
    expect(STYLE_TEXT).toMatch(/\.dsh-invest-chart-guide\s*\{[^}]*overflow-wrap:\s*anywhere/);
    expect(STYLE_TEXT).toMatch(/\.dsh-invest-chart-guide\s*\{[^}]*flex:\s*1 1 100%/);
  });

  test('画布不裁 Vela 的浮层(菜单/提示挂在工作区根上,裁了就出不来)', () => {
    // Vela 的 .vela-ui-layer 挂在工作区根节点上,而工作区根就在画布里:画布一旦
    // overflow:hidden,顶部按钮的 tooltip 会被从下方切掉、靠边的下拉会被夹在画布内。
    expect(STYLE_TEXT).toMatch(/\.dsh-invest-chart-canvas\s*\{[^}]*position:\s*relative/);
    expect(STYLE_TEXT).not.toMatch(/\.dsh-invest-chart-canvas\s*\{[^}]*overflow:\s*hidden/);
  });

  test('浮层(tooltip/菜单)的层级由 CSS 接回 `--z-index`(Vela 会在重投影时清掉内联值)', () => {
    // 上游只把 z-index 复制到浮层容器上一次;机器再通知一次(打开 tooltip、菜单里
    // 高亮变化)就会把内联 z-index 清掉、只留 --z-index,于是提示被图表盖住、
    // 菜单在鼠标移进选项时掉到图表下面。CSS 必须从同一个变量把层级接回来。
    expect(STYLE_TEXT).toMatch(
      /\.dsh-invest-chart-canvas \.vela-ui-layer:has\(> \.vela-tooltip\)\s*\{[^}]*z-index:\s*var\(--z-index, var\(--vela-z-tooltip, 60\)\)/,
    );
    expect(STYLE_TEXT).toMatch(
      /\.dsh-invest-chart-canvas \.vela-ui-layer:has\(> \.vela-menu\)\s*\{[^}]*z-index:\s*var\(--z-index, var\(--vela-z-menu, 50\)\)/,
    );
  });

  test('模板里没有游离反引号(会让模板提前结束)', () => {
    expect(STYLE_TEXT).not.toContain('`');
  });
});

describe('ensureStyles', () => {
  test('浏览器环境注入一个 style 标签', () => {
    ensureStyles();
    const tag = document.getElementById('dsh-invest-styles');
    expect(tag).not.toBeNull();
    expect(tag?.textContent).toBe(STYLE_TEXT);
  });

  test('重复调用是幂等的(按 id 去重)', () => {
    ensureStyles();
    ensureStyles();
    expect(document.querySelectorAll('#dsh-invest-styles')).toHaveLength(1);
  });

  test('非 DOM 环境静默跳过,不抛错(宿主侧误加载也不该炸)', () => {
    vi.stubGlobal('document', undefined);
    expect(() => ensureStyles()).not.toThrow();
  });

  test('注入失败只告警,不抛错(界面没有样式仍然是可读的文本)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { /* 静音 */ });
    vi.stubGlobal('document', {
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      head: {
        appendChild() {
          throw new Error('head is frozen');
        },
      },
    });
    expect(() => ensureStyles()).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain('样式注入失败');
  });
});
