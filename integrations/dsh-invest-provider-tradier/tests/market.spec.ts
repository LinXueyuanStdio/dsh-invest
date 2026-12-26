import { expect, it, vi } from 'vitest';
import type { EgressPort, InvestHostCtx, ProviderConfigBackend, VenueManifest } from 'dsh-invest';
import { apply } from '../src/index.ts';

function setup() {
  let venue!: VenueManifest, config!: ProviderConfigBackend;
  const keys = new Map<string, string>();
  const remove = vi.fn(),
    dispose = vi.fn();
  let stop!: () => void;
  apply({
    effect(start: () => () => void) {
      stop = start();
    },
    invest: {
      credentials: {
        resolve: async (key: string) => ({ value: keys.get(key) }),
        set: async (key: string, value: string) => keys.set(key, value),
      },
      provideProviderConfig(backend: ProviderConfigBackend) {
        config = backend;
        return remove;
      },
      provideVenues(entries: VenueManifest[]) {
        venue = entries[0]!;
        return dispose;
      },
    },
  } as unknown as InvestHostCtx);
  const fetchJson = vi.fn<EgressPort['fetchJson']>();
  return { venue, config, port: { fetchJson }, stop, remove, dispose };
}

it('requires the dedicated production token and does not follow a redirect with it', async () => {
  const { venue, config, port, stop, remove, dispose } = setup();
  const quote = venue.facets.quote!;
  const target = { venue: 'tradier', ticker: 'IBM' };
  await expect(quote.quote([target], port)).rejects.toThrow();
  expect(port.fetchJson).not.toHaveBeenCalled();
  await config.write({ token: 'test-key' });
  port.fetchJson.mockResolvedValueOnce({
    status: 200,
    body: { quotes: { quote: { symbol: 'IBM', last: 11, prevclose: 10, trade_date: 1700000000000, volume: 15 } } },
  });
  const missing = { ...target, ticker: 'BAD!' };
  expect(await quote.quote([target, missing], port)).toMatchObject({
    rows: [{ ...target, price: 11, prevClose: 10, volume: 15, timestamp: 1700000000000 }],
    missing: [missing],
  });
  expect(port.fetchJson).toHaveBeenCalledWith(
    'https://api.tradier.com/v1/markets/quotes?symbols=IBM',
    expect.objectContaining({
      redirect: 'manual',
      headers: expect.objectContaining({ Authorization: 'Bearer test-key' }),
    }),
  );
  stop();
  expect(remove).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
});

it('checks adjusted daily bars, sorts and bounds history, rejects duplicate dates', async () => {
  const { venue, config, port } = setup();
  await config.write({ token: 'test-key' });
  const history = venue.facets.history!;
  const series = { venue: 'tradier', family: 'stock', symbol: 'IBM', timeframe: '1d', adjust: 'qfq' } as const;
  const from = Date.parse('2025-01-02'),
    to = Date.parse('2025-01-03');
  const row = { date: '2025-01-02', open: 1, low: 1, high: 2, close: 2, volume: 10 };
  port.fetchJson.mockResolvedValueOnce({
    status: 200,
    body: { history: { day: [{ ...row, date: '2025-01-03' }, row] } },
  });
  await expect(history.fetch({ series, from, to, limit: 1 }, port)).resolves.toMatchObject({
    bars: [{ eventTime: to, close: 2 }],
  });
  await expect(history.fetch({ series: { ...series, adjust: 'none' } }, port)).rejects.toThrow();
  port.fetchJson.mockResolvedValueOnce({ status: 200, body: { history: { day: [row, row] } } });
  await expect(history.fetch({ series, from, to }, port)).rejects.toThrow();
});

it('matches paper trades against host daily bars and restores the position without brokerage access', async () => {
  const { venue } = setup();
  const create = venue.facets.execution!.create!;
  const bar = vi.fn(async () => ({ at: 100, open: 10, high: 10, low: 10, close: 10 }));
  const scope = {
    root: '',
    now: () => 100,
    egress: async (): Promise<never> => {
      throw Error('unexpected trading request');
    },
    credentialStore: (): never => {
      throw Error('unexpected credentials');
    },
    paper: { bar, instrument: async () => undefined, funding: async () => [], session: async () => ({ open: true }) },
  };
  const paper = create('paper', scope);
  const account = {
    id: 'a',
    label: 'Paper',
    executorId: paper.id,
    mode: 'paper' as const,
    balance: 1000,
    defaultRiskRuleId: 'default',
    createdAt: 1,
    updatedAt: 1,
  };
  const instrument = { venue: 'tradier', market: 'stock', ticker: 'IBM' };
  await expect(
    paper.place(
      {
        clientOrderId: 'p',
        executorSessionId: 's',
        accountId: 'a',
        basis: 'test',
        instrument,
        side: 'buy',
        type: 'market',
        qty: 2,
        referencePrice: 10,
      },
      account,
    ),
  ).resolves.toMatchObject({ qty: 2, price: 10 });
  expect(bar).toHaveBeenCalledWith(expect.objectContaining({ venue: 'tradier', timeframe: '1d', ticker: 'IBM' }));
  const restored = create('paper', scope);
  restored.restoreState!('s', paper.readState!('s'));
  expect((await restored.snapshotExecutorSession!(account, 's')).positions).toMatchObject([{ qty: 2, markPrice: 10 }]);
});
