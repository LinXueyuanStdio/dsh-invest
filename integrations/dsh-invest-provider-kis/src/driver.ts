import { createHash } from 'node:crypto';
import { checkHttpStatus, executionError, identifier, list, number, parseJson, record } from 'dsh-invest-broker';
import type { BrokerContext, BrokerDriver, OrderRef, Progress } from 'dsh-invest-broker';

type Params = Record<string, string>;
function ticker(value: string) {
  if (!/^\d{6}$/.test(value) || value === '000000') throw executionError('not-covered', 'Six-digit KRX code required');
  return value;
}
function account(ctx: BrokerContext) {
  const { accountId } = ctx.credentials;
  if (!accountId || !/^\d{8}-01$/.test(accountId)) throw executionError('unauthorized', 'KIS account must end in -01');
  return { CANO: accountId.slice(0, 8), ACNT_PRDT_CD: '01' };
}

async function api(ctx: BrokerContext, op: string, tr: string, fields: Params, next = false) {
  const { appKey, appSecret, accessToken } = ctx.credentials;
  if (!appKey || !appSecret || !accessToken) throw executionError('unauthorized', 'Missing KIS authorization');
  const base =
    ctx.mode === 'live' ? 'https://openapi.koreainvestment.com:9443' : 'https://openapivts.koreainvestment.com:29443';
  const data = { ...account(ctx), ...fields };
  const post = tr.endsWith('U');
  const url = base + '/uapi/domestic-stock/v1/trading/' + op + (post ? '' : '?' + new URLSearchParams(data));
  const response = await ctx.fetch(url, {
    method: post ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json; charset=utf-8',
      authorization: 'Bearer ' + accessToken,
      appkey: appKey,
      appsecret: appSecret,
      custtype: 'P',
      tr_id: (ctx.mode === 'live' ? 'T' : 'V') + tr,
      tr_cont: next ? 'N' : '',
    },
    body: post ? JSON.stringify(data) : undefined,
  });
  checkHttpStatus(response.status, 200);
  const result = record(parseJson(await response.text()));
  if (result.rt_cd !== '0') throw new Error('KIS request rejected');
  return { result, cont: response.headers?.get('tr_cont') };
}

async function pages(ctx: BrokerContext, op: string, tr: string, fields: Params) {
  const rows: Record<string, unknown>[] = [];
  const cursors = new Set<string>();
  let cursor = { CTX_AREA_FK100: '', CTX_AREA_NK100: '' };
  let summary: unknown;
  for (let page = 0; page < 50; page++) {
    const { result, cont } = await api(ctx, op, tr, { ...fields, ...cursor }, page > 0);
    rows.push(...list(op === 'inquire-psbl-rvsecncl' ? result.output : result.output1));
    if (!page) summary = result.output2;
    if (cont === 'D' || cont === 'E') return { rows, summary };
    if (cont !== 'M' && cont !== 'F') throw new Error('Incomplete KIS response');
    const fk = result.ctx_area_fk100,
      nk = result.ctx_area_nk100;
    if (typeof fk !== 'string' || typeof nk !== 'string' || !nk.trim() || cursors.has(nk))
      throw new Error('Invalid KIS cursor');
    cursors.add(nk);
    cursor = { CTX_AREA_FK100: fk, CTX_AREA_NK100: nk };
  }
  throw new Error('KIS pagination limit reached');
}

