/**
 * 目录宿主动作：让 agent 通过唯一的 `invest_action` 查标的目录。
 *
 * 本地目录搜索、单标的、事件、状态、刷新与换源都经内存 req/res
 * 适配器调用 `handleCatalogRoute`，与页面/HTTP 共用同一条命令路径 —— 400/404/503
 * 的语义、keyset 游标与刷新目标解析只有一份实现。
 *
 * 合约标的类型由来源直接提供，本地目录尚未同步时也能查。
 * `data.screen_instruments` 没有 HTTP 路由，直接走
 * `CatalogService.screen`；只读 SQL 的护栏在 store 的 AST 双层校验 + SQLite
 * authorizer 里，动作本身不另造一套。
 *
 * 刷新动作要把调用方工作区带下去：目录刷新走 `fetchJsonFor`，代理/凭据/退避都按
 * 那次请求的工作区取，与页面发起的刷新一致。
 *
 * @module dsh-invest/host/catalog/actions
 */

import { codedError, type ActionRunContext, type InvestAction } from '../../shared/actions.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import { venueId } from '../../shared/invest/identity.ts';
import { ASSET_CLASSES, isAssetClass } from '../../shared/market/ids.ts';
import { callInMemoryRoute, type InMemoryReply } from '../actions/in-memory-route.ts';
import {
  optionalBoolean,
  optionalInteger,
  optionalText,
  recordOf,
  requiredText,
  stringsOf,
} from '../actions/inputs.ts';
import { pageOf, pagination } from '../data/pagination.ts';
import { INSTRUMENT_SCHEMA, type ActionInstrument } from '../data/instrument-ref.ts';
import { handleCatalogRoute, type CatalogRouteDeps } from './routes.ts';
import { CatalogScreenError } from './screen.ts';
import { SCREEN_MAX_ROWS } from './sqlsafe.ts';

/** 动作拿目录依赖的方式；工作区来自本次调用的会话 cwd。 */
export type CatalogDepsFor = (context?: ActionRunContext) => CatalogRouteDeps;

/** 搜索一次返回的默认/最大行数。翻页用 `nextCursor`。 */
const SEARCH_LIMIT_DEFAULT = 20;
const SEARCH_LIMIT_MAX = 200;
/** 只读 SQL 默认返回行数。 */
const SCREEN_LIMIT_DEFAULT = 100;
/** SQL 文本上限：正常筛选语句远小于它。 */
const SQL_MAX_LENGTH = 4_000;
/** 一次搜索最多几个 venue 过滤。 */
const VENUES_MAX = 64;
// 目录游标包含多列排序键，带价格和成交额时常超过普通字段长度。
const CURSOR_MAX = 4096;

export interface CatalogUnderlying {
  readonly instrument: ActionInstrument;
  readonly underlyingType: string;
  readonly underlyingSubType?: readonly string[];
  readonly baseAsset?: string;
  readonly contractType?: string;
}

export type ReadUnderlyings = (
  venue: string,
  context?: ActionRunContext,
) => Promise<readonly CatalogUnderlying[]>;

type Reply = InMemoryReply;

/** 与页面/HTTP 共用同一条命令路径：把目录的路由处理器接到内存适配器上。 */
function call(
  deps: CatalogRouteDeps,
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
): Promise<Reply> {
  return callInMemoryRoute(
    (req, res, route) => handleCatalogRoute(req, res, route, deps),
    { method, path, ...(body === undefined ? {} : { body }), owner: '目录' },
  );
}

/** HTTP 状态折成动作失败码；消息原样保留，agent 不需要猜。 */
function failed(reply: Reply): never {
  const message = typeof reply.body['message'] === 'string' ? reply.body['message'] : `HTTP ${reply.status}`;
  if (reply.status === 503) throw codedError('not-implemented', message);
  if (reply.status >= 400 && reply.status < 500) throw codedError('bad-args', message);
  throw codedError('data-unavailable', message);
}

/** 成功响应；4xx/5xx 抛出。 */
function ok(reply: Reply): Record<string, unknown> {
  if (reply.status >= 400) failed(reply);
  return reply.body;
}

