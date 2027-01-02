import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { AccountView, ExecutorView, PositionView } from 'dsh-invest-executor-api';
import { nameAndCodeIdentity, predictionIdentity } from 'dsh-invest-executor-ticket';
import { PositionCardFrame, type PositionCardFrameProps } from '../src/position-card-frame.tsx';
import { POSITION_CARD_CSS } from '../src/position-card-frame-styles.ts';

const executor: ExecutorView = {
  executorId: 'paper:binance:linear-usdt', pluginId: 'binance', kind: 'perp', mode: 'paper',
  accountId: 'a1', venue: 'binance', health: 'ok',
};
const account: AccountView = {
  accountId: 'a1', executorId: 'paper:binance:linear-usdt', label: 'Binance', mode: 'paper', venue: 'binance', equity: '10842.20', currency: 'USDT',
};
const position: PositionView = {
  executorId: executor.executorId, accountId: account.accountId, instrument: { venue: 'binance', ticker: 'BTCUSDT' }, mode: 'paper',
  qty: '0.05', avg: '68418', mark: '68420.5', unrealizedPnl: '0.13', notional: '3421.03',
};
const venue = { mark: 'B', accent: '#f0b90b', name: 'Binance' };

function render(overrides: Partial<PositionCardFrameProps> = {}): string {
  return renderToStaticMarkup(
    <PositionCardFrame t={undefined} executor={executor} account={account} position={position} venue={venue} provider="binance" {...overrides} />,
  );
}

it('renders the position slip with side, PnL, price ladder and share', () => {
  const html = render();
  expect(html).toContain('data-pos-row');
  expect(html).toContain('data-executor-ui="binance"');
  expect(html).toContain('data-executor-ui-slot="position"');
  expect(html).toContain('data-pos-side="long"');
  expect(html).toContain('BTCUSDT');
  expect(html).toContain('多头');
  expect(html).toContain('+0.13');
  expect(html).toContain('+0.004%');
  expect(html).toContain('68,418');
  expect(html).toContain('68,420.5');
  expect(html).toContain('3,421.03');
  expect(html).toContain('31.6%');
  // 成本 = 开仓价 × |数量|，是卡面上唯一不在别处出现的量。
  expect(html).toContain('成本 3,420.90 USDT');
  // 模拟盘不占卡面；实盘才有风险签。
  expect(html).not.toContain('data-mode="paper"');
  expect(html).not.toContain('data-pos-action');
});

it('uses the executor kind for the side and draws the absolute quantity', () => {
  const short = render({ position: { ...position, qty: '-1.5', avg: '3450.2', mark: '3402.8', unrealizedPnl: '71.1', notional: '5104.2' } });
  expect(short).toContain('data-pos-side="short"');
  expect(short).toContain('空头');
  expect(short).toContain('1.5');
  expect(short).not.toContain('-1.5');
  expect(short).toContain('+1.37%');

  const spot = render({ executor: { ...executor, kind: 'spot' }, position: { ...position, qty: '1.5' } });
  expect(spot).toContain('data-pos-side="flat"');
  expect(spot).toContain('持有');
});

it('labels stock quantities as shares only when the provider says so', () => {
  const shares = render({ executor: { ...executor, kind: 'hk' }, quantityUnit: 'shares', position: { ...position, qty: '100' } });
  expect(shares).toContain('100<small>股</small>');
  expect(render()).toContain('持仓数量');
});

it('colors PnL by the host up/down palette', () => {
  expect(render()).toContain('var(--dsh-invest-up');
  expect(render({ position: { ...position, unrealizedPnl: '-0.13' } })).toContain('var(--dsh-invest-down');
});

it.each([
  ['stock', '100', 'down'],
  ['perp', '2', 'down'],
  ['perp', '-2', 'up'],
] as const)('colors the closing order by its side for %s qty %s', (kind, qty, tone) => {
  const html = render({ executor: { ...executor, kind }, position: { ...position, qty }, onAction: vi.fn() });
  const close = html.match(/<button[^>]*data-pos-action="close"[^>]*>/)?.[0];
  expect(close).toContain(`var(--dsh-invest-${tone}`);
});

it('only draws actions when the caller can submit them', () => {
  const onAction = vi.fn();
  const html = render({ onAction, canProtect: true });
  expect(html).toContain('data-pos-action="close"');
  expect(html).toContain('data-pos-action="protect"');
  expect(render({ onAction, readOnly: true })).not.toContain('data-pos-action');
  const noProtect = render({ onAction });
  expect(noProtect).toContain('data-pos-action="close"');
  expect(noProtect).not.toContain('data-pos-action="protect"');
});

