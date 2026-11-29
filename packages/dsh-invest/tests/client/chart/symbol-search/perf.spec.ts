import { afterEach, describe, expect, it } from 'vitest';
import { createSymbolSearch } from '../../../../src/client/chart/symbol-search/dialog.ts';

const t = (key: string): string => key;
let open: ReturnType<typeof createSymbolSearch> | undefined;

afterEach(() => {
  open?.destroy();
  open = undefined;
  document.body.replaceChildren();
});

describe('长列表窗口', () => {
  it('40k 行打开与输入后都只挂一个窗口', async () => {
    const rows = Array.from({ length: 40_000 }, (_, index) => ({
      ticker: `T${String(index).padStart(5, '0')}`,
      provider: 'p',
      description: `symbol ${index}`,
    }));
    open = createSymbolSearch({ t: () => t, source: () => rows, onSelect: () => {} });
    open.open();
    expect(document.querySelectorAll('.dsh-invest-symbol-search-row').length).toBeLessThanOrEqual(150);

    const input = document.querySelector('.dsh-invest-symbol-search-input') as HTMLInputElement;
    input.value = 'T399';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    const count = document.querySelectorAll('.dsh-invest-symbol-search-row').length;
    expect(count).toBeLessThanOrEqual(150);
    expect(count).toBeGreaterThan(0);
  });
});
