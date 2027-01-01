import { expect, it } from 'vitest';
import { Card, Section, SectionBody } from '../../src/client/components/modules/shared.tsx';
import { DICT_ZH, fallbackTranslate, type DictKey, type Translate } from '../../src/client/i18n.ts';
import type { DatasetState } from '../../src/client/use-dataset.ts';
import { mount } from './helpers/kit.ts';

const tZh: Translate = key => DICT_ZH[key as DictKey] ?? key;
const retry = () => {};
const cached: DatasetState<number> = {
  status: 'ready', value: 2, source: 'tencent:index-closes', stale: true, cached: true, asOf: 1, retry,
};

it('同卡比较数据按来源去重，移除一条后另一条仍显示，最后一条失效后清空', () => {
  const render = (state: DatasetState<number>, compare: boolean) => (
    <Section kind="overview" title="Overview">
      <SectionBody t={tZh} closed={false} state={state}>{value => value}</SectionBody>
      {compare && <Card module="second" title="Second" t={tZh}>
        <SectionBody t={tZh} closed={false} state={cached}>{value => value}</SectionBody>
      </Card>}
    </Section>
  );
  const view = mount(render(cached, true));
  try {
    const labels = () => view.queryAll('[data-source]').map(el => el.textContent);
    expect(labels()).toEqual(['腾讯财经']);
    view.rerender(render(cached, false));
    expect(labels()).toEqual(['腾讯财经']);
    view.rerender(render({ status: 'error', code: 'down', message: 'Down', retry }, false));
    expect(labels()).toEqual([]);
  } finally {
    view.unmount();
  }
});

it('独立榜单标题按语言显示实际来源，未知来源保留提供方标识', () => {
  const render = (t: Translate, source = cached.source!) => (
    <Card module="ranking" title="Ranking" t={t}>
      <SectionBody t={t} closed={false} state={{ ...cached, source }}>{value => value}</SectionBody>
    </Card>
  );
  const view = mount(render(fallbackTranslate));
  try {
    const label = () => view.query('.dsh-invest-market-card-head [data-source]');
    expect(label()?.textContent).toBe('Tencent Finance');
    view.rerender(render(tZh));
    expect(label()?.textContent).toBe('腾讯财经');
    view.rerender(render(tZh, 'custom:ranking'));
    expect(label()?.textContent).toBe('custom');
    expect(label()?.getAttribute('data-source')).toBe('custom:ranking');
  } finally {
    view.unmount();
  }
});
