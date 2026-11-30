import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSymbolSearch } from '../../../../src/client/chart/symbol-search/dialog.ts';

const t = (key: string): string => key;
const flushInput = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 30); });
const row = (ticker: string, provider = 'binance') => ({ ticker, provider });

let open: ReturnType<typeof createSymbolSearch> | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  open?.destroy();
  open = undefined;
  document.body.replaceChildren();
  try { localStorage.removeItem('dsh-invest:symbol-search:recent:v1'); } catch { /* jsdom 无 storage */ }
});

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
  it('八个资产类页签，crypto 只收 crypto/perp，期货单独一页，切换立即重算', () => {
    const rows = [
      { ticker: 'BTCUSDT', provider: 'binance', type: 'crypto' },
      { ticker: 'ETHUSDC', provider: 'hyperliquid', type: 'perp' },
      { ticker: 'AAPL', provider: 'fmp', type: 'stock' },
      { ticker: 'ES1!', provider: 'cme', type: 'futures' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const tabs = [...document.querySelectorAll('.dsh-invest-symbol-search-tab')];
    expect(tabs.map((el) => el.textContent)).toEqual([
      'symbolSearch.tab.all', 'symbolSearch.tab.stocks', 'symbolSearch.tab.etfs',
      'symbolSearch.tab.crypto', 'symbolSearch.tab.futures', 'symbolSearch.tab.forex',
      'symbolSearch.tab.commodities', 'symbolSearch.tab.predictions',
    ]);
    (tabs[3] as HTMLButtonElement).click();
    expect([...document.querySelectorAll('.dsh-invest-symbol-search-ticker')].map((el) => el.textContent))
      .toEqual(['BTCUSDT', 'ETHUSDC']);
    (tabs[4] as HTMLButtonElement).click();
    expect([...document.querySelectorAll('.dsh-invest-symbol-search-ticker')].map((el) => el.textContent))
      .toEqual(['ES1!']);
  });
});

describe('分页', () => {
  it('首屏 100 行，滚动追加数据但 DOM 窗口最多 150 行', () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ ticker: `T${String(i).padStart(3, '0')}`, provider: 'p' }));
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const list = document.querySelector('.dsh-invest-symbol-search-list') as HTMLElement;
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(100);
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 200 });
    list.scrollTop = 900;
    list.dispatchEvent(new Event('scroll'));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(150);
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')[0]!.getAttribute('data-ticker')).toBe('T000');
  });
});

describe('排序只跑一次', () => {
  it('每次打开只跑一次排序，敲键只重过滤', async () => {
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
    await flushInput();
    expect(ranking).toHaveBeenCalledTimes(1);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushInput();
    // 有 ranking 时空查询由池序决定（`top=false`），不再钉主流币。
    expect(document.querySelector('.dsh-invest-symbol-search-row')!.getAttribute('data-ticker')).toBe('AAA');
  });
});

