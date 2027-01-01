import { expect, it, vi } from 'vitest';
import type { OrderForm } from 'dsh-invest-executor-api';
import { createProviderExecutorUi, registerExecutorUi } from 'dsh-invest-executor-ui';
import { buildDockViews } from '../src/views.tsx';
import { createSessionUiState } from '../src/state.ts';
import { flush, HM, mount, sessionView } from './helpers.ts';

const FORM: OrderForm = {
  currency: 'USDT',
  entries: [{ type: 'limit', fields: ['price'] }],
  quantity: { unit: 'coin', minQty: 0, step: 0 },
  price: { tick: 0.1 },
  feeds: ['book'],
};

function dock(loadOrderForm: (accountId: string, ticker: string) => Promise<OrderForm | null>, loadOrderPreview?: (request: unknown) => Promise<unknown>, withSeed = false) {
  const view = { ...sessionView(), approvals: [] };
  const ui = { ...createSessionUiState({ executorIds: [HM], accountIds: ['a1'] }), collapsed: false };
  return buildDockViews({
    t: (key: string) => key,
    view,
    ui,
    onSubmitTicket: () => {},
    loadOrderForm,
    ...(withSeed ? { ticketSeed: { executorId: HM, instrument: 'BTCUSDT', side: 'buy' as const, type: 'limit' as const, qty: '100', price: '10', nonce: 1 } } : {}),
    ...(loadOrderPreview === undefined ? {} : { loadOrderPreview: loadOrderPreview as never }),
  });
}

it('表单读取四种状态都有文案，失败可重试', async () => {
  const loading = mount(<>{dock(() => new Promise(() => {})).order}</>);
  expect(loading.text()).toContain('executor.ticket.form.loading');
  loading.unmount();

  const retry = mount(<>{dock(async () => null).order}</>);
  await flush(() => {});
  expect(retry.text()).toContain('executor.ticket.form.noForm');
  expect(retry.query('[data-ticket-form-retry]')).toBeNull();
  retry.unmount();

  let attempts = 0;
  const failed = mount(<>{dock(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('boom');
    return FORM;
  }).order}</>);
  await flush(() => {});
  expect(failed.text()).toContain('executor.ticket.form.failed');
  expect(failed.query('[data-ticket-form-retry]')).not.toBeNull();
  await flush(() => { (failed.query('[data-ticket-form-retry]') as HTMLButtonElement).click(); });
  await flush(() => {});
  expect(failed.text()).not.toContain('executor.ticket.form.failed');
  expect(failed.query('[data-ticket-type-option="limit"]')).not.toBeNull();
  failed.unmount();
});

it('票据状态页同样显示名称和代码', () => {
  const base = sessionView();
  const view = {
    ...base,
    actions: base.actions.map((action) => action.executorId === HM && action.name === 'order.place'
      ? { ...action, capabilities: { ...action.capabilities, instruments: [{ symbol: 'BTCUSDT', label: 'BTC 永续' }] } }
      : action),
  };
  const ui = { ...createSessionUiState({ executorIds: [HM], accountIds: ['a1'] }), collapsed: false };
  const dom = buildDockViews({ t: (key: string) => key, view, ui, onSubmitTicket: () => {}, loadOrderForm: () => new Promise(() => {}) });
  const mounted = mount(<>{dom.order}</>);
  expect(mounted.text()).toContain('BTC 永续');
  expect(mounted.text()).toContain('BTCUSDT');
  mounted.unmount();
});

it('状态页用 executor 注册的标的标识实现', () => {
  const dispose = registerExecutorUi({
    pluginId: 'binance', kind: 'perp',
    symbolIdentity: () => ({ name: '自定义永续', code: 'CUSTOM', title: '自定义永续 (CUSTOM)' }),
  });
  try {
    const base = sessionView();
    const view = {
      ...base,
      actions: base.actions.map((action) => action.executorId === HM && action.name === 'order.place'
        ? { ...action, capabilities: { ...action.capabilities, instruments: [{ symbol: 'BTCUSDT', label: 'BTC 永续' }] } }
        : action),
    };
    const ui = { ...createSessionUiState({ executorIds: [HM], accountIds: ['a1'] }), collapsed: false };
    const dom = buildDockViews({ t: (key: string) => key, view, ui, onSubmitTicket: () => {}, loadOrderForm: () => new Promise(() => {}) });
    const mounted = mount(<>{dom.order}</>);
    expect(mounted.text()).toContain('自定义永续');
    expect(mounted.text()).toContain('CUSTOM');
    mounted.unmount();
  } finally {
    dispose();
  }
});

