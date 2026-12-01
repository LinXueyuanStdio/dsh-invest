/**
 * 新建动态分组弹窗：模型默认项、候选池、自动更新、创建入参。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DynamicGroupDialog } from '../../src/client/components/dynamic-group-dialog.tsx';
import { DICT_EN, interpolate, type Translate } from '../../src/client/i18n.ts';
import type { WatchlistApi } from '../../src/client/api.ts';
import type { DynamicApi } from '../../src/client/dynamic.ts';
import { flush, mount } from './helpers/kit.ts';

const t: Translate = (key, vars) => interpolate(DICT_EN[key as keyof typeof DICT_EN] ?? String(key), vars);

const api = {
  catalogSearch: async (_q: string, _limit: number, _offset: number, venues?: readonly string[]) => ({
    ok: true as const,
    q: '',
    limit: 600,
    total: venues?.includes('binance') ? 1 : 0,
    rows: venues?.includes('binance')
      ? [{
        venue: 'binance', market: 'spot', ticker: 'BTCUSDT', description: 'BTC / USDT',
        base: 'BTC', quote: 'USDT', name: 'Bitcoin', status: 'trading', assetClass: 'crypto',
      }]
      : [],
  }),
  symbols: async (venue: string) => venue === 'binance'
    ? [{ ticker: 'BTCUSDT', description: 'BTC / USDT' }]
    : [],
  tickers: async () => [],
  quotes: async () => ({
    ok: true,
    quotes: [{ instrumentId: 'binance:BTCUSDT', price: 100, pct: 1, amount: 5, name: 'Bitcoin' }],
  }),
} as unknown as WatchlistApi;

function dynamicApi(overrides: Partial<DynamicApi> = {}): DynamicApi {
  return {
    sources: async () => ({
      ok: true,
      sources: [
        { id: 'binance', label: { zh: '币安', en: 'Binance' }, marketType: 'spot' },
        { id: 'coinbase', label: { zh: 'Coinbase 中文', en: 'Coinbase' }, marketType: 'spot' },
        { id: 'hyperliquid', label: { zh: 'Hyperliquid 中文', en: 'Hyperliquid' }, marketType: 'perp' },
      ],
    }),
    models: async () => ({
      ok: true,
      models: [
        { provider: 'p1', id: 'm1', name: 'Model 1' },
        { provider: 'p2', id: 'm2', name: 'Model 2' },
      ],
      default: { provider: 'p2', id: 'm2' },
    }),
    create: vi.fn(async () => ({ ok: true as const, groupId: 'g-new' })),
    run: vi.fn(async () => ({ ok: true as const, groupId: 'g-old' })),
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({
      symbols: [{ symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', status: 'TRADING' }],
    }),
  })));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('动态分组弹窗', () => {
  it('加载默认模型/候选池,创建时带 prompt/自动更新/周期', async () => {
    const tokens: string[] = [];
    const create = vi.fn(async () => ({ ok: true as const, groupId: 'g-new' }));
    const view = mount(
      <DynamicGroupDialog
        t={t}
        api={api}
        dynamicApi={dynamicApi({ create })}
        scope="workspace"
        onCreated={(id) => tokens.push(id)}
        onClose={() => tokens.push('close')}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const model = view.query('[data-testid="dynamic-model"]') as HTMLSelectElement;
    expect(model.value).toBe('p2::m2');
    // 候选池延迟到创建时再拉取。
    expect(view.text()).toContain('Market data is loaded when you create the group');
    const binance = view.query('[data-testid="dynamic-source-binance"]') as HTMLInputElement;
    const coinbase = view.query('[data-testid="dynamic-source-coinbase"]') as HTMLInputElement;
    // 没有默认源:不勾就不发 create。
    expect(binance.checked).toBe(false);
    expect(coinbase.checked).toBe(false);
    expect(binance.closest('label')?.textContent).toContain('SPOT');
    expect((view.query('[data-testid="dynamic-source-hyperliquid"]') as HTMLInputElement)
      .closest('label')?.textContent).toContain('PERP');
    await flush(() => binance.click());
    await flush(() => coinbase.click());

    await flush(async () => {
      const prompt = view.query('[data-testid="dynamic-prompt"]') as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(prompt, 'top volume');
      prompt.dispatchEvent(new Event('input', { bubbles: true }));
      const name = view.query('[data-testid="dynamic-name"]') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Volume');
      name.dispatchEvent(new Event('input', { bubbles: true }));
      const auto = view.query('[data-testid="dynamic-auto"]') as HTMLInputElement;
      auto.click();
      const interval = view.query('[data-testid="dynamic-interval"]') as HTMLSelectElement;
      interval.value = '900';
      interval.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(view.text()).not.toContain('Enter a screen prompt.');
    const button = view.query('[data-testid="dynamic-create"]') as HTMLButtonElement;
    await flush(() => button.click());
    expect(view.query('[data-testid="dynamic-steps"]')).not.toBeNull();
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 500)); });
    expect(view.text()).toContain('Done');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Volume',
      prompt: 'top volume',
      provider: 'p2',
      model: 'm2',
      sources: ['binance', 'coinbase'],
      autoRefresh: true,
      intervalSec: 900,
      candidates: [expect.objectContaining({
        instrumentId: 'binance:BTCUSDT', market: 'spot', status: 'trading', assetClass: 'crypto',
      })],
    }));
    expect(tokens).toContain('g-new');
    view.unmount();
  });

  it('给已有动态分组重新选源时走 run,不新建分组', async () => {
    const run = vi.fn(async () => ({ ok: true as const, groupId: 'g-old' }));
    const updated: string[] = [];
    const view = mount(
      <DynamicGroupDialog
        t={t}
        api={api}
        dynamicApi={dynamicApi({ run })}
        scope="workspace"
        group={{
          id: 'g-old', name: '老分组', prompt: 'top volume', provider: 'p2', model: 'm2',
          autoRefresh: false, intervalSec: 3600, sources: [],
        }}
        onCreated={() => {}}
        onUpdated={(id) => updated.push(id)}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    // 历史分组没有 sources:不预勾任何源,由用户重新选。
    expect((view.query('[data-testid="dynamic-source-binance"]') as HTMLInputElement).checked).toBe(false);
    expect((view.query('[data-testid="dynamic-prompt"]') as HTMLTextAreaElement).value).toBe('top volume');
    await flush(() => (view.query('[data-testid="dynamic-source-binance"]') as HTMLInputElement).click());
    await flush(async () => {});
    (view.query('[data-testid="dynamic-create"]') as HTMLButtonElement).click();
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 500)); });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ groupId: 'g-old', sources: ['binance'] }));
    expect(updated).toContain('g-old');
    view.unmount();
  });

  it('数据源名按当前 locale 解析双语 label(host 不折平)', async () => {
    for (const [locale, expected] of [['zh', '币安'], ['en', 'Binance']] as const) {
      const view = mount(
        <DynamicGroupDialog
          t={t}
          locale={locale}
          api={api}
          dynamicApi={dynamicApi()}
          scope="workspace"
          onCreated={() => {}}
          onClose={() => {}}
        />,
      );
      await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      const binance = view.query('[data-testid="dynamic-source-binance"]') as HTMLInputElement;
      expect(binance.closest('label')?.textContent, locale).toContain(expected);
      view.unmount();
    }
  });

  it('名称留空时不把 prompt 当名称发给 host', async () => {
    const create = vi.fn(async () => ({ ok: true as const, groupId: 'g-auto' }));
    const view = mount(
      <DynamicGroupDialog
        t={t}
        api={api}
        dynamicApi={dynamicApi({ create })}
        scope="workspace"
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const prompt = view.query('[data-testid="dynamic-prompt"]') as HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(prompt, 'top volume');
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    await flush(() => { (view.query('[data-testid="dynamic-source-binance"]') as HTMLInputElement).click(); });
    await flush(async () => {});
    (view.query('[data-testid="dynamic-create"]') as HTMLButtonElement).click();
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(create).toHaveBeenCalledWith(expect.not.objectContaining({ name: expect.anything() }));
    view.unmount();
  });

  it('注册表为空时是空态,创建按钮禁用', async () => {
    const view = mount(
      <DynamicGroupDialog
        t={t}
        api={api}
        dynamicApi={dynamicApi({ sources: async () => ({ ok: true, sources: [] }) })}
        scope="workspace"
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(view.text()).toContain(t('dynamic.noSources'));
    expect((view.query('[data-testid="dynamic-create"]') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  it('没有模型时禁用创建;空 prompt 提交给可读错误', async () => {
    const view = mount(
      <DynamicGroupDialog
        t={t}
        api={api}
        dynamicApi={dynamicApi({ models: async () => ({ ok: true, models: [] }) })}
        scope="workspace"
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect((view.query('[data-testid="dynamic-create"]') as HTMLButtonElement).disabled).toBe(true);
    expect(view.text()).toContain('No host model available');
    view.unmount();

    const view2 = mount(
      <DynamicGroupDialog
        t={t}
        api={api}
        dynamicApi={dynamicApi()}
        scope="workspace"
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush(() => { (view2.query('[data-testid="dynamic-source-binance"]') as HTMLInputElement).click(); });
    (view2.query('[data-testid="dynamic-create"]') as HTMLButtonElement).click();
    await flush(async () => {});
    expect(view2.text()).toContain('Enter a screen prompt.');
    view2.unmount();
  });
});