describe('排序缓存指纹', () => {
  it('同长度中间重排会重跑排序', async () => {
    const rows: Array<{ ticker: string; provider: string }> = [
      { ticker: 'AAA', provider: 'p' },
      { ticker: 'BBB', provider: 'p' },
      { ticker: 'CCC', provider: 'p' },
    ];
    const ranking = vi.fn((list: readonly { ticker: string }[]) => list);
    open = createSymbolSearch({
      t: () => t,
      source: () => rows,
      ranking: () => ranking,
      onSelect: () => {},
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.value = 'A';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushInput();
    expect(ranking).toHaveBeenCalledTimes(1);
    rows[1] = { ticker: 'XXX', provider: 'p' };
    input.value = 'X';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushInput();
    expect(ranking).toHaveBeenCalledTimes(2);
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

describe('预测市场', () => {
  const prediction = {
    ticker: '3215005',
    provider: 'polymarket',
    type: 'prediction',
    eventId: 'fed-decision',
    eventTitle: 'Fed Decision in December?',
    description: 'Fed decrease 50+ bps? · Yes',
    outcomeIndex: 0,
    price: 0.68,
  };

  it('预测页签只收 prediction；主行用事件标题并显示概率', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [prediction, { ticker: 'BTCUSDT', provider: 'binance', type: 'crypto' }],
      onSelect: () => {},
    });
    open.open();
    const tabs = [...document.querySelectorAll('.dsh-invest-symbol-search-tab')];
    (tabs[7] as HTMLButtonElement).click();
    const rows = [...document.querySelectorAll('.dsh-invest-symbol-search-row')];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.querySelector('.dsh-invest-symbol-search-ticker')!.textContent).toBe('Fed Decision in December?');
    expect(rows[0]!.querySelector('.dsh-invest-symbol-search-desc')!.textContent).toBe('Fed decrease 50+ bps? · Yes');
    expect(rows[0]!.querySelector('.dsh-invest-symbol-search-prob')!.textContent).toBe('68%');
    expect(rows[0]!.getAttribute('data-prediction')).toBe('1');
  });

  it('按事件标题搜到所有 outcome（描述里没有事件标题）', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [
        prediction,
        { ...prediction, ticker: '3215005.1', description: 'Fed decrease 50+ bps? · No', outcomeIndex: 1, price: 0.32 },
      ],
      onSelect: () => {},
    });
    open.open('fed decision');
    expect([...document.querySelectorAll('.dsh-invest-symbol-search-row')]).toHaveLength(2);
  });

  it('中文名取前两个汉字，不再是问号', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: '600519', provider: 'tencent', type: 'stock', description: '贵州茅台' }],
      onSelect: () => {},
    });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-avatar')!.textContent).toBe('贵州');
  });
});

describe('分组交互', () => {
  const rows = [
    { ticker: 'ES', group: 'ES', provider: 'cme', type: 'futures' },
    { ticker: 'ES1!', group: 'ES', provider: 'cme' },
    { ticker: 'ES2!', group: 'ES', provider: 'cme', default: true },
  ];
  it('chevron 原地展开/收起成员，不改变滚动位置，也不触发选中', () => {
    const picked = vi.fn();
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: picked });
    open.open();
    const list = document.querySelector('.dsh-invest-symbol-search-list') as HTMLElement;
    list.scrollTop = 40;
    (document.querySelector('.dsh-invest-symbol-search-expander') as HTMLButtonElement).click();
    expect([...document.querySelectorAll('.dsh-invest-symbol-search-row')].map((r) => r.getAttribute('data-ticker')))
      .toEqual(['ES', 'ES1!', 'ES2!']);
    expect(document.querySelector('[data-member="1"]')).not.toBeNull();
    expect(list.scrollTop).toBe(40);
    expect(picked).not.toHaveBeenCalled();
    (document.querySelector('.dsh-invest-symbol-search-expander') as HTMLButtonElement).click();
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
  });
  it('点 root 行加载 default 成员', () => {
    const picked: string[] = [];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: (s) => { picked.push(s); } });
    open.open();
    (document.querySelector('.dsh-invest-symbol-search-row') as HTMLElement).click();
    expect(picked).toEqual(['cme:ES2!']);
  });
  it('折叠让页变短不算耗尽：滚动仍能继续长', () => {
    // 60 个 root,各带 2 个成员:原始顺序是 root,a,b,root,a,b…;首屏 100 原始行折叠后约 34 行。
    const many = Array.from({ length: 60 }, (_, i) => [
      { ticker: `R${i}`, group: `R${i}`, provider: 'cme' },
      { ticker: `R${i}a`, group: `R${i}`, provider: 'cme' },
      { ticker: `R${i}b`, group: `R${i}`, provider: 'cme' },
    ]).flat();
    open = createSymbolSearch({ t: () => t, source: () => many, onSelect: () => {} });
    open.open();
    const list = document.querySelector('.dsh-invest-symbol-search-list') as HTMLElement;
    const firstPage = document.querySelectorAll('.dsh-invest-symbol-search-row').length;
    expect(firstPage).toBeLessThan(100);
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 200 });
    list.scrollTop = 900;
    list.dispatchEvent(new Event('scroll'));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row').length).toBeGreaterThan(firstPage);
  });
});

