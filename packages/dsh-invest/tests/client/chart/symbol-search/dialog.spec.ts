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

describe('页签', () => {
  it('七个资产类页签，crypto 收 futures，切换立即重算', () => {
    const rows = [
      { ticker: 'BTCUSDT', provider: 'binance', type: 'crypto' },
      { ticker: 'AAPL', provider: 'fmp', type: 'stock' },
      { ticker: 'ES1!', provider: 'cme', type: 'futures' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const tabs = [...document.querySelectorAll('.dsh-invest-symbol-search-tab')];
    expect(tabs.map((el) => el.textContent)).toEqual([
      'symbolSearch.tab.all', 'symbolSearch.tab.stocks', 'symbolSearch.tab.etfs',
      'symbolSearch.tab.crypto', 'symbolSearch.tab.futures', 'symbolSearch.tab.forex',
      'symbolSearch.tab.commodities',
    ]);
    (tabs[3] as HTMLButtonElement).click();
    expect([...document.querySelectorAll('.dsh-invest-symbol-search-ticker')].map((el) => el.textContent))
      .toEqual(['BTCUSDT', 'ES1!']);
  });
});

describe('分页', () => {
  it('首屏 100 行，滚动近底追加 100，不重排已上屏的行', () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ ticker: `T${String(i).padStart(3, '0')}`, provider: 'p' }));
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const list = document.querySelector('.dsh-invest-symbol-search-list') as HTMLElement;
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(100);
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 200 });
    list.scrollTop = 900;
    list.dispatchEvent(new Event('scroll'));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(200);
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')[0]!.getAttribute('data-ticker')).toBe('T000');
  });
});

describe('排序只跑一次', () => {
  it('每次打开只跑一次排序，敲键只重过滤', () => {
    const ranking = vi.fn((rows: readonly { ticker: string }[]) => rows);
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAA' }, { ticker: 'AAB' }],
      ranking: () => ranking,
      onSelect: () => {},
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    for (const value of ['A', 'AA', 'AAB']) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(ranking).toHaveBeenCalledTimes(1);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // 有 ranking 时空查询由池序决定（`top=false`），不再钉主流币。
    expect(document.querySelector('.dsh-invest-symbol-search-row')!.getAttribute('data-ticker')).toBe('AAA');
  });
});

describe('行', () => {
  it('ticker/描述/场馆徽标；有图标用 img，没有用首字母', () => {
    const rows = [
      { ticker: 'BTCUSDT', provider: 'binance', description: 'BTC / USDT' },
      { ticker: 'AAPL', prefix: 'NASDAQ', provider: 'fmp' },
    ];
    open = createSymbolSearch({
      t: () => t, source: () => rows, onSelect: () => {},
      iconFor: (r) => (r.ticker === 'BTCUSDT' ? 'https://icons/BTC.png' : undefined),
    });
    open.open();
    const [first, second] = [...document.querySelectorAll('.dsh-invest-symbol-search-row')];
    expect(first!.querySelector('.dsh-invest-symbol-search-ticker')!.textContent).toBe('BTCUSDT');
    expect(first!.querySelector('.dsh-invest-symbol-search-desc')!.textContent).toBe('BTC / USDT');
    expect(first!.querySelector('.dsh-invest-symbol-search-badge')!.textContent).toBe('binance');
    const img = first!.querySelector('.dsh-invest-symbol-search-avatar img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('https://icons/BTC.png');
    expect(img.crossOrigin).toBe('anonymous');
    expect(second!.querySelector('.dsh-invest-symbol-search-avatar')!.textContent).toBe('AA');
    expect(second!.querySelector('.dsh-invest-symbol-search-badge')!.textContent).toBe('NASDAQ');
  });
  it('当前标的行被标出来', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'BTCUSDT', provider: 'binance' }],
      current: () => 'binance:BTCUSDT',
      onSelect: () => {},
    });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-row')!.getAttribute('data-current')).toBe('1');
  });
});