it('not-covered 是终态，没有重试按钮', async () => {
  const covered = mount(<>{dock(async () => { throw Object.assign(new Error('x'), { code: 'not-covered' }); }).order}</>);
  await flush(() => {});
  expect(covered.text()).toContain('executor.ticket.form.notCovered');
  expect(covered.query('[data-ticket-form-retry]')).toBeNull();
  covered.unmount();
});

it('只渲染表单声明的下单类型', async () => {
  const seen = mount(<>{dock(async () => FORM).order}</>);
  await flush(() => {});
  expect(seen.queryAll('[data-ticket-type-option]')).toHaveLength(1);
  seen.unmount();
});

it('草稿变化 300 毫秒后触发预览，费用摘要读预览结果', async () => {
  const preview = vi.fn(async () => ({ ok: true, qty: 100, price: 10, notional: 1000, fee: 5.01, issues: [] }));
  const view = mount(<>{dock(async () => FORM, preview, true).order}</>);
  await flush(() => {});
  await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });
  expect(preview).toHaveBeenCalledTimes(1);
  expect(view.text()).toContain('executor.ticket.commission');
  await flush(() => {
    const qty = view.query('[data-ticket-qty]') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(qty, '200');
    qty.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(view.query('[data-ticket-fee]')).toBeNull();
  view.unmount();
});

it('改单种子让票据进入改单态：锁住原订单身份，主按钮变成保存改单', async () => {
  const view = { ...sessionView(), approvals: [] };
  const ui = { ...createSessionUiState({ executorIds: [HM], accountIds: ['a1'] }), collapsed: false };
  const dom = buildDockViews({
    t: (key: string) => key,
    view,
    ui,
    onSubmitTicket: () => {},
    onCancelAmend: () => {},
    loadOrderForm: async () => FORM,
    ticketSeed: {
      executorId: HM, instrument: 'BTCUSDT', side: 'buy', type: 'limit',
      qty: '100', price: '10', amendClientOrderId: 'c1', nonce: 1,
    },
  });
  const mounted = mount(<>{dom.order}</>);
  await flush(() => {});
  expect(mounted.query('[data-ticket-amend="true"]')).not.toBeNull();
  expect(mounted.query('[data-ticket-amend-cancel]')).not.toBeNull();
  expect(mounted.query('[data-ticket-type-option]')).toBeNull();
  expect(mounted.text()).toContain('executor.ticket.amend.save');
  mounted.unmount();
});


it('provider 票据也要进入改单态', async () => {
  const providerUi = createProviderExecutorUi({ provider: 'binance', mark: 'B', accent: '#f0b90b', name: 'Binance' });
  const dispose = registerExecutorUi({ pluginId: 'binance', Ticket: providerUi.Ticket, PositionCard: providerUi.PositionCard, OrderCard: providerUi.OrderCard });
  try {
    const view = { ...sessionView(), approvals: [] };
    const ui = { ...createSessionUiState({ executorIds: [HM], accountIds: ['a1'] }), collapsed: false };
    const dom = buildDockViews({
      t: (key: string) => key,
      view,
      ui,
      onSubmitTicket: () => {},
      loadOrderForm: async () => FORM,
      onCancelAmend: () => {},
      ticketSeed: {
        executorId: HM, instrument: 'BTCUSDT', side: 'buy', type: 'limit',
        qty: '100', price: '10', amendClientOrderId: 'c1', nonce: 1,
      },
    });
    const mounted = mount(<>{dom.order}</>);
    await flush(() => {});
    expect(mounted.query('[data-ticket-amend="true"]')).not.toBeNull();
    expect(mounted.query('[data-ticket-amend-cancel]')).not.toBeNull();
    mounted.unmount();
  } finally {
    dispose();
  }
});

