/**
 * 会话面板的「盯盘」区。
 *
 * 读当前会话工作区的自选文档，只取最靠前的五只（置顶优先、按分组树与组内顺序，
 * 同一标的只留一行），行情走自选 store 同一条订阅/轮询：mux 报价可用时是推送，
 * 不可用时退回 HTTP。点击一行进投资 tab 的标的页，底部进自选页。
 *
 * @module dsh-invest-watchlist/client/components/session-panel-section
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import { ListChecks } from 'lucide-react';
import { instrumentRefKey } from 'dsh-invest/identity';
import type {
  InvestWorkbenchServiceLike,
  WatchlistChartTarget,
  WatchlistDocument,
  WatchlistItem,
  WatchlistQuote,
} from 'dsh-invest/client/service';
import {
  boundTranslate,
  DEFAULT_LOCALE,
  type LocaleSource,
  type Translate,
} from '../i18n.ts';
import type { LocaleFace, SessionsSnapshotLike, TabSessionProps } from '../types.ts';
import { createWatchlistApi, type FetchLike } from '../api.ts';
import { createWatchlistChanges } from '../changes.ts';
import { formatPrice, formatSigned } from '../grid.ts';
import { displayNameOf, groupTreeRows } from '../query.ts';
import { quotesStreamOf } from '../quotes-window.ts';
import {
  useWatchlistSettings,
  type WatchlistSettingsStore,
} from '../settings.ts';
import {
  createWatchlistStore,
  type WatchlistStore,
  type WatchlistSnapshot,
} from '../store.ts';
import { observePanelVisibility } from '../visibility.ts';

/** 面板里最多列出来的标的数。 */
const PANEL_ITEM_LIMIT = 5;

/** 当前会话工作区的自选；未到时作为稳定回退。 */
const EMPTY_ITEMS: readonly WatchlistItem[] = [];
const EMPTY_QUOTES: ReadonlyMap<string, WatchlistQuote> = new Map();
const EMPTY_SNAPSHOT: WatchlistSnapshot = {
  status: 'loading',
  quotes: EMPTY_QUOTES,
  lastUpdated: 0,
  stale: false,
  selected: null,
  refreshing: false,
  visible: false,
};

const browserFetch: FetchLike = (input, init) => (globalThis.fetch as unknown as FetchLike)(input, init);

/** 工作台服务面的可观察持有者（核心的 `ctx.invest` 可能晚到）。 */
export interface WatchPanelInvestSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): InvestWorkbenchServiceLike | undefined;
}

/** 会话面板观察组件拿到的 owner 值与额外能力。 */
export interface WatchPanelSectionProps extends TabSessionProps {
  readonly presentation?: 'docked' | 'overlay';
  readonly dismissOverlay?: () => void;
  readonly localeSource: LocaleSource;
  readonly settings: WatchlistSettingsStore;
  readonly investSource: WatchPanelInvestSource;
  /** 打开自选一级页（投资 tab）。 */
  readonly openWatchlist: () => void;
  /** 在投资 tab 打开一只标的。 */
  readonly openInstrument: (target: WatchlistChartTarget) => void;
}