it('exposes the instrument opener on the card and its identity button', () => {
  const html = render({ onOpenInstrument: vi.fn() });
  expect(html).toContain('data-pos-clickable="true"');
  expect(html).toContain('dsh-invest-executor-pos-identity-action');
  expect(html).toContain('aria-label="打开标的详情 BTCUSDT"');
  expect(render()).not.toContain('data-pos-clickable');
  expect(render()).not.toContain('dsh-invest-executor-pos-identity-action');
});

it('keeps missing fields as em dashes instead of inventing numbers', () => {
  const html = render({
    position: { executorId: executor.executorId, accountId: account.accountId, instrument: { venue: 'binance', ticker: 'BTCUSDT' }, mode: 'paper', qty: '0.05', avg: '68418' },
    account: { ...account, equity: null },
  });
  expect(html).toContain('—');
  expect(html).not.toContain('NaN');
  expect(html).not.toContain('31.6%');
});

it('keeps the side colors tied to the host palette in the stylesheet', () => {
  expect(POSITION_CARD_CSS).toContain('[data-pos-side="long"] { --dsh-pos-side: var(--dsh-invest-up');
  expect(POSITION_CARD_CSS).toContain('[data-pos-side="short"] { --dsh-pos-side: var(--dsh-invest-down');
});

