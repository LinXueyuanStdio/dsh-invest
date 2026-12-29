import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { unitNotional } from '../src/order-form.ts';
import { OrderFormTicket } from '../src/OrderFormTicket.tsx';
import { nameAndCodeIdentity, predictionIdentity } from '../src/symbol-identity.ts';
import { formTicketProps, mount, TEST_FORM } from './helpers.ts';

it('只画表单声明的下单类型', () => {
  const form = {
    ...TEST_FORM,
    entries: [{ type: 'limit', fields: ['price'] as const }],
  };
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({ form })} />);
  expect((html.match(/data-ticket-type-option=/g) ?? []).length).toBe(1);
  expect(html).not.toContain('data-ticket-type-option="stop-limit"');
  expect(html).toContain('data-ticket-price');
  expect(html).toContain('data-ticket-qty');
});

it('session 字段渲染交易时段选择器，选项来自条目声明', () => {
  const form = {
    ...TEST_FORM,
    entries: [{
      type: 'limit',
      fields: ['price', 'session'] as const,
      sessions: [
        { value: 'regular', label: { zh: '常规时段', en: 'Regular hours' } },
        { value: 'extended', label: { zh: '盘前盘后', en: 'Extended hours' } },
      ],
    }],
  };
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({ form })} />);
  expect(html).toContain('data-ticket-session');
  expect(html).toContain('常规时段');
  expect(html).toContain('盘前盘后');
  expect(html).toContain('value="extended"');
});

it('form 之外的未知类型不渲染按钮', () => {
  const form = {
    ...TEST_FORM,
    entries: [
      { type: 'limit', fields: ['price'] as const },
      { type: 'mystery', fields: [] as const },
    ],
  };
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({ form })} />);
  expect(html).not.toContain('data-ticket-type-option="mystery"');
});

it('整手不足时禁用提交；T+1 与涨跌停价画在票面', () => {
  const html = renderToStaticMarkup(
    <OrderFormTicket {...formTicketProps({ draft: { qty: '50', price: '10' } })} />,
  );
  expect(html).toContain('data-ticket-submit');
  expect(html).toMatch(/data-ticket-submit[^>]*disabled/);
  expect(html).toContain('T+1');
  expect(html).toContain('data-ticket-limit="up"');
  expect(html).toContain('data-ticket-limit="down"');
});

it('点击涨跌停只更新限价，保留方向和数量', () => {
  const onChange = vi.fn();
  const submit = vi.fn();
  const props = formTicketProps({ draft: { qty: '200', side: 'sell', price: '10' }, onChange, submit });
  const view = mount(<OrderFormTicket {...props} />);
  for (const [side, price] of [['up', '11.00'], ['down', '9.00']] as const) {
    act(() => { (view.query(`[data-ticket-limit="${side}"]`) as HTMLButtonElement).click(); });
    expect(onChange).toHaveBeenLastCalledWith({ ...props.draft, price });
  }
  expect(submit).not.toHaveBeenCalled();
  view.unmount();
});

it('没有昨收价时仅展示涨跌幅限制', () => {
  const form = { ...TEST_FORM, price: { tick: 0.01, bandBps: 1_000 } };
  const view = mount(<OrderFormTicket {...formTicketProps({ form })} />);
  expect(view.query('[data-limit-field]')?.textContent).toContain('涨跌停 ±10%');
  expect(view.query('[data-ticket-limit]')).toBeNull();
  view.unmount();
});

it('费用与规整后的数量来自预览', () => {
  const html = renderToStaticMarkup(
    <OrderFormTicket {...formTicketProps({
      draft: { qty: '100', price: '10' },
      preview: { ok: true, qty: 100, price: 10, notional: 1_000, fee: 5.01, issues: [] },
    })} />,
  );
  expect(html).toContain('data-ticket-fee');
  expect(html).toContain('5.01');
  expect(html).toContain('data-ticket-normalized');
});

it('预览问题落到数量行并禁用提交', () => {
  const view = mount(<OrderFormTicket {...formTicketProps({
    draft: { qty: '100', price: '10' },
    preview: { ok: false, qty: 100, price: 10, notional: 1_000, issues: ['order-too-small'] },
  })} />);
  expect(view.query('[data-ticket-issue="qty"]')?.textContent).toContain('最小');
  expect(view.query('[data-ticket-submit]')?.hasAttribute('disabled')).toBe(true);
  view.unmount();
});