describe('键盘', () => {
  it('↑↓ 移动高亮并滚进视野，Enter 选中，←→ 留给光标', () => {
    const picked: string[] = [];
    const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView');
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAA', provider: 'p' }, { ticker: 'BBB', provider: 'p' }],
      onSelect: (s) => { picked.push(s); },
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.querySelector('[data-highlighted="1"]')!.getAttribute('data-ticker')).toBe('BBB');
    expect(scrollSpy).toHaveBeenCalled();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(picked).toEqual(['p:BBB']);
  });

  it('←→ 不被拦（留给光标），↑↓ 不越界', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAA', provider: 'p' }, { ticker: 'BBB', provider: 'p' }],
      onSelect: () => {},
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    const left = input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect(left).toBe(true);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.querySelector('[data-highlighted="1"]')!.getAttribute('data-ticker')).toBe('AAA');
  });
});

describe('目录落定与跨打开状态', () => {
  it('目录已有一半、ready 后到：落定后自动补上剩余', async () => {
    let settle: () => void = () => {};
    const rows = [{ ticker: 'AAA', provider: 'p' }];
    open = createSymbolSearch({
      t: () => t,
      source: () => rows,
      ready: () => new Promise<void>((resolve) => { settle = resolve; }),
      onSelect: () => {},
    });
    open.open();
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
    expect((document.querySelector('.dsh-invest-symbol-search-notice') as HTMLElement).textContent)
      .toBe('symbolSearch.loading');
    rows.push({ ticker: 'BBB', provider: 'p' });
    settle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(2);
    expect((document.querySelector('.dsh-invest-symbol-search-notice') as HTMLElement).hidden).toBe(true);
  });

  it('ready 失败也算落定，并通过 warn 报一次', async () => {
    const warn = vi.fn();
    const rows = [{ ticker: 'AAA', provider: 'p' }];
    open = createSymbolSearch({
      t: () => t,
      source: () => rows,
      ready: () => Promise.reject(new Error('boom')),
      warn,
      onSelect: () => {},
    });
    open.open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(warn).toHaveBeenCalled();
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
  });

  it('页签与展开状态跨打开保留（与 Vela 的 picker 一致）', () => {
    const rows = [
      { ticker: 'ES', group: 'ES', provider: 'cme', type: 'futures' },
      { ticker: 'ES1!', group: 'ES', provider: 'cme' },
      { ticker: 'BTCUSDT', provider: 'binance', type: 'crypto' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    (document.querySelector('.dsh-invest-symbol-search-expander') as HTMLButtonElement).click();
    [...document.querySelectorAll('.dsh-invest-symbol-search-tab')][4]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    open.close();
    open.open();
    const tabs = [...document.querySelectorAll('.dsh-invest-symbol-search-tab')];
    expect(tabs[4]!.getAttribute('aria-selected')).toBe('true');
    // 期货页签：ES root + 展开后的成员。展开状态保留时成员行带 data-member。
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(2);
    expect(document.querySelector('[data-member="1"]')).not.toBeNull();
  });
});

describe('输入法合成', () => {
  it('合成期间不劫持方向键与 Escape', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAA', provider: 'p' }, { ticker: 'BBB', provider: 'p' }],
      onSelect: () => {},
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing: true, bubbles: true }));
    expect(document.querySelector('[data-highlighted="1"]')!.getAttribute('data-ticker')).toBe('AAA');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true }));
    expect(open.isOpen).toBe(true);
  });
});