it('inherits panel colors when the host has not supplied theme tokens', () => {
  const card = POSITION_CARD_CSS.match(/\.dsh-invest-executor-pos-card\s*\{([^}]*)\}/)?.[1];
  expect(card).toContain('color: var(--dsw-alias-label-primary, inherit)');
  expect(card).toMatch(/background: var\(--dsw-alias-bg-layer-2, color-mix\(in srgb, currentColor [\d.]+%, transparent\)\)/);
  expect(POSITION_CARD_CSS).not.toMatch(/var\(--dsw-alias-label-\w+,\s*#/);
});

it('labels amounts and prices with the settle/quote unit', () => {
  const html = render();
  expect(html).toContain('未实现盈亏 (USDT)');
  expect(html).toContain('名义价值 (USDT)');
  expect(html).toContain('开仓价格 (USDT)');
  expect(html).toContain('标记价格 (USDT)');
});

it('surfaces leverage, margin and liquidation when the venue reports them', () => {
  const html = render({
    position: { ...position, leverage: 20, marginMode: 'cross', liquidationPrice: '53285.73' },
  });
  expect(html).toContain('全仓 20x');
  // 3421.03 / 20 = 171.05，按保证金口径回报率是 0.13 / 171.05。
  expect(html).toContain('保证金 (USDT)');
  expect(html).toContain('171.05');
  expect(html).toContain('强平价格 (USDT)');
  expect(html).toContain('53,285.73');
  expect(html).toContain('盈亏 / 保证金');
  expect(html).toContain('+0.076%');
});

it.each(['dock', undefined] as const)('uses position margin and the separate account balance in %s', (variant) => {
  const html = render({
    ...(variant === undefined ? {} : { variant }),
    position: { ...position, qty: '-2', notional: '-900', leverage: 10, margin: '85', unrealizedPnl: '17', marginMode: 'isolated' },
    account: { ...account, leverage: 5, availableCash: '0', margin: '900', frozenCash: '10' },
  });
  expect(html).toContain('逐仓 10x');
  expect(html).toContain('>85.00<');
  expect(html).toContain('+20.00%');
  expect(html).toMatch(/可开保证金 \(USDT\)<\/\w+><b>0.00<\/b>/);
  expect(html).not.toContain('-900');
});

it('uses absolute exposure for shorts and only estimates available margin from complete account totals', () => {
  const short = { ...position, qty: '-2', leverage: 10, notional: '-900' };
  const totals = { ...account, equity: '1500', margin: '300', frozenCash: '15' };
  const html = render({ position: short, account: totals });
  expect(html).toContain('>90.00<');
  expect(html).toContain('>≈ 1,185.00<');
  expect(render({ position: short })).toMatch(/可开保证金 \(USDT\)<\/span><b>—<\/b>/);
  expect(render({ position: short, account: { ...totals, marginMode: 'isolated' } })).not.toContain('1,185.00');
  expect(render({ executor: { ...executor, kind: 'spot' }, account: totals })).not.toContain('可开保证金');
});

it('falls back to the account leverage and margin mode', () => {
  const html = render({ account: { ...account, leverage: 10, marginMode: 'isolated' } });
  expect(html).toContain('逐仓 10x');
  expect(html).toContain('保证金 (USDT)');
});

it('shows strategy leverage and estimated margin beside share, without account buying power', () => {
  const html = render({
    readOnly: true, strategyWeight: -0.25,
    position: { ...position, qty: '-2', notional: '-900', leverage: 10, marginMode: 'cross' },
    account: { ...account, availableCash: '98765' },
  });
  expect(html).toContain('全仓 10x');
  expect(html).toContain('>90.00<');
  expect(html).toContain('按名义价值 ÷ 杠杆估算');
  expect(html).toContain('25.0%');
  expect(html).not.toContain('可开保证金');
  expect(html).not.toContain('98,765');
});

it('never infers inverse strategy margin from contract count without a face amount', () => {
  const html = render({
    readOnly: true, strategyWeight: 1,
    executor: { ...executor, marketType: 'inverse-btc' }, account: { ...account, currency: 'BTC' },
    position: { ...position, qty: '2', notional: '100000', mark: '50000', leverage: 4 },
  });
  expect(html).toContain('4x');
  expect(html).toMatch(/保证金 \(BTC\)<\/span><b[^>]*>—<\/b>/);
  expect(html).toContain('100.0%');
});

it('uses the inverse market units instead of the settle currency for prices', () => {
  const inverse = render({
    executor: { ...executor, marketType: 'inverse-btc' },
    account: { ...account, currency: 'BTC', equity: '1.5', availableCash: '0.01234567' },
    position: {
      executorId: executor.executorId, accountId: account.accountId, instrument: { venue: 'binance', ticker: 'BTCUSD_PERP' }, mode: 'paper',
      qty: '10', avg: '90000', mark: '95000', notional: '1000', unrealizedPnl: '0.0005',
      liquidationPrice: '80000', leverage: 20,
    },
  });
  expect(inverse).toContain('未实现盈亏 (BTC)');
  expect(inverse).toContain('名义价值 (USD)');
  expect(inverse).toContain('开仓价格 (USD)');
  expect(inverse).toContain('保证金 (BTC)');
  expect(inverse).toContain('可开保证金 (BTC)');
  expect(inverse).toContain('0.01234567');
  expect(inverse).toContain('强平价格 (USD)');
  expect(inverse).toContain('80,000');
  // 1000 / 20 / 95000 = 0.000526 BTC。
  expect(inverse).toContain('0.000526');
  // 反向合约的「成本 = 价格 × 张数」不是同一个量纲，不画。
  expect(inverse).not.toContain('成本');
});

it('A 股现金账户按三列对齐，可卖/今日买入带股，动作为卖出且没有保护单', () => {
  const html = render({
    executor: { ...executor, executorId: 'paper:tencent:stock', pluginId: 'tencent', kind: 'stock', venue: 'tencent' },
    account: { ...account, executorId: 'paper:tencent:stock', venue: 'tencent', currency: 'CNY', equity: '99995' },
    position: {
      ...position, instrument: { venue: 'tencent', market: 'stock', ticker: 'sh600022' }, qty: '100', avg: '1.16', mark: '1.16',
      unrealizedPnl: '0', notional: '116', sellable: '0', todayQty: '100',
    },
    quantityUnit: 'shares',
    canProtect: false,
    onAction: vi.fn(),
  });
  expect(html).toContain('data-cols="3"');
  expect(html).toContain('可卖');
  expect(html).toContain('今日买入');
  expect(html).toContain('100<small>股</small>');
  expect(html).toContain('data-pos-action="close"');
  expect(html).not.toContain('data-pos-action="protect"');
  expect(html).toContain('>卖出<');
  expect(html).not.toContain('>平仓<');
});

it('持仓卡的名称与代码：股票名称做主标题，代码做副行', () => {
  const html = render({
    executor: { ...executor, executorId: 'paper:tencent:stock', pluginId: 'tencent', kind: 'stock', venue: 'tencent' },
    account: { ...account, executorId: 'paper:tencent:stock', venue: 'tencent', currency: 'CNY' },
    symbolIdentity: nameAndCodeIdentity,
    position: {
      ...position,
      executorId: 'paper:tencent:stock',
      instrument: { venue: 'tencent', market: 'stock', ticker: '603667', name: '富春股份' },
    },
  });
  expect(html).toContain('富春股份');
  expect(html).toContain('603667');
  expect(html).toContain('title="富春股份 (603667)"');
});

it('持仓卡的名称与代码：预测市场显示问题与 outcome，不露代币代码', () => {
  const html = render({
    executor: { ...executor, kind: 'prediction', marketType: 'prediction' },
    symbolIdentity: predictionIdentity,
    position: {
      ...position,
      instrument: { venue: 'polymarket', market: 'prediction', ticker: 'token-123', name: 'Will the market close higher? · Yes' },
    },
  });
  expect(html).toContain('Will the market close higher?');
  expect(html).toContain('Yes');
  expect(html).not.toContain('token-123');
});

it('keeps the short side visible for a negative prediction position', () => {
  const html = render({
    executor: { ...executor, kind: 'prediction' }, variant: 'dock', symbolIdentity: predictionIdentity,
    position: { ...position, qty: '-5', instrument: { venue: 'prediction', ticker: 'event', name: 'Will it rain?' } },
    onAction: vi.fn(), canProtect: false,
  });
  expect(html).toContain('data-pos-side="short"');
  expect(html).toContain('>平仓<');
});
