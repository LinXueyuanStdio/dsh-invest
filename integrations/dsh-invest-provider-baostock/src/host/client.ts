import { crc32, inflateSync } from 'node:zlib';
import type { EgressPort, SocketLike } from 'dsh-invest';

// 与官方 Python 客户端 0.9.4 的公开服务一致。请求参数仅使用 ASCII。
const SEP = '\x01';
const END = Buffer.from('<![CDATA[]]>\n');
const HEADER = 21;
const PAGE = 2000;
const MAX_BYTES = 4 * 1024 * 1024;
const METHODS = {
  query_dividend_data: '13',
  query_adjust_factor: '15',
  query_profit_data: '17',
  query_operation_data: '19',
  query_growth_data: '21',
  query_dupont_data: '23',
  query_balance_data: '25',
  query_cash_flow_data: '27',
  query_performance_express_report: '29',
  query_forecast_report: '31',
  query_all_stock: '35',
  query_stock_industry: '59',
  query_hs300_stocks: '61',
  query_sz50_stocks: '63',
  query_zz500_stocks: '65',
  query_deposit_rate_data: '47',
  query_loan_rate_data: '49',
  query_required_reserve_ratio_data: '51',
  query_money_supply_data_month: '53',
  query_money_supply_data_year: '55',
  query_daily_history_k_AStock: '98',
  query_daily_history_k_ETF: '9A',
  query_daily_adjust_factor: '9C',
  query_stock_basic: '45',
  query_trade_dates: '33',
  query_history_k_data_plus: '95',
};
export type Method = keyof typeof METHODS;
export type Row = Record<string, string>;
type Recent = Map<string, { at: number; rows: Promise<Row[]> }>;

export class BaoError extends Error {
  constructor(readonly code: 'rate-limited' | 'not-covered' | 'upstream-error' | 'bad-args', reason: string) {
    super('BaoStock ' + reason);
  }
}

function malformed(): never {
  throw new BaoError('upstream-error', '响应格式不正确');
}

/** 一问一答。TCP 可能在任意字节处分包，结束符也会跨包。 */
async function exchange(socket: SocketLike, type: string, fields: string[]): Promise<string[]> {
  const body = fields.join(SEP);
  const request = ['00.9.40', type, String(body.length).padStart(10, '0')].join(SEP) + body;
  socket.send(Buffer.from(request + SEP + String(crc32(request)) + '\n'));

  const chunks: Uint8Array[] = [];
  let tail = Buffer.alloc(0);
  let size = 0;
  do {
    const chunk = await socket.receive();
    size += chunk.length;
    if (!chunk.length || size > MAX_BYTES) malformed();
    chunks.push(chunk);
    tail = Buffer.concat([tail, chunk.subarray(-END.length)]).subarray(-END.length);
  } while (!tail.equals(END));

  const packet = Buffer.concat(chunks).subarray(0, -END.length);
  const [, response, length] = packet.toString('ascii', 0, HEADER).split(SEP);
  if (!length || !/^\d{10}$/.test(length) || !response) malformed();
  // 未压缩帧长度按字符计（含中文），压缩帧按字节计。CRC 与帧尾在正文之外。
  const payload = packet.subarray(HEADER);
  const text = ['96', '99', '9B', '9D'].includes(response)
    ? inflateSync(payload.subarray(0, Number(length)), { maxOutputLength: MAX_BYTES }).toString()
    : payload.toString();
  const result = text.split(SEP);
  const code = result[0];
  if (!code || !/^\d+$/.test(code)) malformed();
  if (code === '10001011' || code === '10001005') {
    throw new BaoError('rate-limited', '访问受限（' + code + '），请查看 https://www.baostock.com/blacklist');
  }
  if (['10004011', '10004013', '10004015'].includes(code)) throw new BaoError('not-covered', '超出数据范围');
  if (code !== '0') throw new BaoError('upstream-error', '请求失败（' + code + '）');
  const expected = type === '9A' ? '9B' : type === '9C' ? '9D' : String(Number(type) + 1).padStart(2, '0');
  if (response !== expected) malformed();
  return result;
}