it('字段按 entry.fields 渲染；市场单没有价格输入', () => {
  const form = {
    ...TEST_FORM,
    entries: [
      { type: 'limit', fields: ['price', 'timeInForce', 'postOnly'] as const, timeInForces: ['GTC', 'IOC'] as const },
      { type: 'market', reference: 'last' as const, fields: [] as const },
    ],
  };
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    form,
    draft: { type: 'limit', price: '10', qty: '100' },
  })} />);
  expect(html).toContain('data-ticket-price');
  expect(html).toContain('data-ticket-tif');
  expect(html).toContain('data-ticket-post-only');
  const market = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    form,
    draft: { type: 'market', qty: '100' },
  })} />);
  expect(market).not.toContain('data-ticket-price');
  expect(market).not.toContain('data-ticket-limit');
  expect(market).not.toContain('data-ticket-tif');
  expect(market).not.toContain('data-ticket-post-only');
});

it('提交时产出 order.place 意图；点击按钮调用 submit', () => {
  let sent: Readonly<Record<string, unknown>> | undefined;
  let draft = { ...formTicketProps().draft, qty: '100', price: '10' };
  const view = mount(<OrderFormTicket {...formTicketProps({
    draft: { qty: '100', price: '10' },
    submit: (intent) => { sent = intent.args; },
    onChange: (next) => { draft = next; },
  })} />);
  expect(view.query('[data-ticket-submit]')?.textContent).toBe('买入');
  (view.query('[data-ticket-submit]') as HTMLButtonElement).click();
  expect(sent).toEqual({
    instrument: '600519', side: 'buy', type: 'limit', qty: '100', price: '10',
  });
  expect(draft.qty).toBe('100');
  view.rerender(<OrderFormTicket {...formTicketProps({ draft: { side: 'sell' } })} />);
  expect(view.query('[data-ticket-submit]')?.textContent).toBe('卖出');
  view.unmount();
});

it('市价单没有参考价时禁用提交', () => {
  const html = renderToStaticMarkup(
    <OrderFormTicket {...formTicketProps({ draft: { type: 'market', qty: '100' } })} />,
  );
  expect(html).toMatch(/data-ticket-submit[^>]*disabled/);
});

it('改单态：锁住标的/方向/类型，主按钮改「保存改单」，显示原价与改动摘要', () => {
  const html = renderToStaticMarkup(
    <OrderFormTicket {...formTicketProps({
      draft: { qty: '200', price: '11' },
      amend: { clientOrderId: 'es_0123456789abcdef', originalQty: '100', originalPrice: '10', onCancel: () => {} },
    })} />,
  );
  expect(html).toContain('data-ticket-amend="true"');
  expect(html).toContain('data-ticket-amend-cancel');
  expect(html).toContain('保存改单');
  expect(html).toContain('原价 10');
  expect(html).toContain('原数量 100');
  expect(html).toContain('价格 10 → 11');
  expect(html).toContain('数量 100 → 200');
  expect(html).not.toContain('data-ticket-type-option=');
  expect(html).not.toContain('data-ticket-side-buy');
  expect(html).not.toContain('data-ticket-instrument');
});

it('改单态：还没有改动时禁用「保存改单」', () => {
  const html = renderToStaticMarkup(
    <OrderFormTicket {...formTicketProps({
      draft: { qty: '100', price: '10' },
      amend: { clientOrderId: 'es_0123456789abcdef', originalQty: '100', originalPrice: '10', onCancel: () => {} },
    })} />,
  );
  expect(html).toContain('都还没改动');
  expect(html).toMatch(/data-ticket-submit[^>]*disabled/);
});

it('金额条目的数量单位显示表单币种', () => {
  const form = {
    ...TEST_FORM,
    currency: 'USD',
    entries: [{
      type: 'notional',
      label: { zh: '金额市价', en: 'Notional market' },
      quantityUnit: 'quote' as const,
      reference: 'last' as const,
      fields: [] as const,
    }],
  };
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({ form })} />);
  expect(html).toContain('金额市价');
  expect(html).toMatch(/data-ticket-unit[^>]*>USD</);
});

