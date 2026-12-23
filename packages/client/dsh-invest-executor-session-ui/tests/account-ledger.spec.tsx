import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { translatorFor } from '../src/i18n.ts';
import { TradeView } from '../src/TradeView.tsx';
import { flush, mount, sessionView } from './helpers.ts';

const STATS = {
  a1: { equity: 10842.2, pnl: 12, positionsValue: 3421, cash: 7821, startingEquity: 10830.2 },
  a2: { equity: 12450, pnl: 0, positionsValue: 0, dayPnl: 5 },
  a3: { equity: 42500, pnl: 92.56, positionsValue: 38100, cash: 4400, riskRatio: 0.25 },
} as const;

function withSharedExecutor(view: ExecutorSessionView): ExecutorSessionView {
  const executor = view.executors[0]!;
  return {
    ...view,
    executors: [...view.executors, { ...executor, accountId: 'a4' }],
    portfolio: {
      ...view.portfolio,
      byAccount: [
        ...view.portfolio.byAccount,
        { executorId: executor.executorId, accountId: 'a4', mode: 'paper', currency: 'USDT', equity: '1000', unrealizedPnl: '0', exposure: '0' },
      ],
    },
  };
}

const STATS_WITH_SHARED = {
  ...STATS,
  a4: { equity: 1000, pnl: 0, positionsValue: 0, cash: 1000 },
} as const;

function accountKeys(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-account-slice]')].map((row) => row.getAttribute('data-account-key') ?? '');
}

it('renders a semantic table: a header for each present field, a pinned account column, and no empty columns', () => {
  const html = renderToStaticMarkup(
    <TradeView t={translatorFor('zh')} view={sessionView()} tradeStats={STATS} />,
  );
  expect(html).toContain('data-account-ledger-table');
  expect(html).toContain('<thead>');
  expect(html).toContain('data-account-ledger-scroll');
  expect(html).toContain('data-ledger-account-col');
  expect(html).toContain('data-ledger-sort="equity"');
  expect(html).toContain('aria-sort="none"');
  for (const field of ['equity', 'cash', 'positions', 'pnl', 'dayPnl', 'riskRatio']) {
    expect(html).toContain(`data-ledger-col="${field}"`);
  }
  for (const key of ['available', 'buying-power', 'frozen', 'realized', 'margin', 'maintenance']) {
    expect(html).not.toContain(`data-account-${key}`);
  }
  expect(html).toContain('data-account-slice');
  expect(html).toMatch(/<th scope="row" data-ledger-account-col/);
});

it('sorts by a header click, flips direction, and keeps missing values last', async () => {
  const view = mount(<TradeView t={translatorFor('zh')} view={sessionView()} tradeStats={STATS} />);
  expect(accountKeys(view.container).map((key) => key.slice(-2))).toEqual(['a1', 'a2', 'a3']);

  await flush(() => { (view.query('[data-ledger-sort="cash"]') as HTMLButtonElement).click(); });
  expect(view.query('[data-ledger-col="cash"]')?.getAttribute('aria-sort')).toBe('descending');
  expect(accountKeys(view.container).map((key) => key.slice(-2))).toEqual(['a1', 'a3', 'a2']);

  await flush(() => { (view.query('[data-ledger-sort="cash"]') as HTMLButtonElement).click(); });
  expect(view.query('[data-ledger-col="cash"]')?.getAttribute('aria-sort')).toBe('ascending');
  expect(accountKeys(view.container).map((key) => key.slice(-2))).toEqual(['a3', 'a1', 'a2']);

  await flush(() => { (view.query('[data-ledger-sort="equity"]') as HTMLButtonElement).click(); });
  expect(view.query('[data-ledger-col="equity"]')?.getAttribute('aria-sort')).toBe('descending');
  expect(accountKeys(view.container).map((key) => key.slice(-2))).toEqual(['a3', 'a2', 'a1']);

  await flush(() => { (view.query('[data-ledger-sort="account"]') as HTMLButtonElement).click(); });
  expect(view.query('th[data-ledger-account-col]')?.getAttribute('aria-sort')).toBe('ascending');
  expect([...new Set(accountKeys(view.container).map((key) => key.slice(-2)))].sort()).toEqual(['a1', 'a2', 'a3']);
  view.unmount();
});

