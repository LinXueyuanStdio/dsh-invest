/**
 * 标的详情的无头实例：身份、模板、活动 tab、可见性、三段 section 与 chart port。
 *
 * 这里不 import React、不 import Vela。View 只读 `getSnapshot()`；所有对外
 * 副作用（订阅 / abort / chart pause）都由这一层收口，宿主只负责「显示/隐藏」。
 *
 * @module dsh-invest/client/instrument/controller
 */

import type { DepthSnapshot, DetailResponse, DetailSection, NewsFeed, ProfileDocument } from '../../shared/detail.ts';
import { DetailClientError, type DetailApi } from '../detail-api.ts';
import type { DetailStream } from '../detail-stream.ts';
import { initialDetailState, parseDetailSymbol, type DetailSectionState } from '../detail-model.ts';
import type {
  DetailChartPort,
  InstrumentDetailController,
  InstrumentDetailPersistence,
  InstrumentDetailSnapshot,
  InstrumentDetailSlotRegistry,
  InstrumentDetailTarget,
  InstrumentDetailTemplateRegistry,
  QuoteHint,
  TemplateResolution,
} from './types.ts';

/** controller 的构造参数。 */
export interface InstrumentDetailControllerDeps {
  readonly id: string;
  readonly api: DetailApi;
  readonly stream?: DetailStream;
  readonly locale: () => 'zh' | 'en';
  readonly templates: InstrumentDetailTemplateRegistry;
  readonly slots: InstrumentDetailSlotRegistry;
  readonly persistence?: InstrumentDetailPersistence;
  readonly now?: () => number;
  readonly onFocus?: () => void;
  readonly warn?: (message: string) => void;
}

const CORE_TAB_PREFIX = 'core:';
const DEFAULT_TAB = 'core:depth';
const TTL: Readonly<Record<DetailSection, number>> = {
  depth: 2_000,
  news: 60_000,
  profile: 600_000,
};

/** 一个 tab id 是否是核心 section tab。 */
function sectionOfTab(tabId: string): DetailSection | undefined {
  if (!tabId.startsWith(CORE_TAB_PREFIX)) return undefined;
  const section = tabId.slice(CORE_TAB_PREFIX.length);
  return section === 'depth' || section === 'news' || section === 'profile' ? section : undefined;
}

function normalizeTarget(target: InstrumentDetailTarget): InstrumentDetailTarget {
  return { ...target, instrumentId: target.instrumentId.trim() };
}

/**
 * 造一个无头实例。
 * @param deps - 数据、模板、插槽与诊断端口。
 * @returns controller。
 */
