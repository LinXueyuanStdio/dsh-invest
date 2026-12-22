/**
 * Futu OpenD 原生交易：交易协议编解码 + `TradingExecutor`。
 *
 * 只走本机 OpenD 的 WebSocket（无运行期依赖、无 API Key）。`testnet` 对应
 * `TrdEnv_Simulate=0`，`live` 对应 `TrdEnv_Real=1`。账户解锁由用户在 OpenD 里
 * 完成——这里**不保存交易密码，也不调用 `Trd_UnlockTrade`**。
 *
 * 核心的交易账户只有 `id` / `label` / `market` 等通用字段。适配器为每个
 * `TrdAcc × trdMarketAuthList` 生成一张账户卡，并把选择写进 `TradingAccount.market`
 * 的 `hk-<accID>` / `us-<accID>` / `cn-<accID>` token；没有 token 的手工账户用
 * 凭据里的 `accId` / `trdMarket`，两者都没有时按 `Trd_GetAccList` 自动选。
 *
 * @module dsh-invest-provider-futu/host/trade
 */

import type {
  CredentialField,
  CredentialTarget,
  ExecutionMode,
  HoldingView,
  OrderForm,
  OrderIntent,
  OrderModification,
  OrderStatusView,
  OrderType,
  ProviderCredentials,
  RestingOrder,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';

type OrderSide = OrderIntent['side'];
type OrderEntryType = NonNullable<RestingOrder['entryType']>;
type TimeInForce = NonNullable<OrderIntent['timeInForce']>;
import {
  CMD_GET_ACC_LIST,
  CMD_GET_FUNDS,
  CMD_GET_HISTORY_ORDER_LIST,
  CMD_GET_ORDER_LIST,
  CMD_GET_POSITION_LIST,
  CMD_MODIFY_ORDER,
  CMD_PLACE_ORDER,
  CMD_SUB_ACC_PUSH,
  CMD_UPDATE_ORDER,
  CMD_UPDATE_ORDER_FILL,
  DEFAULT_WS_URL,
  FUTU_CREDENTIAL_FIELDS,
  SOURCE_ID,
} from '../shared/descriptor.ts';
import { createFutuClient, FutuError, type FutuClient, type FutuPushFrame } from './client.ts';
import { Writer, allBytesOf, bytesField, doubleField, fieldsOf, numberField, textOf, uint64Field, type Field } from './proto.ts';
import { futuSymbolOf, type FutuMarket, type FutuSymbol } from './symbol.ts';
import { localTimeOf } from './time.ts';
import type { FutuOpenWebSocket } from './socket.ts';

/* ── 协议枚举（Trd_Common.proto） ─────────────────────────────────────── */

export const TRD_ENV = { testnet: 0, live: 1 } as const;
export const TRD_MARKET = { HK: 1, US: 2, CN: 3, HKCC: 4 } as const;

/** `TrdSecMarket`：A 股要区分沪深。 */
export const TRD_SEC_MARKET = { HK: 1, US: 2, SH: 31, SZ: 32 } as const;

export const FUTU_ORDER_TYPE = {
  Normal: 1,
  Market: 2,
  Stop: 10,
  StopLimit: 11,
  MarketifTouched: 12,
  LimitifTouched: 13,
  TrailingStop: 14,
  TrailingStopLimit: 15,
} as const;

export const FUTU_TIME_IN_FORCE = { DAY: 0, GTC: 1, IOC: 2, GTD: 3 } as const;
export const FUTU_TRAIL_TYPE = { Unknown: 0, Ratio: 1, Amount: 2 } as const;
export const FUTU_MODIFY_OP = { Unknown: 0, Normal: 1, Cancel: 2, Disable: 3, Enable: 4, Delete: 5 } as const;



/* ── 执行面错误（核心只认这五个码） ──────────────────────────────────── */

export type ExecutionErrorCode = 'unauthorized' | 'not-covered' | 'rejected' | 'venue-error' | 'unknown';

export class FutuExecutionError extends Error {
  readonly code: ExecutionErrorCode;

  constructor(code: ExecutionErrorCode, message: string) {
    super(message);
    this.name = 'FutuExecutionError';
    this.code = code;
  }
}

export function executionError(code: ExecutionErrorCode, message: string): FutuExecutionError {
  return new FutuExecutionError(code, message);
}

export class FutuProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FutuProtocolError';
  }
}

/** 解锁交易、登录过期、交易权限等都要让用户去 OpenD 处理。 */
export function isUnlockMessage(message: string): boolean {
  return /解锁|锁定|交易密码|未登录|登录失败|登录已过期|登录失效|无交易权限|没有交易权限|权限不足|账号.*冻结|account.*lock|unlock/i.test(message);
}

