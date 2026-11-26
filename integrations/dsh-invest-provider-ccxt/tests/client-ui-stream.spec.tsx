import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { resolveExecutorUi, type TicketUiProps } from 'dsh-invest-executor-ui';
import { registerCcxtExecutorUi } from '../src/client/executor-ui.tsx';

const captured: {
  loadBook?: (venue: string, instrument: string, kind: string) => Promise<readonly unknown[]>;
  subscribeBook?: (venue: string, instrument: string, kind: string, onLevels: (levels: readonly unknown[]) => void) => () => void;
} = {};

vi.mock('dsh-invest-executor-ticket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('dsh-invest-executor-ticket')>();
  return {
    ...actual,
    Ticket: (props: { readonly loadBook?: typeof captured.loadBook; readonly subscribeBook?: typeof captured.subscribeBook }) => {
      captured.loadBook = props.loadBook;
      captured.subscribeBook = props.subscribeBook;
      return <div data-testid="ticket" data-subscribe={props.subscribeBook === undefined ? 'no' : 'yes'} />;
    },
  };
});

function ticketProps(kind = 'spot', pluginId = 'ccxt.binance', marketType?: string): TicketUiProps {
  const executorId = `paper:${pluginId}:${kind}`;
  return {
    executor: {
      executorId, pluginId, kind, mode: 'paper', accountId: 'a1', venue: pluginId, health: 'ok',
      ...(marketType === undefined ? {} : { marketType }),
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

it('forwards the live order-book subscription into the ccxt model ticket', () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    const TicketComponent = resolveExecutorUi('ccxt.binance', 'spot').Ticket!;
    const html = renderToStaticMarkup(<TicketComponent {...ticketProps()} subscribeBook={() => () => {}} />);
    expect(html).toContain('data-subscribe="yes"');
  } finally {
    cleanup?.();
  }
});

it('takes the order-book market from executor.marketType, even if kind is normalized', async () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    const loadBook = vi.fn(async () => []);
    const subscribeBook = vi.fn(() => () => {});
    const TicketComponent = resolveExecutorUi('ccxt.binanceusdm', 'perp').Ticket!;
    renderToStaticMarkup(<TicketComponent {...ticketProps('perp', 'ccxt.binanceusdm', 'linear-usdt')} loadBook={loadBook} subscribeBook={subscribeBook} />);
    // 宿主以后把 kind 归一成 perp 也不会丢市场身份：marketType 才是盘口要的账。
    await captured.loadBook!('ccxt.binanceusdm', 'BTC/USDT:USDT', 'perp');
    expect(loadBook).toHaveBeenCalledWith('ccxt.binanceusdm', 'BTC/USDT:USDT', 'linear-usdt');
    captured.subscribeBook!('ccxt.binanceusdm', 'BTC/USDT:USDT', 'perp', () => {});
    expect(subscribeBook).toHaveBeenCalledWith('ccxt.binanceusdm', 'BTC/USDT:USDT', 'linear-usdt', expect.any(Function));
  } finally {
    cleanup?.();
  }
});

it('falls back to kind for sessions created before marketType existed', async () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    const loadBook = vi.fn(async () => []);
    const subscribeBook = vi.fn(() => () => {});
    const TicketComponent = resolveExecutorUi('ccxt.binanceusdm', 'linear-usdt').Ticket!;
    renderToStaticMarkup(<TicketComponent {...ticketProps('linear-usdt', 'ccxt.binanceusdm')} loadBook={loadBook} subscribeBook={subscribeBook} />);
    // `linear-usdt` 带得住合约条款；kinds 归成 `perp` 后就没有 settle 了。
    await captured.loadBook!('ccxt.binanceusdm', 'BTC/USDT:USDT', 'perp');
    expect(loadBook).toHaveBeenCalledWith('ccxt.binanceusdm', 'BTC/USDT:USDT', 'linear-usdt');
    captured.subscribeBook!('ccxt.binanceusdm', 'BTC/USDT:USDT', 'perp', () => {});
    expect(subscribeBook).toHaveBeenCalledWith('ccxt.binanceusdm', 'BTC/USDT:USDT', 'linear-usdt', expect.any(Function));
  } finally {
    cleanup?.();
  }
});
