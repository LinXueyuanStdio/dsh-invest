/** Official REST parameters keep their wire names. Only these paths may be queried. */
type Choices = readonly (string | number)[];
export type Field = {
  type: 'string' | 'integer' | 'boolean';
  required?: boolean;
  minimum?: number;
  maximum?: number;
  enum?: Choices;
  description?: string;
};
export interface Endpoint {
  id: string;
  path: string;
  title: { zh: string; en: string };
  params: Record<string, Field>;
  /** Collection field. Details without a collection use a required scalar instead. */
  collection: string | null;
}
const text: Field = { type: 'string' };
const required = { ...text, required: true };
function int(minimum = 0, maximum = Number.MAX_SAFE_INTEGER): Field {
  return { type: 'integer', minimum, maximum };
}
function choice(...values: (string | number)[]): Field {
  return { type: typeof values[0] === 'number' ? 'integer' : 'string', enum: values };
}
function endpoint(slug: string, path: string, zh: string, en: string, params: Record<string, Field>, collection: string | null = 'item'): Endpoint {
  return { id: 'ths:api-' + slug, path, title: { zh, en }, params, collection };
}

function must(field: Field): Field { return { ...field, required: true }; }

export const endpoints: Endpoint[] = [
  endpoint('tickers', '/api/meta/tickers/list', '标的列表获取', 'Instrument directory',
    { asset_type: text, limit: int(1, 10000), offset: int() }),
  endpoint('search', '/api/meta/tickers/search', '标的检索', 'Instrument search',
    { q: required, exchange: text, asset_type: text, limit: int(1, 50) }),
  endpoint('trading-days', '/api/a-share/calendar/trading-days', '交易日历', 'A-share trading days',
    {}),
  endpoint('snapshot', '/api/a-share/prices/snapshot', '行情快照', 'A-share quotes',
    { thscodes: text, limit: int(1, 1000), offset: int() }),
  endpoint('historical', '/api/a-share/prices/historical', '历史 K 线', 'A-share bars',
    { thscode: required, interval: must(choice('1d')), start: must(int()), end: must(int()), adjust: choice('none', 'forward', 'backward') }),
  endpoint('historical-batch', '/api/a-share/prices/historical-batch', '批量历史 K 线', 'Batch A-share bars',
    { thscodes: required, interval: must(choice('1d', '1w', '1mo')), start: must(int()), end: must(int()), adjust: choice('none', 'forward', 'backward') }),
];
