/**
 * 「持仓」页签的数据层:把资产包暴露的组合持仓折成自选表的行与分组段。
 *
 * ## 为什么按组合分段、允许同一标的重复
 *
 * 持仓的权威是**某个组合里的一份头寸**（数量、成本、盈亏）。同一只票在两个账户/
 * 策略里各有一份，合并成一行会让「这份头寸是哪本账的」消失。所以这里只在**组合内**
 * 保持行，跨组合不去重 —— 分组标题就是组合标签。
 *
 * ## 只借自选表的列
 *
 * 持仓行不带价格：价格/涨跌/分时仍走自选表的行情订阅。这样持仓页用的就是用户
 * 自己配置的列，而不是资产页那套账目列。
 *
 * @module dsh-invest-watchlist/client/positions
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { InstrumentId, WatchlistItem, WatchlistLabel, WatchlistQuote } from 'dsh-invest/client/service';
import type {
  InvestAssetPortfolio,
  InvestAssetPosition,
  InvestAssetReadResult,
  InvestAssetService,
} from 'dsh-invest-asset/client/service';
import { displayNameOf } from './query.ts';
import { venueOf, type ItemSection, type RowItem } from './grouping.ts';

/** 只取服务面的 `read`（测试可以给一个更小的替身）。 */
export type PositionsSource = Pick<InvestAssetService, 'read'>;

/** 持仓服务的位置：晚到的服务要让已经渲染的页签重画。 */
export interface PositionsSourceStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): PositionsSource | undefined;
}

/**
 * 把未知值收窄成持仓服务。
 * @param value - `ctx.investAsset`。
 * @returns 服务面；形状不符时 undefined。
 */
export function positionsSourceOf(value: unknown): PositionsSource | undefined {
  const face = typeof value === 'object' && value !== null
    ? value as Record<string, unknown>
    : null;
  return face !== null && typeof face.read === 'function' ? value as PositionsSource : undefined;
}

/** 持仓页签的读取状态。 */
export interface PositionsState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly portfolios: readonly InvestAssetPortfolio[];
  readonly updatedAt: number;
  readonly refreshing: boolean;
  readonly error?: { readonly code: string; readonly message: string; readonly retryable: boolean };
}

/** 读取依赖。 */
export interface PositionsReadOptions {
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 页签可见且面板在线时才排轮询。 */
  readonly visible: boolean;
  readonly refreshSec: number;
}

/** 一次读取的结果面。 */
export interface PositionsRead {
  readonly state: PositionsState;
  refresh(): void;
}

/** 市场段的判定与 `grouping.ts` 的 `marketOf` 同一条；只用于拆 instrumentId。 */
const MARKET_SEGMENT = /^(?:spot|margin|perp|linear|inverse|future|option)-|^(?:spot|margin|perp)$/;

/**
 * 从 instrumentId 拆出 provider / 市场键 / ticker。
 *
 * 持仓来自执行器，只给 `venue[:market]:ticker` 这一串；自选行的行情订阅需要
 * `market` 提示，名称格需要 ticker。
 * @param instrumentId - 执行器给的标的 id。
 * @returns 自选行的身份字段；拆不出来时为空对象。
 */
function identityOf(instrumentId: string): Pick<WatchlistItem, 'provider' | 'market' | 'ticker'> {
  const segments = instrumentId.split(':');
  // 现货账户快照给的是 `BTC/USDT`:没有 venue 段，别把整串当 provider。
  if (segments.length < 2) return {};
  const provider = segments[0]?.trim() ?? '';
  if (provider === '') return {};
  let rest = segments.slice(1);
  let market: string | undefined;
  const second = rest[0]?.trim() ?? '';
  if (second !== '' && MARKET_SEGMENT.test(second)) {
    market = second;
    rest = rest.slice(1);
  }
  const ticker = rest.join(':').trim();
  return {
    provider,
    ...(market === undefined ? {} : { market }),
    ...(ticker === '' ? {} : { ticker }),
  };
}

/**
 * 把一个持仓折成自选行。
 *
 * `groupId` 是组合 id，`order` 是组合内的下标；两者让「按组合分段」与排序共用
 * 自选已有的那套纯函数。
 * @param portfolio - 组合切片。
 * @param position - 一份头寸。
 * @param index - 组合内下标（同一组合里出现重复标的时也保证 id 唯一）。
 * @returns 自选行。
 */
function itemOf(
  portfolio: InvestAssetPortfolio,
  position: InvestAssetPosition,
  index: number,
): WatchlistItem {
  return {
    id: `positions:${portfolio.id}:${index}`,
    instrumentId: position.instrumentId as InstrumentId,
    groupId: portfolio.id,
    order: index,
    addedAt: 0,
    ...identityOf(position.instrumentId),
  };
}

/**
 * 全部持仓行（保持组合顺序与组合内顺序）。
 * @param portfolios - 组合切片。
 * @returns 自选行。
 */
export function positionItemsOf(portfolios: readonly InvestAssetPortfolio[]): WatchlistItem[] {
  const items: WatchlistItem[] = [];
  for (const portfolio of portfolios) {
    portfolio.positions.forEach((position, index) => {
      items.push(itemOf(portfolio, position, index));
    });
  }
  return items;
}