function mappedError(error: unknown, place = false): Error {
  if (error instanceof FutuExecutionError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (isUnlockMessage(message)) return executionError('unauthorized', '请检查 OpenD 登录、交易解锁与账户权限');
  if (error instanceof FutuProtocolError) return executionError('venue-error', error.message);
  const reason = error instanceof FutuError ? 'OpenD 请求失败 (' + (error.errCode ?? error.retType ?? 'unknown') + ')' : 'OpenD 连接或数据异常';
  if (error instanceof FutuError) {
    if (error.notCovered) return executionError('not-covered', reason);
    if (place && (error.retType === -1 || error.retType === -500)) return executionError('rejected', reason);
    return executionError('venue-error', reason);
  }
  return executionError('venue-error', reason);
}

/* ── 账户 / 资金 / 持仓 / 订单行 ──────────────────────────────────────── */

export interface FutuAccount {
  readonly trdEnv: number;
  readonly accId: bigint;
  readonly trdMarkets: readonly number[];
  readonly accType?: number;
  readonly simAccType?: number;
  readonly accStatus?: number;
  readonly cardNum?: string;
  readonly uniCardNum?: string;
}

export interface FutuCashInfo {
  readonly currency?: number;
  readonly cash?: number;
  readonly availableBalance?: number;
  readonly netCashPower?: number;
}

export interface FutuFunds {
  readonly power?: number;
  readonly totalAssets: number;
  readonly cash: number;
  readonly marketVal?: number;
  readonly frozenCash?: number;
  readonly avlWithdrawalCash?: number;
  readonly currency?: number;
  readonly availableFunds?: number;
  readonly unrealizedPL?: number;
  readonly realizedPL?: number;
  readonly margin?: number;
  readonly maintenanceMargin?: number;
  readonly cashInfos: readonly FutuCashInfo[];
}

export interface FutuPosition {
  readonly positionId?: bigint;
  readonly positionSide?: number;
  readonly code: string;
  readonly name?: string;
  readonly qty: number;
  readonly canSellQty: number;
  readonly price: number;
  readonly costPrice?: number;
  readonly val: number;
  readonly plVal?: number;
  readonly secMarket?: number;
  readonly trdMarket?: number;
  readonly currency?: number;
  readonly dilutedCostPrice?: number;
  readonly averageCostPrice?: number;
  readonly tdBuyQty?: number;
}

export interface FutuOrder {
  readonly trdSide: number;
  readonly orderType: number;
  readonly orderStatus: number;
  readonly orderId: bigint;
  readonly orderIdEx?: string;
  readonly code: string;
  readonly name?: string;
  readonly qty: number;
  readonly price?: number;
  readonly createTime?: string;
  readonly updateTime?: string;
  readonly fillQty: number;
  readonly fillAvgPrice?: number;
  readonly lastErrMsg?: string;
  readonly secMarket?: number;
  readonly createTimestamp?: number;
  readonly updateTimestamp?: number;
  readonly remark?: string;
  readonly timeInForce?: number;
  readonly auxPrice?: number;
  readonly trailType?: number;
  readonly trailValue?: number;
  readonly trdMarket?: number;
}

export interface FutuOrderFill {
  readonly fillId: bigint;
  readonly orderId?: bigint;
  readonly orderIdEx?: string;
  readonly trdSide: number;
  readonly code: string;
  readonly qty: number;
  readonly price: number;
  readonly createTime?: string;
  readonly createTimestamp?: number;
  readonly secMarket?: number;
  readonly trdMarket?: number;
  readonly status?: number;
}

function numbersOf(fields: readonly Field[], field: number): number[] {
  return fields
    .filter((entry) => entry.field === field && entry.wire === 0)
    .map((entry) => (typeof entry.value === 'number' ? entry.value : Number.NaN))
    .filter((value) => Number.isFinite(value));
}

function suffixOfSecMarket(value: number | undefined): FutuMarket | undefined {
  if (value === TRD_SEC_MARKET.HK) return 'HK';
  if (value === TRD_SEC_MARKET.US) return 'US';
  if (value === TRD_SEC_MARKET.SH) return 'SH';
  if (value === TRD_SEC_MARKET.SZ) return 'SZ';
  return undefined;
}

function suffixOfTrdMarket(value: number | undefined, code: string): FutuMarket | undefined {
  if (value === TRD_MARKET.HK) return 'HK';
  if (value === TRD_MARKET.US) return 'US';
  if (value === TRD_MARKET.CN || value === TRD_MARKET.HKCC) return /^[69]/.test(code) ? 'SH' : 'SZ';
  return undefined;
}

function timezoneOfTrdMarket(value: number): string {
  if (value === TRD_MARKET.HK) return 'Asia/Hong_Kong';
  if (value === TRD_MARKET.US) return 'America/New_York';
  return 'Asia/Shanghai';
}

export function trdMarketOfSymbol(symbol: FutuSymbol): number {
  if (symbol.market === 'HK') return TRD_MARKET.HK;
  if (symbol.market === 'US') return TRD_MARKET.US;
  return TRD_MARKET.CN;
}

export function secMarketOfSymbol(symbol: FutuSymbol): number {
  if (symbol.market === 'HK') return TRD_SEC_MARKET.HK;
  if (symbol.market === 'US') return TRD_SEC_MARKET.US;
  return symbol.market === 'SH' ? TRD_SEC_MARKET.SH : TRD_SEC_MARKET.SZ;
}

export function trdEnvOfMode(mode: ExecutionMode): number {
  if (mode === 'testnet') return TRD_ENV.testnet;
  if (mode === 'live') return TRD_ENV.live;
  throw executionError('rejected', 'futu-native-executor-does-not-handle-paper');
}

/** Futu 要求港股代码 5 位、A 股 6 位（补前导零）；美股原样。 */
export function tradeCodeOf(symbol: FutuSymbol): string {
  if (symbol.market === 'HK' && /^\d+$/.test(symbol.code)) return symbol.code.padStart(5, '0');
  if ((symbol.market === 'SH' || symbol.market === 'SZ') && /^\d+$/.test(symbol.code)) return symbol.code.padStart(6, '0');
  return symbol.code;
}

export function parseTrdMarket(text: string | undefined): number | undefined {
  const value = text?.trim().toUpperCase();
  if (value === undefined || value === '') return undefined;
  if (value === 'HK' || value === '1') return TRD_MARKET.HK;
  if (value === 'US' || value === '2') return TRD_MARKET.US;
  if (value === 'HKCC' || value === '4') return TRD_MARKET.HKCC;
  if (value === 'CN' || value === '3') return TRD_MARKET.CN;
  return undefined;
}

/** 适配器账户卡写进 `TradingAccount.market` 的 token，例如 `hk-9012345`。 */
export function futuAccountMarketToken(trdMarket: number, accId: bigint): string {
  const prefix = trdMarket === TRD_MARKET.HK ? 'hk' : trdMarket === TRD_MARKET.US ? 'us' : trdMarket === TRD_MARKET.HKCC ? 'hkcc' : 'cn';
  return `${prefix}-${accId.toString()}`;
}

export function parseFutuAccountMarketToken(market: string | undefined): { readonly accId: bigint; readonly trdMarket: number } | undefined {
  if (market === undefined) return undefined;
  const match = /^(hk|us|cn|hkcc)-(\d+)$/i.exec(market.trim());
  if (match === null) return undefined;
  const prefix = match[1]!.toLowerCase();
  const trdMarket = prefix === 'hk' ? TRD_MARKET.HK : prefix === 'us' ? TRD_MARKET.US : prefix === 'hkcc' ? TRD_MARKET.HKCC : TRD_MARKET.CN;
  return { accId: BigInt(match[2]!), trdMarket };
}

function decodeTrdAcc(raw: Uint8Array): FutuAccount {
  const fields = fieldsOf(raw);
  const trdEnv = numberField(fields, 1);
  const accId = uint64Field(fields, 2);
  if (trdEnv === undefined || accId === undefined) throw new FutuProtocolError('TrdAcc 缺少 trdEnv / accID');
  const accType = numberField(fields, 4);
  const simAccType = numberField(fields, 7);
  const accStatus = numberField(fields, 9);
  const cardNum = textOf(bytesField(fields, 5));
  const uniCardNum = textOf(bytesField(fields, 8));
  return {
    trdEnv,
    accId,
    trdMarkets: numbersOf(fields, 3),
    ...(accType === undefined ? {} : { accType }),
    ...(simAccType === undefined ? {} : { simAccType }),
    ...(accStatus === undefined ? {} : { accStatus }),
    ...(cardNum === undefined ? {} : { cardNum }),
    ...(uniCardNum === undefined ? {} : { uniCardNum }),
  };
}

/** `Trd_GetAccList.Response` → 账户列表。 */
export function decodeAccListResponse(fields: readonly Field[]): readonly FutuAccount[] {
  const s2c = bytesField(fields, 4);
  if (s2c === undefined) throw new FutuProtocolError('Trd_GetAccList 响应缺少 s2c');
  return allBytesOf(fieldsOf(s2c), 1).map(decodeTrdAcc);
}

function decodeCashInfo(raw: Uint8Array): FutuCashInfo {
  const fields = fieldsOf(raw);
  const currency = numberField(fields, 1);
  const cash = doubleField(fields, 2);
  const availableBalance = doubleField(fields, 3);
  const netCashPower = doubleField(fields, 4);
  return {
    ...(currency === undefined ? {} : { currency }),
    ...(cash === undefined ? {} : { cash }),
    ...(availableBalance === undefined ? {} : { availableBalance }),
    ...(netCashPower === undefined ? {} : { netCashPower }),
  };
}

function decodeFunds(raw: Uint8Array): FutuFunds {
  const fields = fieldsOf(raw);
  const totalAssets = doubleField(fields, 2);
  const cash = doubleField(fields, 3);
  if (totalAssets === undefined || cash === undefined || !Number.isFinite(totalAssets) || !Number.isFinite(cash)) throw new FutuProtocolError('Funds 缺少 totalAssets / cash');
  const power = doubleField(fields, 1);
  const marketVal = doubleField(fields, 4);
  const frozenCash = doubleField(fields, 5);
  const avlWithdrawalCash = doubleField(fields, 7);
  const currency = numberField(fields, 8);
  const availableFunds = doubleField(fields, 9);
  const unrealizedPL = doubleField(fields, 10);
  const realizedPL = doubleField(fields, 11);
  const margin = doubleField(fields, 13);
  const maintenanceMargin = doubleField(fields, 14);
  const cashInfos = allBytesOf(fields, 15).map(decodeCashInfo);
  return {
    totalAssets,
    cash,
    ...(power === undefined ? {} : { power }),
    ...(marketVal === undefined ? {} : { marketVal }),
    ...(frozenCash === undefined ? {} : { frozenCash }),
    ...(avlWithdrawalCash === undefined ? {} : { avlWithdrawalCash }),
    ...(currency === undefined ? {} : { currency }),
    ...(availableFunds === undefined ? {} : { availableFunds }),
    ...(unrealizedPL === undefined ? {} : { unrealizedPL }),
    ...(realizedPL === undefined ? {} : { realizedPL }),
    ...(margin === undefined ? {} : { margin }),
    ...(maintenanceMargin === undefined ? {} : { maintenanceMargin }),
    cashInfos,
  };
}

/** `Trd_GetFunds.Response` → 主币种资金。多币种 `cashInfoList` 只取一项，不跨币种求和。 */
export function decodeFundsResponse(fields: readonly Field[]): FutuFunds {
  const s2c = bytesField(fields, 4);
  if (s2c === undefined) throw new FutuProtocolError('Trd_GetFunds 响应缺少 s2c');
  const raw = bytesField(fieldsOf(s2c), 2);
  if (raw === undefined) throw new FutuProtocolError('Trd_GetFunds 响应缺少 funds');
  return decodeFunds(raw);
}

function decodePosition(raw: Uint8Array): FutuPosition {
  const fields = fieldsOf(raw);
  const code = textOf(bytesField(fields, 3))?.trim();
  const qty = doubleField(fields, 5);
  if (code === undefined || code === '' || qty === undefined) throw new FutuProtocolError('Position 缺少 code / qty');
  const positionId = uint64Field(fields, 1);
  const positionSide = numberField(fields, 2);
  const name = textOf(bytesField(fields, 4));
  const canSellQty = doubleField(fields, 6);
  const price = doubleField(fields, 7);
  const costPrice = doubleField(fields, 8);
  const val = doubleField(fields, 9);
  if (val === undefined || price === undefined || canSellQty === undefined || (positionSide !== 0 && positionSide !== 1)
    || ![qty, canSellQty, price, val].every(Number.isFinite)) throw new FutuProtocolError('Position 缺少有效数量、方向、市值或价格');
  const plVal = doubleField(fields, 10);
  const secMarket = numberField(fields, 12);
  const trdMarket = numberField(fields, 31);
  const currency = numberField(fields, 30);
  const dilutedCostPrice = doubleField(fields, 32);
  const averageCostPrice = doubleField(fields, 33);
  const tdBuyQty = doubleField(fields, 24);
  return {
    code,
    qty,
    canSellQty,
    price,
    val,
    ...(positionId === undefined ? {} : { positionId }),
    ...(positionSide === undefined ? {} : { positionSide }),
    ...(name === undefined || name === '' ? {} : { name }),
    ...(costPrice === undefined ? {} : { costPrice }),
    ...(plVal === undefined ? {} : { plVal }),
    ...(secMarket === undefined ? {} : { secMarket }),
    ...(trdMarket === undefined ? {} : { trdMarket }),
    ...(currency === undefined ? {} : { currency }),
    ...(dilutedCostPrice === undefined ? {} : { dilutedCostPrice }),
    ...(averageCostPrice === undefined ? {} : { averageCostPrice }),
    ...(tdBuyQty === undefined ? {} : { tdBuyQty }),
  };
}

/** `Trd_GetPositionList.Response` → 持仓列表。 */
export function decodePositionListResponse(fields: readonly Field[]): readonly FutuPosition[] {
  const s2c = bytesField(fields, 4);
  if (s2c === undefined) throw new FutuProtocolError('Trd_GetPositionList 响应缺少 s2c');
  return allBytesOf(fieldsOf(s2c), 2).map(decodePosition);
}

function decodeOrder(raw: Uint8Array): FutuOrder {
  const fields = fieldsOf(raw);
  const orderId = uint64Field(fields, 4);
  const trdSide = numberField(fields, 1);
  const orderType = numberField(fields, 2);
  const orderStatus = numberField(fields, 3);
  const code = textOf(bytesField(fields, 6))?.trim();
  const qty = doubleField(fields, 8);
  if (orderId === undefined || trdSide === undefined || orderType === undefined || orderStatus === undefined
    || code === undefined || code === '' || qty === undefined) {
    throw new FutuProtocolError('Order 缺少必填字段');
  }
  const orderIdEx = textOf(bytesField(fields, 5));
  const name = textOf(bytesField(fields, 7));
  const price = doubleField(fields, 9);
  const createTime = textOf(bytesField(fields, 10));
  const updateTime = textOf(bytesField(fields, 11));
  const fillQty = doubleField(fields, 12) ?? 0;
  const fillAvgPrice = doubleField(fields, 13);
  const lastErrMsg = textOf(bytesField(fields, 14));
  const secMarket = numberField(fields, 15);
  const createTimestamp = doubleField(fields, 16);
  const updateTimestamp = doubleField(fields, 17);
  const remark = textOf(bytesField(fields, 18));
  const timeInForce = numberField(fields, 19);
  const auxPrice = doubleField(fields, 21);
  const trailType = numberField(fields, 22);
  const trailValue = doubleField(fields, 23);
  const trdMarket = numberField(fields, 26);
  return {
    trdSide,
    orderType,
    orderStatus,
    orderId,
    code,
    qty,
    fillQty,
    ...(orderIdEx === undefined ? {} : { orderIdEx }),
    ...(name === undefined || name === '' ? {} : { name }),
    ...(price === undefined ? {} : { price }),
    ...(createTime === undefined ? {} : { createTime }),
    ...(updateTime === undefined ? {} : { updateTime }),
    ...(fillAvgPrice === undefined ? {} : { fillAvgPrice }),
    ...(lastErrMsg === undefined ? {} : { lastErrMsg }),
    ...(secMarket === undefined ? {} : { secMarket }),
    ...(createTimestamp === undefined ? {} : { createTimestamp }),
    ...(updateTimestamp === undefined ? {} : { updateTimestamp }),
    ...(remark === undefined ? {} : { remark }),
    ...(timeInForce === undefined ? {} : { timeInForce }),
    ...(auxPrice === undefined ? {} : { auxPrice }),
    ...(trailType === undefined ? {} : { trailType }),
    ...(trailValue === undefined ? {} : { trailValue }),
    ...(trdMarket === undefined ? {} : { trdMarket }),
  };
}

/** 单条 `Trd_Common.Order`。 */
export function decodeOrderFields(raw: Uint8Array): FutuOrder {
  return decodeOrder(raw);
}

/** `Trd_GetOrderList` / history 的 Response → 订单列表。 */
export function decodeOrderListResponse(fields: readonly Field[]): readonly FutuOrder[] {
  const s2c = bytesField(fields, 4);
  if (s2c === undefined) throw new FutuProtocolError('Trd_GetOrderList 响应缺少 s2c');
  return allBytesOf(fieldsOf(s2c), 2).map(decodeOrder);
}

function decodeOrderFill(raw: Uint8Array): FutuOrderFill {
  const fields = fieldsOf(raw);
  const fillId = uint64Field(fields, 2);
  const trdSide = numberField(fields, 1);
  const code = textOf(bytesField(fields, 6))?.trim();
  const qty = doubleField(fields, 8);
  const price = doubleField(fields, 9);
  if (fillId === undefined || trdSide === undefined || code === undefined || code === '' || qty === undefined || price === undefined) {
    throw new FutuProtocolError('OrderFill 缺少必填字段');
  }
  const orderId = uint64Field(fields, 4);
  const orderIdEx = textOf(bytesField(fields, 5));
  const createTime = textOf(bytesField(fields, 10));
  const secMarket = numberField(fields, 13);
  const createTimestamp = doubleField(fields, 14);
  const status = numberField(fields, 16);
  const trdMarket = numberField(fields, 17);
  return {
    fillId,
    trdSide,
    code,
    qty,
    price,
    ...(orderId === undefined ? {} : { orderId }),
    ...(orderIdEx === undefined ? {} : { orderIdEx }),
    ...(createTime === undefined ? {} : { createTime }),
    ...(secMarket === undefined ? {} : { secMarket }),
    ...(createTimestamp === undefined ? {} : { createTimestamp }),
    ...(status === undefined ? {} : { status }),
    ...(trdMarket === undefined ? {} : { trdMarket }),
  };
}

/** 推送 `Trd_UpdateOrder`（cmd 2208）里的 Order。 */
export function updateOrderOf(fields: readonly Field[]): FutuOrder | undefined {
  const s2c = bytesField(fields, 4);
  if (s2c === undefined) return undefined;
  const raw = bytesField(fieldsOf(s2c), 2);
  if (raw === undefined) return undefined;
  try { return decodeOrder(raw); } catch { return undefined; }
}

/** 推送 `Trd_UpdateOrderFill`（cmd 2218）里的 OrderFill。 */
export function updateOrderFillOf(fields: readonly Field[]): FutuOrderFill | undefined {
  const s2c = bytesField(fields, 4);
  if (s2c === undefined) return undefined;
  const raw = bytesField(fieldsOf(s2c), 2);
  if (raw === undefined) return undefined;
  try { return decodeOrderFill(raw); } catch { return undefined; }
}

/** Futu OrderStatus → 核心 `OrderStatusView.status`。认不出的不猜成交。 */
export function orderStatusOf(value: number): OrderStatusView['status'] {
  switch (value) {
    case 0: // Unsubmitted
    case 1: // WaitingSubmit
    case 2: // Submitting
    case 5: // Submitted
      return 'open';
    case 3: // SubmitFailed
    case 21: // Failed
      return 'rejected';
    case 4: // TimeOut
    case -1: // Unknown
    case 24: // FillCancelled
      return 'unknown';
    case 10: // Filled_Part
    case 12: // Cancelling_Part
      return 'partial';
    case 11: // Filled_All
      return 'filled';
    case 13: // Cancelling_All
      return 'open';
    case 14: // Cancelled_Part
    case 15: // Cancelled_All
    case 23: // Deleted
      return 'canceled';
    case 22: // Disabled
      return 'expired';
    default:
      return 'unknown';
  }
}

export function isTerminalStatus(status: OrderStatusView['status']): boolean {
  return status === 'filled' || status === 'canceled' || status === 'expired' || status === 'rejected';
}

function sideOfTrdSide(value: number): OrderSide | undefined {
  if (value === 1 || value === 4) return 'buy';
  if (value === 2 || value === 3) return 'sell';
  return undefined;
}

function millisOf(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value < 1e12 ? value * 1000 : value);
}