function missingInCatalog({ venue, market, ticker }: ActionInstrument) {
  return {
    ok: false,
    code: 'not-found',
    message: `目录里没有 ${venue}:${ticker} (${market})，先用 data.search_instrument 找代码。`,
  };
}

/** 可选品种类别。 */
function optionalAssetClass(args: unknown, key = 'assetClass'): string | undefined {
  const value = recordOf(args)?.[key];
  if (value === undefined) return undefined;
  if (!isAssetClass(value)) throw codedError('bad-args', `${key} 必须是 ${ASSET_CLASSES.join(' / ')} 之一`);
  return value;
}

/** 查询串；空值不写进去。 */
function searchOf(pairs: readonly (readonly [string, string | undefined])[]): string {
  const query = new URLSearchParams();
  for (const [key, value] of pairs) {
    if (value !== undefined && value !== '') query.set(key, value);
  }
  const text = query.toString();
  return text === '' ? '' : `?${text}`;
}

function instrumentQuery({ venue, market, ticker }: ActionInstrument): string {
  return searchOf([['venue', venue], ['ticker', ticker], ['market', market]]);
}

function instrumentRow({ venue, market, ticker, ...fields }: Record<string, unknown>) {
  return { ...fields, instrument: { venue, market, ticker } };
}

function instrumentRows(rows: unknown, eventVenue?: string) {
  // 同一事件下的 outcome 都在发起查询的 venue，HTTP 仅返回各行的 market 和 ticker。
  if (!Array.isArray(rows)) throw codedError('data-unavailable', '目录未返回标的列表');
  return rows.map((row) => instrumentRow({ venue: eventVenue, ...recordOf(row) }));
}

/** 只读取请求的档案分区。预测市场的同事件选项与跨源候选各自保留缺失状态。 */
export async function readCatalogSection(
  deps: CatalogRouteDeps,
  instrument: ActionInstrument,
  section: 'identity' | 'alternatives' | 'outcomes',
) {
  const route = { identity: 'instrument', alternatives: 'alternatives', outcomes: 'event' }[section];
  const reply = await call(deps, 'GET', '/catalog/' + route + instrumentQuery(instrument));
  if (reply.status === 404) return missingInCatalog(instrument);
  if (section === 'outcomes') return { rows: instrumentRows(ok(reply)['rows'], instrument.venue) };
  if (section === 'alternatives') {
    const body = ok(reply);
    return {
      ...(body['name'] === undefined ? {} : { name: body['name'] }),
      candidates: instrumentRows(body['candidates']),
    };
  }
  const { ok: _ok, asOf, stale, generation, ...row } = ok(reply);
  return { row: instrumentRow(row), asOf, stale, generation };
}

/** slot 摘要里只保留 agent 决策要用的字段。 */
function compactSlot(slot: Record<string, unknown>): Record<string, unknown> {
  const lastError = recordOf(slot['lastError']);
  const missing = Array.isArray(slot['missing']) ? slot['missing'] : [];
  return {
    catalogId: slot['id'],
    venue: slot['venue'],
    market: slot['market'],
    ...(slot['assetClass'] === undefined ? {} : { assetClass: slot['assetClass'] }),
    rows: slot['rows'],
    state: slot['state'],
    stale: slot['stale'],
    ...(missing.length === 0 ? {} : { missing }),
    ...(typeof slot['asOf'] !== 'number' || slot['asOf'] === 0 ? {} : { asOf: slot['asOf'] }),
    ...(typeof slot['source'] !== 'string' || slot['source'] === '' ? {} : { source: slot['source'] }),
    ...(slot['blocked'] === true ? { blocked: true } : {}),
    ...(typeof slot['nextRefreshAt'] !== 'number' ? {} : { nextRefreshAt: slot['nextRefreshAt'] }),
    ...(lastError === undefined ? {} : {
      lastError: {
        code: lastError['code'],
        message: lastError['message'],
      },
    }),
  };
}

/** 一页搜索结果投影成动作回执；缺字段不写键。 */
function searchResultOf(body: Record<string, unknown>): Record<string, unknown> {
  return {
    query: body['q'],
    rows: instrumentRows(body['rows']),
    total: body['total'],
    limit: body['limit'],
    revision: body['revision'],
    staleSlots: body['staleSlots'],
    ...(body['nextCursor'] === undefined ? {} : { nextCursor: body['nextCursor'] }),
    ...(body['asOf'] === undefined ? {} : { asOf: body['asOf'] }),
  };
}

