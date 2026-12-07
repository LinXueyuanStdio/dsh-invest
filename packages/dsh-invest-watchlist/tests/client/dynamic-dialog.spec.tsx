/**
 * 新建动态分组弹窗：模型默认项、候选池、自动更新、创建入参。
 */
import { describe, expect, it, vi } from 'vitest';
import { DynamicGroupDialog } from '../../src/client/components/dynamic-group-dialog.tsx';
import { DICT_EN, interpolate, type Translate } from '../../src/client/i18n.ts';
import type { DynamicApi } from '../../src/client/dynamic.ts';
import { flush, mount } from './helpers/kit.ts';

const t: Translate = (key, vars) => interpolate(DICT_EN[key as keyof typeof DICT_EN] ?? String(key), vars);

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
    candidates: vi.fn(async () => ({
      ok: true as const,
      pool: {
        candidates: [{
          instrumentId: 'binance:BTCUSDT', provider: 'binance', market: 'spot', code: 'BTCUSDT',
          name: 'Bitcoin', base: 'BTC', quote: 'USDT', status: 'trading', assetClass: 'crypto',
          price: 100, pct: 1, amount: 5,
        }],
        sources: [{ id: 'binance', rows: 1, quoted: 1, truncated: false }],
        warming: false,
      },
    })),
    create: vi.fn(async () => ({ ok: true as const, groupId: 'g-new' })),
    run: vi.fn(async () => ({ ok: true as const, groupId: 'g-old' })),
    ...overrides,
  };
}