function rowsOf(parts: string[], method: Method, args: string[], daily: boolean): Row[] {
  const raw = parts[daily ? 4 : 6];
  if (raw === undefined) malformed();
  if (!raw.trim()) return [];
  const index = daily ? 5 : method === 'query_history_k_data_plus' ? 8 : 7 + args.length;
  const columns = parts[index]?.split(',').map(s => s.trim());
  const required = method === 'query_trade_dates' ? ['calendar_date', 'is_trading_day']
    : method === 'query_stock_basic' ? ['code', 'code_name', 'type', 'status', 'ipoDate', 'outDate']
    : method === 'query_history_k_data_plus' ? args[1]!.split(',')
    : method === 'query_daily_history_k_AStock' ? ['date', 'code', 'close', 'preclose']
    : [];
  if (!columns || new Set(columns).size !== columns.length || columns.some(c => !c || c === '__proto__')
      || !required.every(key => columns.includes(key))) malformed();
  let records: unknown;
  try {
    records = (JSON.parse(raw) as { record?: unknown }).record;
  } catch { malformed(); }
  if (!Array.isArray(records) || records.length > (daily ? 20_000 : PAGE)) malformed();
  return records.map((values: unknown) => {
    if (!Array.isArray(values) || values.length !== columns.length) malformed();
    if (values.some(v => v != null && typeof v !== 'string' && typeof v !== 'number')) malformed();
    return Object.fromEntries(columns.map((key, i) => [key, String(values[i] ?? '').trim()])) as Row;
  });
}

async function query(socket: SocketLike, method: Method, args: string[]): Promise<Row[]> {
  // 整日截面与逐标的查询使用不同的请求头、结果布局和行数上限。
  if (method.startsWith('query_daily_')) {
    const parts = await exchange(socket, METHODS[method], [method, 'anonymous', ...args]);
    return rowsOf(parts, method, args, true);
  }
  const rows: Row[] = [];
  for (let page = 1; page <= 16; page++) {
    const parts = await exchange(socket, METHODS[method], [method, 'anonymous', String(page), String(PAGE), ...args]);
    if (Number(parts[4]) !== page) malformed();
    const batch = rowsOf(parts, method, args, false);
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
  throw new BaoError('upstream-error', '分页超出安全上限');
}

async function session(port: EgressPort, method: Method, requests: string[][], signal?: AbortSignal): Promise<Row[]> {
  if (!port.openTcp) throw new BaoError('upstream-error', '需要支持 TCP 出站的 dsh-invest 核心');
  signal?.throwIfAborted();
  const socket = await port.openTcp('public-api.baostock.com', 10030);
  const close = () => socket.close();
  signal?.addEventListener('abort', close, { once: true });
  try {
    signal?.throwIfAborted();
    await exchange(socket, '00', ['login', 'anonymous', '123456', '0']);
    const rows: Row[] = [];
    for (const args of requests) {
      signal?.throwIfAborted();
      rows.push(...await query(socket, method, args));
    }
    const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    await exchange(socket, '02', ['logout', 'anonymous', timestamp]).catch(() => undefined);
    return rows;
  } finally {
    signal?.removeEventListener('abort', close);
    close();
  }
}

/** 公开服务禁止并发。所有 venue 和 dataset 共用队列，受限后暂停请求。 */
export class BaoClient {
  private tail = Promise.resolve();
  private blockedUntil = 0;

  // 盘后数据在图表轮询期间不会逐秒变化。只合并同一传输面的相同日期窗口，
  // dataset 由核心管理缓存与取消，不与其他读共享 signal。
  private readonly recent = new WeakMap<EgressPort['fetchJson'], Recent>();

  market(port: EgressPort, method: Method, args: string[]): Promise<Row[]> {
    const cache: Recent = this.recent.get(port.fetchJson) ?? new Map();
    this.recent.set(port.fetchJson, cache);
    const key = [method, ...args].join(SEP);
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < 300_000) return cached.rows;
    const rows = this.read(port, method, args);
    cache.delete(key);
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: Date.now(), rows });
    void rows.then(batch => {
      if (batch.length > 12_000 && cache.get(key)?.rows === rows) cache.delete(key);
    }, () => {
      if (cache.get(key)?.rows === rows) cache.delete(key);
    });
    return rows;
  }

  read(port: EgressPort, method: Method, args: string[], signal?: AbortSignal): Promise<Row[]> {
    return this.readMany(port, method, [args], signal);
  }

  readMany(port: EgressPort, method: Method, requests: string[][], signal?: AbortSignal): Promise<Row[]> {
    const pending = this.tail.then(async () => {
      if (Date.now() < this.blockedUntil) throw new BaoError('rate-limited', '访问受限，已暂停请求');
      try {
        return await session(port, method, requests, signal);
      } catch (error) {
        // 只由上游的新拒绝启动冷却。本地轮询不能无限推迟重试。
        if (error instanceof BaoError && error.code === 'rate-limited') this.blockedUntil = Date.now() + 3_600_000;
        throw error;
      }
    });
    this.tail = pending.then(() => {}, () => {});
    return pending;
  }
}