describe('无障碍与宿主文档', () => {
  it('combobox 指向列表，高亮同步 aria-selected / aria-activedescendant', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAA', provider: 'p' }, { ticker: 'BBB', provider: 'p' }],
      onSelect: () => {},
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    const list = document.querySelector('.dsh-invest-symbol-search-list') as HTMLElement;
    const rows = [...document.querySelectorAll('.dsh-invest-symbol-search-row')];
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-controls')).toBe(list.id);
    expect(input.getAttribute('aria-activedescendant')).toBe(rows[0]!.id);
    expect(rows[0]!.getAttribute('aria-selected')).toBe('true');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(rows[0]!.getAttribute('aria-selected')).toBe('false');
    expect(rows[1]!.getAttribute('aria-selected')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(rows[1]!.id);
  });

  it('展开器的 aria-expanded 跟随状态；空态是 live region', () => {
    const rows = [
      { ticker: 'ES', group: 'ES', provider: 'cme' },
      { ticker: 'ES1!', group: 'ES', provider: 'cme' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const expander = document.querySelector('.dsh-invest-symbol-search-expander') as HTMLButtonElement;
    expect(expander.getAttribute('aria-expanded')).toBe('false');
    expander.click();
    // 展开会整表重画,旧引用已脱离文档 —— 重新取一次。
    expect((document.querySelector('.dsh-invest-symbol-search-expander') as HTMLButtonElement).getAttribute('aria-expanded')).toBe('true');

    open.close();
    open = createSymbolSearch({ t: () => t, source: () => [], onSelect: () => {} });
    open.open();
    const live = document.querySelector('.dsh-invest-symbol-search-sr') as HTMLElement;
    expect(live.getAttribute('role')).toBe('status');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('symbolSearch.empty');
  });

  it('host 的 ownerDocument 用来建元素与挂 keydown（iframe 场景）', () => {
    const other = document.implementation.createHTMLDocument('embed');
    const host = other.createElement('div');
    other.body.append(host);
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], host, onSelect: () => {} });
    open.open();
    expect(host.querySelector('.dsh-invest-symbol-search-layer')).not.toBeNull();
    expect(document.querySelector('.dsh-invest-symbol-search-layer')).toBeNull();
    other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(open.isOpen).toBe(false);
  });
});

describe('补充覆盖', () => {
  it('图标加载失败退回首字母', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAPL', provider: 'fmp' }],
      iconFor: () => 'https://icons/broken.png',
      onSelect: () => {},
    });
    open.open();
    const img = document.querySelector('.dsh-invest-symbol-search-avatar img') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    expect(document.querySelector('.dsh-invest-symbol-search-avatar')!.textContent).toBe('AA');
  });

  it('重开后滚动仍能继续长', () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ ticker: `T${String(i).padStart(3, '0')}`, provider: 'p' }));
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    open.close();
    open.open();
    const list = document.querySelector('.dsh-invest-symbol-search-list') as HTMLElement;
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 200 });
    list.scrollTop = 900;
    list.dispatchEvent(new Event('scroll'));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(150);
  });
});

describe('行描述兜底、坏图标缓存与窄档判据', () => {
  it('没有描述时用 type 兜底（与 Vela 的 rowEl 一致）', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAPL', provider: 'fmp', type: 'stock' }],
      onSelect: () => {},
    });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-desc')!.textContent).toBe('stock');
  });

  it('同一个坏图标 URL 只失败一次：重开直接用首字母', () => {
    const iconFor = (): string => 'https://icons/once-broken.png';
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'AAA', provider: 'p' }],
      iconFor,
      onSelect: () => {},
    });
    open.open();
    const img = document.querySelector('.dsh-invest-symbol-search-avatar img') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    expect(document.querySelector('.dsh-invest-symbol-search-avatar')!.textContent).toBe('AA');
    open.close();
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-avatar img')).toBeNull();
    expect(document.querySelector('.dsh-invest-symbol-search-avatar')!.textContent).toBe('AA');
  });

  it('窄档由宿主量测结果决定（data-mode），不看视口', () => {
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], compact: () => true, onSelect: () => {} });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-layer')!.getAttribute('data-mode')).toBe('compact');
    open.close();

    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], compact: () => false, onSelect: () => {} });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-layer')!.getAttribute('data-mode')).toBe('wide');
    open.close();

    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {} });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-layer')!.getAttribute('data-mode')).toBe('wide');
  });
});

