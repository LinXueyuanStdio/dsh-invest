import { useState } from 'react';
import { expect, it } from 'vitest';
import { RecordsView, recordDateKey, type RecordFilters, type RecordKind } from '../src/RecordsView.tsx';
import { HM } from './helpers.ts';
import { flush, mount, sessionView, withManyFills, withManyOrders } from './helpers.ts';

/** 记录页只持有过滤器草稿；这里把它包成真实的有状态使用者。 */
function Records(props: {
  readonly kind: RecordKind;
  readonly view: ReturnType<typeof sessionView>;
  readonly pageSize?: number;
  readonly accounts?: readonly string[];
}) {
  const [filters, setFilters] = useState<RecordFilters>({});
  return (
    <RecordsView
      view={props.view}
      kind={props.kind}
      filters={filters}
      onFilters={setFilters}
      pageSize={props.pageSize}
      {...(props.accounts === undefined ? {} : { visibleAccountIds: props.accounts })}
    />
  );
}

/**
 * jsdom 没有布局。这里用「一行 40px + 100px 内边距」模拟内容高度：
 * 追加一页，scrollHeight 跟着长，预加载才会像真实 DOM 一样停在填满之后。
 */
function measureRows(shell: ReturnType<typeof mount>, clientHeight: number): HTMLElement {
  const element = shell.query('[data-records]') as HTMLElement;
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    get: () => 100 + shell.queryAll('[data-record-row]').length * 40,
  });
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: clientHeight });
  Object.defineProperty(element, 'scrollTop', { configurable: true, value: 0, writable: true });
  return element;
}

async function scrollTo(element: HTMLElement, scrollTop: number): Promise<void> {
  element.scrollTop = scrollTop;
  await flush(() => { element.dispatchEvent(new Event('scroll', { bubbles: true })); });
}

function rowIds(shell: ReturnType<typeof mount>): readonly (string | null)[] {
  return shell.queryAll('[data-record-row]').map((row) => row.getAttribute('data-record-id'));
}

it('首屏自动加载最新一页，离底部一屏内才预加载下一页', async () => {
  const view = withManyOrders(45, sessionView());
  const shell = mount(<Records kind="orders" view={view} pageSize={10} />);

  expect(rowIds(shell)).toHaveLength(10);
  expect(shell.query('[data-record-count]')?.textContent).toBe('45 笔');
  expect(shell.query('[data-record-progress]')?.textContent).toBe('已加载 10');
  // 新到旧：最后生成的一条（索引 44）排第一。
  expect(rowIds(shell)[0]).toBe('c045');
  expect(rowIds(shell).at(-1)).toBe('c036');
  expect(shell.query('[data-record-more]')?.textContent).toContain('还有 35 笔更早的记录');

  // 视口 100px、一页内容 500px：离底部 400px，还不该加载。
  const element = measureRows(shell, 100);
  await scrollTo(element, 0);
  expect(rowIds(shell)).toHaveLength(10);

  // 滚到离底部 200px（进入 240px 预加载区）：先追加一页，用户还没到底就拿到了下一页。
  await scrollTo(element, 200);
  expect(rowIds(shell)).toHaveLength(20);
  expect(shell.query('[data-record-progress]')?.textContent).toBe('已加载 20');

  // 继续贴着底部：无限加载逐页追加，直到全部加载。
  await scrollTo(element, 600);
  expect(rowIds(shell)).toHaveLength(30);
  await flush(() => { (shell.query('[data-load-more]') as HTMLButtonElement).click(); });
  await flush(() => { (shell.query('[data-load-more]') as HTMLButtonElement).click(); });
  expect(rowIds(shell)).toHaveLength(45);
  expect(shell.query('[data-record-more]')).toBeNull();
  expect(shell.query('[data-record-end]')?.textContent).toBe('已加载全部 45 笔');
});

it('列表撑不满一屏时自动补页，不用用户先制造滚动条', async () => {
  const shell = mount(<Records kind="orders" view={withManyOrders(25, sessionView())} pageSize={10} />);
  expect(rowIds(shell)).toHaveLength(10);
  // 一页 500px、视口 600px：这一页撑不满，用户没有滚动条可拉。
  measureRows(shell, 600);
  // 来了一笔新记录触发重算；自动加载把窗口补到两页，内容长到 900px 后停下。
  shell.rerender(<Records kind="orders" view={withManyOrders(26, sessionView())} pageSize={10} />);
  expect(rowIds(shell)).toHaveLength(20);
});

