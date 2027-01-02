import { afterEach, expect, it, vi } from 'vitest';
import { PredictionPage } from '../../src/client/pages/prediction.tsx';
import { createLocaleSource } from '../../src/client/i18n.ts';
import { framesData } from './helpers/data.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let view: Mounted;
afterEach(() => {
  view?.unmount();
  vi.unstubAllGlobals();
});

const row = (id: string, volume = 1) => ({
  id, question: id, volume, outcomes: [{ ticker: id, label: 'Yes', price: .44 }],
});

async function render() {
  let near = () => {};
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(node: Element) {
      if (node.classList.contains('dsh-invest-market-prediction-tail')) {
        near = () => this.callback([{ isIntersecting: true }]);
      }
    }
    disconnect() {}
  });
  const data = framesData().api;
  const requests: string[] = [];
  let fail = true;
  let live = 0;
  vi.spyOn(data.scene, 'subscribe').mockImplementation((_scene, params, push, error) => {
    live++;
    const cursor = (params as { cursor?: string }).cursor;
    if (cursor) requests.push(cursor);
    if (!cursor) {
      push({ data: { rows: Array.from({ length: 24 }, (_, i) => row('q' + i)), nextCursor: 'a' }, asOf: 1 });
    } else if (fail) {
      fail = false;
      error?.({ code: 'upstream-error', message: 'offline', retryable: true });
    } else {
      push({ data: { rows: [row('q23'), row('next', 1000)], nextCursor: 'a' }, asOf: 2 });
    }
    return () => { live--; };
  });
  view = mount(<PredictionPage data={data} localeSource={createLocaleSource()}
    route={{ venue: 'polymarket', topic: 'all' }} back={() => {}} coreT={key => key} />);
  await settle();
  return { requests, live: () => live, advance: () => flush(() => { near(); near(); }) };
}

it('接近底部时预取一次，续页失败保留首屏，重试去重并保留已读排序，重复游标不循环', async () => {
  const { requests, live, advance } = await render();
  expect(view.queryAll('article')).toHaveLength(12);
  expect(requests).toEqual([]);
  await advance();
  expect(view.queryAll('article')).toHaveLength(24);
  expect(requests).toEqual(['a']);
  expect(view.query('[role=alert]')).toBeTruthy();
  await flush(() => (view.query('[role=alert] button') as HTMLElement).click());
  expect(view.query('[role=alert]')).toBeNull();
  expect(live()).toBe(1);
  await advance();
  const titles = view.queryAll('article h4').map(node => node.textContent);
  expect(titles).toHaveLength(25);
  expect(titles[0]).toBe('q0');
  expect(titles.at(-1)).toBe('next');
  expect(requests).toEqual(['a', 'a']);
  expect(view.query('.dsh-invest-market-prediction-tail')).toBeNull();
  await flush(() => (view.query('.dsh-invest-market-segment') as HTMLElement).click());
  expect(view.queryAll('article')).toHaveLength(12);
  expect(view.query('article h4')?.textContent).toBe('next');
});