describe('M1：显式提交 / 当前项 / 页签收敛 / 失败重试', () => {
  it('commit 覆盖提交形态：行身份仍带场馆，提交可以只给 ticker', () => {
    const picked: string[] = [];
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'BTC/USDT', provider: 'binance' }],
      commit: (row) => row.ticker,
      onSelect: (symbol) => { picked.push(symbol); },
    });
    open.open();
    (document.querySelector('.dsh-invest-symbol-search-row') as HTMLElement).click();
    expect(picked).toEqual(['BTC/USDT']);
  });

  it('没有场馆的行按 ticker 认当前项（执行票据）', () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'BTC/USDT' }],
      current: () => 'BTC/USDT',
      onSelect: () => {},
    });
    open.open();
    expect(document.querySelector('.dsh-invest-symbol-search-row')!.getAttribute('data-current')).toBe('1');
  });

  it('池里没有的资产类页签隐藏；当前页签失效时回落全部', async () => {
    const rows: Array<{ ticker: string; provider: string; type: string }> = [
      { ticker: 'BTCUSDT', provider: 'binance', type: 'crypto' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const visible = (): string[] => [...document.querySelectorAll<HTMLElement>('.dsh-invest-symbol-search-tab')]
      .filter((node) => !node.hidden)
      .map((node) => node.textContent ?? '');
    expect(visible()).toEqual(['symbolSearch.tab.all', 'symbolSearch.tab.crypto']);
    ([...document.querySelectorAll<HTMLElement>('.dsh-invest-symbol-search-tab')][3] as HTMLButtonElement).click();
    expect(visible()).toEqual(['symbolSearch.tab.all', 'symbolSearch.tab.crypto']);

    rows[0] = { ticker: 'AAPL', provider: 'fmp', type: 'stock' };
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushInput();
    expect(visible()).toEqual(['symbolSearch.tab.all', 'symbolSearch.tab.stocks']);
    const all = [...document.querySelectorAll<HTMLElement>('.dsh-invest-symbol-search-tab')]
      .find((node) => node.dataset['tab'] === 'all')!;
    expect(all.getAttribute('aria-selected')).toBe('true');
  });

  it('读取失败显示错误与重试；重试成功后出结果', async () => {
    let failed = true;
    const rows: Array<{ ticker: string; provider: string }> = [];
    open = createSymbolSearch({
      t: () => t,
      source: () => rows,
      ready: () => Promise.resolve(),
      error: () => failed,
      retry: async () => {
        failed = false;
        rows.push({ ticker: 'BTCUSDT', provider: 'binance' });
      },
      onSelect: () => {},
    });
    open.open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('.dsh-invest-symbol-search-empty')!.textContent).toBe('symbolSearch.error');
    const retry = document.querySelector('.dsh-invest-symbol-search-retry') as HTMLButtonElement;
    expect(retry.textContent).toBe('symbolSearch.retry');
    retry.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
    expect(document.querySelector('.dsh-invest-symbol-search-empty')).toBeNull();
  });
});

