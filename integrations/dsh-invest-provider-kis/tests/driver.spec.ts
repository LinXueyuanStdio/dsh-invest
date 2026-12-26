import { expect, it, vi } from 'vitest';
import type { BrokerContext, Mode } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

function fixture(mode: Mode, ...rows: Record<string, unknown>[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => {
    const value = rows.shift()!;
    return {
      status: 200,
      headers: { get: () => (value.cont === undefined ? 'D' : (value.cont as string)) },
      text: async () => JSON.stringify({ rt_cd: '0', ...value }),
    };
  });
  return {
    mode,
    credentials: { accountId: '01234567-01', appKey: 'key', appSecret: 'secret', accessToken: 'test' },
    now: () => Date.UTC(2026, 11, 8, 16),
    fetch,
  };
}
const ticket = { clientOrderId: 'a', ticker: '005930', qty: 2, price: 43000, side: 'buy' as const };
const accepted = { output: { KRX_FWDG_ORD_ORGNO: '06010', ODNO: '0000002101' } };
const cash = { output: { nrcvb_buy_qty: 3, nrcvb_buy_amt: 130000 } };
const row = {
  ord_dt: '20261209',
  odno: '0000002101',
  ord_qty: '2',
  ord_dvsn_cd: '00',
  tot_ccld_qty: '1',
  tot_ccld_amt: '42900',
  rmn_qty: '1',
  cnc_cfrm_qty: '0',
  rjct_qty: '0',
  cncl_yn: 'N',
};
const partial = { output1: [row] };
const cancel = { output1: [{ ...row, cnc_cfrm_qty: 1, rmn_qty: 0, cncl_yn: 'Y' }] };

it('paginates KRX positions and rejects incomplete responses', async () => {
  const first = {
    output1: [],
    output2: [{ dnca_tot_amt: '10', nass_amt: '60' }],
    cont: 'F',
    ctx_area_fk100: 'abc',
    ctx_area_nk100: 'next ',
  };
  const ctx = fixture('live', first, {
    output1: [{ pdno: '005930', hldg_qty: '1', ord_psbl_qty: '0', pchs_avg_pric: '50', prpr: '53' }],
    cont: 'E',
  });
  const snapshot = await driver.snapshot(ctx);
  expect(driver.ticker(snapshot.positions[0]!.ticker)).toBe('005930');
  expect(snapshot).toEqual({
    cash: 10,
    equity: 60,
    positions: [{ ticker: '005930', qty: 1, avgPrice: 50, availableQty: 0, markPrice: 53 }],
  });
  const [url, options] = ctx.fetch.mock.calls[1]!;
  expect(new URL(url).searchParams.get('CTX_AREA_NK100')).toBe('next ');
  expect(options!.headers).toMatchObject({ tr_cont: 'N', tr_id: 'TTTC8434R' });
  await expect(driver.snapshot(fixture('live', first, first))).rejects.toThrow();
  await expect(driver.snapshot(fixture('live', { ...first, cont: null }))).rejects.toThrow();
});
it('routes simulation, binds KST date and rejects cross-account or cross-mode cancellation', async () => {
  const ctx = fixture('testnet', cash, accepted, partial, partial, accepted, cancel);
  const ref = { venueOrderId: await driver.place(ctx, ticket), clientOrderId: 'a' };
  expect(ref.venueOrderId).toMatch(/\.20261209\.06010\.0000002101$/);
  const [url, options] = ctx.fetch.mock.calls[1]!;
  expect(url).toBe('https://openapivts.koreainvestment.com:29443/uapi/domestic-stock/v1/trading/order-cash');
  expect(options!.headers!.tr_id).toBe('VTTC0012U');
  expect(JSON.parse(options!.body!)).toMatchObject({ CANO: '01234567', ORD_DVSN: '00', ORD_UNPR: '43000' });
  expect(await driver.status(ctx, ref)).toEqual({ status: 'open', filledQty: 1, avgPrice: 42900 });
  await expect(driver.cancel({ ...ctx, mode: 'live' }, ref)).rejects.toThrow();
  await expect(
    driver.cancel({ ...ctx, credentials: { ...ctx.credentials, accountId: '12345678-01' } }, ref),
  ).rejects.toThrow();
  expect(await driver.cancel(ctx, ref)).toBe(true);
  expect(JSON.parse(ctx.fetch.mock.calls[4]![1]!.body!)).toMatchObject({
    ORGN_ODNO: '0000002101',
    KRX_FWDG_ORD_ORGNO: '06010',
    RVSE_CNCL_DVSN_CD: '02',
  });
});
it('checks live cancelable quantity and never retries an ambiguous submission', async () => {
  const ctx = fixture('live', accepted, partial, { output: [] });
  const ref = { venueOrderId: await driver.place(ctx, { ...ticket, side: 'sell' }), clientOrderId: 'a' };
  expect(await driver.cancel(ctx, ref)).toBe(false);
  expect(ctx.fetch.mock.calls.map(([, init]) => init?.headers?.tr_id)).toEqual(['TTTC0011U', 'TTTC0081R', 'TTTC0084R']);
  const failed = fixture('live', cash, {});
  await expect(driver.place(failed, ticket)).rejects.toThrow();
  expect(failed.fetch).toHaveBeenCalledTimes(2);
  const margin = fixture('testnet', { output: { nrcvb_buy_qty: 0, nrcvb_buy_amt: 0 } });
  await expect(driver.place(margin, ticket)).rejects.toThrow();
  expect(margin.fetch).toHaveBeenCalledTimes(1);
});