export function createInstrumentDetailController(deps: InstrumentDetailControllerDeps): InstrumentDetailController {
  const now = deps.now ?? Date.now;
  const warn = deps.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const listeners = new Set<() => void>();
  const flights = new Map<DetailSection, AbortController>();
  const subs = new Map<DetailSection, () => void>();

  let disposed = false;
  let generation = 0;
  let templateSeq = 0;
  let hostVisible = false;
  let environmentVisible = true;
  let visible = false;
  let explicitTemplate: string | undefined;
  let chartPort: DetailChartPort | undefined;
  let snapshot: InstrumentDetailSnapshot = {
    id: deps.id,
    target: { instrumentId: '' },
    symbols: [],
    template: { id: 'default', resolvedBy: 'default', status: 'pending' },
    tab: DEFAULT_TAB,
    tabs: [],
    visible: false,
    sections: initialDetailState(),
    version: 0,
  };

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        warn(`详情实例: 订阅者抛错,已隔离(${String(error)})`);
      }
    }
  };

  const commit = (patch: Partial<InstrumentDetailSnapshot>): void => {
    snapshot = { ...snapshot, ...patch, version: snapshot.version + 1 };
    notify();
  };

  const sectionState = (section: DetailSection, state: DetailSectionState): void => {
    commit({ sections: { ...snapshot.sections, [section]: state } });
  };

  const isVisible = (): boolean => visible;

  const desiredSections = (): readonly DetailSection[] => {
    if (!visible) return [];
    const active = sectionOfTab(snapshot.tab);
    const wanted = new Set<DetailSection>();
    // summary depth 总是要有；active tab 是 depth 时共用同一份。
    wanted.add('depth');
    if (active !== undefined) wanted.add(active);
    return [...wanted];
  };

  const unsubscribeAll = (): void => {
    for (const off of subs.values()) {
      try { off(); } catch { /* 连接已断:退订尽力而为 */ }
    }
    subs.clear();
  };

  const abortAll = (): void => {
    for (const controller of flights.values()) controller.abort();
    flights.clear();
  };

  const applySuccess = (section: DetailSection, response: Extract<DetailResponse<unknown>, { ok: true }>): void => {
    sectionState(section, {
      status: 'ready',
      data: response.data,
      source: response.source,
      asOf: response.asOf,
      fetchedAt: now(),
      ...(response.stale === true ? { stale: true } : {}),
      ...(section === 'news' && (response.data as NewsFeed).nextCursor !== undefined
        ? { nextCursor: (response.data as NewsFeed).nextCursor }
        : {}),
    });
    if (section === 'depth') {
      const name = (response.data as DepthSnapshot).name;
      if (name !== undefined && name !== snapshot.target.name) {
        commit({ target: { ...snapshot.target, name } });
      }
    } else if (section === 'profile') {
      const title = (response.data as ProfileDocument).title;
      if (title !== '' && title !== snapshot.target.name) {
        commit({ target: { ...snapshot.target, name: title } });
      }
    }
  };

  const applyFailure = (section: DetailSection, code: string, message: string, retryable: boolean): void => {
    sectionState(section, code === 'not-covered'
      ? { status: 'empty', message }
      : { status: 'error', code, message, retryable });
  };

  const due = (section: DetailSection): boolean => {
    const state = snapshot.sections[section];
    if (state.fetchedAt === undefined) return true;
    return now() - state.fetchedAt > TTL[section];
  };

  const loadSection = async (section: DetailSection, quiet = false): Promise<void> => {
    if (disposed || !visible) return;
    if (flights.has(section)) return;
    const generationAtStart = generation;
    const { venue, ticker } = parseDetailSymbol(snapshot.target.instrumentId);
    if (venue === '' || ticker === '') {
      sectionState(section, { status: 'empty', message: '无法解析标的。' });
      return;
    }
    const controller = new AbortController();
    flights.set(section, controller);
    if (!quiet) sectionState(section, { status: 'loading' });
    const query = { venue, ticker, locale: deps.locale(), signal: controller.signal };
    try {
      const response = section === 'news'
        ? await deps.api.news({ ...query, limit: 20 })
        : section === 'profile'
          ? await deps.api.profile(query)
          : await deps.api.depth(query);
      if (controller.signal.aborted || disposed || generationAtStart !== generation) return;
      if (response.ok === true) applySuccess(section, response);
      else applyFailure(section, response.code, response.message, response.retryable);
    } catch (error) {
      if (controller.signal.aborted || disposed || generationAtStart !== generation) return;
      const code = error instanceof DetailClientError ? error.code : 'upstream-error';
      const retryable = error instanceof DetailClientError ? error.retryable : true;
      applyFailure(section, code, error instanceof Error ? error.message : String(error), retryable);
    } finally {
      if (flights.get(section) === controller) flights.delete(section);
    }
  };

  const syncSubscriptions = (): void => {
    const wanted = new Set(desiredSections());
    for (const [section, off] of [...subs.entries()]) {
      if (wanted.has(section)) continue;
      try { off(); } catch { /* 连接已断 */ }
      subs.delete(section);
    }
    if (deps.stream === undefined) return;
    const { venue, ticker } = parseDetailSymbol(snapshot.target.instrumentId);
    if (venue === '' || ticker === '') return;
    for (const section of wanted) {
      if (subs.has(section)) continue;
      const off = deps.stream.subscribe(
        { venue, ticker, section, locale: deps.locale() },
        (response) => {
          if (disposed || !isVisible()) return;
          if (response.ok === true) applySuccess(section, response);
          else applyFailure(section, response.code, response.message, response.retryable);
        },
        (code, message) => {
          if (disposed || !isVisible()) return;
          applyFailure(section, code, message, true);
        },
      );
      subs.set(section, off);
    }
  };

  const ensureData = (): void => {
    if (disposed || !visible || snapshot.template.status !== 'ready') return;
    const active = sectionOfTab(snapshot.tab);
    if (due('depth')) void loadSection('depth', true);
    if (active !== undefined && active !== 'depth' && due(active)) void loadSection(active);
    syncSubscriptions();
  };

  const resolveFor = (target: InstrumentDetailTarget): void => {
    const seq = ++templateSeq;
    const generationAtStart = generation;
    commit({ template: { ...snapshot.template, status: 'pending' } });
    void deps.templates.resolve(target, explicitTemplate)
      .then((resolution: TemplateResolution) => {
        if (disposed || seq !== templateSeq || generationAtStart !== generation) return;
        commit({ template: { id: resolution.id, resolvedBy: resolution.resolvedBy, status: 'ready' } });
        ensureData();
      })
      .catch((error: unknown) => {
        if (disposed || seq !== templateSeq || generationAtStart !== generation) return;
        warn(`详情实例: 模板判定失败,落 default(${String(error)})`);
        commit({ template: { id: 'default', resolvedBy: 'default', status: 'ready' } });
        ensureData();
      });
  };

  const applyVisibility = (): void => {
    const next = hostVisible && environmentVisible && !disposed;
    if (next === visible) return;
    visible = next;
    commit({ visible: next });
    if (next) {
      chartPort?.setPaused(false);
      chartPort?.resize();
      ensureData();
    } else {
      chartPort?.setPaused(true);
      abortAll();
      unsubscribeAll();
    }
  };

  const sectionOfActive = (): DetailSection | undefined => sectionOfTab(snapshot.tab);

  return {
    id: deps.id,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setTarget(target, symbols) {
      if (disposed) return;
      const next = normalizeTarget(target);
      const same = next.instrumentId === snapshot.target.instrumentId
        && next.market === snapshot.target.market;
      if (same) {
        commit({
          target: { ...snapshot.target, ...next },
          ...(symbols === undefined ? {} : { symbols }),
        });
        return;
      }
      generation += 1;
      abortAll();
      unsubscribeAll();
      const previousTab = snapshot.tab;
      commit({
        target: next,
        symbols: symbols ?? [],
        tab: previousTab.startsWith(CORE_TAB_PREFIX) ? previousTab : DEFAULT_TAB,
        sections: initialDetailState(),
        template: { ...snapshot.template, status: 'pending' },
      });
      resolveFor(next);
    },
    setQuoteHint(hint) {
      if (disposed) return;
      commit({ quoteHint: hint });
    },
    setTab(tabId) {
      if (disposed || tabId === '' || tabId === snapshot.tab) return false;
      const old = sectionOfActive();
      if (old !== undefined && old !== 'depth') {
        flights.get(old)?.abort();
        flights.delete(old);
      }
      commit({ tab: tabId });
      if (visible) ensureData();
      return true;
    },
    setTemplate(templateId) {
      if (disposed) return;
      explicitTemplate = templateId;
      if (snapshot.target.instrumentId !== '') resolveFor(snapshot.target);
    },
    setVisible(next) {
      if (disposed) return;
      hostVisible = next;
      applyVisibility();
    },
    setEnvironmentVisible(next) {
      if (disposed) return;
      environmentVisible = next;
      applyVisibility();
    },
    refresh(tabId) {
      if (disposed) return;
      const targetTab = tabId === undefined ? snapshot.tab : tabId;
      const section = sectionOfTab(targetTab);
      if (section !== undefined) {
        flights.get(section)?.abort();
        flights.delete(section);
        if (visible) void loadSection(section);
      }
      if (section !== 'depth') {
        flights.get('depth')?.abort();
        flights.delete('depth');
        if (visible && due('depth')) void loadSection('depth', true);
      }
      syncSubscriptions();
    },
    focus() {
      if (!disposed) deps.onFocus?.();
    },
    attachChart(port) {
      if (disposed) return;
      chartPort?.setPaused(true);
      chartPort = port;
      chartPort?.setPaused(!visible);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      abortAll();
      unsubscribeAll();
      chartPort?.setPaused(true);
      chartPort = undefined;
      listeners.clear();
    },
  };
}