it('切回合约时重新读取杠杆档位', async () => {
  const base = sessionView();
  const instruments = ['BTCUSDT', 'ETHUSDT'].map(symbol => ({ symbol }));
  const view = { ...base, approvals: [], actions: base.actions.map(action => ({ ...action, capabilities: { instruments } })) };
  const ui = { ...createSessionUiState({ executorIds: [HM], accountIds: ['a1'] }), collapsed: false };
  let max = 75;
  const dom = buildDockViews({ view, ui, t: key => key, onSubmitTicket: () => {},
    loadOrderForm: async () => ({ ...FORM, leverage: { min: 1, max, step: 1 }, entries: [{ type: 'limit', fields: ['price', 'leverage'] }] }),
  });
  const shell = mount(<>{dom.order}</>);
  await flush(() => {});
  expect(shell.text()).toContain('1–75×');
  for (const [ticker, cap] of [['ETHUSDT', 17], ['BTCUSDT', 50]] as const) {
    max = cap;
    await flush(() => {
      const picker = shell.query('[data-ticket-instrument]') as HTMLSelectElement;
      picker.value = ticker;
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(shell.text()).toContain('1–' + cap + '×');
  }
  shell.unmount();
});

it.each([false, true])('切换标的保留布局，锁住旧单并忽略过期响应（provider=%s）', async provider => {
  const dispose = provider ? registerExecutorUi({
    pluginId: 'binance', kind: 'perp',
    ...createProviderExecutorUi({ provider: 'binance', mark: 'B', accent: '#f0b90b', name: 'Binance' }),
  }) : undefined;
  const base = sessionView();
  const instruments = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'].map(symbol => ({ symbol }));
  const view = {
    ...base, approvals: [],
    actions: base.actions.map(action => ({ ...action, capabilities: { ...action.capabilities, instruments } })),
  };
  const submit = vi.fn();
  const loads = new Map<string, (form: OrderForm) => void>();
  const load = vi.fn((_account: string, ticker: string) => new Promise<OrderForm>(resolve => loads.set(ticker, resolve)));
  const ui = { ...createSessionUiState({ executorIds: [HM], accountIds: ['a1'] }), collapsed: false };
  const dom = buildDockViews({ view, ui, t: key => key, loadOrderForm: load, onSubmitTicket: submit,
    ticketSeed: { executorId: HM, instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '100', price: '10', nonce: 1 },
  });
  const shell = mount(<>{dom.order}</>);
  const select = (ticker: string) => flush(() => {
    const picker = shell.query('[data-ticket-instrument]') as HTMLSelectElement;
    picker.value = ticker;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  });
  try {
    await flush(() => { loads.get('BTCUSDT')!(FORM); });
    const original = shell.query('form')!;
    expect((shell.query('[data-ticket-submit]') as HTMLButtonElement).disabled).toBe(false);
    await select('ETHUSDT');
    expect(shell.query('form')).toBe(original);
    expect(shell.query('[data-ticket-form-message]')).toBeNull();
    expect(original.closest('[inert]')).not.toBeNull();
    expect((shell.query('[data-ticket-submit]') as HTMLButtonElement).disabled).toBe(true);
    await flush(() => { original.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(submit).not.toHaveBeenCalled();
    await select('SOLUSDT');
    await flush(() => { loads.get('SOLUSDT')!({ ...FORM, currency: 'USDC' }); });
    await flush(() => { loads.get('ETHUSDT')!(FORM); });
    expect((shell.query('[data-ticket-instrument]') as HTMLSelectElement).value).toBe('SOLUSDT');
    expect((shell.query('[data-ticket-price]') as HTMLInputElement).value).toBe('');
    expect((shell.query('[data-ticket-qty]') as HTMLInputElement).value).toBe('');
    expect(shell.query('form')?.closest('[inert]')).toBeNull();
    await select('BTCUSDT');
    expect(load).toHaveBeenCalledTimes(3);
    expect(shell.query('[data-ticket-header]')?.getAttribute('aria-busy')).toBe('false');
  } finally {
    shell.unmount();
    dispose?.();
  }
});
