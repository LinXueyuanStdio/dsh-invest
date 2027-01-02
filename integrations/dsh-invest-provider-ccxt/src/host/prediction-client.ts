import { executionError } from './execution-error.ts';
import { recordOf } from './executors.ts';
import type { PredictionExchange } from './prediction.ts';

type Row = Record<string, unknown>;
export interface PredictionTrading {
  requiredCredentials?: Row;
  createOrder(ticker: string, type: 'limit' | 'market', side: string, amount: number, price: number, params: Row): Promise<Row>;
  cancelOrder(id: string, ticker?: string): Promise<Row>;
  fetchOrder(id: string, ticker?: string): Promise<Row>;
  fetchOpenOrders(ticker?: string): Promise<Row[]>;
  fetchOrders(ticker?: string): Promise<Row[]>;
  fetchMyTrades(ticker: string, since?: number): Promise<Row[]>;
  fetchBalance(): Promise<Row>;
  fetchPositions(): Promise<Row[]>;
}

export function denied(error: unknown): boolean {
  return recordOf(error).code === 'unauthorized' || (error instanceof Error && ['AuthenticationError', 'PermissionDenied'].includes(error.name));
}

// 上游错误可能包含签名和私有响应，不能直接交给日志或订单记录。
export async function privateRead<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw executionError(denied(error) ? 'unauthorized' : 'venue-error', 'ccxt-prediction-read-failed');
  }
}

export function loadPredictionMarkets(client: PredictionExchange, id: string, refresh = false) {
  return privateRead(() => client.loadMarkets(refresh, id === 'kalshi' ? { mve_filter: 'exclude' } : {}));
}
