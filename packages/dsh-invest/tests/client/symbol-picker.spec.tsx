/**
 * 标的搜索弹窗:去抖搜索、滚动追加、多选/单选、空态与可重试的错误。
 *
 * @module tests/client/symbol-picker
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { SymbolPickerDialog } from '../../src/client/components/symbol-picker-dialog.tsx';
import { flush } from './helpers/kit.ts';
import { mount } from './helpers/kit.ts';

/* 弹窗 portal 到 body:每次读完把上一轮的节点清掉。 */
afterEach(() => { document.body.innerHTML = ''; });

const t = (key: string): string => key;

/** 等过去抖(220ms)再读。 */
async function settle(): Promise<void> {
  await flush(async () => { await new Promise((resolve) => { setTimeout(resolve, 300); }); });
}

function mountPicker(props: Partial<Parameters<typeof SymbolPickerDialog>[0]> = {}) {
  const view = mount(
    <SymbolPickerDialog
      t={t}
      venues={['binance']}
      selected={['BTC/USDT']}
      multiple
      search={async () => ({ rows: [], total: 0 })}
      onCancel={() => {}}
      onConfirm={() => {}}
      {...props}
    />,
  );
  return {
    unmount: () => { view.unmount(); },
    text: (): string => document.body.textContent ?? '',
    query: (selector: string): Element | null => document.body.querySelector(selector),
    queryAll: (selector: string): Element[] => [...document.body.querySelectorAll(selector)],
  };
}

describe('SymbolPickerDialog', () => {
  test('searches the given venues and confirms a multi selection', async () => {
    const onConfirm = vi.fn();
    const search = vi.fn(async () => ({
      rows: [
        { ticker: 'BTC/USDT', venue: 'binance', name: 'Bitcoin' },
        { ticker: 'ETH/USDT', venue: 'binance', name: 'Ethereum' },
      ],
      total: 2,
    }));
    const view = mountPicker({ search, onConfirm });
    await settle();
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ venues: ['binance'], limit: 50 }));
    expect(view.queryAll('[data-ticker]').map((entry) => entry.getAttribute('data-ticker'))).toEqual(['BTC/USDT', 'ETH/USDT']);
    // 已选中的那一行带原生 checkbox 的勾选态。
    expect((view.query('[data-ticker="BTC/USDT"] input') as HTMLInputElement).checked).toBe(true);
    expect((view.query('[data-ticker="BTC/USDT"] input') as HTMLInputElement).type).toBe('checkbox');

    await flush(() => { (view.query('[data-ticker="ETH/USDT"] input') as HTMLInputElement).click(); });
    expect(view.query('.dsh-invest-symbol-count')).not.toBeNull();
    await flush(() => { (view.query('.dsh-invest-symbol-apply') as HTMLButtonElement).click(); });
    expect(onConfirm).toHaveBeenCalledWith(['BTC/USDT', 'ETH/USDT']);
    view.unmount();
  });

  test('single mode keeps one ticker (the backtest engine takes one instrument)', async () => {
    const onConfirm = vi.fn();
    const search = vi.fn(async () => ({
      rows: [
        { ticker: 'BTC/USDT', venue: 'binance' },
        { ticker: 'ETH/USDT', venue: 'binance' },
      ],
      total: 2,
    }));
    const view = mountPicker({ search, onConfirm, multiple: false });
    await settle();
    expect((view.query('[data-ticker="ETH/USDT"] input') as HTMLInputElement).type).toBe('radio');
    await flush(() => { (view.query('[data-ticker="ETH/USDT"] input') as HTMLInputElement).click(); });
    expect(view.queryAll('[data-active="true"]')).toHaveLength(1);
    await flush(() => { (view.query('.dsh-invest-symbol-apply') as HTMLButtonElement).click(); });
    expect(onConfirm).toHaveBeenCalledWith(['ETH/USDT']);
    view.unmount();
  });

  test('appends the next page when the list scrolls to the bottom', async () => {
    const search = vi.fn(async (query: { cursor?: string }) => query.cursor === undefined
      ? { rows: [{ ticker: 'BTC/USDT', venue: 'binance' }], total: 2, nextCursor: 'page-2' }
      : { rows: [{ ticker: 'ETH/USDT', venue: 'binance' }], total: 2 });
    const view = mountPicker({ search });
    await settle();
    expect(search).toHaveBeenCalledTimes(1);
    await flush(() => { view.query('[data-testid="symbol-search-results"]')!.dispatchEvent(new Event('scroll', { bubbles: true })); });
    await flush(() => {});
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'page-2' }));
    expect(view.queryAll('[data-ticker]').map((entry) => entry.getAttribute('data-ticker'))).toEqual(['BTC/USDT', 'ETH/USDT']);
    view.unmount();
  });

  test('shows the error with a retry, then the empty state', async () => {
    let call = 0;
    const search = vi.fn(async () => {
      call += 1;
      if (call === 1) throw new Error('catalog down');
      return { rows: [], total: 0 };
    });
    const view = mountPicker({ search });
    await settle();
    expect(view.text()).toContain('catalog down');
    await flush(() => { (view.query('.dsh-invest-symbol-error button') as HTMLButtonElement).click(); });
    await settle();
    expect(view.text()).toContain('trading.session.symbolSearch.empty');
    expect(view.text()).not.toContain('catalog down');
    view.unmount();
  });
});
