import { describe, expect, test, vi } from 'vitest';
import { StrategyEditor } from '../../src/client/components/strategy-editor.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async readStrategyDocument() { return { path: 'strategies/main/strategy.md', markdown: '# Old\n' }; },
    async writeStrategyDocument(_id: string, markdown: string) { return { path: 'strategies/main/strategy.md', markdown }; },
    ...overrides,
  } as unknown as TradingApi;
}

describe('StrategyEditor', () => {
  test('loads, edits, saves, and reports the saved markdown', async () => {
    const save = vi.fn(async (_id: string, markdown: string) => ({ path: 'strategies/main/strategy.md', markdown }));
    const saved = vi.fn();
    const close = vi.fn();
    const view = mount(<StrategyEditor t={t} api={api({ writeStrategyDocument: save })} strategyId="p1" onClose={close} onSaved={saved} />);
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
    const broken = mount(<StrategyEditor t={t} api={api({ async readStrategyDocument() { throw 'read down'; } })} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('read down');
    broken.unmount();

    const writeError = mount(<StrategyEditor t={t} api={api({ async writeStrategyDocument() { throw new Error('save down'); } })} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (writeError.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).click(); });
    expect(writeError.text()).toContain('save down');
    writeError.unmount();

    const readless = mount(<StrategyEditor t={t} api={{} as TradingApi} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    expect((readless.query('textarea') as HTMLTextAreaElement).value).toBe('');
    readless.unmount();

    const stringSave = mount(<StrategyEditor t={t} api={api({ async writeStrategyDocument() { throw 'save string'; } })} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (stringSave.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).click(); });
    expect(stringSave.text()).toContain('save string');
    stringSave.unmount();

    const noWriter = mount(<StrategyEditor t={t} api={{ async readStrategyDocument() { return { path: 'p', markdown: '# Hi\n' }; } } as unknown as TradingApi} strategyId="p1" onClose={vi.fn()} />);
    await flush(() => {});
    expect((noWriter.query('.dsh-invest-editor-actions button:last-child') as HTMLButtonElement).disabled).toBe(true);
    noWriter.unmount();
  });
});