function filledNotionalOf(order: FutuOrder): number {
  if (order.fillQty <= 0) return 0;
  const price = order.fillAvgPrice !== undefined && order.fillAvgPrice > 0 ? order.fillAvgPrice : order.price;
  return price === undefined ? 0 : order.fillQty * price;
}

export function orderStatusViewOf(order: FutuOrder): OrderStatusView {
  return {
    status: orderStatusOf(order.orderStatus),
    filledQty: order.fillQty,
    filledNotional: filledNotionalOf(order),
    venueOrderId: order.orderId.toString(),
  };
}

/** 订单代码 + secMarket/trdMarket → 行情侧的 `700.HK` / `AAPL.US` 写法。 */
export function tickerOfOrder(order: FutuOrder, fallbackTrdMarket?: number): string | undefined {
  const suffix = suffixOfSecMarket(order.secMarket)
    ?? suffixOfTrdMarket(order.trdMarket ?? fallbackTrdMarket, order.code);
  return suffix === undefined ? undefined : `${order.code}.${suffix}`;
}

export function tickerOfPosition(position: FutuPosition, fallbackTrdMarket?: number): string | undefined {
  const suffix = suffixOfSecMarket(position.secMarket)
    ?? suffixOfTrdMarket(position.trdMarket ?? fallbackTrdMarket, position.code);
  return suffix === undefined ? undefined : `${position.code}.${suffix}`;
}

