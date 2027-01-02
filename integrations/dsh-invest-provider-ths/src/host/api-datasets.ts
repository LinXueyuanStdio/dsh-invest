import type { DatasetProvider } from 'dsh-invest';
import { ApiError, invalid, malformed, items, type Row, type ThsClient } from './api-client.ts';
import { calendarDatasets } from './calendar.ts';
import { sceneQuery } from './api-scenes.ts';
import { isDay, validateQuery } from './params.ts';
import { endpoints, type Endpoint } from './endpoints.ts';
import { validateIndicatorData } from './market-research.ts';

const minuteCache = new Set(['ths:api-auction-opportunity-dates', 'ths:api-fund-indicators-line',
  'ths:api-fund-indicators-table', 'ths:api-fund-diagnosis']);

export function queryOf(route: Endpoint, input: Readonly<Row>) {
  const params: Record<string, string | boolean | number> = {};
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(route.params, key)) invalid('Unknown THS parameter: ' + key);
  }
  for (const [key, spec] of Object.entries(route.params)) {
    const value = input[key];
    if (value === undefined && !spec.required) continue;
    if (typeof value === 'string' && spec.type === 'string' && value.trim() && value.length <= 4096) {
      params[key] = value;
    } else if (typeof value === 'number' && spec.type === 'integer' && Number.isSafeInteger(value)
        && value >= (spec.minimum ?? 0) && value <= (spec.maximum ?? Number.MAX_SAFE_INTEGER)) {
      params[key] = value;
    } else if (typeof value === 'boolean' && spec.type === 'boolean') {
      params[key] = value;
    } else invalid('Invalid THS parameter: ' + key);
    if (spec.enum && !spec.enum.some(choice => choice === value)) invalid('Invalid THS choice: ' + key);
  }
  validateQuery(route.path, params);
  if (route.path.startsWith('/api/a-share/prices/historical')) params.adjust ??= 'none';
  return params;
}

export function apiDatasets(client: ThsClient): DatasetProvider[] {
  const raw = endpoints.map<DatasetProvider>(route => ({
    id: route.id,
    title: { zh: '同花顺金融数据 · ' + route.title.zh, en: 'HiThink · ' + route.title.en },
    description: { zh: '需要 API Key。GET ' + route.path, en: 'API key required. GET ' + route.path },
    params: route.params,
    minIntervalMs: 60_000,
    ...(minuteCache.has(route.id) ? { cacheTtlMs: 60_000 } : {}),
    // A full ticker page or ten daily histories can exceed the host's 512 KiB default.
    maxBytes: 6 * 1024 * 1024,
    classifyError(error) {
      return error instanceof ApiError && error.code !== 'bad-args' ? error.code : undefined;
    },
    async read(ctx) {
      const params = queryOf(route, sceneQuery(route.id, ctx.params));
      const data = await client.get(ctx.port, route.path, params, ctx);
      if (typeof route.collection === 'string') {
        if (route.collection === 'trade_dates' || route.collection === 'dates') {
          const dates = data[route.collection];
          if (!Array.isArray(dates) || !dates.every(isDay)) malformed();
          return data;
        }
        const rows = items(data, route.collection);
        if (route.path.endsWith('-batch')) {
          for (const group of rows) {
            if (group.thscode !== null && (typeof group.thscode !== 'string' || !group.thscode.trim())) malformed();
            items(group);
          }
        }
      } else if ('indicators' in route.collection) {
        validateIndicatorData(data, route.collection.indicators, ctx.params);
      } else {
        const id = data[route.collection.identity];
        if (route.collection.identity === 'thscode' && id === null) return data;
        if (!(typeof id === 'string' && id.trim()) && !Number.isSafeInteger(id)) malformed();
      }
      if (route.id === 'ths:api-dragon-tiger' && typeof ctx.params.limit === 'number') {
        return { ...data, stock_items: items(data, 'stock_items').slice(0, ctx.params.limit) };
      }
      if (route.id === 'ths:api-index-members' && ctx.params.index) return { ...data, index: ctx.params.index };
      if (route.id === 'ths:api-flash' && typeof ctx.params.limit === 'number') {
        return { ...data, items: items(data, 'items').slice(0, ctx.params.limit) };
      }
      if ((route.id === 'ths:api-income' || route.id === 'ths:api-fund-holdings') && ctx.params.ticker) return { ...data, ticker: ctx.params.ticker };
      return data;
    },
  }));
  return [...raw, ...calendarDatasets(raw)];
}