/** 自选会话面板的纯排序：置顶、分组树顺序、组内顺序；同一标的去重。 */
export function watchlistPanelItemsOf(
  document: Pick<WatchlistDocument, 'groups' | 'items'>,
  limit = PANEL_ITEM_LIMIT,
): readonly WatchlistItem[] {
  if (limit <= 0) return [];
  const groupIndex = new Map(
    groupTreeRows(document.groups).map((row, index) => [row.group.id, index] as const),
  );
  const pinned = new Map<string, boolean>();
  for (const item of document.items) {
    const key = instrumentRefKey(item);
    pinned.set(key, pinned.get(key) === true || item.pinned === true);
  }
  const sorted = [...document.items].sort((left, right) => {
    const leftKey = instrumentRefKey(left);
    const rightKey = instrumentRefKey(right);
    const leftPinned = pinned.get(leftKey) === true ? 1 : 0;
    const rightPinned = pinned.get(rightKey) === true ? 1 : 0;
    if (leftPinned !== rightPinned) return rightPinned - leftPinned;
    const leftGroup = groupIndex.get(left.groupId) ?? Number.MAX_SAFE_INTEGER;
    const rightGroup = groupIndex.get(right.groupId) ?? Number.MAX_SAFE_INTEGER;
    if (leftGroup !== rightGroup) return leftGroup - rightGroup;
    if (left.order !== right.order) return left.order - right.order;
    return left.id.localeCompare(right.id);
  });
  const seen = new Set<string>();
  const picked: WatchlistItem[] = [];
  for (const item of sorted) {
    const key = instrumentRefKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(item);
    if (picked.length >= limit) break;
  }
  return picked;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function sessionIdOf(props: TabSessionProps): string | undefined {
  const direct = textOf(props.sessionId);
  if (direct !== undefined) return direct;
  if (typeof props.useSession !== 'function') return undefined;
  return textOf(props.useSession((snapshot: { sessionId?: unknown }) => snapshot.sessionId));
}

function useSessionWorkspace(
  useSessions: TabSessionProps['useSessions'],
  sessionId: string | undefined,
): string | undefined {
  const selector = useMemo(
    () => (snapshot: SessionsSnapshotLike) => (sessionId === undefined ? undefined : snapshot.byId?.[sessionId]?.cwd),
    [sessionId],
  );
  if (typeof useSessions !== 'function') return undefined;
  return textOf(useSessions(selector));
}

function useActiveLocale(face: LocaleFace | undefined): string {
  const subscribe = useMemo(
    () => (onChange: () => void) => (face === undefined ? () => undefined : face.subscribe(onChange)),
    [face],
  );
  const getSnapshot = useMemo(
    () => () => face?.getSnapshot().active ?? DEFAULT_LOCALE,
    [face],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function directionOf(quote: WatchlistQuote | undefined): 'up' | 'down' | 'flat' {
  const pct = quote?.pct;
  if (pct === undefined || !Number.isFinite(pct) || pct === 0) return 'flat';
  return pct > 0 ? 'up' : 'down';
}

function LoadingRows({ label }: { readonly label: string }): ReactElement {
  return (
    <>
      <span role="status" className="dsh-invest-watchlist-panel-sr">{label}</span>
      <div aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <div key={index} className="dsh-invest-watchlist-panel-skeleton-row">
            <span className="dsh-invest-watchlist-panel-skeleton-icon" />
            <span className="dsh-invest-watchlist-panel-skeleton-line" />
            <span className="dsh-invest-watchlist-panel-skeleton-quote" />
          </div>
        ))}
      </div>
    </>
  );
}

function RetryNotice({ t, onRetry }: { readonly t: Translate; readonly onRetry: () => void }): ReactElement {
  return (
    <div className="dsh-invest-watchlist-panel-notice" role="status">
      <span>{t('panel.watch.error')}</span>
      <button type="button" className="dsh-invest-watchlist-panel-retry" onClick={onRetry}>
        {t('panel.watch.retry')}
      </button>
    </div>
  );
}

function OpenWatchlistRow({ t, onOpen }: { readonly t: Translate; readonly onOpen: () => void }): ReactElement {
  return (
    <div data-testid="watchlist-panel-open" data-session-panel-row="">
      <button type="button" data-row-part="body" aria-label={t('panel.watch.open')} onClick={onOpen}>
        <span data-row-part="icon" aria-hidden="true">
          <ListChecks size={16} strokeWidth={1.8} />
        </span>
        <span data-row-part="content">{t('panel.watch.open')}</span>
      </button>
    </div>
  );
}

/**
 * 「盯盘」区。工作台服务缺席或会话未就绪时返回 null（宿主会连标题一起隐藏）。
 * @param props - 会话面、工作台服务持有者与工作台落点。
 * @returns 区内容。
 */
