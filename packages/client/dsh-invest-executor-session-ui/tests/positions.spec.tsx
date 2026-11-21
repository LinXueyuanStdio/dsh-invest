import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { buildDockViews } from '../src/views.tsx';
import { createSessionUiState, reduceSessionUi } from '../src/state.ts';
import { flush, HM, mount, sessionView } from './helpers.ts';

function positionsHtml(view = sessionView(), executorIds = view.executors.map((entry) => entry.executorId)): string {
  const ui = reduceSessionUi(createSessionUiState({ executorIds }), { type: 'select-all-executors' });
  return renderToStaticMarkup(
    <>{buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} }).positions}</>,
  );
}

it('draws the account strip and per-position book with the five reference cells', () => {
  const html = positionsHtml();
  expect(html).toContain('持仓账本');
  expect(html).toContain('永续 · 模拟 · USDT');
  expect(html).toContain('a1');
  for (const label of ['权益', '持仓市值', '总市值', '未实现盈亏', '敞口', '持仓占比', '均价', '标记', '市值', '盈亏', '占仓']) {
    expect(html).toContain(label);
  }
  expect(html).toContain('data-pos-row');
  // 港股是「持有」，不是多空。
  expect(html).toContain('data-pos-side="flat"');
  expect(html).toContain('持有');
});

it('uses the executor kind for the side badge and the account equity for the ratio', () => {
  const base = sessionView();
  const view = {
    ...base,
    accounts: base.accounts.map((account) => account.accountId === 'a1' ? { ...account, equity: '10842.20' } : account),
    positions: [{
      executorId: HM, accountId: 'a1', instrument: 'BTCUSDT', mode: 'paper' as const,
      qty: '0.05', avg: '68418', mark: '68420.5', unrealizedPnl: '0.13', notional: '3421.03',
    }],
  };
  const long = positionsHtml(view, [HM]);
  expect(long).toContain('data-pos-side="long"');
  expect(long).toContain('多头');
  // 3421.03 / 10842.20 = 31.6%。
  expect(long).toContain('31.6%');
  expect(long).toContain('+0.13');

  const short = positionsHtml({ ...view, positions: [{ ...view.positions[0]!, qty: '-0.05' }] }, [HM]);
  expect(short).toContain('data-pos-side="short"');
  expect(short).toContain('空头');
});

it('keeps missing position fields as em dashes instead of inventing numbers', () => {
  const view = {
    ...sessionView(),
    positions: [{
      executorId: HM, accountId: 'a1', instrument: 'BTCUSDT', mode: 'paper' as const,
      qty: '0.05', avg: '68418',
    }],
  };
  const html = positionsHtml(view, [HM]);
  expect(html).toContain('—');
  expect(html).not.toContain('NaN');
  expect(html).not.toContain('undefined');
});

it('turns a position action into a seeded order ticket', async () => {
  const base = sessionView();
  const view = {
    ...base,
    accounts: base.accounts.map((account) => account.accountId === 'a1' ? { ...account, equity: '10842.20' } : account),
    positions: [{
      executorId: HM, accountId: 'a1', instrument: 'BTCUSDT', mode: 'paper' as const,
      qty: '0.05', avg: '68418', mark: '68420.5', unrealizedPnl: '0.13', notional: '3421.03',
    }],
  };
  const ui = createSessionUiState({ executorIds: [HM] });
  const actions: string[] = [];
  const views = buildDockViews({
    view,
    ui,
    onDecide: () => {},
    onSubmitTicket: () => {},
    onPositionAction: (position, action) => actions.push(`${position.instrument}:${action}`),
  });
  const shell = mount(<>{views.positions}</>);
  await flush(() => { (shell.query('[data-pos-action="close"]') as HTMLButtonElement).click(); });
  expect(actions).toEqual(['BTCUSDT:close']);

  const seeded = buildDockViews({
    view: { ...view, approvals: [] },
    ui: reduceSessionUi(ui, { type: 'select-tab', tab: 'order' }),
    onDecide: () => {},
    onSubmitTicket: () => {},
    ticketSeed: {
      executorId: HM, instrument: 'BTCUSDT', side: 'sell', type: 'market',
      qty: '0.05', reduceOnly: true, nonce: 1,
    },
  });
  const html = renderToStaticMarkup(<>{seeded.order}</>);
  expect(html).toContain('data-side="sell"');
  expect(html).toContain('卖出 / 做空 BTCUSDT');
  expect(html).toContain('data-ticket-position');
})