function today(ctx: BrokerContext) {
  return new Date(ctx.now() + 9 * 3600_000).toISOString().slice(0, 10).replaceAll('-', '');
}
function scope(ctx: BrokerContext) {
  return createHash('sha256')
    .update(ctx.mode + ':' + account(ctx).CANO)
    .digest('hex')
    .slice(0, 16);
}
function orderId(ctx: BrokerContext, day: string, output: unknown) {
  const row = record(output);
  const branch = identifier(row.KRX_FWDG_ORD_ORGNO ?? row.krx_fwdg_ord_orgno);
  const id = identifier(row.ODNO ?? row.odno);
  if (!/^\d{5}$/.test(branch) || !/^\d{10}$/.test(id) || /^0+$/.test(id)) throw new Error('Invalid KIS order');
  return [scope(ctx), day, branch, id].join('.');
}
function parse(ctx: BrokerContext, ref: OrderRef) {
  const match = /^([a-f0-9]{16})\.(\d{8})\.(\d{5})\.(\d{10})$/.exec(ref.venueOrderId);
  if (!match || match[1] !== scope(ctx)) throw executionError('unauthorized', 'KIS order scope mismatch');
  return { day: match[2]!, branch: match[3]!, id: match[4]! };
}
function dailyOrders(ctx: BrokerContext, day: string, id: string) {
  return pages(ctx, 'inquire-daily-ccld', 'TTC0081R', {
    INQR_STRT_DT: day,
    INQR_END_DT: day,
    SLL_BUY_DVSN_CD: '00',
    PDNO: '',
    CCLD_DVSN: id ? '00' : '02',
    INQR_DVSN: '00',
    INQR_DVSN_3: '01',
    ORD_GNO_BRNO: '',
    ODNO: id,
    INQR_DVSN_1: '',
    EXCG_ID_DVSN_CD: 'KRX',
  });
}

async function status(ctx: BrokerContext, ref: OrderRef): Promise<Progress> {
  const { id, day, branch } = parse(ctx, ref);
  const { rows } = await dailyOrders(ctx, day, id);
  const matches = rows.filter((row) => row.odno === id && row.ord_dt === day);
  if (!matches.length) return { status: 'unknown', filledQty: 0 };
  const row = matches[0]!;
  if (matches.length !== 1 || row.ord_dvsn_cd !== '00') throw new Error('Ambiguous KIS order');
  if (row.ord_orgno !== undefined && row.ord_orgno !== branch) throw new Error('KIS order branch mismatch');
  return progress(row);
}

function progress(row: Record<string, unknown>): Progress {
  const filledQty = number(row.tot_ccld_qty),
    total = number(row.ord_qty),
    remaining = number(row.rmn_qty);
  const revoked = number(row.cnc_cfrm_qty),
    rejected = number(row.rjct_qty);
  const accounted = filledQty + remaining + revoked + rejected;
  if (
    total <= 0 ||
    [total, filledQty, remaining, revoked, rejected].some((n) => !Number.isSafeInteger(n) || n < 0) ||
    accounted > total
  )
    throw executionError('unknown', 'Invalid KIS quantities');
  const amount = number(row.tot_ccld_amt);
  if (!Number.isSafeInteger(amount) || amount < 0 || (filledQty === 0 ? amount !== 0 : amount === 0))
    throw executionError('unknown', 'Invalid KIS fill amount');
  let status: Progress['status'] = 'unknown';
  if (filledQty === total) status = 'filled';
  else if (rejected === total) status = 'rejected';
  else if (revoked + filledQty === total) status = 'canceled';
  else if (accounted === total && remaining > 0 && row.cncl_yn === 'N') status = 'open';
  return { status, filledQty, avgPrice: filledQty ? amount / filledQty : undefined };
}