describe('动态分组弹窗', () => {
  it('加载默认模型/候选池,创建时带 prompt/自动更新/周期', async () => {
    const tokens: string[] = [];
    const create = vi.fn(async (_input: unknown) => ({ ok: true as const, groupId: 'g-new' }));
    const dynamic = dynamicApi({ create });
    const view = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamic}
        onCreated={(id) => tokens.push(id)}
        onClose={() => tokens.push('close')}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const model = document.querySelector('[data-testid="dynamic-model"]') as HTMLSelectElement;
    expect(model.value).toBe('p2::m2');
    // 候选池延迟到创建时再拉取。
    expect((document.body.textContent ?? '')).toContain('Market data is loaded when you create the group');
    const binance = document.querySelector('[data-testid="dynamic-source-binance"]') as HTMLInputElement;
    const coinbase = document.querySelector('[data-testid="dynamic-source-coinbase"]') as HTMLInputElement;
    // 没有默认源:不勾就不发 create。
    expect(binance.checked).toBe(false);
    expect(coinbase.checked).toBe(false);
    expect(binance.closest('label')?.textContent).toContain('SPOT');
    expect((document.querySelector('[data-testid="dynamic-source-hyperliquid"]') as HTMLInputElement)
      .closest('label')?.textContent).toContain('PERP');
    await flush(() => binance.click());
    await flush(() => coinbase.click());

    await flush(async () => {
      const prompt = document.querySelector('[data-testid="dynamic-prompt"]') as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(prompt, 'top volume');
      prompt.dispatchEvent(new Event('input', { bubbles: true }));
      const name = document.querySelector('[data-testid="dynamic-name"]') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Volume');
      name.dispatchEvent(new Event('input', { bubbles: true }));
      const auto = document.querySelector('[data-testid="dynamic-auto"]') as HTMLInputElement;
      auto.click();
      const interval = document.querySelector('[data-testid="dynamic-interval"]') as HTMLSelectElement;
      interval.value = '900';
      interval.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect((document.body.textContent ?? '')).not.toContain('Enter a screen prompt.');
    const button = document.querySelector('[data-testid="dynamic-create"]') as HTMLButtonElement;
    await flush(() => button.click());
    expect(document.querySelector('[data-testid="dynamic-steps"]')).not.toBeNull();
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 500)); });
    expect((document.body.textContent ?? '')).toContain('Done');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Volume',
      prompt: 'top volume',
      provider: 'p2',
      model: 'm2',
      sources: ['binance', 'coinbase'],
      autoRefresh: true,
      intervalSec: 900,
    }));
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty('candidates');
    expect(dynamic.candidates).toHaveBeenCalledWith({ sources: ['binance', 'coinbase'] });
    expect(tokens).toContain('g-new');
    view.unmount();
  });

  it('窄屏页面壳不画 Modal,标题与返回走页面 header', async () => {
    const closed: string[] = [];
    const view = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamicApi()}
        variant="page"
        onCreated={() => {}}
        onClose={() => closed.push('close')}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const page = document.querySelector('[data-testid="dynamic-page"]');
    expect(page).not.toBeNull();
    expect(page?.textContent).toContain(DICT_EN['dynamic.title']);
    expect(page?.querySelector('[data-testid="dynamic-prompt"]')).not.toBeNull();
    expect(page?.querySelector('[data-testid="dynamic-create"]')).not.toBeNull();
    const back = [...(page?.querySelectorAll('button') ?? [])]
      .find((one) => one.getAttribute('aria-label') === DICT_EN['pageStack.back']);
    expect(back).not.toBeUndefined();
    await flush(() => back?.click());
    expect(closed).toEqual(['close']);
    view.unmount();
  });

  it('数据源多选按市场分组,有已选摘要与全选/清空', async () => {
    const view = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamicApi()}
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const summary = (): string =>
      document.querySelector('[data-testid="dynamic-sources-summary"]')?.textContent ?? '';
    const option = (id: string): HTMLElement | null =>
      document.querySelector(`[data-testid="dynamic-source-option-${id}"]`);
    const all = (): HTMLButtonElement =>
      document.querySelector('[data-testid="dynamic-sources-all"]') as HTMLButtonElement;
    const clear = (): HTMLButtonElement =>
      document.querySelector('[data-testid="dynamic-sources-clear"]') as HTMLButtonElement;

    expect(summary()).toBe(t('dynamic.sourcesSelected', { n: 0, total: 3 }));
    expect(document.querySelector('[data-testid="dynamic-sources"]')?.textContent)
      .toContain(DICT_EN['filter.spot']);
    expect(document.querySelector('[data-testid="dynamic-sources"]')?.textContent)
      .toContain(DICT_EN['filter.perp']);
    expect(option('binance')?.classList.contains('is-selected')).toBe(false);
    expect(clear().disabled).toBe(true);
    expect(document.querySelector('[data-testid="dynamic-sources-required"]')?.textContent)
      .toBe(DICT_EN['dynamic.sourcesRequiredShort']);

    await flush(() => all().click());
    expect(document.querySelector('[data-testid="dynamic-sources-required"]')).toBeNull();
    expect(summary()).toBe(t('dynamic.sourcesSelected', { n: 3, total: 3 }));
    expect(option('binance')?.classList.contains('is-selected')).toBe(true);
    expect(all().disabled).toBe(true);

    await flush(() => clear().click());
    expect(summary()).toBe(t('dynamic.sourcesSelected', { n: 0, total: 3 }));
    expect(option('binance')?.classList.contains('is-selected')).toBe(false);
    expect(clear().disabled).toBe(true);
    expect(document.querySelector('[data-testid="dynamic-sources-required"]')).not.toBeNull();
    view.unmount();
  });

  it('给已有动态分组重新选源时走 run,不新建分组', async () => {
    const run = vi.fn(async () => ({ ok: true as const, groupId: 'g-old' }));
    const updated: string[] = [];
    const view = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamicApi({ run })}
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
    expect((document.querySelector('[data-testid="dynamic-source-binance"]') as HTMLInputElement).checked).toBe(false);
    expect((document.querySelector('[data-testid="dynamic-prompt"]') as HTMLTextAreaElement).value).toBe('top volume');
    await flush(() => (document.querySelector('[data-testid="dynamic-source-binance"]') as HTMLInputElement).click());
    await flush(async () => {});
    (document.querySelector('[data-testid="dynamic-create"]') as HTMLButtonElement).click();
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
          dynamicApi={dynamicApi()}
            onCreated={() => {}}
          onClose={() => {}}
        />,
      );
      await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      const binance = document.querySelector('[data-testid="dynamic-source-binance"]') as HTMLInputElement;
      expect(binance.closest('label')?.textContent, locale).toContain(expected);
      view.unmount();
    }
  });

  it('名称留空时不把 prompt 当名称发给 host', async () => {
    const create = vi.fn(async () => ({ ok: true as const, groupId: 'g-auto' }));
    const view = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamicApi({ create })}
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const prompt = document.querySelector('[data-testid="dynamic-prompt"]') as HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(prompt, 'top volume');
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    await flush(() => { (document.querySelector('[data-testid="dynamic-source-binance"]') as HTMLInputElement).click(); });
    await flush(async () => {});
    (document.querySelector('[data-testid="dynamic-create"]') as HTMLButtonElement).click();
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(create).toHaveBeenCalledWith(expect.not.objectContaining({ name: expect.anything() }));
    view.unmount();
  });

  it('注册表为空时是空态,创建按钮禁用', async () => {
    const view = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamicApi({ sources: async () => ({ ok: true, sources: [] }) })}
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect((document.body.textContent ?? '')).toContain(t('dynamic.noSources'));
    expect((document.querySelector('[data-testid="dynamic-create"]') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  it('没有模型时禁用创建;空 prompt 提交给可读错误', async () => {
    const view = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamicApi({ models: async () => ({ ok: true, models: [] }) })}
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect((document.querySelector('[data-testid="dynamic-create"]') as HTMLButtonElement).disabled).toBe(true);
    expect((document.body.textContent ?? '')).toContain('No host model available');
    view.unmount();

    const view2 = mount(
      <DynamicGroupDialog
        t={t}
        dynamicApi={dynamicApi()}
        onCreated={() => {}}
        onClose={() => {}}
      />,
    );
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush(() => { (document.querySelector('[data-testid="dynamic-source-binance"]') as HTMLInputElement).click(); });
    (document.querySelector('[data-testid="dynamic-create"]') as HTMLButtonElement).click();
    await flush(async () => {});
    expect((document.body.textContent ?? '')).toContain('Enter a screen prompt.');
    view2.unmount();
  });
});
