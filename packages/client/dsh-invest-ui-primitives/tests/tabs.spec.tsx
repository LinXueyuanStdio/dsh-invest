import { describe, expect, it, vi } from 'vitest';
import { Tabs, type TabItem } from '../src/tabs.tsx';
import { UI_PRIMITIVES_STYLE_ID } from '../src/styles.ts';
import { flush, mount } from './helpers/render.tsx';

const ITEMS: readonly TabItem[] = [
  { value: 'now', label: 'Now', content: <p>now panel</p> },
  { value: 'later', label: 'Later', content: <p>later panel</p> },
  { value: 'done', label: 'Done', content: <p>done panel</p>, disabled: true },
];

describe('Tabs', () => {
  it('renders a tablist, the selected panel, and moves on click', async () => {
    const onValueChange = vi.fn();
    const view = mount(
      <Tabs items={ITEMS} value="now" onValueChange={onValueChange} label="Sections" />,
    );
    await flush(() => {});

    expect(view.queryAll('[role="tab"]')).toHaveLength(3);
    expect(view.query('[role="tablist"]')).not.toBeNull();
    expect(view.query('[role="tab"][aria-selected="true"]')?.textContent).toBe('Now');
    expect(view.text()).toContain('now panel');
    expect(view.text()).not.toContain('later panel');

    await flush(() => { (view.queryAll('[role="tab"]')[1] as HTMLButtonElement).click(); });
    expect(onValueChange).toHaveBeenCalledWith('later');

    view.rerender(<Tabs items={ITEMS} value="later" onValueChange={onValueChange} label="Sections" />);
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(view.text()).toContain('later panel');
    view.unmount();
  });

  it('does not select a disabled tab', async () => {
    const onValueChange = vi.fn();
    const view = mount(
      <Tabs items={ITEMS} value="now" onValueChange={onValueChange} label="Sections" />,
    );
    await flush(() => {});
    await flush(() => { (view.queryAll('[role="tab"]')[2] as HTMLButtonElement).click(); });
    expect(onValueChange).not.toHaveBeenCalledWith('done');
    view.unmount();
  });

  it('injects the shared stylesheet once', async () => {
    const view = mount(<Tabs items={ITEMS} value="now" onValueChange={() => {}} label="Sections" />);
    await flush(() => {});
    expect(document.querySelectorAll(`style#${UI_PRIMITIVES_STYLE_ID}`)).toHaveLength(1);
    view.unmount();
  });
});
