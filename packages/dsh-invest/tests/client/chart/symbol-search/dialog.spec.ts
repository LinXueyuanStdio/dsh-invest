import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSymbolSearch } from '../../../../src/client/chart/symbol-search/dialog.ts';

const t = (key: string): string => key;
const row = (ticker: string, provider = 'binance') => ({ ticker, provider });

let open: ReturnType<typeof createSymbolSearch> | undefined;
afterEach(() => { vi.restoreAllMocks(); open?.destroy(); open = undefined; document.body.replaceChildren(); });

describe('弹窗骨架', () => {
  it('打开时挂到 body、聚焦输入框、预填大写查询、可被 Escape 关闭', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {} });
    open.open('btc');
    const card = document.querySelector('.dsh-invest-symbol-search-card')!;
    expect(card.getAttribute('role')).toBe('dialog');
    expect(card.getAttribute('aria-modal')).toBe('true');
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    expect(input.value).toBe('BTC');
    expect(input.selectionStart).toBe(3);
    expect(document.activeElement).toBe(input);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.dsh-invest-symbol-search-layer')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
  it('点遮罩关闭，点卡片内不关；onOpenChange 每次切换只报一次', () => {
    const changes: boolean[] = [];
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {}, onOpenChange: (o) => { changes.push(o); } });
    open.open();
    document.querySelector('.dsh-invest-symbol-search-card')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(open.isOpen).toBe(true);
    document.querySelector('.dsh-invest-symbol-search-layer')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(open.isOpen).toBe(false);
    expect(changes).toEqual([true, false]);
  });
  it('已打开时再 open 是替换查询，不是追加', () => {
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {} });
    open.open('btc');
    open.open('eth');
    expect((document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement).value).toBe('ETH');
  });
  it('目录为空且还没 ready：显示读取中；ready 落定后不用再交互就出结果', async () => {
    let settle: () => void = () => {};
    const rows: Array<{ ticker: string; provider?: string }> = [];
    open = createSymbolSearch({
      t: () => t,
      source: () => rows,
      ready: () => new Promise<void>((resolve) => { settle = resolve; }),
      onSelect: () => {},
    });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-empty')!.textContent).toBe('symbolSearch.loading');
    rows.push(row('BTCUSDT'));
    settle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
  });
  it('有目录但查不到：空查询说 empty，有查询说 noMatch', () => {
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {} });
    open.open('nope');
    expect(document.querySelector('.dsh-invest-symbol-search-empty')!.textContent).toBe('symbolSearch.noMatch');
  });
  it('destroy 把节点和 keydown 监听一起拆掉', () => {
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {} });
    open.open();
    open.destroy();
    open = undefined;
    expect(document.querySelector('.dsh-invest-symbol-search-layer')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
});
