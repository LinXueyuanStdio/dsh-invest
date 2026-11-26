import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { resolveExecutorUi, type TicketUiProps } from 'dsh-invest-executor-ui';
import { registerCcxtExecutorUi } from '../src/client/executor-ui.tsx';

it('registers one prefix contribution for every ccxt venue', () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    for (const pluginId of ['ccxt.binance', 'ccxt.coinbase', 'ccxt.some-long-tail']) {
      expect(resolveExecutorUi(pluginId, 'spot').Ticket).toBeTypeOf('function');
      expect(resolveExecutorUi(pluginId, 'perp').PositionCard).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('binance', 'spot').Ticket).toBeUndefined();
  } finally {
    cleanup?.();
  }
  expect(resolveExecutorUi('ccxt.binance', 'spot').Ticket).toBeUndefined();
});

function ticketProps(kind: string, pluginId = 'ccxt.binance', marketType: string | null = kind): TicketUiProps {
  const executorId = `paper:${pluginId}:${kind}`;
  return {
    executor: {
      executorId, pluginId, kind, mode: 'paper', accountId: 'a1', venue: pluginId, health: 'ok',
      ...(marketType === null ? {} : { marketType }),
    },
    account: { accountId: 'a1', executorId, label: 'paper', mode: 'paper', venue: pluginId, equity: '10000', currency: 'USDT' },
    action: {
      actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId, accountId: 'a1' }, args: {},
      capabilities: { instruments: [{ symbol: 'BTC/USDT' }] }, available: true,
      kind, pluginId, mode: 'paper',
    } as unknown as TicketUiProps['action'],
    instruments: [{ symbol: 'BTC/USDT' }],
    submit: () => {},
  };
}

it('dispatches on the market key, not on executor.kind', () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    const Spot = resolveExecutorUi('ccxt.binance', 'spot').Ticket!;
    expect(renderToStaticMarkup(<Spot {...ticketProps('spot')} />)).toContain('data-executor-ui="ccxt"');
    // 永续的市场段是 `linear-usdt`，宿主不会把它归一成 `perp`；只认 kind 会掉进最小表单。
    const Perp = resolveExecutorUi('ccxt.binanceusdm', 'linear-usdt').Ticket!;
    expect(renderToStaticMarkup(<Perp {...ticketProps('linear-usdt', 'ccxt.binanceusdm')} />)).toContain('data-ticket-submit');
    const Prediction = resolveExecutorUi('ccxt.polymarket', 'prediction').Ticket!;
    expect(renderToStaticMarkup(<Prediction {...ticketProps('prediction', 'ccxt.polymarket')} />)).toContain('data-ticket-submit');
    // fx 没有品种表；inverse-* 的委托量是「张」，通用票据的「币」会撒谎 —— 都走最小表单。
    for (const [market, plugin] of [['fx', 'ccxt.deribit'], ['inverse-btc', 'ccxt.binancecoinm']] as const) {
      const Loose = resolveExecutorUi(plugin, market).Ticket!;
      const html = renderToStaticMarkup(<Loose {...ticketProps(market, plugin)} />);
      expect(html).toContain('data-executor-ui="ccxt"');
      expect(html).not.toContain('data-ticket-submit');
    }
    // 执行器已不在注册表 → 视图没有 marketType → 按「市场未知」画最小表单。
    const Unknown = resolveExecutorUi('ccxt.binance', 'linear-usdt').Ticket!;
    const unknown = renderToStaticMarkup(<Unknown {...ticketProps('linear-usdt', 'ccxt.binance', null)} />);
    expect(unknown).toContain('data-executor-ui="ccxt"');
    expect(unknown).not.toContain('data-ticket-submit');
  } finally {
    cleanup?.();
  }
});
