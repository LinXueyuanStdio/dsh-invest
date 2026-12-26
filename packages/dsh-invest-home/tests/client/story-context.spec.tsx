import { createElement } from 'react';
import { expect, it } from 'vitest';
import { StoryMeta, StorySummary } from '../../src/client/news/story-context.tsx';
import { mount } from './helpers/kit.ts';

it('shows source-provided steps only for topics and displays ordinary summaries in full', () => {
  const summary = 'Supply -> Orders → Prices';
  const view = mount(createElement(StorySummary, { topic: true, summary }));
  try {
    expect(view.queryAll('span').map(s => s.textContent)).toEqual(['Supply', 'Orders', 'Prices']);
    view.rerender(createElement(StorySummary, { topic: false, summary }));
    expect(view.query('.dsh-invest-home-news-summary')?.textContent).toBe(summary);
    view.rerender(createElement(StoryMeta, { date: '2026-12-25 13:00:41', tag: 'Markets' }));
    expect(view.query('time')?.textContent).toBe('12-25 13:00');
    expect(view.query('small')?.textContent).toBe('Markets');
  } finally {
    view.unmount();
  }
});