it('过滤条件作用在全部记录上，候选值只来自账户作用域', async () => {
  const view = withManyOrders(20, sessionView());
  const shell = mount(<Records kind="orders" view={view} pageSize={10} accounts={['a1']} />);
  expect(rowIds(shell)).toHaveLength(10);

  // 执行器候选值只有当前账户里出现过的那个。
  await flush(() => { (shell.query('[data-filter="executor"]') as HTMLButtonElement).click(); });
  const executorOptions = [...document.querySelectorAll('[data-filter-option]')]
    .map((option) => option.getAttribute('data-filter-option'));
  expect(executorOptions).toEqual(['', HM]);
  await flush(() => { (document.querySelector('[data-filter-option=""]') as HTMLButtonElement).click(); });

  // 方向候选值来自全部记录，不是当前页。
  await flush(() => { (shell.query('[data-filter="side"]') as HTMLButtonElement).click(); });
  const sideOptions = [...document.querySelectorAll('[data-filter-option]')]
    .map((option) => option.getAttribute('data-filter-option'));
  expect(sideOptions).toEqual(['', 'buy']);
});

it('方向过滤、清除与分页一起工作', async () => {
  const view = withManyOrders(20, sessionView());
  const shell = mount(<Records kind="orders" view={view} pageSize={10} />);

  await flush(() => { (shell.query('[data-filter="side"]') as HTMLButtonElement).click(); });
  await flush(() => { (document.querySelector('[data-filter-option="sell"]') as HTMLButtonElement).click(); });

  expect(shell.query('[data-record-count]')?.textContent).toBe('10 笔');
  expect(shell.queryAll('[data-record-row]')).toHaveLength(10);
  for (const row of shell.queryAll('[data-record-row]')) expect(row.textContent).toContain('卖出');
  expect(shell.query('[data-filter="side"]')?.getAttribute('data-filter-active')).toBe('true');

  await flush(() => { (shell.query('[data-filter-clear]') as HTMLButtonElement).click(); });
  expect(shell.query('[data-record-count]')?.textContent).toBe('20 笔');
  expect(shell.query('[data-filter="side"]')?.getAttribute('data-filter-active')).toBeNull();
});

it('日期过滤排除没有时间的记录，并按本地日期分天', () => {
  const view = withManyOrders(30, sessionView());
  const newest = view.orders.at(-1)!;
  const day = recordDateKey(newest.time!);
  const withUnknownTime = {
    ...view,
    orders: [...view.orders, { ...newest, clientOrderId: 'c-unknown', time: undefined }],
  };
  const shell = mount(
    <RecordsView view={withUnknownTime} kind="orders" filters={{ date: day }} onFilters={() => {}} pageSize={10} />,
  );
  expect(shell.query('[data-record-count]')?.textContent).toBe('10 笔');
  expect(rowIds(shell)).toHaveLength(10);
  expect(rowIds(shell)).not.toContain('c-unknown');
});

it('成交按标的过滤用的是 instrument，不是 orderId', () => {
  const view = withManyFills(30, sessionView());
  const shell = mount(
    <RecordsView view={view} kind="fills" filters={{ symbol: '0700.HK' }} onFilters={() => {}} pageSize={10} />,
  );
  expect(shell.query('[data-record-count]')?.textContent).toBe('20 笔');
  for (const row of shell.queryAll('[data-record-row]')) {
    expect(row.textContent).toContain('0700.HK');
    expect(row.textContent).not.toContain('BTCUSDT');
  }
});

it('过滤器可以清空没有匹配记录的状态', () => {
  const shell = mount(
    <RecordsView
      view={withManyOrders(5, sessionView())}
      kind="orders"
      filters={{ executor: 'missing-executor' }}
      onFilters={() => {}}
      pageSize={10}
    />,
  );
  expect(shell.query('[data-record-empty]')?.textContent).toContain('没有匹配的订单');
  expect(shell.query('[data-record-clear]')).not.toBeNull();
});

it('没有记录时说还没有，而不是没有匹配', () => {
  const shell = mount(
    <RecordsView view={{ ...sessionView(), orders: [] }} kind="orders" filters={{}} onFilters={() => {}} pageSize={10} />,
  );
  expect(shell.query('[data-record-empty]')?.textContent).toContain('还没有订单');
  expect(shell.query('[data-record-clear]')).toBeNull();
});
