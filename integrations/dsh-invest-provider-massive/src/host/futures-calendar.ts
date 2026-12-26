/** 产品级交易时间表。https://massive.com/docs/rest/futures/schedules */
import type { EgressPort } from 'dsh-invest';
import { clipRanges, closedSlots, DAY, type Range } from './closures.ts';
import type { MassiveHistoryOptions } from './history.ts';
import { callMassive, endpoint, MassiveError } from './http.ts';
import { dayFloor, recordOf, resultsOf, textOf } from './parse.ts';

interface Product { code: string; venue: string }
interface Event { time: number; day: number; kind: string }
interface Schedule extends Range { expires: number; events: Event[] }

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const opening = new Set(['open', 'resume', 'reopen']);
const stopping = new Set(['close', 'pause', 'halt', 'pre_open', 'post_close_pre_open']);

function eventOf(raw: unknown, product: Product): Event | undefined {
  const row = recordOf(raw);
  if (row?.['product_code'] !== product.code || row['trading_venue'] !== product.venue) return;
  const kind = textOf(row['event']);
  const date = textOf(row['session_end_date']);
  const timestamp = textOf(row['timestamp']);
  if (!kind || !date || !timestamp || (!opening.has(kind) && !stopping.has(kind))) return;
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(timestamp)) return;
  const time = Date.parse(timestamp);
  const day = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(time) || !Number.isFinite(day) || iso(day) !== date) return;
  if (time < day - 7 * DAY || time >= day + DAY) return;
  return { time, day, kind };
}

/** 只证明有两侧事件的停盘。首尾缺页、异常长的空白或无日程不能作为永久休市证据。 */
function closures(events: Event[], window: Range, step: number) {
  const closed: Range[] = [];
  let sessionStart: number | undefined;
  if (step === DAY) {
    // 节日前后的多个夜盘可能共用一个结算日，window_start 取最早一次开盘前的日期。
    const sessions = new Map<number, number>();
    for (const { day, time, kind } of events) {
      if (kind === 'pre_open' || opening.has(kind)) {
        sessions.set(day, Math.min(dayFloor(time), sessions.get(day) ?? day - DAY));
      }
    }
    let previous: number | undefined;
    for (const day of [...sessions.keys()].sort((a, b) => a - b)) {
      if (previous !== undefined && day - previous <= 7 * DAY && day > previous + DAY) {
        closed.push({ from: previous + DAY, to: day - 1 });
      }
      if (day === window.from) sessionStart = sessions.get(day);
      previous = day;
    }
  } else {
    let stopped: number | undefined;
    for (const { time, kind } of events) {
      if (stopping.has(kind)) {
        stopped ??= time;
      } else {
        if (stopped !== undefined && time - stopped <= 7 * DAY) closed.push(closedSlots(stopped, time, step));
        stopped = undefined;
      }
    }
  }
  return { closed: clipRanges(closed, window), sessionStart };
}

export function futuresCalendar(options: MassiveHistoryOptions, port: EgressPort) {
  const now = options.now ?? Date.now;
  const products = new Map<string, Product>();
  const schedules = new Map<string, Schedule>();
  const get = (url: string) => callMassive({
    url, auth: options.auth, gate: options.gate, bucket: 'futures', fetch: port.fetchJson,
  });

  async function productOf(ticker: string): Promise<Product | undefined> {
    const known = products.get(ticker);
    if (known) return known;
    // 合约代码不一定是品种 + 月份 + 年份。按合约查官方品种和交易所，不能猜前缀。
    const body = await get(endpoint('/futures/v1/contracts', { ticker, limit: 1 }, options.base));
    const row = recordOf(resultsOf(body)[0]);
    const code = textOf(row?.['product_code']);
    const venue = textOf(row?.['trading_venue']);
    if (row?.['ticker'] !== ticker || !code || !venue) return;
    if (products.size >= 4096) products.delete(products.keys().next().value!);
    products.set(ticker, { code, venue });
    return { code, venue };
  }

  async function load(product: Product, window: Range): Promise<Event[]> {
    const key = product.venue + ':' + product.code;
    const cached = schedules.get(key);
    if (cached && cached.expires > now() && cached.from <= window.from && cached.to >= window.to) return cached.events;
    // 为同一品种的多合约和连续分页复用日程。查询两端多取一周以确认跨假期的休市区间。
    const from = dayFloor(window.from) - 7 * DAY;
    const to = dayFloor(window.to) + 7 * DAY;
    const path = '/futures/v1/schedules';
    let url = endpoint(path, {
      product_code: product.code, trading_venue: product.venue,
      'session_end_date.gte': iso(from - 7 * DAY), 'session_end_date.lte': iso(to + 7 * DAY), limit: 1000,
    }, options.base);
    const seen = new Set<string>();
    const unique = new Map<string, Event>();
    for (;;) {
      if (seen.size >= 16 || seen.has(url)) return [];
      seen.add(url);
      const body = recordOf(await get(url));
      if (body?.['status'] !== 'OK' || !Array.isArray(body['results'])) return [];
      for (const raw of body['results']) {
        const event = eventOf(raw, product);
        if (!event) return [];
        unique.set([event.day, event.time, event.kind].join('/'), event);
      }
      if (body['next_url'] == null) break;
      const next = textOf(body['next_url']);
      if (!next) return [];
      const cursor = new URL(next, url).searchParams.get('cursor');
      if (!cursor) return [];
      url = endpoint(path, { cursor }, options.base);
    }
    const events = [...unique.values()].sort((a, b) => a.time - b.time);
    if (schedules.size >= 128) schedules.delete(schedules.keys().next().value!);
    schedules.set(key, { from, to, expires: now() + 3_600_000, events });
    return events;
  }

  return async (ticker: string, window: Range, step: number) => {
    try {
      const product = await productOf(ticker);
      if (product) return closures(await load(product, window), window, step);
    } catch (error) {
      // 日程无权限、暂不可用或超过历史深度时，仍尝试聚合，不生成休市断言。
      if (error instanceof MassiveError && error.code !== 'forbidden' && error.code !== 'upstream') throw error;
    }
    return { closed: [], sessionStart: undefined };
  };
}
