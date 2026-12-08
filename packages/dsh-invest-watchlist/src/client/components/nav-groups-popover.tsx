/**
 * 导航「自选」按钮的悬停浮层：列出全部分组与计数，点一行切过去。
 *
 * 与图表按钮的快捷切换同一套外壳：导航条负责定位与开合延迟，这里只画列表。
 * 数据在展开时才读（异步），读不到给可重试的说明；选中态来自自选页的回报。
 *
 * @module dsh-invest-watchlist/client/components/nav-groups-popover
 */

import { Check, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { WatchlistQuote } from 'dsh-invest/client/service';
import { createWatchlistApi, type FetchLike } from '../api.ts';
import type { Translate } from '../i18n.ts';
import type { WatchlistNavGroupList, WatchlistNavGroups } from '../nav-groups.ts';
import { GROUP_ALL, groupStats, groupTreeRows } from '../query.ts';

/** 浮层内容入参（由导航条在每次展开时传入）。 */
export interface NavGroupsPopoverProps {
  readonly t: Translate;
  /** 自选页此刻是不是当前页。 */
  readonly active: boolean;
  /** 关闭浮层。 */
  readonly close: () => void;
  /** 切到自选页（不负责选分组）。 */
  readonly navigate: () => void;
  /** 本页所属会话；与自选页读同一份文档。 */
  readonly sessionId?: string;
  /** 本页所属工作区；同上。 */
  readonly workspace?: string;
  /** 与自选页共享的分组选择面。 */
  readonly groups: WatchlistNavGroups;
}

/** 浮层的数据态。 */
type GroupsState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly list: WatchlistNavGroupList }
  | { readonly status: 'error'; readonly message?: string };

/** 只算计数，不需要行情。 */
const NO_QUOTES: ReadonlyMap<string, WatchlistQuote> = new Map();

const browserFetch: FetchLike = (input, init) => (globalThis.fetch as unknown as FetchLike)(input, init);

/**
 * 分组快捷切换列表。
 * @param props - 见 {@link NavGroupsPopoverProps}。
 * @returns 浮层内容（外框与定位由导航条负责）。
 */
export function NavGroupsPopover({ t, active, close, navigate, sessionId, workspace, groups }: NavGroupsPopoverProps): ReactElement {
  // 自选页挂过就有现成的分组与计数，不必为一次悬停再读整份文档。
  const [state, setState] = useState<GroupsState>(() => {
    const known = groups.list();
    return known === undefined ? { status: 'loading' } : { status: 'ready', list: known };
  });
  const mounted = useRef(true);

  const load = useCallback(async (): Promise<void> => {
    const api = createWatchlistApi({
      fetcher: browserFetch,
      sessionId: () => sessionId,
      workspace: () => workspace,
    });
    setState((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    // 与自选页同一条判据：有会话就是工作区那份，没有才是全局自选。
    const result = await api.read(sessionId === undefined || sessionId === '' ? 'global' : 'workspace');
    if (!mounted.current) return;
    if (!result.ok) {
      setState({ status: 'error', message: result.message });
      return;
    }
    const list: WatchlistNavGroupList = {
      groups: result.document.groups,
      stats: groupStats(result.document, NO_QUOTES),
    };
    groups.publishGroups(list);
    setState({ status: 'ready', list });
  }, [groups, sessionId, workspace]);

  useEffect(() => {
    mounted.current = true;
    if (groups.list() === undefined) void load();
    return () => { mounted.current = false; };
  }, [groups, load]);

  const choose = (groupId: string): void => {
    groups.select(groupId);
    if (!active) navigate();
    close();
  };

  const header = (
    <div className="dsh-invest-nav-popover-head">
      <span className="dsh-invest-nav-popover-title">{t('nav.groups')}</span>
      <button
        type="button"
        className="dsh-invest-nav-popover-close"
        aria-label={t('surface.close')}
        onClick={close}
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );

  if (state.status === 'loading') {
    return (
      <Fragment>
        {header}
        <div className="dsh-invest-nav-popover-state" role="status">{t('nav.groupsLoading')}</div>
      </Fragment>
    );
  }

  if (state.status === 'error') {
    return (
      <Fragment>
        {header}
        <div className="dsh-invest-nav-popover-state" data-error="true" role="status">
          <span>{t('nav.groupsFailed')}</span>
          {state.message === undefined ? null : (
            <span className="dsh-invest-nav-popover-detail">{state.message}</span>
          )}
          <button type="button" className="dsh-invest-nav-popover-retry" onClick={() => { void load(); }}>
            {t('surface.retry')}
          </button>
        </div>
      </Fragment>
    );
  }

  const list = state.list.groups;
  const stats = state.list.stats;
  /*
   * 只有一个分组时它与「全部」是同一批 membership（与分组页签同一条），
   * 选中态也落在那个分组上，再画一行「全部」只会让一行长得像两行。
   */
  const showAll = list.length !== 1;
  const selected = groups.activeGroup() ?? (list.length === 1 ? list[0]!.id : GROUP_ALL);
  const rows = [
    ...(showAll ? [{ id: GROUP_ALL, label: t('group.all'), depth: 0 }] : []),
    ...groupTreeRows(list).map(({ group, depth }) => ({
      id: group.id,
      label: `${group.dynamic === undefined ? '' : '⚡ '}${group.name}`,
      depth,
    })),
  ];

  return (
    <Fragment>
      {header}
      <div className="dsh-invest-nav-popover-list">
        {rows.map((row) => {
          const current = row.id === selected;
          return (
            <button
              key={row.id}
              type="button"
              className="dsh-invest-nav-popover-item"
              data-group-id={row.id}
              data-active={current ? 'true' : 'false'}
              aria-current={current ? 'true' : undefined}
              style={row.depth === 0 ? undefined : { paddingLeft: 7 + row.depth * 14 }}
              onClick={() => { choose(row.id); }}
            >
              <span className="dsh-invest-nav-popover-text">
                <span className="dsh-invest-nav-popover-name">{row.label}</span>
                <span className="dsh-invest-nav-popover-meta">
                  {t('group.count', { n: stats.get(row.id)?.count ?? 0 })}
                </span>
              </span>
              {current ? <Check className="dsh-invest-nav-popover-check" size={14} aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
    </Fragment>
  );
}
