import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewPanel } from '../../src/client/components/review-panel.tsx';
import { fallbackTranslate as t } from '../../src/client/i18n.ts';
import type { ReviewApi } from '../../src/client/review-api.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

const readEquity = vi.hoisted(() => vi.fn(async () => ({
  points: [{ at: 1000, equity: 200 }, { at: 2000, equity: 999, accountId: 'b' }, { at: 3000, equity: 210 }],
  hasOlder: false,
  marks: [],
})));

vi.mock('dsh-invest/client', () => ({
  readExecutorSessionEquity: readEquity,
  useExecutorSessionList: () => ({ rows: [{ executorSessionId: 'paper', createdAt: 1 }], status: 'ready' }),
  useExecutorSessionView: () => ({
    status: 'ready',
    view: {
      executorSessionId: 'paper',
      accounts: [{ accountId: 'a', label: 'Alpha', currency: 'USD', equity: '400', realizedPnl: '12' }],
      fills: [
        { executorId: 'one', fillId: 'abc', accountId: 'a', side: 'buy', qty: '1', price: '90', time: 1000 },
        { executorId: 'one', fillId: 'xyz', accountId: 'a', side: 'sell', qty: '2', price: '95', time: 2000 },
        { executorId: 'two', fillId: 'hidden', accountId: 'b', side: 'buy', qty: '1', price: '10' },
      ],
    },
  }),
}));

let ui: Mounted;
afterEach(() => ui?.unmount());
const api = (): ReviewApi => ({
  capture: vi.fn(),
  history: async () => ({
    captureFailed: false,
    series: [{ account: 'a', label: 'Alpha', currency: 'USD', points: [
      { at: new Date(2026, 0, 1).getTime(), equity: 300, realized: 80, open: 25 },
      { at: new Date(2026, 0, 10).getTime(), equity: 400, realized: 95, open: 20 },
    ] }],
  }),
  notes: vi.fn(async () => []),
  write: vi.fn(async () => {}),
});

function button(label: string) {
  return [...document.querySelectorAll('button')].find((entry) => entry.textContent === label)!;
}

async function enter(selector: string, value: string) {
  const el = document.querySelector(selector)!;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
  await flush(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('资产复盘入口', () => {
  it('显示实际账户的区间归因，记录不足时不填造盈亏', async () => {
    ui = mount(<ReviewPanel api={api()} t={t} locale="en" workspace="w" mode="history" onClose={() => {}} />);
    await settle();
    expect(document.body.textContent).toContain('Alpha · a · USD');
    expect(document.querySelector('polyline')).not.toBeNull();
    expect(document.body.textContent).toContain('Ledger P&L change10.00');
    expect(document.body.textContent).toContain('Unexplained90.00');
    await flush(() => button('7 days').click());
    expect(document.querySelector('polyline')).toBeNull();
    expect(document.body.textContent).toContain(t('review.needTwo'));
  });

  it('按需调用会话的账户权益接口，不混入其他账户的权益', async () => {
    ui = mount(<ReviewPanel api={api()} t={t} locale="en" workspace="w" mode="journal" onClose={() => {}} />);
    await settle();
    expect(readEquity).not.toHaveBeenCalled();
    await flush(() => {
      const details = document.querySelector('details')!;
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    await settle();
    expect(readEquity).toHaveBeenCalledWith('paper', { account: 'a', limit: 240 });
    expect(document.querySelector('polyline')?.getAttribute('points')?.split(' ')).toHaveLength(2);
  });

  it('按当前账户展示买卖笔数，保存笔记和去重标签，并可点击标签筛选', async () => {
    const review = api();
    ui = mount(<ReviewPanel api={review} t={t} locale="en" workspace="w" mode="journal" onClose={() => {}} />);
    await settle();
    expect(review.notes).toHaveBeenCalledWith('paper', 'a');
    expect(document.body.textContent).toContain('Fills 2 · Buys 1 · Sells 1 · Reviewed 0');
    expect(document.body.textContent).not.toContain('hidden');
    await flush(() => button('Add note').click());
    expect(document.querySelector('input[type="search"]:disabled')).not.toBeNull();
    await enter('textarea', '检查限价单');
    await enter('form input', '限价,卖出，限价');
    await flush(() => button('Save note').click());
    expect(review.write).toHaveBeenCalledWith('paper', 'a', {
      id: '["one","xyz"]', text: '检查限价单', tags: ['限价', '卖出'],
    });
    await flush(() => button('#限价').click());
    expect(document.querySelectorAll('article')).toHaveLength(1);
    expect(document.body.textContent).toContain('检查限价单');
    await enter('input[type="date"]', '2026-02-01');
    expect(document.body.textContent).toContain(t('review.noFills'));
  });

  it('笔记无法读取时仍可查看成交，但不可盲写覆盖已有笔记', async () => {
    const review = api();
    review.notes = vi.fn().mockRejectedValue(new Error('offline'));
    ui = mount(<ReviewPanel api={review} t={t} locale="en" workspace="w" mode="journal" onClose={() => {}} />);
    await settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(t('review.notesFailed'));
    expect(document.querySelectorAll('article')).toHaveLength(2);
    expect(button('Add note')).toBeUndefined();
  });
});
