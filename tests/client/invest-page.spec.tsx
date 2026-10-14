/**
 * 正文面板的渲染:双语、偏好开关、密度。
 * @module tests/client/invest-page
 */

import { describe, expect, test } from 'vitest';
import { InvestPage } from '../../src/client/components/invest-page.tsx';
import { DICT_EN, DICT_ZH } from '../../src/client/i18n.ts';
import { createInvestSettings, type InvestSettingsStore } from '../../src/client/settings.ts';
import { resolveText, type LocaleId } from '../../src/shared/locale.ts';
import { LIFECYCLE_STAGES } from '../../src/shared/stages.ts';
import { TestScope } from './helpers/harness.ts';
import { flush, mount } from './helpers/kit.ts';

/** 造一个已经绑定到给定偏好的 store。 */
function makeSettings(prefs: Record<string, string> = {}): InvestSettingsStore {
  const store = createInvestSettings();
  const scope = new TestScope();
  scope.accept(prefs);
  store.attach(scope);
  return store;
}

/** 用给定语言渲染面板。 */
function renderPage(locale: LocaleId, settings = makeSettings()) {
  const dict = locale === 'zh' ? DICT_ZH : DICT_EN;
  return mount(
    <InvestPage
      t={(key, params) => {
        const fallback = DICT_EN as Record<string, string>;
        const raw = (dict as Record<string, string>)[key] ?? fallback[key] ?? key;
        if (params === undefined) return raw;
        return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
          (Object.hasOwn(params, name) ? String(params[name]) : match));
      }}
      text={(value) => resolveText(value, locale)}
      settings={settings}
    />,
  );
}

describe('InvestPage', () => {
  test('渲染出四个阶段(中文)', () => {
    const view = renderPage('zh');
    expect(view.queryAll('.dsh-invest-stage')).toHaveLength(LIFECYCLE_STAGES.length);
    for (const stage of LIFECYCLE_STAGES) {
      expect(view.text()).toContain(stage.title.zh);
    }
    view.unmount();
  });

  test('渲染出四个阶段(英文)—— 英文文案不是截断压力测试的漏网之鱼', () => {
    const view = renderPage('en');
    for (const stage of LIFECYCLE_STAGES) {
      expect(view.text()).toContain(stage.title.en);
    }
    expect(view.text()).toContain('Artifacts');
    expect(view.text()).toContain('Common mistakes');
    view.unmount();
  });

  test('slug 与序号是语言无关的', () => {
    const view = renderPage('en');
    for (const stage of LIFECYCLE_STAGES) {
      expect(view.text()).toContain(stage.slug);
    }
    expect(view.queryAll('.dsh-invest-stage-index').map((one) => one.textContent))
      .toEqual(['1', '2', '3', '4']);
    view.unmount();
  });

  test('页头、导语、banner 与页脚都在', () => {
    const view = renderPage('en');
    expect(view.query('.dsh-invest-title')?.textContent).toBe('Investment lifecycle');
    expect(view.query('.dsh-invest-chip')?.textContent).toContain('static data');
    expect(view.query('.dsh-invest-intro')?.textContent).toBe(DICT_EN['page.intro']);
    expect(view.query('.dsh-invest-banner')).not.toBeNull();
    expect(view.query('.dsh-invest-footer')?.textContent).toContain('dsh-invest');
    view.unmount();
  });

  test('产出物与常见错误的数量与阶段表一致', () => {
    const view = renderPage('en');
    const trade = LIFECYCLE_STAGES.find((one) => one.id === 'trade')!;
    const stages = view.queryAll('.dsh-invest-stage');
    const tradeView = stages[2]!;
    expect(tradeView.querySelectorAll('.dsh-invest-tag')).toHaveLength(trade.artifacts.length);
    expect(tradeView.querySelectorAll('.dsh-invest-pitfalls li')).toHaveLength(trade.pitfalls.length);
    view.unmount();
  });
});

describe('数据态约定:展示面 fail open,不闪空白', () => {
  test('偏好还在读取时就画出完整面板(用默认值),而不是留白或转圈', () => {
    /*
     * 与设置卡片刻意相反(那块是**编辑面**,没读到就不展示值)。
     * 这里是纯展示:intro / banner / 四个阶段 / 页脚全是静态内容,没有理由为了
     * 一个尚未到达的偏好把整页压成空白 —— 那会让面板的打开过程看起来像坏了。
     */
    const store = createInvestSettings();   // 不 attach:停在 loading
    const view = renderPage('en', store);
    expect(view.queryAll('.dsh-invest-stage')).toHaveLength(LIFECYCLE_STAGES.length);
    expect(view.text()).toContain(DICT_EN['page.intro']);
    expect(view.query('.dsh-invest-root')?.getAttribute('data-density')).toBe('comfortable');
    view.unmount();
  });
});

describe('偏好开关', () => {
  test('默认密度是宽松(不写 data-density 之外的类名)', () => {
    const view = renderPage('en');
    expect(view.query('.dsh-invest-root')?.getAttribute('data-density')).toBe('comfortable');
    view.unmount();
  });

  test('紧凑密度反映到 data-density(样式靠它切换)', () => {
    const view = renderPage('en', makeSettings({ density: 'compact' }));
    expect(view.query('.dsh-invest-root')?.getAttribute('data-density')).toBe('compact');
    view.unmount();
  });

  test('关掉产出物后整行消失(不是留一个空标签)', () => {
    const view = renderPage('en', makeSettings({ showArtifacts: 'hide' }));
    expect(view.queryAll('.dsh-invest-tags')).toHaveLength(0);
    expect(view.text()).not.toContain(DICT_EN['page.artifacts']);
    // 常见错误不受影响。
    expect(view.text()).toContain(DICT_EN['page.pitfalls']);
    view.unmount();
  });

  test('关掉常见错误后整行消失', () => {
    const view = renderPage('en', makeSettings({ showPitfalls: 'hide' }));
    expect(view.queryAll('.dsh-invest-pitfalls')).toHaveLength(0);
    expect(view.text()).not.toContain(DICT_EN['page.pitfalls']);
    expect(view.text()).toContain(DICT_EN['page.artifacts']);
    view.unmount();
  });

  test('两个都关掉时仍保留阶段标题与核心问题(不是空卡片)', () => {
    const view = renderPage('en', makeSettings({ showArtifacts: 'hide', showPitfalls: 'hide' }));
    expect(view.queryAll('.dsh-invest-stage')).toHaveLength(LIFECYCLE_STAGES.length);
    expect(view.queryAll('.dsh-invest-stage-question')).toHaveLength(LIFECYCLE_STAGES.length);
    view.unmount();
  });

  test('偏好变化会重渲染已挂载的面板', async () => {
    const store = makeSettings();
    const view = renderPage('en', store);
    expect(view.queryAll('.dsh-invest-tags').length).toBeGreaterThan(0);
    await flush(() => { store.set('showArtifacts', 'hide'); });
    expect(view.queryAll('.dsh-invest-tags')).toHaveLength(0);
    view.unmount();
  });
});