function searchVenues(args: unknown): string[] | undefined {
  const venue = recordOf(args)?.venue === undefined ? undefined : requiredText(args, 'venue', VENUE.maxLength);
  const venues = stringsOf(args, 'venues', VENUES_MAX);
  if (venue && venues) throw codedError('bad-args', 'venue 与 venues 只能指定一个');
  // HTTP 以逗号分隔多个来源，先逐项校验，避免单个 id 在路由层被拆成多个。
  try {
    return venue ? [venueId(venue)] : venues?.map(venueId);
  } catch {
    throw codedError('bad-args', 'venue 不合法，请用 data.list_catalogs 核对来源');
  }
}

async function searchUnderlyings(
  read: ReadUnderlyings,
  { venue, underlyingType, query, market, limit, cursor = '0' }: {
    venue: string; underlyingType: string; query: string; market?: string; limit: number; cursor?: string;
  },
  context?: ActionRunContext,
) {
  const start = Number(cursor);
  if (!/^(0|[1-9]\d*)$/.test(cursor) || !Number.isSafeInteger(start)) {
    throw codedError('bad-args', 'cursor 应为上次返回的 nextCursor');
  }
  if (context?.signal?.aborted) throw codedError('superseded', '数据请求已取消');
  const items = await read(venue, context);
  if (context?.signal?.aborted) throw codedError('superseded', '数据请求已取消');
  const term = query.toUpperCase();
  const compact = term.replace(/[/_:.-]/g, '');
  const type = underlyingType.toUpperCase();
  const hits = items.filter((item) =>
    item.instrument.venue === venue
    && (market === undefined || item.instrument.market === market)
    && item.underlyingType.toUpperCase() === type
    && (item.instrument.ticker.toUpperCase().includes(term)
      || (compact && item.instrument.ticker.toUpperCase().replace(/[/_:.-]/g, '').includes(compact))
      || item.baseAsset?.toUpperCase().includes(term)));
  return {
    query,
    underlyingTypes: [...new Set(items.filter(item => item.instrument.venue === venue
      && (!market || item.instrument.market === market)).map(item => item.underlyingType))].sort(),
    rows: hits.slice(start, start + limit),
    total: hits.length,
    limit,
    ...(start + limit < hits.length ? { nextCursor: String(start + limit) } : {}),
  };
}

const { venue: VENUE, market: MARKET } = INSTRUMENT_SCHEMA.properties;
const catalogFilters = {
  venue: VENUE,
  venues: {
    type: 'array', items: VENUE, minItems: 1, maxItems: VENUES_MAX,
    description: '只搜这些 venue，与 venue 二选一，省略时搜索全部已注册目录',
  },
  assetClass: { type: 'string', enum: ASSET_CLASSES },
  assetClasses: {
    type: 'array', items: { type: 'string', enum: ASSET_CLASSES }, minItems: 1, maxItems: ASSET_CLASSES.length,
    description: '只搜这些品种，与 assetClass 二选一',
  },
} as const;

function searchAssetClasses(args: unknown) {
  const one = optionalAssetClass(args);
  const many = stringsOf(args, 'assetClasses', ASSET_CLASSES.length);
  if (one && many) throw codedError('bad-args', 'assetClass 与 assetClasses 只能指定一个');
  return one ? [one] : many;
}

const SYMBOL_ROWS = {
  type: 'array',
  items: {
    type: 'object', required: ['instrument'],
    properties: {
      instrument: INSTRUMENT_SCHEMA, assetClass: { type: 'string' }, name: { type: 'string' },
      underlyingType: { type: 'string' }, baseAsset: { type: 'string' }, contractType: { type: 'string' },
      underlyingSubType: { type: 'array', items: { type: 'string' } }, tradFi: { type: 'boolean' },
    },
    additionalProperties: true, description: '其余列由目录来源或 SQL 投影决定',
  },
} as const;