export function WatchlistPanelSection(props: WatchPanelSectionProps): ReactElement | null {
  const face = useSyncExternalStore(props.localeSource.subscribe, props.localeSource.getSnapshot, props.localeSource.getSnapshot);
  const locale = useActiveLocale(face);
  const t = useMemo(() => boundTranslate(face), [face, locale]);
  const invest = useSyncExternalStore(
    props.investSource.subscribe,
    props.investSource.getSnapshot,
    props.investSource.getSnapshot,
  );
  const prefs = useWatchlistSettings(props.settings);
  const sessionId = sessionIdOf(props);
  const workspace = useSessionWorkspace(props.useSessions, sessionId);
  const sessionKey = sessionId ?? '';
  const workspaceKey = workspace ?? '';
  const api = useMemo(() => createWatchlistApi({
    fetcher: browserFetch,
    sessionId: () => sessionId,
    workspace: () => workspace,
  }), [sessionId, workspace]);
  const quotesStream = useMemo(() => quotesStreamOf(invest?.quotes, invest?.features), [invest]);
  const changesStream = useMemo(() => (invest === undefined ? undefined : createWatchlistChanges({
    ...(invest.watchlistDocument === undefined ? {} : { document: invest.watchlistDocument }),
    scope: 'workspace',
    ...(workspace === undefined ? {} : { workspace }),
    delta: invest.features.includes('tableDelta'),
  })), [invest, workspace]);
  const cacheKey = workspaceKey !== ''
    ? `workspace:${workspaceKey}`
    : sessionKey !== '' ? `session:${sessionKey}` : 'workspace';
  const store = useMemo<WatchlistStore | undefined>(() => {
    if (invest === undefined || sessionId === undefined) return undefined;
    return createWatchlistStore({
      api,
      refreshSec: prefs.refreshSec,
      scope: 'workspace',
      cacheKey,
      ...(quotesStream === undefined ? {} : { quotesStream }),
      ...(changesStream === undefined ? {} : { changesStream }),
    });
  }, [invest, sessionId, api, prefs.refreshSec, cacheKey, quotesStream, changesStream]);
  const subscribeStore = useMemo(
    () => (listener: () => void) => (store === undefined ? () => undefined : store.subscribe(listener)),
    [store],
  );
  const getStoreSnapshot = useMemo(
    () => () => store?.getSnapshot() ?? EMPTY_SNAPSHOT,
    [store],
  );
  const snapshot = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreSnapshot);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (store === undefined) return undefined;
    const visibility = observePanelVisibility(() => rootRef.current);
    const off = visibility.subscribe((visible) => { store.setVisible(visible); });
    return () => {
      off();
      visibility.dispose();
      store.dispose();
    };
  }, [store]);
  const document = snapshot.document;
  const items = useMemo(
    () => (document === undefined ? EMPTY_ITEMS : watchlistPanelItemsOf(document)),
    [document],
  );
  useEffect(() => {
    if (store === undefined) return;
    store.setQuotesVisible(items.map((item) => ({
      venue: item.venue,
      ticker: item.ticker,
      ...(item.market === undefined ? {} : { market: item.market }),
    })));
  }, [store, items]);
  const retry = useCallback(() => { void store?.refresh(); }, [store]);
  const openWatchlist = useCallback(() => {
    props.openWatchlist();
    props.dismissOverlay?.();
  }, [props.dismissOverlay, props.openWatchlist]);
  const openInstrument = useCallback((target: WatchlistChartTarget) => {
    props.openInstrument(target);
    props.dismissOverlay?.();
  }, [props.dismissOverlay, props.openInstrument]);
  if (invest === undefined || sessionId === undefined) return null;
  const state = snapshot.status;
  const hasDocument = document !== undefined;
  const empty = hasDocument && items.length === 0;
  return (
    <div
      ref={rootRef}
      className={`dsh-invest-watchlist-panel${prefs.colorScheme === 'intl' ? ' is-intl' : ''}`}
      data-testid="watchlist-panel"
    >
      {state === 'loading' && !hasDocument
        ? <LoadingRows label={t('panel.watch.loading')} />
        : null}
      {state === 'unavailable' && !hasDocument
        ? <RetryNotice t={t} onRetry={retry} />
        : null}
      {empty ? (
        <div className="dsh-invest-watchlist-panel-empty" role="status">{t('panel.watch.empty')}</div>
      ) : null}
      {!empty && hasDocument
        ? items.map((item) => {
          const quote = snapshot.quotes.get(instrumentRefKey(item));
          const display = displayNameOf(item, quote);
          const dir = directionOf(quote);
          const target: WatchlistChartTarget = {
            venue: item.venue,
            ticker: item.ticker,
            ...(item.market === undefined ? {} : { market: item.market }),
            ...(display.name === display.code ? {} : { name: display.name }),
          };
          return (
            <div
              key={item.id}
              data-testid="watchlist-panel-row"
              data-session-panel-row=""
              data-instrument-key={instrumentRefKey(item)}
            >
              <button
                type="button"
                data-row-part="body"
                aria-label={t('panel.watch.openInstrument', { name: display.name })}
                onClick={() => { openInstrument(target); }}
              >
                <span data-row-part="icon" aria-hidden="true">
                  <span className="dsh-invest-watchlist-panel-dot" data-dir={dir} />
                </span>
                <span data-row-part="content">{display.name}</span>
              </button>
              <span data-row-part="trailing" className="dsh-invest-watchlist-panel-quote">
                <span className="dsh-invest-watchlist-panel-price">{formatPrice(quote?.price, locale)}</span>
                <span className="dsh-invest-watchlist-panel-pct" data-dir={dir}>
                  {formatSigned(quote?.pct, locale, '%')}
                </span>
              </span>
            </div>
          );
        })
        : null}
      {hasDocument && snapshot.error !== undefined
        ? <RetryNotice t={t} onRetry={retry} />
        : null}
      {state !== 'loading' || hasDocument
        ? <OpenWatchlistRow t={t} onOpen={openWatchlist} />
        : null}
    </div>
  );
}