/** 核心挂单行（`OpenOrderView` 的运行时约定：`id` / `clientOrderId` 两个 id 都要带）。 */
export function openOrderRowOf(order: FutuOrder, fallbackTrdMarket?: number): Record<string, unknown> | undefined {
  const status = orderStatusOf(order.orderStatus);
  if (isTerminalStatus(status)) return undefined;
  const side = sideOfTrdSide(order.trdSide);
  const ticker = tickerOfOrder(order, fallbackTrdMarket);
  const marketOrder = order.orderType === FUTU_ORDER_TYPE.Market
    || order.orderType === FUTU_ORDER_TYPE.Stop
    || order.orderType === FUTU_ORDER_TYPE.MarketifTouched
    || order.orderType === FUTU_ORDER_TYPE.TrailingStop;
  const venueOrderId = order.orderId.toString();
  const clientOrderId = order.remark !== undefined && order.remark !== '' ? order.remark : venueOrderId;
  return {
    clientOrderId,
    id: venueOrderId,
    venueOrderId,
    ...(ticker === undefined ? {} : { instrument: { venue: SOURCE_ID, ticker, market: 'stock' } }),
    ...(side === undefined ? {} : { side }),
    qty: order.qty,
    ...(order.price === undefined ? {} : { price: order.price }),
    filledQty: order.fillQty,
    status,
    type: (marketOrder ? 'market' : 'limit') satisfies OrderType,
    ...(order.auxPrice === undefined ? {} : { triggerPrice: order.auxPrice }),
  };
}

/* ── 请求编码 ─────────────────────────────────────────────────────────── */

export interface FutuTrdHeader {
  readonly trdEnv: number;
  readonly accId: bigint;
  readonly trdMarket: number;
}

export function encodeTrdHeader(header: FutuTrdHeader): Uint8Array {
  return new Writer().int(1, header.trdEnv).int(2, header.accId).int(3, header.trdMarket).finish();
}

/** `Common.PacketID`：connID 来自 InitConnect，serialNo 每条连接从 1 递增。 */
export function encodePacketId(packet: { readonly connId: bigint; readonly serialNo: number }): Uint8Array {
  return new Writer().int(1, packet.connId).int(2, packet.serialNo).finish();
}

export function encodeGetAccListC2S(): Uint8Array {
  // OpenSecTradeContext 请求证券账户及综合账户。
  return new Writer().int(1, 0).int(2, 1).int(3, 1).finish();
}

export function encodeSubAccPushC2S(accIds: readonly bigint[]): Uint8Array {
  const writer = new Writer();
  for (const accId of accIds) writer.int(1, accId);
  return writer.finish();
}

export function encodeHeaderRequest(header: FutuTrdHeader): Uint8Array {
  return new Writer().bytes(1, encodeTrdHeader(header)).finish();
}

export function encodeHistoryOrderListC2S(header: FutuTrdHeader, beginTime: string, endTime: string): Uint8Array {
  const filter = new Writer().string(3, beginTime).string(4, endTime).finish();
  return new Writer().bytes(1, encodeTrdHeader(header)).bytes(2, filter).finish();
}

export interface FutuPlaceOrderInput {
  readonly packet: { readonly connId: bigint; readonly serialNo: number };
  readonly header: FutuTrdHeader;
  readonly side: OrderSide;
  readonly orderType: number;
  readonly code: string;
  readonly qty: number;
  readonly price?: number;
  readonly secMarket?: number;
  readonly remark?: string;
  readonly timeInForce?: number;
  readonly auxPrice?: number;
  readonly trailType?: number;
  readonly trailValue?: number;
}

/** `Trd_PlaceOrder.C2S`；field 1 必须是 PacketID。 */
export function encodePlaceOrderC2S(input: FutuPlaceOrderInput): Uint8Array {
  const writer = new Writer()
    .bytes(1, encodePacketId(input.packet))
    .bytes(2, encodeTrdHeader(input.header))
    .int(3, input.side === 'buy' ? 1 : 2)
    .int(4, input.orderType)
    .string(5, input.code)
    .double(6, input.qty);
  if (input.price !== undefined) writer.double(7, input.price);
  if (input.secMarket !== undefined) writer.int(10, input.secMarket);
  if (input.remark !== undefined) writer.string(11, input.remark);
  if (input.timeInForce !== undefined) writer.int(12, input.timeInForce);
  if (input.auxPrice !== undefined) writer.double(14, input.auxPrice);
  if (input.trailType !== undefined) writer.int(15, input.trailType);
  if (input.trailValue !== undefined) writer.double(16, input.trailValue);
  return writer.finish();
}

/** `Trd_ModifyOrder.C2S`；field 1 必须是 PacketID。 */
export function encodeModifyOrderC2S(input: {
  readonly packet: { readonly connId: bigint; readonly serialNo: number };
  readonly header: FutuTrdHeader;
  readonly orderId: bigint;
  readonly modifyOrderOp: number;
  readonly qty?: number;
  readonly price?: number;
  readonly auxPrice?: number;
}): Uint8Array {
  const writer = new Writer()
    .bytes(1, encodePacketId(input.packet))
    .bytes(2, encodeTrdHeader(input.header))
    .int(3, input.orderId)
    .int(4, input.modifyOrderOp);
  if (input.qty !== undefined) writer.double(8, input.qty);
  if (input.price !== undefined) writer.double(9, input.price);
  if (input.auxPrice !== undefined) writer.double(12, input.auxPrice);
  return writer.finish();
}

/* ── 订单意图 → Futu 订单类型 ─────────────────────────────────────────── */