describe('M2：背景隔离、页签 roving 与分组箭头', () => {
  it('打开时 inert 背景并锁 body 滚动，关闭恢复', () => {
    const app = document.createElement('div');
    app.id = 'app-bg';
    document.body.append(app);
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {} });
    open.open();
    expect(app.hasAttribute('inert')).toBe(true);
    expect(app.getAttribute('aria-hidden')).toBe('true');
    expect(document.body.style.overflow).toBe('hidden');
    open.close();
    expect(app.hasAttribute('inert')).toBe(false);
    expect(app.hasAttribute('aria-hidden')).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });

  it('页签 roving tabindex，←→/Home/End 移动并切换', () => {
    const rows = [
      { ticker: 'BTCUSDT', provider: 'binance', type: 'crypto' },
      { ticker: 'AAPL', provider: 'fmp', type: 'stock' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const tabs = document.querySelector('.dsh-invest-symbol-search-tabs') as HTMLElement;
    const buttons = [...tabs.querySelectorAll<HTMLButtonElement>('.dsh-invest-symbol-search-tab')];
    const all = buttons.find((node) => node.dataset['tab'] === 'all')!;
    const stocks = buttons.find((node) => node.dataset['tab'] === 'stocks')!;
    expect(all.tabIndex).toBe(0);
    expect(stocks.tabIndex).toBe(-1);
    tabs.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(stocks.getAttribute('aria-selected')).toBe('true');
    expect(stocks.tabIndex).toBe(0);
    expect(all.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(stocks);
  });

  it('分组行 ←→ 展开/收起，非分组行仍留给光标', () => {
    const rows = [
      { ticker: 'ES', group: 'ES', provider: 'cme' },
      { ticker: 'ES1!', group: 'ES', provider: 'cme' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(2);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')).toHaveLength(1);
    input.value = '';
    const left = input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect(left).toBe(true);
  });

  it('结果数写进稳定 live region', () => {
    open = createSymbolSearch({ t: () => t, source: () => [row('BTCUSDT')], onSelect: () => {} });
    open.open();
    expect((document.querySelector('.dsh-invest-symbol-search-sr') as HTMLElement).textContent)
      .toBe('symbolSearch.results');
  });
});

describe('M3：最近选择', () => {
  it('选过的标的在下次打开时排在同档前面', () => {
    const rows = [
      { ticker: 'AAA', provider: 'p' },
      { ticker: 'BBB', provider: 'p' },
    ];
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    (document.querySelectorAll('.dsh-invest-symbol-search-row')[1] as HTMLElement).click();
    open.open();
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row')[0]!.getAttribute('data-ticker')).toBe('BBB');
  });
});

describe('M3：命中高亮与结果数', () => {
  it('命中片段用 mark 标出，计数与 live region 一致', async () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [
        { ticker: 'BTC/USDT', provider: 'binance', description: 'BTC / USDT' },
        { ticker: 'ETH/USDT', provider: 'binance', description: 'ETH / USDT' },
      ],
      onSelect: () => {},
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.value = 'BTC';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushInput();
    const marks = [...document.querySelectorAll('.dsh-invest-symbol-search-hit')].map((node) => node.textContent);
    expect(marks).toContain('BTC');
    const count = document.querySelector('.dsh-invest-symbol-search-count') as HTMLElement;
    expect(count.textContent).toBe('1');
    expect(count.hidden).toBe(false);
    expect((document.querySelector('.dsh-invest-symbol-search-sr') as HTMLElement).textContent)
      .toBe('symbolSearch.results');
  });

  it('归一化命中(分隔符折叠)整体标出', async () => {
    open = createSymbolSearch({
      t: () => t,
      source: () => [{ ticker: 'BTC/USDT', provider: 'binance' }],
      onSelect: () => {},
    });
    open.open();
    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.value = 'BTCUSDT';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushInput();
    const mark = document.querySelector('.dsh-invest-symbol-search-hit') as HTMLElement;
    expect(mark.textContent).toBe('BTC/USDT');
  });

  it('满页时计数带 +', () => {
    const rows = Array.from({ length: 250 }, (_, index) => ({ ticker: `T${index}`, provider: 'p' }));
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    expect((document.querySelector('.dsh-invest-symbol-search-count') as HTMLElement).textContent).toBe('100+');
  });
});

describe('M5：自选状态与加入动作', () => {
  it('标出已在自选的行，给未在自选的行加 +；点 + 成功后就地变成已自选', async () => {
    const added: string[] = [];
    open = createSymbolSearch({
      t: () => t,
      source: () => [
        { ticker: 'BTC/USDT', provider: 'binance' },
        { ticker: 'ETH/USDT', provider: 'binance' },
      ],
      watchlist: () => ['binance:BTC/USDT'],
      onAdd: async (symbol) => { added.push(symbol); return true; },
      onSelect: () => {},
    });
    open.open();
    const btc = document.querySelector('[data-ticker="BTC/USDT"]') as HTMLElement;
    const eth = document.querySelector('[data-ticker="ETH/USDT"]') as HTMLElement;
    expect(btc.getAttribute('data-in-watchlist')).toBe('1');
    expect(btc.querySelector('.dsh-invest-symbol-search-add')).toBeNull();
    expect(eth.getAttribute('data-in-watchlist')).toBeNull();
    (eth.querySelector('.dsh-invest-symbol-search-add') as HTMLButtonElement).click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(added).toEqual(['binance:ETH/USDT']);
    expect((document.querySelector('[data-ticker="ETH/USDT"]') as HTMLElement).getAttribute('data-in-watchlist')).toBe('1');
  });
});