it('bracket 条目渲染止盈价、止损价与止损限价输入', () => {
  const form = {
    ...TEST_FORM,
    entries: [{
      type: 'bracket',
      label: { zh: '括号单', en: 'Bracket' },
      fields: ['price', 'takeProfitPrice', 'stopLossPrice', 'stopLossLimitPrice'] as const,
    }],
  };
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({ form })} />);
  expect(html).toContain('括号单');
  expect(html).toContain('data-ticket-leg-price="takeProfitPrice"');
  expect(html).toContain('data-ticket-leg-price="stopLossPrice"');
  expect(html).toContain('data-ticket-leg-price="stopLossLimitPrice"');
  expect(html).toContain('止盈价');
  expect(html).toContain('止损价');
});

it('不从紧凑代码、展示前缀或结算币推断数量币种', () => {
  const form = { ...TEST_FORM, currency: 'USD', quantity: { unit: 'coin' as const, minQty: 0, step: 0 } };
  for (const [kind, instrument, unit] of [['spot', 'ABCUSD', '币'], ['fx', 'demo:EURUSD', '基础货币']] as const) {
    const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
      form, draft: { instrument }, executor: { kind }, action: { ...formTicketProps().action, kind },
    })} />);
    expect(html).toMatch(new RegExp('data-ticket-unit[^>]*>' + unit + '<'));
  }
});

it('面值、方向或价格未知时省略估算，反向面值无需价格', () => {
  const terms = { unit: 'contract' as const, minQty: 1, step: 1, inverse: false, contractSize: 100 };
  for (const contractSize of [0, -1, Infinity, NaN, undefined]) {
    expect(unitNotional({ ...terms, contractSize }, 5)).toBeUndefined();
  }
  expect(unitNotional({ ...terms, inverse: undefined }, 5)).toBeUndefined();
  expect(unitNotional(terms, Infinity)).toBeUndefined();
  expect(unitNotional(terms, Number.MAX_VALUE)).toBeUndefined();
  expect(unitNotional({ ...terms, inverse: true }, undefined)).toBe(100);
});

it.each([[true, 100, '200'], [false, 0.001, '120']] as const)('按面值显示合约张数和报价币金额 inverse=%s', (inverse, contractSize, value) => {
  const form = { ...TEST_FORM, currency: 'USD', settlement: { days: 0, currency: 'BTC' },
    quantity: { unit: 'contract' as const, minQty: 1, step: 1, contractSize, inverse } };
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({ form, draft: { qty: '2', price: '60000' } })} />);
  expect(html).toMatch(/data-ticket-unit[^>]*>张</);
  expect(html).toContain(value + ' USD');
  expect(html).not.toContain('120,000 USD');
});

it('股票下单：名称做主标题，代码做副行', () => {
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    instruments: [{ symbol: '603667', label: '富春股份' }],
    executor: { kind: 'stock', pluginId: 'tencent', venue: 'tencent' },
    symbolIdentity: nameAndCodeIdentity,
  })} />);
  expect(html).toContain('富春股份');
  expect(html).toContain('603667');
  expect(html).toContain('富春股份 (603667)');
});

it('加密现货：名字就是交易对时只画一次', () => {
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    instruments: [{ symbol: 'BTC/USDT', label: 'BTC/USDT' }],
    executor: { kind: 'spot', pluginId: 'binance', venue: 'binance', marketType: 'spot' },
    symbolIdentity: nameAndCodeIdentity,
  })} />);
  expect(html).toContain('BTC/USDT');
  expect(html).not.toContain('BTC/USDT (BTC/USDT)');
});

it('加密永续：交易对 Perpetual 做主标题，合约代码做副行', () => {
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    instruments: [{ symbol: 'BTC/USDT:USDT', label: 'BTC/USDT Perpetual' }],
    executor: { kind: 'perp', pluginId: 'binance', venue: 'binance', marketType: 'linear-usdt' },
    symbolIdentity: nameAndCodeIdentity,
  })} />);
  expect(html).toContain('BTC/USDT Perpetual');
  expect(html).toContain('BTC/USDT:USDT');
  expect(html).toContain('BTC/USDT Perpetual (BTC/USDT:USDT)');
});