const SEARCH_RETURNS = {
  type: 'object', required: ['query', 'rows', 'total'],
  description: '将 rows[].instrument 传给 data.view_instrument，用 nextCursor 翻页。合约清单可包含 underlyingType、baseAsset 和 contractType。',
  properties: {
    query: { type: 'string' },
    underlyingTypes: { type: 'array', items: { type: 'string' } },
    rows: SYMBOL_ROWS,
    total: { type: 'integer' },
    limit: { type: 'integer' },
    revision: { type: 'integer' },
    nextCursor: { type: 'string' },
    staleSlots: { type: 'array', items: { type: 'string' } },
    asOf: { type: 'integer', description: '这批行的上游时刻（epoch ms）' },
  },
} as const;

const SCREEN_RETURNS = {
  type: 'object', required: ['rows', 'truncated'],
  description: '只读 SQL 的结果行（含 instrument 和目录列）',
  properties: {
    rows: SYMBOL_ROWS,
    truncated: { type: 'boolean', description: '结果超过本次 limit 时为 true' },
  },
} as const;

/**
 * 创建目录动作。
 * @param depsFor - 本次调用的目录依赖（工作区用于刷新时的出站面）。
 * @param readUnderlyings - 来源提供的合约标的清单，可独立于本地目录。
 * @returns 动作定义。
 */
