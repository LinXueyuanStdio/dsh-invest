import { crc32, inflateSync } from 'node:zlib';
import type { DatasetReadContext, EgressPort, SocketLike } from 'dsh-invest';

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
export type DatasetScope = Pick<DatasetReadContext, 'workspace' | 'signal'>;
interface SharedRead {
  at: number;
  rows: Promise<Row[]>;
  controller: AbortController;
  consumers: number;
}
type Recent = Map<string, SharedRead>;

function join(entry: SharedRead, signal?: AbortSignal): Promise<Row[]> {
  entry.consumers++;
  if (!signal) return entry.rows;
  return new Promise((resolve, reject) => {
    const cancel = () => {
      if (--entry.consumers === 0) entry.controller.abort();
      reject(signal.reason);
    };
    signal.addEventListener('abort', cancel, { once: true });
    entry.rows.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

export class BaoError extends Error {
  constructor(readonly code: 'rate-limited' | 'not-covered' | 'upstream-error' | 'bad-args', reason: string) {
    super('BaoStock ' + reason);
  }
}

class ServiceBlocked extends BaoError {}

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
    throw new ServiceBlocked('rate-limited', '访问受限（' + code + '），请查看 https://www.baostock.com/blacklist');
  }
  if (['10004011', '10004013', '10004015'].includes(code)) throw new BaoError('not-covered', '超出数据范围');
  if (code !== '0') throw new BaoError('upstream-error', '请求失败（' + code + '）');
  const expected = type === '9A' ? '9B' : type === '9C' ? '9D' : String(Number(type) + 1).padStart(2, '0');
  // 公开服务的 53 号月度货币供应请求也会收到 56 号年报帧，只接受回显月报方法的响应。
  const monthlyReply = type === METHODS.query_money_supply_data_month && response === '56' && result[2] === fields[0];
  if (response !== expected && !monthlyReply) malformed();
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

async function session(
  port: EgressPort, method: Method, requests: string[][], take: () => void, signal?: AbortSignal,
): Promise<Row[]> {
  if (!port.openTcp) throw new BaoError('upstream-error', '需要支持 TCP 出站的 dsh-invest 核心');
  signal?.throwIfAborted();
  const tcp = await port.openTcp('public-api.baostock.com', 10030);
  let closed = false;
  const close = () => {
    if (!closed) tcp.close();
    closed = true;
  };
  const socket: SocketLike = {
    send(bytes) {
      signal?.throwIfAborted();
      take();
      tcp.send(bytes);
    },
    receive: () => tcp.receive(),
    close,
  };
  signal?.addEventListener('abort', close, { once: true });
  try {
    signal?.throwIfAborted();
    await exchange(socket, '00', ['login', 'anonymous', '123456', '0']);
    const rows: Row[] = [];
    for (const args of requests) {
      signal?.throwIfAborted();
      rows.push(...await query(socket, method, args));
    }
    signal?.throwIfAborted();
    const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    await exchange(socket, '02', ['logout', 'anonymous', timestamp]).catch((error: unknown) => {
      if (error instanceof ServiceBlocked) throw error;
    });
    return rows;
  } finally {
    signal?.removeEventListener('abort', close);
    close();
  }
}

/** 公开服务禁止并发。所有 venue 和 dataset 共用队列，受限后暂停请求。 */
export class BaoClient {
  private active = false;
  private readonly queue = new Set<() => void>();
  private readonly sent: number[] = [];
  private head = 0;
  private blockedUntil = 0;

  constructor(private readonly limits: { maxQueued?: number; waitMs?: number; dailyLimit?: number } = {}) {}

  // 每次 dataset 读取拿到独立的端口，按工作区分隔最近截面。venue 仍按传输面分隔。
  private readonly dailyCache: Recent = new Map();
  private readonly recent = new WeakMap<EgressPort['fetchJson'], Recent>();

  async market(port: EgressPort, method: Method, args: string[], scope?: DatasetScope): Promise<Row[]> {
    const signal = scope?.signal;
    signal?.throwIfAborted();
    let cache = this.dailyCache;
    if (!scope) {
      cache = this.recent.get(port.fetchJson) ?? new Map();
      this.recent.set(port.fetchJson, cache);
    }
    const key = JSON.stringify([scope?.workspace, method, ...args]);
    const cached = cache.get(key);
    if (cached && !cached.controller.signal.aborted && Date.now() - cached.at < 300_000) return join(cached, signal);
    const controller = new AbortController();
    const rows = this.read(port, method, args, controller.signal);
    const entry = { at: Date.now(), rows, controller, consumers: 0 };
    cache.delete(key);
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
    cache.set(key, entry);
    void rows.then(batch => {
      if (batch.length > 12_000 && cache.get(key)?.rows === rows) cache.delete(key);
    }, () => {
      if (cache.get(key)?.rows === rows) cache.delete(key);
    });
    return join(entry, signal);
  }

  read(port: EgressPort, method: Method, args: string[], signal?: AbortSignal): Promise<Row[]> {
    return this.readMany(port, method, [args], signal);
  }

  private async acquire(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (!this.active) {
      this.active = true;
      return;
    }
    if (this.queue.size >= (this.limits.maxQueued ?? 16)) throw new BaoError('rate-limited', '请求队列已满');
    await new Promise<void>((resolve, reject) => {
      const waitMs = this.limits.waitMs ?? 10_000;
      const deadline = Date.now() + waitMs;
      const stop = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        this.queue.delete(resume);
      };
      const cancel = () => {
        stop();
        reject(signal?.reason ?? new BaoError('rate-limited', '排队超时'));
      };
      const resume = () => {
        if (Date.now() >= deadline) return cancel();
        stop();
        this.active = true;
        resolve();
      };
      const timer = setTimeout(cancel, waitMs);
      signal?.addEventListener('abort', cancel, { once: true });
      this.queue.add(resume);
    });
  }

  // 滚动 24 小时比自然日更保守。长窗口批量清理，避免每发一帧搬移数万条记录。
  private checkBudget(): void {
    const cutoff = Date.now() - 86_400_000;
    while (this.head < this.sent.length && this.sent[this.head]! <= cutoff) this.head++;
    if (this.head >= 1024) {
      this.sent.splice(0, this.head);
      this.head = 0;
    }
    if (this.sent.length - this.head >= (this.limits.dailyLimit ?? 50_000)) {
      throw new BaoError('rate-limited', '已达到滚动 24 小时上限');
    }
  }

  async readMany(port: EgressPort, method: Method, requests: string[][], signal?: AbortSignal): Promise<Row[]> {
    await this.acquire(signal);
    try {
      signal?.throwIfAborted();
      if (Date.now() < this.blockedUntil) throw new BaoError('rate-limited', '访问受限，已暂停请求');
      this.checkBudget();
      return await session(port, method, requests, () => {
        this.checkBudget();
        this.sent.push(Date.now());
      }, signal);
    } catch (error) {
      if (error instanceof ServiceBlocked) this.blockedUntil = Date.now() + 3_600_000;
      throw error;
    } finally {
      this.active = false;
      while (!this.active && this.queue.size > 0) this.queue.values().next().value!();
    }
  }
}
