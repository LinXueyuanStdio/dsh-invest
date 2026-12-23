/**
 * 交易界面标的名字：按需从目录补显示名。
 *
 * 图表左上角的 symbol info 用的是目录 name/description；持仓与下单也要把
 * 同一个名字放在代码旁边。目录名不在会话视图里，这里只对「界面上会显示的
 * 结构化标的」查一次并缓存，再写回视图副本的 `instrument.name`。
 *
 * @module dsh-invest/client/symbol-names
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExecutorSessionView, InstrumentRef } from 'dsh-invest-executor-api';
import { instrumentRefKey } from '../shared/invest/identity.ts';
import { createCatalogApi } from './catalog-api.ts';
import type { TicketInstrument } from './executor-instruments.ts';

const catalog = createCatalogApi();
/** 已解析到的正结果；失败不缓存，下次挂载可以重试。 */
const NAME_CACHE = new Map<string, string>();
const PENDING = new Map<string, Promise<string | undefined>>();

/**
 * 查一个结构化标的的目录显示名。
 * @param instrument - venue / ticker / market。
 * @returns 目录 name；失败或没有目录时 undefined。
 */
export function resolveInstrumentName(instrument: InstrumentRef): Promise<string | undefined> {
  const key = instrumentRefKey(instrument);
  const cached = NAME_CACHE.get(key);
  if (cached !== undefined) return Promise.resolve(cached);
  const pending = PENDING.get(key);
  if (pending !== undefined) return pending;
  const request = catalog.symbol(instrument.venue, instrument.ticker, instrument.market)
    .then((info) => {
      const name = info?.name?.trim() ?? '';
      if (name === '') return undefined;
      NAME_CACHE.set(key, name);
      return name;
    })
    .catch(() => undefined)
    .finally(() => { PENDING.delete(key); });
  PENDING.set(key, request);
  return request;
}

/**
 * 需要查名字的标的：当前持仓、账户出生名单里的标的，以及票据清单里还没 label 的行。
 * @param view - 会话视图；首帧未到时 undefined。
 * @param lists - 按执行器缓存的下单标的清单。
 * @returns 去重后的结构化标的。
 */
export function symbolNameCandidates(
  view: ExecutorSessionView | undefined,
  lists: Readonly<Record<string, readonly TicketInstrument[]>>,
): InstrumentRef[] {
  const byKey = new Map<string, InstrumentRef>();
  const add = (instrument: InstrumentRef): void => {
    const key = instrumentRefKey(instrument);
    if (byKey.has(key)) return;
    byKey.set(key, instrument);
  };
  for (const position of view?.positions ?? []) add(position.instrument);
  for (const order of view?.orders ?? []) if (order.instrument !== undefined) add(order.instrument);
  for (const approval of view?.approvals ?? []) {
    if (approval.orderView?.instrument !== undefined) add(approval.orderView.instrument);
  }
  for (const account of view?.accounts ?? []) for (const instrument of account.instruments ?? []) add(instrument);
  for (const rows of Object.values(lists)) {
    for (const row of rows) {
      if (row.label !== undefined && row.label.trim() !== '') continue;
      add({
        venue: row.venue,
        ticker: row.ticker,
        ...(row.market === undefined ? {} : { market: row.market }),
      });
    }
  }
  return [...byKey.values()];
}

/**
 * 用名字表给视图里的结构化标的补上 `name`（只在视图副本上改，不写回日志）。
 * @param view - 会话视图。
 * @param names - instrumentRefKey → 目录名。
 * @returns 带 `instrument.name` 的视图副本。
 */
export function withInstrumentNames(
  view: ExecutorSessionView,
  names: ReadonlyMap<string, string>,
): ExecutorSessionView {
  if (names.size === 0) return view;
  const named = (instrument: InstrumentRef): InstrumentRef => {
    if (instrument.name !== undefined && instrument.name.trim() !== '') return instrument;
    const name = names.get(instrumentRefKey(instrument));
    return name === undefined || name === '' ? instrument : { ...instrument, name };
  };
  return {
    ...view,
    positions: view.positions.map((position) => ({ ...position, instrument: named(position.instrument) })),
    orders: view.orders.map((order) => order.instrument === undefined ? order : { ...order, instrument: named(order.instrument) }),
    fills: view.fills.map((fill) => fill.instrument === undefined ? fill : { ...fill, instrument: named(fill.instrument) }),
    approvals: view.approvals.map((approval) => approval.orderView?.instrument === undefined
      ? approval
      : { ...approval, orderView: { ...approval.orderView, instrument: named(approval.orderView.instrument) } }),
  };
}

/**
 * 对一组标的异步查目录名。
 * @param instruments - 结构化标的。
 * @returns instrumentRefKey → 目录名。
 */
function useCatalogSymbolNames(instruments: readonly InstrumentRef[]): ReadonlyMap<string, string> {
  const signature = useMemo(
    () => instruments.map((instrument) => instrumentRefKey(instrument)).sort().join('\u0001'),
    [instruments],
  );
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map());
  const attempted = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    for (const instrument of instruments) {
      if (instrument.name !== undefined && instrument.name.trim() !== '') continue;
      const key = instrumentRefKey(instrument);
      if (names.has(key) || attempted.current.has(key)) continue;
      attempted.current.add(key);
      void resolveInstrumentName(instrument).then((name) => {
        if (!mounted.current || name === undefined) return;
        setNames((current) => {
          if (current.get(key) === name) return current;
          const next = new Map(current);
          next.set(key, name);
          return next;
        });
      });
    }
  }, [signature]);
  return names;
}

/**
 * 会话视图 → 补了目录名的视图副本。
 * @param view - 当前会话视图。
 * @param lists - 按执行器缓存的下单标的清单。
 * @returns 名字表与补了名字的视图。
 */
export function useNamedExecutorView(
  view: ExecutorSessionView | undefined,
  lists: Readonly<Record<string, readonly TicketInstrument[]>>,
): { readonly names: ReadonlyMap<string, string>; readonly view: ExecutorSessionView | undefined } {
  const candidates = useMemo(() => symbolNameCandidates(view, lists), [view, lists]);
  const names = useCatalogSymbolNames(candidates);
  const namedView = useMemo(
    () => view === undefined ? undefined : withInstrumentNames(view, names),
    [view, names],
  );
  return { names, view: namedView };
}
