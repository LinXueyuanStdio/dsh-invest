import { executionError } from './execution-error.ts';
import type { BrokerContext } from './driver.ts';

export function checkHttpStatus(status: number, expected?: number): void {
  if (status === 401 || status === 403) {
    throw executionError('unauthorized', 'Broker authentication or permission denied.');
  }
  const ok = expected === undefined ? status >= 200 && status < 300 : status === expected;
  if (!ok) throw new Error('HTTP ' + status);
}

export async function json(
  ctx: BrokerContext,
  url: string,
  init?: Parameters<BrokerContext['fetch']>[1],
): Promise<unknown> {
  const response = await ctx.fetch(url, init);
  checkHttpStatus(response.status);
  return parseJson(await response.text());
}

export function parseJson(body: string): unknown {
  if (!body.trim()) return undefined;
  // 交易所常把 64 位流水号直接编码成 JSON 数字。
  return JSON.parse(body, (_key: string, value: unknown, context?: { source?: string }) =>
    typeof value === 'number' && !Number.isSafeInteger(value) && /^-?\d+$/.test(context?.source ?? '')
      ? context?.source
      : value,
  );
}
export function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid record');
  return value as Record<string, unknown>;
}
export function list(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error('invalid list');
  return value.map(record);
}
export function number(value: unknown): number {
  if (
    typeof value !== 'number' &&
    !(typeof value === 'string' && /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))
  )
    throw new Error('invalid number');
  const result = Number(value);
  if (!Number.isFinite(result)) throw new Error('invalid number');
  return result;
}
export function identifier(value: unknown): string {
  if (typeof value === 'string' && value.trim() && value.trim() === value) return value;
  if (Number.isSafeInteger(value)) return String(value);
  throw new Error('invalid identifier');
}
