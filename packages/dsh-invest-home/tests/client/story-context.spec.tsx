import { createElement } from 'react';
import { expect, it } from 'vitest';
import { StoryMeta, StorySummary } from '../../src/client/news/story-context.tsx';
import { mount } from './helpers/kit.ts';

it('shows source-provided steps only for topics and keeps ordinary news collapsible', () => {
  const summary = 'Supply -> Orders → Prices';
  const view = mount(createElement(StorySummary, { topic: true, summary, label: 'Summary' }));
  try {
    expect(view.queryAll('span').map(s => s.textContent)).toEqual(['Supply', 'Orders', 'Prices']);
    view.rerender(createElement(StorySummary, { topic: false, summary, label: 'Summary' }));
    expect(view.query('details p')?.textContent).toBe(summary);
    view.rerender(createElement(StoryMeta, { date: '2026-12-25 13:00:41', tag: 'Markets' }));
    expect(view.query('time')?.textContent).toBe('12-25 13:00');
    expect(view.query('small')?.textContent).toBe('Markets');
  } finally {
    view.unmount();
  }
});