it('does not report an inconsistent fill as terminal or send a cancellation for it', async () => {
  const ctx = fixture(
    'testnet',
    accepted,
    { output1: [{ ...row, tot_ccld_qty: 2 }] },
    { output1: [{ ...row, cnc_cfrm_qty: 1 }] },
  );
  const ref = { clientOrderId: 'a', venueOrderId: await driver.place(ctx, { ...ticket, side: 'sell' }) };
  await expect(driver.status(ctx, ref)).rejects.toThrow();
  await expect(driver.cancel(ctx, ref)).rejects.toThrow();
  expect(ctx.fetch).toHaveBeenCalledTimes(3);
});
it('distinguishes insufficient cash from a trade with unknown outcome', async () => {
  const ctx = fixture('live', { output: { nrcvb_buy_amt: 100, nrcvb_buy_qty: 0 } });
  await expect(driver.place(ctx, ticket)).rejects.toMatchObject({ code: 'rejected' });
  expect(ctx.fetch).toHaveBeenCalledTimes(1);
});

it('round-trips daily cash order IDs across pages, checking KRX and the trading date', async () => {
  const open = {
    ...row,
    ord_orgno: '06010',
    ord_unpr: '43000',
    pdno: '005930',
    excg_id_dvsn_cd: 'KRX',
    sll_buy_dvsn_cd: '02',
  };
  const first = { output1: [], cont: 'F', ctx_area_fk100: 'key', ctx_area_nk100: 'next' };
  const ctx = fixture('live', cash, accepted, first, { output1: [open] });
  const venueOrderId = await driver.place(ctx, ticket);
  expect(await driver.openOrders!(ctx)).toEqual([
    {
      venueOrderId,
      ticker: '005930',
      side: 'buy',
      type: 'limit',
      qty: 2,
      price: 43000,
      filledQty: 1,
      filledNotional: 42900,
    },
  ]);
  const query = new URL(ctx.fetch.mock.calls[3]![0]).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    CANO: '01234567',
    INQR_DVSN_3: '01',
    CCLD_DVSN: '02',
    ODNO: '',
    CTX_AREA_NK100: 'next',
  });
  for (const bad of [{ ord_dt: '20261208' }, { excg_id_dvsn_cd: 'NXT' }, { ord_orgno: '' }, { cncl_yn: 'Y' }])
    await expect(driver.openOrders!(fixture('live', { output1: [{ ...open, ...bad }] }))).rejects.toThrow();
});