it('预测市场下单：问题做主标题，outcome 做副行', () => {
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    instruments: [{ symbol: 'token-123', label: 'Will Gavin Newsom win? · Yes' }],
    executor: { kind: 'prediction', pluginId: 'polymarket', venue: 'polymarket', marketType: 'prediction' },
    symbolIdentity: predictionIdentity,
  })} />);
  expect(html).toContain('Will Gavin Newsom win?');
  expect(html).toContain('Yes');
  expect(html).toContain('Will Gavin Newsom win? (Yes)');
});

it('同一 ticker 有一行没标签、一行有目录名时用有名字的那行', () => {
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    instruments: [{ symbol: '603667' }, { symbol: '603667', label: '富春股份' }],
    executor: { kind: 'stock', pluginId: 'tencent', venue: 'tencent' },
    symbolIdentity: nameAndCodeIdentity,
  })} />);
  expect(html).toContain('富春股份 (603667)');
});

it('标的搜索入口同样显示名称和代码', () => {
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps({
    instruments: [{ symbol: '603667', label: '富春股份' }],
    executor: { kind: 'stock', pluginId: 'tencent', venue: 'tencent' },
    symbolIdentity: nameAndCodeIdentity,
    onPickSymbol: async () => undefined,
  })} />);
  const picker = /data-ticket-instrument-picker[^>]*>([\s\S]*?)<\/button>/.exec(html)?.[1] ?? '';
  expect(picker).toContain('富春股份');
  expect(picker).toContain('603667');
});

it('多类型时保留限价和市价，切换条件单时重置不支持的有效期和只挂单', () => {
  const form = {
    ...TEST_FORM,
    entries: [
      { type: 'limit', fields: ['price', 'postOnly', 'timeInForce'] as const, timeInForces: ['GTC', 'IOC'] as const },
      { type: 'market', fields: [] as const },
      { type: 'stop-limit', fields: ['triggerPrice', 'price'] as const },
      { type: 'stop-market', fields: ['triggerPrice'] as const },
    ],
  };
  const changes: unknown[] = [];
  const props = formTicketProps({
    form, draft: { qty: '100', price: '10', timeInForce: 'IOC', postOnly: true },
    onChange: next => changes.push(next),
  });
  const view = mount(<OrderFormTicket {...props} />);
  expect(view.query('button[data-ticket-type-option="market"]')).not.toBeNull();
  expect(view.query('button[data-ticket-type-option="limit"]')).not.toBeNull();
  const menu = view.query('[data-ticket-type-select]') as HTMLSelectElement;
  expect(menu.options).toHaveLength(3);
  act(() => {
    menu.value = 'stop-limit';
    menu.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(changes).toEqual([{ ...props.draft, type: 'stop-limit', timeInForce: 'GTC', postOnly: false }]);
  view.unmount();
});

it('无搜索弹窗时下拉框显示标的名称和代码，切换后详情入口跟随新标的', () => {
  const changes: string[] = [];
  const opened: string[] = [];
  const props = formTicketProps({
    instruments: [{ symbol: '600519', label: '贵州茅台' }, { symbol: '603667', label: '五洲新春' }],
    draft: { qty: '100', price: '10' },
    onChange: next => changes.push(next.instrument),
    onOpenInstrument: (ticker: string) => opened.push(ticker),
  });
  const view = mount(<OrderFormTicket {...props} />);
  const select = view.query('[data-ticket-header] select') as HTMLSelectElement;
  expect(select.options[1]?.textContent).toBe('五洲新春 (603667)');
  act(() => {
    select.value = '603667';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(changes).toEqual(['603667']);
  view.rerender(<OrderFormTicket {...props} draft={{ ...props.draft, instrument: '603667' }} />);
  expect(view.query('.dsh-invest-ticket-symbol-name')?.textContent).toBe('五洲新春');
  expect(view.query('.dsh-invest-ticket-symbol-code')?.textContent).toBe('603667');
  act(() => { (view.query('[data-ticket-open-instrument]') as HTMLButtonElement).click(); });
  expect(opened).toEqual(['603667']);
  view.unmount();
});