/** 全部持仓的行数（同一标的跨组合重复计数）。 */
export function positionCountOf(portfolios: readonly InvestAssetPortfolio[]): number {
  let count = 0;
  for (const portfolio of portfolios) count += portfolio.positions.length;
  return count;
}

/**
 * 搜索过滤：命中范围与自选的搜索一致（名称/代码/instrumentId）。
 * @param items - 持仓行。
 * @param q - 搜索词。
 * @param quotes - 行情（名称来自行情）。
 * @param labels - 显示缓存。
 * @returns 过滤后的行。
 */
export function filterPositionItems(
  items: readonly WatchlistItem[],
  q: string,
  quotes: ReadonlyMap<string, WatchlistQuote>,
  labels: Readonly<Record<string, WatchlistLabel>> | undefined,
): readonly WatchlistItem[] {
  const needle = q.trim().toLowerCase();
  if (needle === '') return items;
  return items.filter((item) => {
    const display = displayNameOf(item, quotes.get(String(item.instrumentId)), labels);
    return [display.name, display.code, String(item.instrumentId)].join('\n').toLowerCase().includes(needle);
  });
}

/**
 * 按组合分段。
 *
 * 组合的顺序以 `portfolios` 为准（资产包给的就是账本顺序）；组合内保持传进来的
 * 顺序（即当前排序）。没有持仓的组合不画标题行。
 * @param items - 当前视图的持仓行。
 * @param portfolios - 组合切片。
 * @returns 分段。
 */
export function groupPositionItems(
  items: readonly WatchlistItem[],
  portfolios: readonly InvestAssetPortfolio[],
): ItemSection[] {
  const buckets = new Map<string, RowItem[]>();
  for (const item of items) {
    const bucket = buckets.get(item.groupId);
    const row: RowItem = { item, venues: [venueOf(item)] };
    if (bucket === undefined) buckets.set(item.groupId, [row]);
    else bucket.push(row);
  }
  const sections: ItemSection[] = [];
  const seen = new Set<string>();
  for (const portfolio of portfolios) {
    seen.add(portfolio.id);
    const rows = buckets.get(portfolio.id);
    if (rows === undefined || rows.length === 0) continue;
    sections.push({ key: `positions:${portfolio.id}`, label: portfolio.label, rows });
  }
  // 持仓刷新与组合列表之间可能有一帧错位：仍然把行画出来，不静默吞掉。
  for (const [groupId, rows] of buckets) {
    if (seen.has(groupId) || rows.length === 0) continue;
    sections.push({ key: `positions:${groupId}`, label: groupId, rows });
  }
  return sections;
}

/** 轮询用的初始状态。 */
function initialState(): PositionsState {
  return { status: 'idle', portfolios: [], updatedAt: 0, refreshing: false };
}

/**
 * 读持仓并按间隔轮询。
 *
 * 页签不可见时不排下一次（与自选表的轮询同一条规则）；定时器在**上一次请求落定后**
 * 才排，慢网络下不会叠加请求。
 * @param source - 持仓服务；缺席时什么都不做。
 * @param enabled - 当前是不是「持仓」页签。
 * @param options - 会话/工作区/可见性与刷新间隔。
 * @returns 状态与手动刷新。
 */
export function usePositions(
  source: PositionsSource | undefined,
  enabled: boolean,
  options: PositionsReadOptions,
): PositionsRead {
  const [state, setState] = useState<PositionsState>(initialState);
  const [tick, setTick] = useState(0);
  const requestId = useRef(0);
  const { sessionId, workspace, visible, refreshSec } = options;

  useEffect(() => {
    if (!enabled || source === undefined) return undefined;
    let cancelled = false;
    const id = requestId.current + 1;
    requestId.current = id;
    setState((prev) => ({
      ...prev,
      status: prev.status === 'ready' ? 'ready' : 'loading',
      refreshing: true,
      error: undefined,
    }));
    void source.read({
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(workspace === undefined ? {} : { workspace }),
    }).then((result: InvestAssetReadResult) => {
      if (cancelled || requestId.current !== id) return;
      if (result.ok) {
        setState({
          status: 'ready',
          portfolios: result.portfolios,
          updatedAt: Date.now(),
          refreshing: false,
        });
        return;
      }
      setState((prev) => ({
        ...prev,
        status: prev.status === 'ready' ? 'ready' : 'error',
        refreshing: false,
        error: { code: result.code, message: result.message, retryable: result.retryable },
      }));
    });
    return () => { cancelled = true; };
  }, [enabled, source, sessionId, workspace, tick]);

  useEffect(() => {
    if (!enabled || !visible || state.refreshing || state.status === 'idle') return undefined;
    const ms = Math.max(1, Math.round(refreshSec)) * 1000;
    const timer = setTimeout(() => { setTick((value) => value + 1); }, ms);
    return () => { clearTimeout(timer); };
  }, [enabled, visible, refreshSec, state.refreshing, state.status, state.updatedAt]);

  const refresh = useCallback((): void => {
    setTick((value) => value + 1);
  }, []);
  return { state, refresh };
}