function hasStop(intent: OrderIntent): boolean {
  return Number.isFinite(intent.stopPrice) && (intent.stopPrice ?? 0) > 0;
}

export function entryTypeOfIntent(intent: OrderIntent): OrderEntryType {
  if (intent.trailingStop !== undefined) return 'trailing-stop';
  const conditional = hasStop(intent);
  if (intent.type === 'market') {
    if (!conditional) return 'market';
    return intent.stopKind === 'take-profit' ? 'take-profit-market' : 'stop-market';
  }
  if (!conditional) return 'limit';
  return intent.stopKind === 'take-profit' ? 'take-profit-limit' : 'stop-limit';
}

export function orderTypeOfIntent(intent: OrderIntent): number {
  if (intent.trailingStop !== undefined) {
    return intent.type === 'limit' ? FUTU_ORDER_TYPE.TrailingStopLimit : FUTU_ORDER_TYPE.TrailingStop;
  }
  if (!hasStop(intent)) {
    return intent.type === 'limit' ? FUTU_ORDER_TYPE.Normal : FUTU_ORDER_TYPE.Market;
  }
  if (intent.stopKind === 'take-profit') {
    return intent.type === 'limit' ? FUTU_ORDER_TYPE.LimitifTouched : FUTU_ORDER_TYPE.MarketifTouched;
  }
  return intent.type === 'limit' ? FUTU_ORDER_TYPE.StopLimit : FUTU_ORDER_TYPE.Stop;
}

export function timeInForceOfIntent(intent: OrderIntent): number {
  const value: TimeInForce | undefined = intent.timeInForce;
  if (value === undefined) return FUTU_TIME_IN_FORCE.DAY;
  if (value === 'GTC') return FUTU_TIME_IN_FORCE.GTC;
  if (value === 'IOC') return FUTU_TIME_IN_FORCE.IOC;
  throw executionError('rejected', `futu-order-time-in-force-unsupported: ${String(value)}`);
}

/** 本地 clientOrderId → remark（≤64 **字节**，不截断：超长直接拒单，避免对不上账）。 */
export function remarkOf(clientOrderId: string): string {
  if (clientOrderId === '') throw executionError('rejected', 'futu-client-order-id-empty');
  if (new TextEncoder().encode(clientOrderId).length > 64) {
    throw executionError('rejected', 'futu-client-order-id-too-long: remark is limited to 64 bytes');
  }
  return clientOrderId;
}

/* ── 账户选择 ─────────────────────────────────────────────────────────── */

interface Selection {
  readonly trdEnv: number;
  readonly trdMarket: number;
  readonly accId: bigint;
}

/** A 股模拟与实盘使用不同的权限。实盘经北向通，不能使用 CN 模拟账户。 */
export function stockMarketAllowed(env: number, market: number): boolean {
  return market === TRD_MARKET.HK || market === TRD_MARKET.US
    || market === (env === TRD_ENV.live ? TRD_MARKET.HKCC : TRD_MARKET.CN);
}

export function stockAccountActive(account: Pick<FutuAccount, 'trdEnv' | 'simAccType' | 'accStatus'>): boolean {
  if (account.accStatus !== undefined && account.accStatus !== 0) return false;
  return account.trdEnv === TRD_ENV.live || account.simAccType === undefined
    || account.simAccType === 1 || account.simAccType === 4;
}

function tradingMarket(mode: ExecutionMode, symbol: FutuSymbol): number {
  const market = trdMarketOfSymbol(symbol);
  return market === TRD_MARKET.CN && mode === 'live' ? TRD_MARKET.HKCC : market;
}

/** 每次连接重读权限。不能默认选中多个候选中的某一个。 */
async function selectionOf(
  client: FutuClient,
  account: TradingAccount,
  credentials: Readonly<Record<string, string>> | undefined,
  tickerMarket?: number,
): Promise<Selection> {
  const trdEnv = trdEnvOfMode(account.mode);
  const token = parseFutuAccountMarketToken(account.market);
  if (account.market && !token && account.market !== 'stock') throw executionError('unauthorized', 'futu-invalid-account-token');
  const credentialAcc = textOrUndefined(credentials?.['accId']);
  const rawMarket = textOrUndefined(credentials?.['trdMarket']);
  const credentialMarket = parseTrdMarket(rawMarket);
  if (rawMarket && credentialMarket === undefined) throw executionError('unauthorized', 'futu-invalid-trading-market');
  const wanted = token?.trdMarket ?? credentialMarket ?? tickerMarket;
  const acc = token?.accId.toString() ?? credentialAcc;
  if ((tickerMarket && tickerMarket !== wanted) || (credentialMarket && credentialMarket !== wanted)
    || (credentialAcc && credentialAcc !== acc)) throw executionError('not-covered', 'futu-account-market-mismatch');
  const accounts = decodeAccListResponse(await client.request(CMD_GET_ACC_LIST, encodeGetAccListC2S()));
  const candidates: Selection[] = [];
  for (const row of accounts) {
    if (row.trdEnv !== trdEnv || !stockAccountActive(row) || row.accId <= 0n) continue;
    if (acc && acc !== row.accId.toString()) continue;
    for (const trdMarket of new Set(row.trdMarkets)) {
      if ((wanted && trdMarket !== wanted) || !stockMarketAllowed(trdEnv, trdMarket)) continue;
      candidates.push({ trdEnv, trdMarket, accId: row.accId });
    }
  }
  if (candidates.length !== 1) throw executionError('unauthorized', candidates.length
    ? 'OpenD 有多个交易账户或市场，请指定账户及市场' : 'OpenD 交易账户不可用，请检查账户状态与市场权限');
  return candidates[0]!;
}

/* ── 执行器 ───────────────────────────────────────────────────────────── */

export interface FutuExecutorOptions {
  readonly id: string;
  readonly mode: ExecutionMode;
  readonly venue?: string;
  readonly credentials?: ProviderCredentials;
  readonly openWebSocket: FutuOpenWebSocket;
  readonly url?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly now?: () => number;
  readonly clientId?: string;
  readonly requestTimeoutMs?: number;
  readonly watchBackoff?: { readonly baseMs?: number; readonly maxMs?: number };
  readonly historyLookbackDays?: number;
}

function textOrUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

function serializeAccount(account: FutuAccount): Record<string, unknown> {
  return {
    trdEnv: account.trdEnv,
    accId: account.accId.toString(),
    trdMarketAuthList: [...account.trdMarkets],
    ...(account.accType === undefined ? {} : { accType: account.accType }),
    ...(account.simAccType === undefined ? {} : { simAccType: account.simAccType }),
    ...(account.accStatus === undefined ? {} : { accStatus: account.accStatus }),
  };
}

export { serializeAccount as serializeFutuAccount };