export const driver: BrokerDriver = {
  id: 'kis',
  label: 'Korea Investment & Securities',
  modes: ['testnet', 'live'],
  currency: 'KRW',
  priceStep: 1,
  fields: [
    { key: 'accountId', label: 'CANO-01', secret: true, required: true },
    { key: 'appKey', label: 'App key', secret: true, required: true },
    { key: 'appSecret', label: 'App secret', secret: true, required: true },
    { key: 'accessToken', label: 'Access token', secret: true, required: true },
  ],
  ticker,
  async snapshot(ctx) {
    const { rows, summary } = await pages(ctx, 'inquire-balance', 'TTC8434R', {
      AFHR_FLPR_YN: 'N',
      OFL_YN: '',
      INQR_DVSN: '02',
      UNPR_DVSN: '01',
      FUND_STTL_ICLD_YN: 'N',
      FNCG_AMT_AUTO_RDPT_YN: 'N',
      PRCS_DVSN: '00',
    });
    const totals = list(summary);
    if (totals.length !== 1) throw new Error('Missing KIS totals');
    return {
      cash: number(totals[0]!.dnca_tot_amt),
      equity: number(totals[0]!.nass_amt),
      positions: rows
        .filter((row) => number(row.hldg_qty) !== 0)
        .map((row) => ({
          ticker: ticker(identifier(row.pdno)),
          qty: number(row.hldg_qty),
          avgPrice: number(row.pchs_avg_pric),
          availableQty: number(row.ord_psbl_qty),
          markPrice: row.prpr == null || number(row.prpr) === 0 ? undefined : number(row.prpr),
        })),
    };
  },
  async openOrders(ctx) {
    const day = today(ctx);
    const { rows } = await dailyOrders(ctx, day, '');
    if (day !== today(ctx)) throw new Error('KIS trading day changed');
    return rows.map((row) => {
      const report = progress(row);
      const exchange = row.excg_id_dvsn_cd ?? row.excg_id_dvsn_Cd;
      if (
        row.ord_dt !== day ||
        exchange !== 'KRX' ||
        report.status !== 'open' ||
        (row.sll_buy_dvsn_cd !== '01' && row.sll_buy_dvsn_cd !== '02') ||
        (row.ord_dvsn_cd !== '00' && row.ord_dvsn_cd !== '01')
      )
        throw new Error('Unexpected KIS cash order');
      return {
        venueOrderId: orderId(ctx, day, { KRX_FWDG_ORD_ORGNO: row.ord_orgno, ODNO: row.odno }),
        ticker: ticker(identifier(row.pdno)),
        side: row.sll_buy_dvsn_cd === '01' ? 'sell' : 'buy',
        type: row.ord_dvsn_cd === '00' ? 'limit' : 'market',
        price: number(row.ord_unpr),
        qty: number(row.ord_qty),
        filledQty: report.filledQty,
        filledNotional: number(row.tot_ccld_amt),
      };
    });
  },
  async place(ctx, order) {
    if (!Number.isSafeInteger(order.price)) throw executionError('rejected', 'Whole KRW price required');
    const PDNO = ticker(order.ticker),
      ORD_UNPR = String(order.price);
    const buy = order.side === 'buy';
    if (buy) {
      const { result } = await api(ctx, 'inquire-psbl-order', 'TTC8908R', {
        PDNO,
        ORD_UNPR,
        ORD_DVSN: '01',
        CMA_EVLU_AMT_ICLD_YN: 'N',
        OVRS_ICLD_YN: 'N',
      });
      const cash = record(result.output);
      if (number(cash.nrcvb_buy_amt) < order.qty * order.price || number(cash.nrcvb_buy_qty) < order.qty)
        throw executionError('rejected', 'Insufficient KIS cash');
    }
    const day = today(ctx);
    const { result } = await api(ctx, 'order-cash', buy ? 'TTC0012U' : 'TTC0011U', {
      PDNO,
      ORD_UNPR,
      ORD_DVSN: '00',
      ORD_QTY: String(order.qty),
      EXCG_ID_DVSN_CD: 'KRX',
      SLL_TYPE: buy ? '' : '01',
      CNDT_PRIC: '',
    });
    return orderId(ctx, day, result.output);
  },
  status,
  async cancel(ctx, ref) {
    const { id, day, branch } = parse(ctx, ref);
    if (today(ctx) !== day) throw executionError('rejected', 'KIS order is not from today');
    const prior = await status(ctx, ref);
    if (prior.status !== 'open') return prior.status === 'canceled';
    if (ctx.mode === 'live') {
      const { rows } = await pages(ctx, 'inquire-psbl-rvsecncl', 'TTC0084R', { INQR_DVSN_1: '0', INQR_DVSN_2: '0' });
      const eligible = rows.filter(
        (row) => row.odno === id && row.excg_id_dvsn_cd === 'KRX' && number(row.psbl_qty) > 0,
      );
      if (eligible.length !== 1) return false;
    }
    if (day !== today(ctx)) throw executionError('rejected', 'KIS trading day changed');
    const { result } = await api(ctx, 'order-rvsecncl', 'TTC0013U', {
      KRX_FWDG_ORD_ORGNO: branch,
      ORGN_ODNO: id,
      ORD_DVSN: '00',
      RVSE_CNCL_DVSN_CD: '02',
      ORD_QTY: '0',
      ORD_UNPR: '0',
      QTY_ALL_ORD_YN: 'Y',
      EXCG_ID_DVSN_CD: 'KRX',
    });
    orderId(ctx, day, result.output);
    return (await status(ctx, ref)).status === 'canceled';
  },
};
