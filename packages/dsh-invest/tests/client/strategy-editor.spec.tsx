import type { ReactElement } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { StrategyEditor } from '../../src/client/components/strategy-editor.tsx';
import { DICT_EN, interpolate } from '../../src/client/i18n.ts';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

/**
 * 挂一个 portal 弹层。
 *
 * 断言面必须跟着弹层落到 `document.body` 上:`mount` 返回的 container 里只剩
 * 一个空壳,而那正是 portal 契约的另一半(遮罩不能留在容器里)。
 * @param element - 待挂载的元素。
 * @returns 以 body 为范围的挂载句柄。
 */
function mountDialog(element: ReactElement) {
  const view = mount(element);
  return {
    unmount: () => { view.unmount(); },
    text: (): string => document.body.textContent ?? '',
    query: (selector: string): Element | null => document.body.querySelector(selector),
  };
}

/**
 * 真字典翻译。
 *
 * 这个组件曾经引用 `trading.strategy.editTitle` 之类**不存在**的 key,而替身
 * `t = key => key` 让测试与界面都看不出问题。这里直接用真字典,任何漏译都会以
 * `trading.` 原文的形式出现在正文里。
 */
const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate((DICT_EN as Record<string, string>)[key] ?? key, params);

function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async readStrategyDocument() { return { path: 'strategies/main/strategy.md', markdown: '# Old\n' }; },
    async writeStrategyDocument(_id: string, markdown: string) { return { path: 'strategies/main/strategy.md', markdown }; },
    ...overrides,
  } as unknown as TradingApi;
}

/** 在 document 上按一次键;弹层的 Esc 监听挂在 document 上。 */
async function press(key: string): Promise<void> {
  await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
}

/** 按在遮罩本身上(backdrop),区别于按在卡片里。 */
async function clickBackdrop(): Promise<void> {
  await flush(() => {
    const mask = document.body.querySelector('[data-testid="stub-modal-mask"]')!;
    mask.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('StrategyEditor', () => {
  test('portals the editor dialog to document.body', async () => {
    // 与回测弹窗同一个理由:交易页根的 container-type 会替它选包含块。
    const view = mount(<StrategyEditor t={t} api={api()} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    expect(view.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    view.unmount();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  test('renders the title and actions from the real dictionary', async () => {
    const view = mountDialog(<StrategyEditor t={t} api={api()} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    const text = view.text();
    expect(text).toContain(DICT_EN['trading.strategy.editTitle']);
    expect(text).toContain(DICT_EN['trading.strategy.cancel']);
    expect(text).toContain(DICT_EN['trading.strategy.save']);
    // 缺 key 时 fallback 会把 key 本身画出来 —— 那正是这次要堵的漏洞。
    expect(text).not.toMatch(/trading\.[a-z]/);
    expect(view.query('textarea')?.getAttribute('aria-label')).toBe(DICT_EN['trading.strategy.editTitle']);
    expect(view.query('header button')?.getAttribute('aria-label')).toBe(DICT_EN['trading.strategy.closeEditor']);
    // 路径必须在编辑器里可见:它回答「我正在改哪个文件」。
    expect(view.query('[data-testid="editor-path"]')?.textContent).toBe('strategies/main/strategy.md');
    view.unmount();
  });

  test('closes on Escape', async () => {
    const close = vi.fn();
    const view = mountDialog(<StrategyEditor t={t} api={api()} strategyId="p1" onClose={close} />);
    await flush(() => {});
    await press('Escape');
    expect(close).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('closes on a backdrop press but not on a press inside the card', async () => {
    const close = vi.fn();
    const view = mountDialog(<StrategyEditor t={t} api={api()} strategyId="p1" onClose={close} />);
    await flush(() => {});
    await flush(() => {
      const card = document.body.querySelector('.dsh-invest-backtest-card')!;
      card.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(close).not.toHaveBeenCalled();
    await clickBackdrop();
    expect(close).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('refuses to close while a save is in flight', async () => {
    let release: (saved: { path: string; markdown: string }) => void = () => {};
    const pending = new Promise<{ path: string; markdown: string }>((resolve) => { release = resolve; });
    const close = vi.fn();
    const view = mountDialog(<StrategyEditor t={t} api={api({ writeStrategyDocument: () => pending })} strategyId="p1" onClose={close} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).click(); });
    // 请求已经发出:关掉既看不到失败原因,成功回调也会落到已卸载的组件上。
    await press('Escape');
    await clickBackdrop();
    // 关闭按钮与取消也必须禁用:否则「不许关」只在两个出口上成立。
    expect((view.query('header button') as HTMLButtonElement).disabled).toBe(true);
    expect((view.query('.dsh-invest-editor-actions button') as HTMLButtonElement).disabled).toBe(true);
    expect(close).not.toHaveBeenCalled();
    await flush(() => { release({ path: 'p', markdown: '# New\n' }); });
    expect(close).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('loads, edits, saves, and reports the saved markdown', async () => {
    const save = vi.fn(async (_id: string, markdown: string) => ({ path: 'strategies/main/strategy.md', markdown }));
    const saved = vi.fn();
    const close = vi.fn();
    const view = mountDialog(<StrategyEditor t={t} api={api({ writeStrategyDocument: save })} strategyId="p1" onClose={close} onSaved={saved} />);
    await flush(() => {});
    const area = view.query('textarea') as HTMLTextAreaElement;
    expect(area.value).toBe('# Old\n');
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, '# New\n');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(() => { (view.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).click(); });
    expect(save).toHaveBeenCalledWith('p1', '# New\n');
    expect(saved).toHaveBeenCalledWith('# New\n');
    expect(close).toHaveBeenCalled();
    view.unmount();
  });

  test('surfaces load/save errors and disables without a writer', async () => {
    const broken = mountDialog(<StrategyEditor t={t} api={api({ async readStrategyDocument() { throw 'read down'; } })} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('read down');
    broken.unmount();

    const writeError = mountDialog(<StrategyEditor t={t} api={api({ async writeStrategyDocument() { throw new Error('save down'); } })} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (writeError.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).click(); });
    expect(writeError.text()).toContain('save down');
    writeError.unmount();

    const readless = mountDialog(<StrategyEditor t={t} api={{} as TradingApi} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    expect((readless.query('textarea') as HTMLTextAreaElement).value).toBe('');
    readless.unmount();

    const stringSave = mountDialog(<StrategyEditor t={t} api={api({ async writeStrategyDocument() { throw 'save string'; } })} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (stringSave.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).click(); });
    expect(stringSave.text()).toContain('save string');
    stringSave.unmount();

    const noWriter = mountDialog(<StrategyEditor t={t} api={{ async readStrategyDocument() { return { path: 'p', markdown: '# Hi\n' }; } } as unknown as TradingApi} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    expect((noWriter.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).disabled).toBe(true);
    noWriter.unmount();
  });

  test('translates known host error codes instead of leaking the raw message', async () => {
    const view = mountDialog(<StrategyEditor t={t} api={api({
      async readStrategyDocument() {
        const error = new Error('stale') as Error & { code?: string };
        error.code = 'stale-revision';
        throw error;
      },
    })} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    // messageOf 优先读稳定 code:同一类失败在编辑器和别处必须是同一句文案。
    expect(view.text()).toContain(DICT_EN['trading.error.staleRevision']);
    expect(view.text()).not.toContain('stale-revision');
    view.unmount();
  });
});
