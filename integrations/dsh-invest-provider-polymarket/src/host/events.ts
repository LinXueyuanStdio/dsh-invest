/**
 * Gamma `/events` 的轻量投影：只取“哪些 market 属于同一个 negRisk 多 outcome 事件”。
 *
 * 事件页可能很大；这里不复制 market 行情，只给目录行补 eventId / eventTitle。
 * 失败不拖垮目录：没有事件分组时退回同一 question。
 */

import type { EgressPort } from 'dsh-invest';
import { eventListUrl } from './urls.ts';

export interface PredictionEvent {
  readonly id: string;
  readonly title: string;
  readonly marketIds: readonly string[];
  readonly markets: readonly Record<string, unknown>[];
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 解析 `/events`；只保留 negRisk 且 market 数 >= 3 的多 outcome 事件。 */
export function parseGammaEvents(body: unknown): PredictionEvent[] {
  const rows = Array.isArray(body) ? body : [];
  const out: PredictionEvent[] = [];
  for (const raw of rows) {
    const event = recordOf(raw);
    if (event === null || event === undefined) continue;
    if (event['negRisk'] !== true) continue;
    const markets = Array.isArray(event['markets']) ? event['markets'] : [];
    const marketRecords = markets.map(recordOf).filter((one): one is Record<string, unknown> => one !== undefined);
    const marketIds = markets
      .map((one) => recordOf(one)?.['id'])
      .filter((id): id is string | number => typeof id === 'string' || typeof id === 'number')
      .map(String);
    if (marketIds.length < 3) continue;
    const id = event['id'];
    const title = event['title'];
    if (typeof id !== 'string' && typeof id !== 'number') continue;
    if (typeof title !== 'string' || title.trim() === '') continue;
    out.push({ id: String(id), title: title.trim(), marketIds, markets: marketRecords });
  }
  return out;
}

export interface EventOptions {
  readonly base?: string;
  readonly pages?: number;
  readonly warn?: (message: string) => void;
}

/** 读事件并把 marketId → event 投影成 Map。 */
export async function fetchPredictionEvents(
  port: EgressPort,
  options: EventOptions = {},
): Promise<Map<string, PredictionEvent>> {
  const result = new Map<string, PredictionEvent>();
  const pages = Math.max(1, Math.floor(options.pages ?? 1));
  for (let page = 0; page < pages; page += 1) {
    let body: unknown;
    try {
      const response = await port.fetchJson(eventListUrl(page, options.base));
      if (response.status !== 200) {
        options.warn?.(`polymarket /events HTTP ${response.status}`);
        break;
      }
      body = response.body;
    } catch (error) {
      options.warn?.(`polymarket /events 读取失败:${error instanceof Error ? error.message : String(error)}`);
      break;
    }
    for (const event of parseGammaEvents(body)) {
      for (const marketId of event.marketIds) result.set(marketId, event);
    }
  }
  return result;
}