/** 原生执行器；账户参数决定 env / accID / trdMarket（见文件头）。 */
export function createFutuExecutor(options: FutuExecutorOptions): TradingExecutor {
  const now = options.now ?? (() => Date.now());
  const env = options.env ?? process.env;
  const venue = options.venue ?? SOURCE_ID;
  const mode = options.mode;
  const watchBaseMs = Math.max(1, options.watchBackoff?.baseMs ?? 1_000);
  const watchMaxMs = Math.max(watchBaseMs, options.watchBackoff?.maxMs ?? 30_000);
  const historyLookbackDays = options.historyLookbackDays ?? 90;
  const orderIds = new Map<string, string>();
  const clientOrderIds = new Map<string, string>();

  const readCredentials = async (account: TradingAccount): Promise<Readonly<Record<string, string>> | undefined> => {
    if (account.mode !== mode || account.executorId !== options.id) throw executionError('unauthorized', 'futu-executor-mismatch');
    if (options.credentials === undefined) return undefined;
    const target: CredentialTarget = {
      id: account.id,
      mode: account.mode,
      ...(account.connectionId === undefined ? {} : { connectionId: account.connectionId }),
    };
    return await options.credentials.read(target);
  };

  const urlOf = (credentials: Readonly<Record<string, string>> | undefined): string =>
    textOrUndefined(credentials?.['opendUrl']) ?? textOrUndefined(options.url) ?? textOrUndefined(env['FUTU_OPEND_URL']) ?? DEFAULT_WS_URL;

  const makeClient = (credentials: Readonly<Record<string, string>> | undefined): FutuClient =>
    createFutuClient({
      openWebSocket: options.openWebSocket,
      url: urlOf(credentials),
      clientId: options.clientId ?? 'dsh-invest-futu',
      ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }),
    });

  const withClient = async <T>(
    account: TradingAccount,
    fn: (client: FutuClient, credentials: Readonly<Record<string, string>> | undefined) => Promise<T>,
  ): Promise<T> => {
    const credentials = await readCredentials(account);
    const client = makeClient(credentials);
    try {
      return await fn(client, credentials);
    } finally {
      client.close();
    }
  };

  const remember = (order: FutuOrder): void => {
    const venueOrderId = order.orderId.toString();
    if (order.remark !== undefined && order.remark !== '') {
      orderIds.set(order.remark, venueOrderId);
      clientOrderIds.set(venueOrderId, order.remark);
    }
  };

  const todayOrders = async (client: FutuClient, selection: Selection): Promise<readonly FutuOrder[]> => {
    const header: FutuTrdHeader = { trdEnv: selection.trdEnv, accId: selection.accId, trdMarket: selection.trdMarket };
    return decodeOrderListResponse(await client.request(CMD_GET_ORDER_LIST, encodeHeaderRequest(header)));
  };

  const historyOrders = async (client: FutuClient, selection: Selection): Promise<readonly FutuOrder[]> => {
    const header: FutuTrdHeader = { trdEnv: selection.trdEnv, accId: selection.accId, trdMarket: selection.trdMarket };
    const to = now();
    const from = to - historyLookbackDays * 86_400_000;
    const zone = timezoneOfTrdMarket(selection.trdMarket);
    return decodeOrderListResponse(await client.request(
      CMD_GET_HISTORY_ORDER_LIST,
      encodeHistoryOrderListC2S(header, localTimeOf(from, zone), localTimeOf(to + 86_400_000, zone)),
    ));
  };

  const findOrder = (orders: readonly FutuOrder[], venueOrderId: string | undefined, clientOrderId: string | undefined): FutuOrder | undefined => {
    if (venueOrderId !== undefined && venueOrderId !== '') {
      const hit = orders.find((one) => one.orderId.toString() === venueOrderId || one.orderIdEx === venueOrderId);
      if (hit !== undefined) return hit;
    }
    if (clientOrderId !== undefined && clientOrderId !== '') {
      return orders.find((one) => one.remark === clientOrderId
        || one.orderId.toString() === clientOrderId
        || one.orderIdEx === clientOrderId);
    }
    return undefined;
  };

  const mapHoldings = (positions: readonly FutuPosition[], trdMarket: number): HoldingView[] => {
    const holdings: HoldingView[] = [];
    for (const position of positions) {
      if (!Number.isFinite(position.qty) || position.qty === 0) continue;
      const ticker = tickerOfPosition(position, trdMarket);
      if (ticker === undefined) continue;
      const avgPrice = position.averageCostPrice ?? position.dilutedCostPrice ?? position.costPrice;
      if (avgPrice === undefined || !Number.isFinite(avgPrice)) throw new FutuProtocolError('Position 缺少有效成本价');
      const markPrice = position.price > 0 ? position.price : avgPrice;
      // 核心用 (mark - avg) * qty 算浮盈，空仓必须带符号：Futu 的 positionSide=1
      // 是 Short，qty 本身仍是正数。
      const signedQty = position.positionSide === 1 ? -Math.abs(position.qty) : Math.abs(position.qty);
      const notional = Math.abs(position.val) > 0 ? Math.abs(position.val) : Math.abs(signedQty) * markPrice;
      holdings.push({
        instrument: { venue, ticker, market: 'stock' },
        qty: signedQty,
        avgPrice,
        markPrice,
        notional,
        sellableQty: Math.abs(position.canSellQty),
        ...(position.tdBuyQty === undefined ? {} : { todayQty: position.tdBuyQty }),
      });
    }
    return holdings;
  };

  const probe = async (account: TradingAccount): Promise<{ state: 'connected' | 'unauthorized' | 'unreachable'; message?: string }> => {
    let client: FutuClient | undefined;
    try {
      const credentials = await readCredentials(account);
      client = makeClient(credentials);
      await selectionOf(client, account, credentials);
      return { state: 'connected' };
    } catch (error) {
      const problem = mappedError(error);
      return { state: problem instanceof FutuExecutionError && problem.code === 'unauthorized' ? 'unauthorized' : 'unreachable', message: problem.message };
    } finally {
      client?.close();
    }
  };

  /** 逐笔 2208/2218 推送 → 核心的粗粒度刷新事件。 */
  const pushEventsOf = (frame: FutuPushFrame, onEvent: (event: { kind: 'order' | 'account'; at: number; clientOrderId?: string }) => void): void => {
    if (frame.cmd === CMD_UPDATE_ORDER) {
      const order = updateOrderOf(frame.fields);
      if (order === undefined) return;
      remember(order);
      const at = millisOf(order.updateTimestamp ?? order.createTimestamp) ?? now();
      const clientOrderId = order.remark !== undefined && order.remark !== '' ? order.remark : clientOrderIds.get(order.orderId.toString());
      onEvent({ kind: 'order', at, ...(clientOrderId === undefined ? {} : { clientOrderId }) });
      return;
    }
    if (frame.cmd === CMD_UPDATE_ORDER_FILL) {
      const fill = updateOrderFillOf(frame.fields);
      if (fill === undefined) return;
      const at = millisOf(fill.createTimestamp) ?? now();
      const clientOrderId = fill.orderId === undefined ? undefined : clientOrderIds.get(fill.orderId.toString());
      onEvent({ kind: 'order', at, ...(clientOrderId === undefined ? {} : { clientOrderId }) });
    }
  };

  return {
    id: options.id,
    modes: [mode],
    mode,
    venue,
    marketType: 'stock',
    market: 'spot',
    accountKind: 'cash',
    supportsLeverage: false,
    supportsShort: false,
    supportsTpSl: true,
    postOnly: false,
    orderTypes: ['limit', 'market'],
    orderEntryTypes: ['limit', 'market', 'stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market', 'trailing-stop'],
    timeInForces: ['GTC', 'IOC'],
    credentialFields: FUTU_CREDENTIAL_FIELDS as readonly CredentialField[],
    ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
    description: { zh: '富途 OpenD 原生交易（模拟/实盘）', en: 'Futu OpenD native trading (simulated/live)' },

    async orderForm(input): Promise<OrderForm> {
      const symbol = futuSymbolOf(input.ticker);
      if (symbol === undefined) throw executionError('not-covered', `futu-instrument-invalid: ${input.ticker}`);
      const currency = symbol.market === 'HK' ? 'HKD' : symbol.market === 'US' ? 'USD' : 'CNY';
      return {
        currency,
        entries: [
          { type: 'limit', fields: ['price', 'timeInForce'], timeInForces: ['GTC', 'IOC'] },
          { type: 'market', reference: 'last', fields: ['timeInForce'], timeInForces: ['GTC', 'IOC'] },
          { type: 'stop-limit', fields: ['price', 'triggerPrice', 'timeInForce'], timeInForces: ['GTC', 'IOC'] },
          { type: 'stop-market', fields: ['triggerPrice', 'timeInForce'], timeInForces: ['GTC', 'IOC'] },
          { type: 'take-profit-limit', fields: ['price', 'triggerPrice', 'timeInForce'], timeInForces: ['GTC', 'IOC'] },
          { type: 'take-profit-market', fields: ['triggerPrice', 'timeInForce'], timeInForces: ['GTC', 'IOC'] },
          { type: 'trailing-stop', fields: ['trailingPercent', 'timeInForce'], timeInForces: ['GTC', 'IOC'] },
        ],
        // Futu 没有按标的查询最小价位的公开异步接口；数量/价位约束由 OpenD 校验。
        quantity: { unit: 'share', minQty: 0, step: 0 },
        price: {},
        settlement: { days: 0 },
        feeds: ['book', 'ticker'],
      };
    },

    async previewOrder(intent: OrderIntent) {
      const issues: string[] = [];
      if (intent.side !== 'buy' && intent.side !== 'sell') issues.push('方向必须是 buy 或 sell');
      if (!Number.isFinite(intent.qty) || intent.qty <= 0) issues.push('数量必须为正');
      const price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
      if (!Number.isFinite(price) || price <= 0) issues.push('价格必须为正');
      if (intent.reduceOnly === true) issues.push('富途执行器不支持 reduce-only');
      if (intent.postOnly === true) issues.push('富途执行器不支持 post-only');
      if (intent.timeInForce !== undefined && intent.timeInForce !== 'GTC' && intent.timeInForce !== 'IOC') {
        issues.push('富途执行器不支持 FOK');
      }
      if (intent.trailingStop !== undefined
        && (!Number.isFinite(intent.trailingStop.percent) || intent.trailingStop.percent <= 0)) {
        issues.push('追踪止损百分比必须为正');
      }
      if (futuSymbolOf(intent.instrument.ticker) === undefined) issues.push('不认识的 Futu 标的');
      const notional = Number.isFinite(intent.qty) && Number.isFinite(price) ? intent.qty * price : 0;
      return {
        qty: intent.qty,
        price: Number.isFinite(price) ? price : 0,
        notional,
        ...(issues.length === 0 ? {} : { issues }),
      };
    },

    probe,

    /** 与 probe 同一口径的连通性对账；对账流程只读账户，不发单。 */
    async reconcile(account: TradingAccount): Promise<{ ok: boolean; message?: string }> {
      const state = await probe(account);
      if (state.state === 'connected') return { ok: true };
      return { ok: false, ...(state.message === undefined ? {} : { message: state.message }) };
    },

    async place(intent: OrderIntent, account: TradingAccount): Promise<unknown> {
      try {
        if (intent.accountId !== account.id || intent.instrument.venue !== venue || (intent.instrument.market && intent.instrument.market !== 'stock')) {
          throw executionError('unauthorized', 'futu-order-account-mismatch');
        }
        return await withClient(account, async (client, credentials) => {
          if (intent.side !== 'buy' && intent.side !== 'sell') throw executionError('rejected', 'futu-order-side-invalid');
          if (!Number.isFinite(intent.qty) || intent.qty <= 0) throw executionError('rejected', 'futu-order-qty-invalid');
          if (intent.reduceOnly === true) throw executionError('rejected', 'futu-order-reduce-only-unsupported');
          if (intent.postOnly === true) throw executionError('rejected', 'futu-order-post-only-unsupported');
          if (intent.trailingStop !== undefined
            && (!Number.isFinite(intent.trailingStop.percent) || intent.trailingStop.percent <= 0)) {
            throw executionError('rejected', 'futu-order-trailing-stop-invalid');
          }
          const price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
          if (!Number.isFinite(price) || price <= 0) throw executionError('rejected', 'futu-order-price-invalid');
          const symbol = futuSymbolOf(intent.instrument.ticker);
          if (symbol === undefined) throw executionError('not-covered', `futu-instrument-invalid: ${intent.instrument.ticker}`);
          const remark = remarkOf(intent.clientOrderId);
          const timeInForce = timeInForceOfIntent(intent);
          const trdMarket = tradingMarket(mode, symbol);
          const orderType = orderTypeOfIntent(intent);

          const selection = await selectionOf(client, account, credentials, trdMarket);
          const header: FutuTrdHeader = { trdEnv: selection.trdEnv, accId: selection.accId, trdMarket: selection.trdMarket };
          const packet = client.nextPacketId();
          const conditionalPrice = hasStop(intent)
            ? intent.stopPrice
            : intent.trailingStop?.activationPrice !== undefined && Number.isFinite(intent.trailingStop.activationPrice)
              ? intent.trailingStop.activationPrice
              : undefined;
          const c2s = encodePlaceOrderC2S({
            packet,
            header,
            side: intent.side,
            orderType,
            code: tradeCodeOf(symbol),
            qty: intent.qty,
            ...(intent.type === 'limit' ? { price: intent.limitPrice } : {}),
            secMarket: secMarketOfSymbol(symbol),
            remark,
            timeInForce,
            ...(conditionalPrice === undefined ? {} : { auxPrice: conditionalPrice }),
            ...(intent.trailingStop === undefined ? {} : {
              trailType: FUTU_TRAIL_TYPE.Ratio,
              trailValue: intent.trailingStop.percent,
            }),
          });
          const response = await client.request(CMD_PLACE_ORDER, c2s);
          const s2c = bytesField(response, 4);
          if (s2c === undefined) throw executionError('venue-error', 'futu-place-missing-s2c');
          const s2cFields = fieldsOf(s2c);
          const orderId = uint64Field(s2cFields, 2);
          const orderIdEx = textOrUndefined(textOf(bytesField(s2cFields, 3)));
          const venueOrderId = orderId !== undefined ? orderId.toString() : orderIdEx;
          if (venueOrderId === undefined) throw executionError('venue-error', 'futu-place-missing-order-id');
          orderIds.set(remark, venueOrderId);
          clientOrderIds.set(venueOrderId, remark);
          return {
            resting: true,
            clientOrderId: intent.clientOrderId,
            accountId: account.id,
            instrument: intent.instrument,
            side: intent.side,
            type: intent.type,
            entryType: entryTypeOfIntent(intent),
            qty: intent.qty,
            price,
            ...(intent.stopPrice === undefined ? {} : { triggerPrice: intent.stopPrice }),
            ...(intent.timeInForce === undefined ? {} : { timeInForce: intent.timeInForce }),
            ...(intent.trailingStop === undefined ? {} : { trailingStop: intent.trailingStop }),
            filledQty: 0,
            venueOrderId,
            createdAt: now(),
          } satisfies RestingOrder;
        });
      } catch (error) {
        throw mappedError(error, true);
      }
    },

    async orderStatus(account: TradingAccount, order: RestingOrder): Promise<OrderStatusView> {
      if (order.accountId !== account.id || order.instrument.venue !== venue) throw executionError('unauthorized', 'futu-order-account-mismatch');
      try {
        return await withClient(account, async (client, credentials) => {
          const selection = await selectionOf(client, account, credentials);
          let found = findOrder(await todayOrders(client, selection), order.venueOrderId, order.clientOrderId);
          if (found === undefined) {
            found = findOrder(await historyOrders(client, selection), order.venueOrderId, order.clientOrderId);
          }
          if (found === undefined) {
            return {
              status: 'unknown',
              filledQty: order.filledQty,
              filledNotional: order.filledNotional ?? 0,
              ...(order.venueOrderId === undefined ? {} : { venueOrderId: order.venueOrderId }),
            };
          }
          remember(found);
          return orderStatusViewOf(found);
        });
      } catch (error) {
        throw mappedError(error);
      }
    },

    async snapshot(account: TradingAccount): Promise<{ cash: number; positions: readonly HoldingView[]; equity?: number }> {
      try {
        return await withClient(account, async (client, credentials) => {
          const selection = await selectionOf(client, account, credentials);
          const header: FutuTrdHeader = { trdEnv: selection.trdEnv, accId: selection.accId, trdMarket: selection.trdMarket };
          const currency = selection.trdMarket === TRD_MARKET.HKCC ? 3 : selection.trdMarket;
          const fundsResponse = await client.request(CMD_GET_FUNDS, new Writer().bytes(1, encodeTrdHeader(header)).int(3, currency).finish());
          const positionsResponse = await client.request(CMD_GET_POSITION_LIST, encodeHeaderRequest(header));
          const funds = decodeFundsResponse(fundsResponse);
          const positions = decodePositionListResponse(positionsResponse);
          if (funds.currency && funds.currency !== currency) throw new FutuProtocolError('Funds 币种与交易市场不一致');
          const primaryCash = funds.cashInfos.find((one) => one.currency === currency);
          const cash = primaryCash?.cash ?? funds.cash;
          const availableCash = funds.availableFunds ?? primaryCash?.availableBalance;
          return {
            cash,
            equity: funds.totalAssets,
            ...(funds.margin === undefined ? {} : { margin: funds.margin }),
            ...(funds.maintenanceMargin === undefined ? {} : { maintenanceMargin: funds.maintenanceMargin }),
            ...(availableCash === undefined ? {} : { availableCash }),
            ...(funds.power === undefined ? {} : { buyingPower: funds.power }),
            ...(funds.frozenCash === undefined ? {} : { frozenCash: funds.frozenCash }),
            ...(funds.unrealizedPL === undefined ? {} : { unrealizedPnl: funds.unrealizedPL }),
            ...(funds.realizedPL === undefined ? {} : { realizedPnl: funds.realizedPL }),
            positions: mapHoldings(positions, selection.trdMarket),
          };
        });
      } catch (error) {
        throw mappedError(error);
      }
    },

    async openOrders(account: TradingAccount): Promise<readonly unknown[]> {
      try {
        return await withClient(account, async (client, credentials) => {
          const selection = await selectionOf(client, account, credentials);
          const orders = await todayOrders(client, selection);
          const rows: Record<string, unknown>[] = [];
          for (const order of orders) {
            remember(order);
            const row = openOrderRowOf(order, selection.trdMarket);
            if (row !== undefined) rows.push(row);
          }
          return rows;
        });
      } catch (error) {
        throw mappedError(error);
      }
    },

    async cancel(account: TradingAccount, clientOrderId: string): Promise<boolean> {
      try {
        return await withClient(account, async (client, credentials) => {
          const selection = await selectionOf(client, account, credentials);
          const header: FutuTrdHeader = { trdEnv: selection.trdEnv, accId: selection.accId, trdMarket: selection.trdMarket };
          const orders = await todayOrders(client, selection);
          const target = findOrder(orders, undefined, clientOrderId) ?? findOrder(orders, orderIds.get(clientOrderId), undefined);
          let orderId: bigint | undefined = target?.orderId;
          if (target !== undefined) {
            if (isTerminalStatus(orderStatusOf(target.orderStatus))) return false;
          } else {
            const known = orderIds.get(clientOrderId) ?? (/^\d+$/.test(clientOrderId) ? clientOrderId : undefined);
            if (known === undefined) return false;
            orderId = BigInt(known);
          }
          if (orderId === undefined) return false;
          const packet = client.nextPacketId();
          try {
            await client.request(CMD_MODIFY_ORDER, encodeModifyOrderC2S({
              packet, header, orderId, modifyOrderOp: FUTU_MODIFY_OP.Cancel,
            }));
            if (target?.remark !== undefined && target.remark !== '') orderIds.delete(target.remark);
            else orderIds.delete(clientOrderId);
            return true;
          } catch (error) {
            // 上游拒撤（已成交/已撤/已过期等）：重查一次，确认终态就按「没撤成」返回 false。
            if (error instanceof FutuError) {
              let terminal = false;
              try {
                const again = await todayOrders(client, selection);
                const found = findOrder(again, orderId.toString(), clientOrderId);
                terminal = found !== undefined && isTerminalStatus(orderStatusOf(found.orderStatus));
              } catch { /* 重查失败保留原始错误 */ }
              if (terminal || /已成交|已撤销|已撤单|已失效|已删除|不存在|不能撤|不可撤|already|cancel.*fail/i.test(error.message)) return false;
            }
            throw error;
          }
        });
      } catch (error) {
        throw mappedError(error);
      }
    },

    async modify(
      account: TradingAccount,
      order: RestingOrder,
      change: OrderModification,
    ): Promise<OrderStatusView> {
      if (change.postOnly === true) throw executionError('not-covered', 'futu-modify-post-only-unsupported');
      if (change.timeInForce !== undefined) {
        throw executionError('not-covered', 'futu-modify-time-in-force-unsupported');
      }
      if (order.accountId !== account.id || order.instrument.venue !== venue) throw executionError('unauthorized', 'futu-order-account-mismatch');
      try {
        return await withClient(account, async (client, credentials) => {
          const selection = await selectionOf(client, account, credentials);
          const header: FutuTrdHeader = { trdEnv: selection.trdEnv, accId: selection.accId, trdMarket: selection.trdMarket };
          let target = findOrder(await todayOrders(client, selection), order.venueOrderId, order.clientOrderId);
          if (target === undefined) {
            target = findOrder(await historyOrders(client, selection), order.venueOrderId, order.clientOrderId);
          }
          if (target === undefined) throw executionError('rejected', 'futu-modify-order-not-found');
          if (isTerminalStatus(orderStatusOf(target.orderStatus))) {
            throw executionError('rejected', 'futu-modify-order-not-open');
          }
          const nextQty = change.qty ?? target.qty;
          if (!Number.isFinite(nextQty) || nextQty <= 0) throw executionError('rejected', 'futu-modify-qty-invalid');
          if (nextQty + 1e-9 < target.fillQty) throw executionError('rejected', 'futu-modify-qty-below-filled');
          const nextPrice = change.price ?? target.price ?? 0;
          if (!Number.isFinite(nextPrice) || nextPrice <= 0) throw executionError('rejected', 'futu-modify-price-invalid');
          if (change.triggerPrice !== undefined
            && (!Number.isFinite(change.triggerPrice) || change.triggerPrice <= 0)) {
            throw executionError('rejected', 'futu-modify-trigger-invalid');
          }
          const packet = client.nextPacketId();
          const response = await client.request(CMD_MODIFY_ORDER, encodeModifyOrderC2S({
            packet,
            header,
            orderId: target.orderId,
            modifyOrderOp: FUTU_MODIFY_OP.Normal,
            qty: nextQty,
            price: nextPrice,
            ...(change.triggerPrice === undefined ? {} : { auxPrice: change.triggerPrice }),
          }));
          const s2c = bytesField(response, 4);
          if (s2c === undefined) throw executionError('unknown', 'futu-modify-missing-s2c');
          const responseOrderId = uint64Field(fieldsOf(s2c), 2);
          const venueOrderId = (responseOrderId ?? target.orderId).toString();
          const after = findOrder(await todayOrders(client, selection), venueOrderId, order.clientOrderId);
          if (after !== undefined) {
            remember(after);
            return orderStatusViewOf(after);
          }
          const before = orderStatusViewOf(target);
          return { ...before, venueOrderId };
        });
      } catch (error) {
        throw mappedError(error, true);
      }
    },

    watch(account: TradingAccount, onEvent: (event: { kind: 'order' | 'account'; at: number; clientOrderId?: string }) => void): () => void {
      let disposed = false;
      let seq = 0;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let active: FutuClient | undefined;
      let pushOff: (() => void) | undefined;
      let disconnectOff: (() => void) | undefined;
      let backoffMs = watchBaseMs;

      const cleanupAttempt = (): void => {
        if (pushOff !== undefined) { pushOff(); pushOff = undefined; }
        if (disconnectOff !== undefined) { disconnectOff(); disconnectOff = undefined; }
        if (active !== undefined) {
          const client = active;
          active = undefined;
          try { client.close(); } catch { /* 已关闭 */ }
        }
      };

      const scheduleRetry = (): void => {
        if (disposed || retry !== undefined) return;
        const wait = backoffMs;
        backoffMs = Math.min(backoffMs * 2, watchMaxMs);
        retry = setTimeout(() => {
          retry = undefined;
          void connectOnce();
        }, wait);
        (retry as unknown as { unref?: () => void }).unref?.();
      };

      const connectOnce = async (): Promise<void> => {
        if (disposed) return;
        const token = ++seq;
        let client: FutuClient | undefined;
        try {
          const credentials = await readCredentials(account);
          if (disposed || token !== seq) return;
          client = makeClient(credentials);
          active = client;
          const selection = await selectionOf(client, account, credentials);
          if (disposed || token !== seq) { client.close(); return; }
          pushOff = client.onPush((frame) => pushEventsOf(frame, onEvent));
          disconnectOff = client.onDisconnect(() => {
            if (disposed || token !== seq) return;
            cleanupAttempt();
            scheduleRetry();
          });
          await client.request(CMD_SUB_ACC_PUSH, encodeSubAccPushC2S([selection.accId]));
          backoffMs = watchBaseMs;
        } catch {
          if (disposed || token !== seq) return;
          cleanupAttempt();
          scheduleRetry();
        }
      };

      void connectOnce();

      return () => {
        if (disposed) return;
        disposed = true;
        seq += 1;
        if (retry !== undefined) {
          clearTimeout(retry);
          retry = undefined;
        }
        cleanupAttempt();
      };
    },
  };
}