it('groups by kind, venue, currency and mode from the group menu', async () => {
  const view = mount(<TradeView t={translatorFor('zh')} view={sessionView()} tradeStats={STATS} />);
  expect(view.container.querySelectorAll('[data-ledger-group-row]')).toHaveLength(0);

  await flush(() => { (view.query('[data-ledger-group-trigger]') as HTMLButtonElement).click(); });
  expect(document.querySelector('[data-ledger-group-option="kind"]')?.textContent).toBe('品种');
  await flush(() => { (view.query('[data-ledger-group-option="kind"]') as HTMLButtonElement).click(); });
  const kinds = [...view.container.querySelectorAll('[data-ledger-group-row]')];
  expect(kinds.map((row) => row.getAttribute('data-ledger-group-row'))).toEqual(['kind:perp', 'kind:spot', 'kind:hk']);
  expect(kinds[0]?.textContent).toContain('永续');
  expect(kinds[0]?.textContent).toContain('1 个账户');
  expect(kinds[0]?.querySelector('[data-ledger-group-total]')).toBeNull();

  await flush(() => { (view.query('[data-ledger-group-trigger]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-ledger-group-option="currency"]') as HTMLButtonElement).click(); });
  const currencies = [...view.container.querySelectorAll('[data-ledger-group-row]')];
  expect(currencies.map((row) => row.getAttribute('data-ledger-group-row'))).toEqual(['currency:USDT', 'currency:HKD']);
  expect(currencies[0]?.textContent).toContain('2 个账户');
  expect(currencies[0]?.querySelector('[data-ledger-group-total]')?.textContent).toContain('23,292.20');

  await flush(() => { (view.query('[data-ledger-group-trigger]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-ledger-group-option="venue"]') as HTMLButtonElement).click(); });
  expect(view.container.querySelector('[data-ledger-group-row="venue:binance"]')?.textContent).toContain('2 个账户');
  expect(view.container.querySelector('[data-ledger-group-row="venue:longbridge"]')).not.toBeNull();

  await flush(() => { (view.query('[data-ledger-group-trigger]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-ledger-group-option="mode"]') as HTMLButtonElement).click(); });
  expect(view.container.querySelector('[data-ledger-group-row="mode:paper"]')?.textContent).toContain('模拟');
  expect(view.container.querySelector('[data-ledger-group-row="mode:live"]')?.textContent).toContain('2 个账户');
  view.unmount();
});

it('merges accounts sharing an executor and only totals same-currency groups', async () => {
  const view = mount(
    <TradeView t={translatorFor('zh')} view={withSharedExecutor(sessionView())} tradeStats={STATS_WITH_SHARED} />,
  );
  await flush(() => { (view.query('[data-ledger-group-trigger]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-ledger-group-option="executor"]') as HTMLButtonElement).click(); });
  const perp = view.container.querySelector('[data-ledger-group-row="executor:paper:binance:linear-usdt"]');
  expect(perp?.textContent).toContain('Binance 永续');
  expect(perp?.textContent).toContain('2 个账户');
  expect(perp?.querySelector('[data-ledger-group-total]')?.textContent).toContain('11,842.20');
  const spot = view.container.querySelector('[data-ledger-group-row="executor:live:binance:spot"]');
  expect(spot?.querySelector('[data-ledger-group-total]')).toBeNull();
  view.unmount();
});

it('orders groups and rows by the active sort', async () => {
  const view = mount(<TradeView t={translatorFor('zh')} view={sessionView()} tradeStats={STATS} />);
  await flush(() => { (view.query('[data-ledger-sort="equity"]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-ledger-group-trigger]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-ledger-group-option="kind"]') as HTMLButtonElement).click(); });
  const groups = [...view.container.querySelectorAll('[data-ledger-group-row]')];
  expect(groups.map((row) => row.getAttribute('data-ledger-group-row'))).toEqual(['kind:hk', 'kind:spot', 'kind:perp']);
  view.unmount();
});
