import { actionLabel, ApprovalThread, humanizeOrder } from 'dsh-invest-executor-action-ui';
import type { ActivityEventView, ApprovalView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { dateLocale, LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import { executorOrderCard } from './executor-order-card.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { buildChatRows, reasonText, type ChatField, type ChatFill, type ChatRow, type ChatTone } from './chat-row-model.ts';
import { buildConversationRowSet } from './conversation-rows.ts';
export { buildChatRows, type ChatField, type ChatFill, type ChatPriority, type ChatRow, type ChatTone } from './chat-row-model.ts';
export type ChatHistoryStatus = 'idle' | 'loading' | 'pendingConsumption' | 'error';

export interface ChatHistoryView {
  readonly activity: readonly ActivityEventView[];
  readonly firstSeq: number;
  readonly hasMore: boolean;
  readonly totalEvents: number;
  readonly loadedEvents: number;
  readonly historyWasPartial?: boolean;
  readonly status: ChatHistoryStatus;
  readonly error?: string;
  loadOlder(options?: { deferConsumption?: boolean }): Promise<void>;
  loadThrough(targetSeq: number): Promise<void>;
  consumeOlder(): boolean;
  retry(): Promise<void>;
}

export interface ChatViewProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly mode: ChatMode;
  onMode(mode: ChatMode): void;
  readonly pageSize?: number;
  readonly selectedAccountIds?: readonly string[];
  /** Host-backed window; absent only for legacy/local surfaces. */
  readonly chatHistory?: ChatHistoryView;
  /** Conversation-core snapshot; absent only while the page is still booting. */
  readonly conversation?: ExecutorConversationSnapshot;
}



/** SSR（测试里的 renderToStaticMarkup）没有 layout 阶段；退回 useEffect 避免警告。 */
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
import { executorLabel, executorName, fillSourceLabel, orderStatusLabel } from './labels.ts';
import type { ChatMode } from './state.ts';
import { captureChatAnchor, HISTORY_SAMPLE_MS, restoreChatAnchor, shouldPrefetchHistory, type ChatAnchor } from './chat-history-scroll.ts';
import { readChatScrollPosition, saveChatScrollPosition } from './chat-scroll-memory.ts';
import { nextTurnNavIndex, turnNavWindow } from './turn-navigator.ts';
import { buildTurnFolds, foldCategoryOfKind, isGroupOpen, isTurnOpen, reduceFoldState, stableGroupKeys, type ChatFoldCategory, type ChatTurnFold, type ChatProcessGroup, type FoldState } from './chat-fold.ts';
import type { ExecutorConversationSnapshot, ExecutorNodeStore } from './conversation-core/index.ts';
import { resolveExecutorNodeRenderer } from './conversation-core/index.ts';
import { NodeSeat } from './node-seat.tsx';
import './executor-node-renderers.tsx';

function whoLabel(t: Translate, kind: ChatRow['kind']): string {
  if (kind === 'user') return t('executor.chat.who.user');
  if (kind === 'agent') return t('executor.chat.who.agent');
  if (kind === 'executor') return t('executor.chat.who.executor');
  if (kind === 'venue') return t('executor.chat.who.venue');
  if (kind === 'session') return t('executor.chat.who.session');
  if (kind === 'approval') return t('executor.chat.who.approval');
  if (kind === 'reconcile') return t('executor.chat.who.reconcile');
  return '';
}

function ChatFields({ fields }: { readonly fields: readonly ChatField[] }): ReactElement {
  return (
    <dl className="dsh-invest-executor-session-chat-fields" data-chat-fields>
      {fields.map((entry) => (
        <div key={`${entry.label}:${entry.value}`} className="dsh-invest-executor-session-chat-field" data-chat-field>
          <dt>{entry.label}</dt>
          <dd {...(entry.tone === undefined ? {} : { 'data-tone': entry.tone })}>{entry.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ChatFillLine({ fill }: { readonly fill: ChatFill }): ReactElement {
  return (
    <div className="dsh-invest-executor-session-chat-fill" data-chat-fill>
      <span className="dsh-invest-executor-session-chat-fill-bar" aria-hidden="true">
        <i style={{ width: `${Math.max(0, Math.min(100, fill.pct))}%` }} />
      </span>
      <span>{fill.text}</span>
      {fill.value === undefined ? null : <span className="dsh-invest-executor-session-chat-fill-value">{fill.value}</span>}
    </div>
  );
}

function isBubbleRow(row: ChatRow): boolean {
  return row.kind === 'user' || row.kind === 'agent' || row.kind === 'venue' || row.kind === 'reconcile' || row.kind === 'approval';
}

/**
 * 折叠判据照设计稿：平衡只折低优先级和普通系统过程；精简除 high 外全折。
 * turn 与审批线程是导航/审计锚点，任何模式都不折。
 */
function shouldFold(row: ChatRow, mode: ChatMode): boolean {
  if (row.kind === 'turn' || row.kind === 'approval') return false;
  if (mode === 'detailed') return false;
  if (mode === 'compact') return row.priority !== 'high';
  if (row.priority === 'low') return true;
  return !isBubbleRow(row) && row.priority === 'normal';
}

type ChatRowGroup =
  | { readonly kind: 'row'; readonly row: ChatRow }
  | { readonly kind: 'fold'; readonly key: string; readonly rows: readonly ChatRow[] };

function groupRows(rows: readonly ChatRow[], mode: ChatMode): readonly ChatRowGroup[] {
  if (mode === 'detailed') return rows.map((row) => ({ kind: 'row', row }));
  const groups: ChatRowGroup[] = [];
  let pending: ChatRow[] = [];
  const flush = (): void => {
    if (pending.length === 0) return;
    groups.push({ kind: 'fold', key: `fold:${pending[0]!.id}`, rows: pending });
    pending = [];
  };
  for (const row of rows) {
    if (shouldFold(row, mode)) pending.push(row);
    else {
      flush();
      groups.push({ kind: 'row', row });
    }
  }
  flush();
  return groups;
}

function annotateTurnKeys(rows: readonly ChatRow[]): ChatRow[] {
  const annotated = [...rows];
  let current: string | undefined;
  for (let index = annotated.length - 1; index >= 0; index -= 1) {
    const row = annotated[index]!;
    if (row.kind === 'turn' && row.turnClosed === true && row.turnKey !== undefined) {
      current = row.turnKey;
      continue;
    }
    if (current !== undefined && row.turnKey === undefined) annotated[index] = { ...row, turnKey: current };
  }
  return annotated;
}

const FOLD_CATEGORY_KEY: Readonly<Record<string, string>> = {
  market: 'executor.chat.foldCategory.market',
  order: 'executor.chat.foldCategory.order',
  fill: 'executor.chat.foldCategory.fill',
  account: 'executor.chat.foldCategory.account',
  agent: 'executor.chat.foldCategory.agent',
  system: 'executor.chat.foldCategory.system',
  executor: 'executor.chat.foldCategory.executor',
  error: 'executor.chat.foldCategory.error',
};

function ChatHistoryControl({ t, history, onMore, edgeRef, held }: {
  readonly t: Translate;
  readonly history: ChatHistoryView;
  onMore(): void;
  edgeRef?: import('react').RefObject<HTMLDivElement>;
  held: boolean;
}): ReactElement {
  const state = history.status === 'loading' ? 'loading'
    : history.status === 'pendingConsumption' ? (held ? 'more' : 'processing')
      : history.status === 'error' ? 'error'
        : history.hasMore ? 'more' : 'start';
  const label = state === 'loading' ? t('executor.chat.history.loading')
    : state === 'processing' ? t('executor.chat.history.processing')
      : state === 'error' ? t('executor.chat.history.error')
        : state === 'start' ? t('executor.chat.history.start', { total: history.totalEvents })
          : t('executor.chat.history.more', { loaded: history.loadedEvents, total: history.totalEvents });
  return (
    <div ref={edgeRef} className="dsh-invest-executor-session-chat-history" data-chat-history={state}>
      <button
        type="button"
        disabled={state === 'start' || state === 'loading'}
        onClick={() => {
          if (state === 'error') void history.retry();
          else if (state === 'processing') history.consumeOlder();
          else if (state === 'more') onMore();
        }}
      >
        {state === 'loading' ? <span className="dsh-invest-executor-session-load-dot is-spinning" aria-hidden="true" /> : null}
        <span>{label}</span>
      </button>
    </div>
  );
}

export function ChatView({ t = LOCAL_TRANSLATE, view, mode, pageSize = 8, selectedAccountIds = [], chatHistory, conversation }: ChatViewProps): ReactElement {
  const remote = chatHistory !== undefined;
  const conversationRows = conversation === undefined ? undefined : buildConversationRowSet({ view, t, selectedAccountIds, activity: chatHistory?.activity ?? view.activity, conversation });
  const rows = conversationRows?.rows ?? buildChatRows(view, t, selectedAccountIds, chatHistory?.activity ?? view.activity);
  const nodeRows = conversationRows?.nodeRows ?? new Map<string, ChatRow>();
  const rowNodeKey = conversationRows?.rowNodeKey ?? new Map<string, string>();
  const [unread, setUnread] = useState(0);
  const pointerHeld = useRef(false);
  const historyTimer = useRef<number | null>(null);
  const anchor = useRef<ChatAnchor | null>(null);
  const previousLastSeq = useRef(chatHistory?.activity.at(-1)?.seq ?? 0);
  const previousFirstSeq = useRef(chatHistory?.firstSeq ?? 0);
  const didInitialScroll = useRef(false);
  const [following, setFollowing] = useState(true);
  const [historyHeld, setHistoryHeld] = useState(false);
  const [activeTurn, setActiveTurn] = useState<number | null>(null);
  const [jumpingTurn, setJumpingTurn] = useState<number | null>(null);
  const [previewTurn, setPreviewTurn] = useState<number | null>(null);
  const historyEdge = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const scroll = useRef<HTMLElement>(null);
  /** 用户停在底部时跟新;翻历史时不要把他拽回去。 */
  const stickToBottom = useRef(true);
  /** 加载更早时记住 (scrollHeight, scrollTop)，渲染后把锚点放回同一处。 */
  const pendingAnchor = useRef<{ readonly height: number; readonly top: number } | null>(null);
  /** 程序性滚动（贴底 / 恢复锚点）落地前不触发「到顶加载」。 */
  const skipScrollUntil = useRef(0);
  /** 一次只放一页：IntersectionObserver 与 scroll 事件可能同帧触发。 */
  const loadingEarlier = useRef(false);
  const topSentinel = useRef<HTMLDivElement>(null);
  const loadEarlierRef = useRef<() => void>(() => {});
  const accountKey = selectedAccountIds.join('\u0000');
  useEffect(() => {
    if (remote) return;
    pendingAnchor.current = null;
    setVisibleCount(pageSize);
    stickToBottom.current = true;
  }, [mode, pageSize, accountKey, remote]);
  const visible = remote ? rows : rows.slice(-visibleCount);
  const lastVisibleId = visible.at(-1)?.id;
  const turnOutline = conversation?.turns ?? view.turns ?? [];
  const jumpToTurn = async (turn: number, anchorSeq: number): Promise<void> => {
    const node = scroll.current;
    if (node === null) return;
    const find = (): HTMLElement | null => node.querySelector<HTMLElement>(`[data-chat-turn-key="${turn}"]`);
    let row = find();
    if (row === null && chatHistory !== undefined) {
      setJumpingTurn(turn);
      await chatHistory.loadThrough(anchorSeq);
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { resolve(); });
        else window.setTimeout(resolve, 0);
      });
      row = find();
    }
    if (row !== null) {
      skipScrollUntil.current = Date.now() + 80;
      stickToBottom.current = false;
      setFollowing(false);
      setUnread(0);
      node.scrollTop = Math.max(0, node.scrollTop + row.getBoundingClientRect().top - node.getBoundingClientRect().top - 24);
      setActiveTurn(turn);
    }
    setJumpingTurn(null);
  };
  const loadEarlier = (defer = false): void => {
    if (remote) {
      const node = scroll.current;
      anchor.current = node === null ? null : captureChatAnchor(node);
      void chatHistory.loadOlder({ deferConsumption: defer && pointerHeld.current });
      return;
    }
    if (loadingEarlier.current || visibleCount >= rows.length) return;
    loadingEarlier.current = true;
    const node = scroll.current;
    if (node !== null) pendingAnchor.current = { height: node.scrollHeight, top: node.scrollTop };
    setVisibleCount((count) => Math.min(rows.length, count + pageSize));
  };
  loadEarlierRef.current = loadEarlier;
  useIsomorphicLayoutEffect(() => {
    const node = scroll.current;
    const anchor = pendingAnchor.current;
    if (node === null || anchor === null) {
      loadingEarlier.current = false;
      return;
    }
    pendingAnchor.current = null;
    skipScrollUntil.current = Date.now() + 80;
    node.scrollTop = node.scrollHeight - anchor.height + anchor.top;
    loadingEarlier.current = false;
  }, [visibleCount]);
  useEffect(() => {
    const node = scroll.current;
    if (node !== null && stickToBottom.current) {
      skipScrollUntil.current = Date.now() + 80;
      node.scrollTop = node.scrollHeight;
    }
  }, [lastVisibleId, visibleCount, mode, accountKey]);
  /*
   * 向上翻的预加载：顶部哨兵进入滚动口 160px 就放一页。scroll 事件是
   * 不支持 IntersectionObserver 时的后备；两者共用 loadingEarlier 单飞。
   */
  useEffect(() => {
    if (remote) return undefined;
    const root = scroll.current;
    const target = topSentinel.current;
    if (root === null || target === null || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadEarlierRef.current();
    }, { root, rootMargin: '160px 0px 0px 0px', threshold: 0 });
    observer.observe(target);
    return () => { observer.disconnect(); };
  }, [remote]);
  /*
   * 首屏不足一屏时没有滚动可触发；补到刚好溢出，别把用户留在
   * 「按钮在、但滚不动」的状态。jsdom 没有布局（clientHeight=0），跳过。
   */
  useEffect(() => {
    if (remote) return undefined;
    const node = scroll.current;
    if (node === null || node.clientHeight === 0) return undefined;
    if (visibleCount >= rows.length || node.scrollHeight > node.clientHeight + 1) return undefined;
    const timer = window.setTimeout(() => { loadEarlierRef.current(); }, 16);
    return () => { window.clearTimeout(timer); };
  }, [visibleCount, rows.length, remote]);
  useEffect(() => {
    if (!remote) return undefined;
    const down = (): void => { pointerHeld.current = true; setHistoryHeld(true); };
    const up = (): void => {
      pointerHeld.current = false;
      setHistoryHeld(false);
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchend', up, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchend', up);
    };
  }, [remote, chatHistory]);
  useEffect(() => {
    if (!remote || chatHistory === undefined || chatHistory.status !== 'pendingConsumption' || historyHeld) return;
    const frame = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => { if (!pointerHeld.current) chatHistory.consumeOlder(); })
      : window.setTimeout(() => { if (!pointerHeld.current) chatHistory.consumeOlder(); }, 0);
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      else window.clearTimeout(frame);
    };
  }, [remote, chatHistory?.status, chatHistory, historyHeld]);
  useEffect(() => {
    const node = scroll.current;
    if (remote && chatHistory !== undefined && node !== null && anchor.current !== null && chatHistory.firstSeq !== previousFirstSeq.current) {
      restoreChatAnchor(node, anchor.current);
      anchor.current = null;
    }
    previousFirstSeq.current = chatHistory?.firstSeq ?? 0;
  }, [remote, chatHistory?.firstSeq, chatHistory]);
  useEffect(() => {
    const last = chatHistory?.activity.at(-1)?.seq ?? 0;
    const previous = previousLastSeq.current;
    previousLastSeq.current = last;
    if (!remote || last <= previous) return;
    const delta = Math.max(1, last - previous);
    if (stickToBottom.current) { setUnread(0); return; }
    setUnread((count) => count + delta);
  }, [remote, chatHistory?.activity]);
  const [foldState, setFoldState] = useState<FoldState>({ turns: {}, groups: {} });
  const [closingTurns, setClosingTurns] = useState<ReadonlySet<string>>(new Set());
  const lastFocused = useRef<Element | null>(null);
  const annotated = conversation !== undefined ? [...visible] : annotateTurnKeys(visible);
  const conversationFolds: ChatTurnFold[] = conversation === undefined ? [] : conversation.groups.turns.flatMap((turn) => {
    const controlKey = turn.controlKey;
    const control = controlKey === null ? undefined : nodeRows.get(controlKey);
    if (control === undefined) return [];
    const groups: ChatProcessGroup[] = turn.groups.map((group) => ({
      key: group.key,
      rows: group.members.flatMap((key) => { const row = nodeRows.get(key); return row === undefined ? [] : [row]; }),
      nodeKeys: group.members,
      categories: (() => {
        const counts = new Map<ChatFoldCategory, number>();
        for (const member of group.members) {
          const node = conversation.nodes.get(member);
          if (node === undefined || !nodeRows.has(member)) continue;
          const category = foldCategoryOfKind(node.kind);
          counts.set(category, (counts.get(category) ?? 0) + 1);
        }
        return [...counts.entries()].map(([category, count]) => ({ category, count }));
      })(),
    })).filter((group) => group.rows.length > 0);
    return [{
      key: `turn:${turn.turn}`,
      turnKey: String(turn.turn),
      control,
      closed: mode === 'detailed' ? false : turn.closed,
      groups,
    }];
  });
  const folds = conversation !== undefined ? conversationFolds : buildTurnFolds(annotated, mode);
  const foldSignature = folds.map((fold) => `${fold.turnKey}:${fold.groups.map((group) => group.rows.map((row) => row.id).join(',')).join('|')}`).join(';');
  const previousFolds = useRef<readonly ChatTurnFold[]>([]);
  useEffect(() => {
    const aliases = stableGroupKeys(previousFolds.current, folds);
    if (aliases.size > 0) {
      setFoldState((state) => {
        const groups = { ...state.groups };
        for (const [next, previous] of aliases) {
          if (groups[previous] !== undefined && groups[next] === undefined) groups[next] = groups[previous]!;
        }
        return { ...state, groups };
      });
    }
    previousFolds.current = folds;
  }, [foldSignature]);
  const previousClosedTurns = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const closed = new Set(folds.filter((fold) => !isTurnOpen(foldState, fold.key, fold.closed)).map((fold) => fold.key));
    if (previousClosedTurns.current === null) {
      previousClosedTurns.current = closed;
      return undefined;
    }
    const newlyClosed = [...closed].filter((key) => !previousClosedTurns.current?.has(key));
    previousClosedTurns.current = closed;
    if (newlyClosed.length === 0) return undefined;
    const focusedGroup = lastFocused.current?.closest?.('[data-chat-fold]');
    const focusedKey = focusedGroup?.getAttribute('data-chat-anchor-key');
    const focusedFold = focusedKey === undefined ? undefined
      : folds.find((fold) => fold.groups.some((group) => `fold:${group.key}` === focusedKey));
    if (focusedFold !== undefined && newlyClosed.includes(focusedFold.key)) {
      setFoldState((state) => ({ ...state, turns: { ...state.turns, [focusedFold.key]: true } }));
      return undefined;
    }
    setClosingTurns(new Set(newlyClosed));
    const timer = window.setTimeout(() => { setClosingTurns(new Set()); }, 210);
    return () => { window.clearTimeout(timer); };
  }, [foldSignature, foldState.turns]);
  const foldByTurn = new Map(folds.map((fold) => [fold.turnKey, fold]));
  const foldedGroupRows = new Set<string>();
  const groupByFirst = new Map<string, { readonly fold: ChatTurnFold; readonly group: ChatProcessGroup }>();
  for (const fold of folds) {
    for (const group of fold.groups) {
      for (const row of group.rows) foldedGroupRows.add(row.id);
      const first = group.rows[0];
      if (first !== undefined) groupByFirst.set(first.id, { fold, group });
    }
  }
  const renderMiniRow = (row: ChatRow): ReactElement => (
    <div
      key={row.id}
      className="dsh-invest-executor-session-chat-mini"
      data-chat-mini
      data-kind={row.kind}
      data-tone={row.tone}
    >
      <span className="dsh-invest-executor-session-chat-mini-time">{timeOf(row.time)}</span>
      <b>{row.title}</b>
      {row.event === undefined ? null : <span className="dsh-invest-executor-session-chat-mini-text">{row.event}</span>}
      {row.status === undefined ? null : <span className="dsh-invest-executor-session-chat-mini-status" data-tone={row.status.tone}>{row.status.label}</span>}
    </div>
  );
  const renderGroup = (fold: ChatTurnFold, group: ChatProcessGroup, closing: boolean): ReactElement => {
    const open = closing || isGroupOpen(foldState, group.key);
    return (
      <div key={group.key} className="dsh-invest-executor-session-chat-fold" data-chat-fold data-chat-anchor-key={`fold:${group.key}`} data-chat-turn-closing={closing || undefined}>
        <button
          type="button"
          className="dsh-invest-executor-session-chat-fold-header"
          data-chat-fold-header
          aria-expanded={open}
          onClick={(event) => { event.currentTarget.focus(); setFoldState((state) => reduceFoldState(state, { type: 'toggle-group', key: group.key })); }}
        >
          <span className="dsh-invest-executor-session-chat-fold-chevron" data-open={open} aria-hidden="true">›</span>
          <span className="dsh-invest-executor-session-chat-fold-categories">
            {group.categories.map((entry) => `${t(FOLD_CATEGORY_KEY[entry.category] ?? 'executor.chat.foldCategory.system')} ${entry.count}`).join(' · ')}
          </span>
        </button>
        <div className="dsh-invest-executor-session-chat-fold-body" data-chat-fold-open={open}>
          <div className="dsh-invest-executor-session-chat-fold-inner">{group.nodeKeys !== undefined
            ? group.nodeKeys.map((key) => (
              <NodeSeat
                key={key}
                store={conversation?.nodes ?? { source: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) } as unknown as ExecutorNodeStore}
                nodeKey={key}
                render={() => { const row = nodeRows.get(key); return row === undefined ? null : (mode === 'detailed' ? renderRow(row) : renderMiniRow(row)); }}
              />
            ))
            : group.rows.map((row) => mode === 'detailed' ? renderRow(row) : renderMiniRow(row))}</div>
        </div>
      </div>
    );
  };
  const renderTurnControl = (row: ChatRow, fold: ChatTurnFold): ReactElement => {
    const open = isTurnOpen(foldState, fold.key, fold.closed);
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="turn" data-align="center" data-density={mode} data-chat-turn-key={row.turnKey}>
        <button
          type="button"
          className="dsh-invest-executor-session-chat-turn dsh-invest-executor-session-chat-turn-control"
          data-chat-turn-control
          data-chat-turn-key={fold.turnKey}
          aria-expanded={open}
          onClick={(event) => {
            event.currentTarget.focus();
            setFoldState((state) => (open
              ? reduceFoldState(state, { type: 'reset-turn', key: fold.key, groups: fold.groups.map((group) => group.key) })
              : reduceFoldState(state, { type: 'toggle-turn', key: fold.key })));
          }}
        >
          <span>{row.title}</span>
          {row.meta === undefined ? null : <small>{row.meta.join(' · ')}</small>}
          <span className="dsh-invest-executor-session-chat-turn-chevron" data-open={open} aria-hidden="true">›</span>
        </button>
      </div>
    );
  };
  const renderTurnRows = (): readonly ReactElement[] => {
    const renderedGroups = new Set<string>();
    const elements: ReactElement[] = [];
    for (const row of annotated) {
      if (row.turnHeader === true) {
        const header = (
          <div className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="turn" data-align="center" data-density={mode} data-chat-turn-header>
            <div className="dsh-invest-executor-session-chat-turn" data-chat-turn>
              <span>{row.title}</span>
              {row.meta === undefined ? null : <small>{row.meta.join(' · ')}</small>}
              {row.turnHeaderStatus === undefined ? null : <span className="dsh-invest-executor-session-chat-turn-status" data-chat-turn-status={row.turnHeaderStatus}>{row.turnHeaderStatus}</span>}
            </div>
          </div>
        );
        const nodeKey = rowNodeKey.get(row.id);
        elements.push(nodeKey !== undefined && conversation !== undefined
          ? <NodeSeat key={row.id} store={conversation.nodes} nodeKey={nodeKey} render={(node) => {
            const renderer = resolveExecutorNodeRenderer('clock-tick');
            return renderer === undefined ? header : renderer({ node, view, t, mode });
          }} />
          : <div key={row.id}>{header}</div>);
        continue;
      }
      const first = groupByFirst.get(row.id);
      if (first !== undefined) {
        const closing = closingTurns.has(first.fold.key);
        if (!isTurnOpen(foldState, first.fold.key, first.fold.closed) && !closing) continue;
        if (renderedGroups.has(first.group.key)) continue;
        renderedGroups.add(first.group.key);
        elements.push(renderGroup(first.fold, first.group, closing));
        continue;
      }
      if (foldedGroupRows.has(row.id)) continue;
      const fold = row.turnKey === undefined ? undefined : foldByTurn.get(row.turnKey);
      if (row.kind === 'turn' && fold !== undefined) {
        const controlNodeKey = rowNodeKey.get(row.id);
        const controlOpen = isTurnOpen(foldState, fold.key, fold.closed);
        const renderer = resolveExecutorNodeRenderer('turn-process');
        const onToggle = (): void => {
          setFoldState((state) => (controlOpen
            ? reduceFoldState(state, { type: 'reset-turn', key: fold.key, groups: fold.groups.map((group) => group.key) })
            : reduceFoldState(state, { type: 'toggle-turn', key: fold.key })));
        };
        elements.push(controlNodeKey !== undefined && conversation !== undefined
          ? <NodeSeat key={row.id} store={conversation.nodes} nodeKey={controlNodeKey} render={(node) => renderer === undefined
            ? renderTurnControl(row, fold)
            : renderer({ node, view, t, mode, open: controlOpen, onToggle })} />
          : renderTurnControl(row, fold));
        continue;
      }
      const nodeKey = rowNodeKey.get(row.id);
      elements.push(nodeKey !== undefined && conversation !== undefined
        ? <NodeSeat key={row.id} store={conversation.nodes} nodeKey={nodeKey} render={() => renderRow(row)} />
        : renderRow(row));
    }
    return elements;
  };

  const scrollMemoryKey = `dsh-invest:chat-scroll:${view.executorSessionId}`;
  const rememberScroll = (): void => {
    if (!remote) return;
    const node = scroll.current;
    if (node === null) return;
    const captured = captureChatAnchor(node);
    saveChatScrollPosition(view.executorSessionId, {
      ...(captured === null ? {} : { anchorKey: captured.key, anchorOffset: captured.offset }),
      scrollTop: node.scrollTop,
      following: stickToBottom.current,
      at: Date.now(),
    });
    try {
      sessionStorage.setItem(scrollMemoryKey, JSON.stringify({
        ...(captured === null ? {} : { key: captured.key, offset: captured.offset }),
        scrollTop: node.scrollTop,
      }));
    } catch { /* storage disabled */ }
  };
  useIsomorphicLayoutEffect(() => {
    if (!remote) return;
    if (didInitialScroll.current) return;
    const node = scroll.current;
    if (node === null) return;
    didInitialScroll.current = true;
    if (historyTimer.current !== null) { window.clearTimeout(historyTimer.current); historyTimer.current = null; }
    let saved: { key?: string; offset?: number; scrollTop?: number } | null = null;
    const owned = readChatScrollPosition(view.executorSessionId);
    if (owned?.anchorKey !== undefined) saved = { key: owned.anchorKey, offset: owned.anchorOffset, scrollTop: owned.scrollTop };
    if (saved === null) {
      try {
        const raw = sessionStorage.getItem(scrollMemoryKey);
        if (raw !== null) saved = JSON.parse(raw) as { key?: string; offset?: number; scrollTop?: number };
      } catch { /* storage disabled */ }
    }
    const restored = saved?.key !== undefined && saved.offset !== undefined
      ? restoreChatAnchor(node, { key: saved.key, offset: saved.offset })
      : false;
    if (!restored && saved?.scrollTop !== undefined && Number.isFinite(saved.scrollTop) && saved.scrollTop >= 0) {
      node.scrollTop = saved.scrollTop;
    } else if (!restored) {
      node.scrollTop = node.scrollHeight;
    }
    stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
    setFollowing(stickToBottom.current);
    setActiveTurn(turnOutline.at(-1)?.turn ?? null);
  }, [remote, scrollMemoryKey]);
  useEffect(() => () => { rememberScroll(); }, [remote, scrollMemoryKey]);

  const approvalOf = (actionId: string | undefined): ApprovalView | undefined => actionId === undefined
    ? undefined
    : view.approvals.find((approval) => approval.actionId === actionId);
  const timeOf = (time: number): string => new Date(time).toLocaleTimeString(dateLocale(t), { hour12: false });

  /** 系统通知：详细显示正文；平衡只给关键/错误；精简只留一行状态。 */
  const renderNotice = (row: ChatRow): ReactElement => {
    const showDetail = mode === 'detailed' || (mode === 'balanced' && (row.tone === 'bad' || row.priority === 'high'));
    const meta = mode === 'detailed' && row.meta !== undefined && row.meta.length > 0 ? row.meta.join(' · ') : undefined;
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="system" data-align="start" data-density={mode} data-tone={row.tone ?? 'muted'}>
        <div className="dsh-invest-executor-session-chat-notice" data-chat-notice data-tone={row.tone ?? 'muted'}>
          <span className="dsh-invest-executor-session-chat-notice-dot" aria-hidden="true" />
          <span className="dsh-invest-executor-session-chat-notice-text" data-chat-title>{row.title}</span>
          {showDetail && row.body !== undefined ? <span className="dsh-invest-executor-session-chat-notice-detail">{row.body}</span> : null}
          {meta === undefined ? null : <span className="dsh-invest-executor-session-chat-notice-detail">{meta}</span>}
          <time className="dsh-invest-executor-session-chat-notice-time">{timeOf(row.time)}</time>
        </div>
      </div>
    );
  };

  /**
   * 审批只画一条线程：head/状态/订单/超时/决定都在 ApprovalThread 里，
   * 外层不再复制 title/status/notional（旧实现会同时出现两套）。
   */
  const renderApproval = (row: ChatRow, approval: ApprovalView): ReactElement => {
    const orderCard = approval.orderView === undefined ? undefined : executorOrderCard({ t, view, order: approval.orderView });
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="approval" data-align="start" data-density={mode}>
        <div className="dsh-invest-executor-session-chat-aside">
          <span className="dsh-invest-executor-session-chat-who">{t('executor.chat.who.approval')}</span>
          <span className="dsh-invest-executor-session-chat-time" data-chat-time>{timeOf(row.time)}</span>
        </div>
        <div className="dsh-invest-executor-session-chat-bubble" data-tone={row.tone ?? 'warn'}>
          <ApprovalThread t={t} view={approval} density={mode} {...(orderCard === undefined ? {} : { orderCard })} />
        </div>
      </div>
    );
  };

  const renderRow = (row: ChatRow): ReactElement => {
    if (row.kind === 'turn') {
      return (
        <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind="turn" data-align="center" data-density={mode} data-chat-turn-key={row.turnKey}>
          <div className="dsh-invest-executor-session-chat-turn" data-chat-turn>
            <span>{row.title}</span>
            {row.meta === undefined ? null : <small>{row.meta.join(' · ')}</small>}
          </div>
        </div>
      );
    }
    if (row.kind === 'system') return renderNotice(row);
    const approval = approvalOf(row.actionId);
    if (row.kind === 'approval' && approval !== undefined) return renderApproval(row, approval);

    const user = row.kind === 'user';
    /*
     * 信息量按模式分层：详细给全量元信息与字段；平衡只留前两个关键 kv，
     * 且不给 dashboard 式的 meta；精简只留标题/正文与一个状态点。
     */
    const fields = row.fields === undefined || mode === 'compact'
      ? []
      : mode === 'detailed'
        ? row.fields
        : user ? [] : row.fields.slice(0, 2);
    const meta = mode === 'detailed' && row.meta !== undefined && row.meta.length > 0 ? row.meta.join(' · ') : undefined;
    /*
     * 用户行的标题/状态在左侧 aside；没有正文、字段、成交进度或详细 meta 时
     * 不再画一个空气泡（截图里会只剩一个圆角空壳）。
     */
    const hasBubble = !user || row.body !== undefined || fields.length > 0 || row.fill !== undefined || meta !== undefined;
    return (
      <div key={row.id} className="dsh-invest-executor-session-chat-row" data-chat-row data-chat-anchor-key={`row:${row.id}`} data-kind={row.kind} data-align={user ? 'end' : 'start'} data-density={mode}>
        <div className="dsh-invest-executor-session-chat-aside">
          {user ? (
            <span className="dsh-invest-executor-session-chat-user-title" data-chat-title>{row.title}</span>
          ) : <span className="dsh-invest-executor-session-chat-who">{whoLabel(t, row.kind)}</span>}
          <span className="dsh-invest-executor-session-chat-time" data-chat-time>{timeOf(row.time)}</span>
          {!user || row.status === undefined ? null : mode === 'compact' ? (
            <span className="dsh-invest-executor-session-chat-status-dot" data-chat-status data-tone={row.status.tone} title={row.status.label} aria-label={row.status.label} />
          ) : (
            <span className="dsh-invest-executor-session-chat-status" data-chat-status data-tone={row.status.tone}>{row.status.label}</span>
          )}
          {user || row.event === undefined ? null : <span className="dsh-invest-executor-session-chat-event">{row.event}</span>}
          {mode === 'detailed' ? <span className="dsh-invest-executor-session-chat-id">{row.id}</span> : null}
        </div>
        {hasBubble ? (
        <div className="dsh-invest-executor-session-chat-bubble" data-tone={row.tone ?? 'muted'}>
          {meta === undefined ? null : <div className="dsh-invest-executor-session-chat-meta" data-chat-meta>{meta}</div>}
          {user ? null : (
            <div className="dsh-invest-executor-session-chat-head">
              <span className="dsh-invest-executor-session-chat-title" data-chat-title>{row.title}</span>
              {row.status === undefined ? null : mode === 'compact' ? (
                <span className="dsh-invest-executor-session-chat-status-dot" data-chat-status data-tone={row.status.tone} title={row.status.label} aria-label={row.status.label} />
              ) : (
                <span className="dsh-invest-executor-session-chat-status" data-chat-status data-tone={row.status.tone}>{row.status.label}</span>
              )}
            </div>
          )}
          {row.body === undefined ? null : (
            <div className="dsh-invest-executor-session-chat-body" data-chat-body>{row.body}</div>
          )}
          {fields.length === 0 ? null : <ChatFields fields={fields} />}
          {row.fill === undefined || mode === 'compact' ? null : <ChatFillLine fill={row.fill} />}
          {mode !== 'detailed' || row.stages === undefined || row.stages.length < 2 ? null : (
            <div className="dsh-invest-executor-session-chat-stages" data-chat-stages>{row.stages.join(' → ')}</div>
          )}
        </div>
        ) : null}
      </div>
    );
  };
  const legacyGroups = groupRows(visible, mode);
  return (
    <div className="dsh-invest-executor-session-chat-shell">
    <section
      ref={scroll}
      className="dsh-invest-executor-session-pane dsh-invest-executor-session-chat"
      data-chat
      data-mode={mode}
      data-chat-parity-issues={conversation === undefined ? undefined : String(conversation.parityIssues.length)}
      onFocusCapture={(event) => { lastFocused.current = event.target as Element; }}
      onScroll={() => {
        const node = scroll.current;
        if (node === null) return;
        if (Date.now() < skipScrollUntil.current) return;
        const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
        stickToBottom.current = atBottom;
        setFollowing(atBottom);
        if (atBottom) setUnread(0);
        if (remote) {
          rememberScroll();
          const outline = view.turns ?? [];
          const rootTop = node.getBoundingClientRect().top;
          let nextActive = outline[0]?.turn ?? null;
          for (const turn of outline) {
            const row = node.querySelector<HTMLElement>(`[data-chat-turn-key="${turn.turn}"]`);
            if (row !== null && row.getBoundingClientRect().top <= rootTop + 48) nextActive = turn.turn;
          }
          if (nextActive !== activeTurn) setActiveTurn(nextActive);
          const edge = historyEdge.current;
          if (edge === null) return;
          if (historyTimer.current !== null) { window.clearTimeout(historyTimer.current); historyTimer.current = null; }
          const rootRect = node.getBoundingClientRect();
          const edgeRect = edge.getBoundingClientRect();
          const distance = edgeRect.bottom >= rootRect.top ? edgeRect.bottom - rootRect.top : Number.POSITIVE_INFINITY;
          if (chatHistory.status === 'idle' && chatHistory.hasMore && shouldPrefetchHistory(distance, node.clientHeight)) {
            historyTimer.current = window.setTimeout(() => {
              historyTimer.current = null;
              loadEarlier(true);
            }, HISTORY_SAMPLE_MS);
          }
          return;
        }
        if (node.scrollTop < 96 && visibleCount < rows.length) loadEarlier();
      }}
    >
      <div ref={topSentinel} className="dsh-invest-executor-session-chat-history-sentinel" data-chat-history-sentinel aria-hidden="true" />
      {remote && (chatHistory.hasMore || chatHistory.historyWasPartial === true)
        ? <ChatHistoryControl t={t} history={chatHistory} onMore={() => loadEarlier(false)} edgeRef={historyEdge} held={historyHeld} />
        : null}
      {!remote && visibleCount < rows.length ? (
        <button className="dsh-invest-executor-session-load-earlier" type="button" data-load-earlier onClick={() => loadEarlier()}>
          <span className="dsh-invest-executor-session-load-dot" aria-hidden="true" />
          {t('executor.chat.loadEarlier')}
        </button>
      ) : null}
      <div className="dsh-invest-executor-session-chat-rows">
        {folds.length > 0 ? renderTurnRows() : legacyGroups.map((group) => group.kind === 'fold' ? (
          <details key={group.key} className="dsh-invest-executor-session-chat-fold" data-chat-fold data-chat-anchor-key={`fold:${group.key}`}>
            <summary>
              <span className="dsh-invest-executor-session-chat-fold-chevron" aria-hidden="true">›</span>
              {t('executor.chat.folded', { count: group.rows.length })}
            </summary>
            <div className="dsh-invest-executor-session-chat-fold-body">{group.rows.map(renderRow)}</div>
          </details>
        ) : renderRow(group.row))}
      </div>
      {remote && turnOutline.length > 1 ? (() => { const navWindow = turnNavWindow(turnOutline, activeTurn); return (
        <nav
          className="dsh-invest-executor-session-chat-turn-nav"
          data-chat-turn-nav
          aria-label={t('executor.chat.turnNav.aria')}
          onPointerLeave={() => { setPreviewTurn(null); }}
        >
          <div className="dsh-invest-executor-session-chat-turn-nav-rail">
            {navWindow.turns.map((turn, navIndex) => (
              <button
                key={turn.turn}
                type="button"
                data-chat-turn-nav-item
                data-turn={turn.turn}
                data-status={turn.status}
                data-active={turn.turn === activeTurn || undefined}
                data-busy={turn.turn === jumpingTurn || undefined}
                disabled={jumpingTurn !== null}
                aria-current={turn.turn === activeTurn ? 'true' : undefined}
                aria-busy={turn.turn === jumpingTurn || undefined}
                aria-label={t('executor.chat.turnNav.jump', { turn: turn.turn })}
                onPointerEnter={() => { setPreviewTurn(turn.turn); }}
                onFocus={() => { setPreviewTurn(turn.turn); }}
                onBlur={() => { setPreviewTurn(null); }}
                aria-posinset={navWindow.start + navIndex + 1}
                aria-setsize={navWindow.total}
                onKeyDown={(event) => {
                  const next = nextTurnNavIndex(navIndex, event.key, navWindow.turns.length);
                  if (next === null) return;
                  event.preventDefault();
                  const buttons = event.currentTarget.closest('[data-chat-turn-nav]')?.querySelectorAll<HTMLElement>('[data-chat-turn-nav-item]');
                  buttons?.[next]?.focus();
                }}
                onClick={() => void jumpToTurn(turn.turn, turn.anchorSeq)}
              />
            ))}
          </div>
          {previewTurn !== null && (() => {
            const preview = turnOutline.find((turn) => turn.turn === previewTurn);
            if (preview === undefined) return null;
            return (
              <div className="dsh-invest-executor-session-chat-turn-preview" role="tooltip">
                <strong>{t('executor.chat.turnNav.turn', { turn: preview.turn })}</strong>
                <span>{preview.status === 'open' ? t('executor.chat.turnNav.open')
                  : preview.status === 'error' ? t('executor.chat.turnNav.failed')
                    : preview.reason === undefined ? t('executor.chat.turnNav.closed') : reasonText(t, preview.reason)}</span>
              </div>
            );
          })()}
        </nav>
      ); })() : null}
    </section>
      {remote && (!following || unread > 0) ? (
        <button
          className="dsh-invest-executor-session-chat-new-events"
          type="button"
          data-chat-new-events
          data-chat-to-bottom
          aria-label={unread > 0 ? t('executor.chat.newEvents', { count: unread }) : t('executor.chat.toBottom')}
          onClick={() => {
            const node = scroll.current;
            stickToBottom.current = true;
            setFollowing(true);
            setUnread(0);
            if (node !== null) node.scrollTop = node.scrollHeight;
          }}
        >
          <span className="dsh-invest-executor-session-chat-new-events-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
          </span>
          <span>{unread > 0 ? t('executor.chat.newEvents', { count: unread }) : t('executor.chat.toBottom')}</span>
        </button>
      ) : null}
    </div>
  );
}
