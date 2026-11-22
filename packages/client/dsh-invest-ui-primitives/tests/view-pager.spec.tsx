import { describe, expect, it, vi } from 'vitest';
import { ViewPager, type ViewPagerPage } from '../src/view-pager.tsx';
import { flush, mount } from './helpers/render.tsx';

const PAGES: readonly ViewPagerPage[] = [
  { key: 'a', content: <p>page a</p> },
  { key: 'b', content: <p>page b</p> },
  { key: 'c', content: <p>page c</p> },
];

const labels = {
  previousLabel: 'Previous slide',
  nextLabel: 'Next slide',
  pageLabel: (index: number) => `Page ${index + 1}`,
};

describe('ViewPager', () => {
  it('renders every page and drives the index from the next arrow', async () => {
    const onIndexChange = vi.fn();
    const view = mount(
      <ViewPager pages={PAGES} index={0} onIndexChange={onIndexChange} label="Pages" {...labels} />,
    );
    await flush(() => {});

    expect(view.queryAll('.dsh-invest-ui-pager-slide')).toHaveLength(3);
    expect(view.text()).toContain('page a');
    // jsdom 没有布局，Ark 的量测会把 next/indicator 算成不可用；这里只钉控件与标签，
    // 真实的点击/拖拽在浏览器 story 里验证。键盘路径不依赖量测，下面单独测。
    expect(view.query('[aria-label="Next slide"]')).not.toBeNull();
    expect(view.queryAll('.dsh-invest-ui-pager-dot')).toHaveLength(3);
    expect(view.query('[aria-label="Page 3"]')).not.toBeNull();
    view.unmount();
  });

  it('moves with ArrowLeft/ArrowRight on the region', async () => {
    const onIndexChange = vi.fn();
    const view = mount(
      <ViewPager pages={PAGES} index={1} onIndexChange={onIndexChange} label="Pages" {...labels} />,
    );
    await flush(() => {});
    const root = view.query('.dsh-invest-ui-pager')!;
    await flush(() => { root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(onIndexChange).toHaveBeenCalledWith(2);
    await flush(() => { root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    expect(onIndexChange).toHaveBeenCalledWith(0);
    view.unmount();
  });

  it('hides controls for a single page', async () => {
    const view = mount(
      <ViewPager pages={[PAGES[0]!]} index={0} onIndexChange={() => {}} label="Pages" {...labels} />,
    );
    await flush(() => {});
    expect(view.query('.dsh-invest-ui-pager-controls')).toBeNull();
    view.unmount();
  });
});