export function createCatalogActions(
  depsFor: CatalogDepsFor,
  readUnderlyings?: ReadUnderlyings,
): InvestAction[] {
  const search: InvestAction = {
    name: 'data.search_instrument',
    side: 'host',
    title: '按名称、代码或事件搜索标的，支持按来源、市场、品种和合约标的类型筛选',
    args: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: {
          type: 'string',
          maxLength: 200,
          description: '关键词（代码 / 名称 / 事件标题）；留空 = 按市值→成交额→价格浏览，用来列一个市场的标的',
        },
        ...catalogFilters,
        underlyingType: {
          type: 'string',
          description: '按来源提供的合约标的类型筛选，如 EQUITY。返回 underlyingTypes 列出该市场的其他类别，各地区股票可能单独分类。须指定单个 venue，不与 assetClass 或 assetClasses 合用。',
        },
        market: MARKET,
        limit: {
          type: 'integer', minimum: 1, maximum: SEARCH_LIMIT_MAX,
          description: `本次最多几行，缺省 ${SEARCH_LIMIT_DEFAULT}`,
        },
        cursor: { type: 'string', maxLength: CURSOR_MAX, description: '翻页游标：上一次返回的 nextCursor' },
      },
    },
    returns: SEARCH_RETURNS,
    idempotency: 'pure',
    timeoutMs: 10_000,
    examples: [
      { query: '茅台', limit: 10 },
      { venue: 'binance', underlyingType: 'EQUITY', limit: 20 },
      { query: 'BTC', venues: ['binance'], assetClass: 'crypto', limit: 20 },
      { query: '', venues: ['tencent'], assetClasses: ['etf'], market: 'etf', limit: 20 },
    ],
    errors: ['bad-args', 'not-implemented', 'data-unavailable', 'superseded'],
    links: ['data.view_instrument', 'data.list_catalogs', 'watchlist.add'],
    async run(args, context) {
      const query = optionalText(args, 'query', 200) ?? '';
      const venues = searchVenues(args);
      const assetClasses = searchAssetClasses(args);
      const market = optionalText(args, 'market', MARKET.maxLength);
      const limit = optionalInteger(args, 'limit', 1, SEARCH_LIMIT_MAX) ?? SEARCH_LIMIT_DEFAULT;
      const cursor = optionalText(args, 'cursor', CURSOR_MAX);
      const underlyingType = recordOf(args)?.underlyingType === undefined ? undefined : requiredText(args, 'underlyingType');
      if (underlyingType) {
        if (venues?.length !== 1 || assetClasses) {
          throw codedError('bad-args', 'underlyingType 需要单个 venue，不可与 assetClass 或 assetClasses 合用');
        }
        if (!readUnderlyings) throw codedError('not-implemented', '当前没有合约标的清单');
        return searchUnderlyings(readUnderlyings, {
          venue: venues[0]!, underlyingType, query, market, limit, cursor,
        }, context);
      }
      const path = `/catalog/search${searchOf([
        ['q', query],
        ['venues', venues?.join(',')],
        ['classes', assetClasses?.join(',')],
        ['market', market],
        ['limit', String(limit)],
        ['cursor', cursor],
      ])}`;
      const body = ok(await call(depsFor(context), 'GET', path));
      return searchResultOf(body);
    },
  };

  const slots: InvestAction = {
    name: 'data.list_catalogs',
    side: 'host',
    title: '列出市场目录的覆盖与状态（行数 / active / stale / 最近错误 / 下次刷新），回答「哪个市场有标的」',
    args: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...catalogFilters, market: MARKET, ...pagination,
      },
    },
    returns: {
      type: 'object', required: ['available', 'catalogs', 'total'],
      description: '目录版本、可用性和分页后的市场目录摘要',
      properties: {
        available: { type: 'boolean', description: 'SQLite 索引是否已打开' },
        revision: { type: 'integer' },
        total: { type: 'integer', description: '过滤后的 slot 数（截断前）' },
        nextCursor: { type: 'string' },
        catalogs: { type: 'array', items: { type: 'object' } },
        scheduler: { type: 'object', description: '刷新队列：pending / active / 下次到期' },
      },
    },
    idempotency: 'pure',
    timeoutMs: 5_000,
    examples: [{ venue: 'tencent' }, { assetClass: 'etf', limit: 20 }],
    errors: ['bad-args', 'not-implemented'],
    links: ['data.refresh_catalog', 'data.search_instrument'],
    async run(args, context) {
      const venues = searchVenues(args);
      const market = optionalText(args, 'market', MARKET.maxLength);
      const assetClasses = searchAssetClasses(args);
      const page = pageOf(args);
      const body = ok(await call(depsFor(context), 'GET', '/catalog/slots'));
      const index = recordOf(body['index']);
      const all = Array.isArray(body['slots']) ? body['slots'] as Record<string, unknown>[] : [];
      const matching = all.filter((slot) =>
        (!venues || venues.includes(String(slot.venue)))
        && (market === undefined || slot['market'] === market)
        && (!assetClasses || assetClasses.includes(String(slot.assetClass))));
      const { items, ...meta } = page(matching);
      return {
        available: index?.['available'] === true,
        revision: body['revision'],
        ...meta,
        catalogs: items.map(compactSlot),
        scheduler: body['scheduler'],
      };
    },
  };

  const refresh: InvestAction = {
    name: 'data.refresh_catalog',
    side: 'host',
    title: '显式刷新一个市场目录（venue + 可选市场/品种；force 忽略冷却）',
    args: {
      type: 'object',
      additionalProperties: false,
      required: ['venue'],
      properties: {
        venue: VENUE,
        market: MARKET,
        assetClass: { type: 'string', enum: [...ASSET_CLASSES] },
        force: { type: 'boolean', description: '忽略到期时间与冷却，立刻排一次（缺省 false）' },
      },
    },
    returns: {
      type: 'object', required: ['accepted', 'skipped'],
      description: '受理与被跳过的 slot；刷新在后台跑，进度用 data.list_catalogs 看',
      properties: {
        accepted: { type: 'array', items: { type: 'object' }, description: '每项含 slot / venue / market' },
        skipped: { type: 'array', items: { type: 'object' }, description: '每项含 reason（unknown-slot / cooling-down …）' },
      },
    },
    idempotency: 'mutable',
    timeoutMs: 15_000,
    examples: [{ venue: 'tencent', market: 'etf' }, { venue: 'binance', market: 'spot', force: true }],
    errors: ['bad-args', 'not-implemented'],
    links: ['data.list_catalogs', 'data.search_instrument'],
    async run(args, context) {
      const venue = requiredText(args, 'venue', VENUE.maxLength);
      const market = optionalText(args, 'market', MARKET.maxLength);
      const assetClass = optionalAssetClass(args);
      const force = optionalBoolean(args, 'force') ?? false;
      const body = ok(await call(depsFor(context), 'POST', '/catalog/refresh', {
        targets: [{
          venue,
          ...(market === undefined ? {} : { market }),
          ...(assetClass === undefined ? {} : { assetClass }),
        }],
        force,
      }));
      const accepted = Array.isArray(body['accepted']) ? body['accepted'] : [];
      const skipped = Array.isArray(body['skipped']) ? body['skipped'] : [];
      if (accepted.length === 0) {
        const reasons = skipped
          .map((one) => recordOf(one)?.['reason'])
          .filter((one): one is string => typeof one === 'string');
        throw codedError(
          'bad-args',
          `没有可刷新的目录 slot（${reasons.length === 0 ? '没有匹配' : [...new Set(reasons)].join(' / ')}）；`
          + '用 data.list_catalogs 看这个 venue 有哪些 market。',
        );
      }
      return {
        accepted: accepted.map(({ marketType, ...slot }) => ({ ...slot, market: marketType })),
        skipped,
      };
    },
  };

  const screen: InvestAction = {
    name: 'data.screen_instruments',
    side: 'host',
    title: '对当前目录快照跑一条只读 SQL（筛选/排序/取前 N；表只有 screen_instrument）',
    args: {
      type: 'object',
      additionalProperties: false,
      required: ['sql'],
      properties: {
        sql: {
          type: 'string',
          maxLength: SQL_MAX_LENGTH,
          description: '单条 SELECT，只能引用 screen_instrument。列：venue, market, ticker, name, base, quote, '
            + 'asset_class, type, status, price, change_pct(百分数), turnover, volume, market_cap, '
            + 'float_market_cap, as_of(epoch ms)。结果必须含 venue、market 与 ticker；宿主强制 LIMIT。',
        },
        limit: {
          type: 'integer', minimum: 1, maximum: SCREEN_MAX_ROWS,
          description: `最多返回几行，缺省 ${SCREEN_LIMIT_DEFAULT}`,
        },
      },
    },
    returns: SCREEN_RETURNS,
    idempotency: 'pure',
    timeoutMs: 20_000,
    examples: [
      { sql: "SELECT * FROM screen_instrument WHERE venue = 'tencent' AND asset_class = 'equity' AND (status IS NULL OR status <> 'delisted') ORDER BY turnover DESC LIMIT 20" },
      { sql: "SELECT * FROM screen_instrument WHERE asset_class = 'etf' AND market_cap > 0 ORDER BY market_cap DESC", limit: 50 },
    ],
    errors: ['bad-args', 'not-implemented'],
    links: ['data.list_catalogs', 'watchlist.dynamic.create', 'data.view_instrument'],
    async run(args, context) {
      const sql = requiredText(args, 'sql', SQL_MAX_LENGTH);
      const limit = optionalInteger(args, 'limit', 1, SCREEN_MAX_ROWS) ?? SCREEN_LIMIT_DEFAULT;
      const deps = depsFor(context);
      if (!deps.service.available()) {
        throw codedError('not-implemented', '标的目录还没就绪（SQLite 索引未打开），data.screen_instruments 现在跑不了。');
      }
      try {
        const { rows, truncated } = deps.service.screen(sql, limit);
        if (rows.some((row) => !row.market.trim())) {
          throw codedError('bad-args', 'SQL 结果必须包含 venue、market 与 ticker 列');
        }
        return { rows: instrumentRows(rows), truncated };
      } catch (error) {
        if (error instanceof CatalogScreenError) throw codedError('bad-args', error.message);
        throw error;
      }
    },
  };

  return [search, slots, refresh, screen];
}

/**
 * 把目录动作注册进宿主动作注册表。
 * @param registry - 宿主动作注册表。
 * @param depsFor - 本次调用的目录依赖（工作区用于刷新时的出站面）。
 * @param readUnderlyings - 来源提供的合约标的清单，可独立于本地目录。
 * @returns 幂等 disposer。
 */
export function registerCatalogActions(
  registry: ActionRegistry,
  depsFor: CatalogDepsFor,
  readUnderlyings?: ReadUnderlyings,
): () => void {
  const disposers = [
    registry.describe(
      'data.list_catalogs',
      '用 data.search_instrument 查标的，将 rows[].instrument 传给 data.view_instrument，alternatives 查跨市场候选，outcomes 查同事件选项。'
      + 'data.list_catalogs 列出目录覆盖，data.screen_instruments 用只读 SQL 筛选，data.refresh_catalog 会发起刷新。',
    ),
    ...createCatalogActions(depsFor, readUnderlyings).map((action) => registry.register(action)),
  ];
  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
        /* 已清理 */
      }
    }
  };
}
