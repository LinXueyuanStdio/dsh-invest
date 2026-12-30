import { useMemo, useSyncExternalStore } from 'react';
import { panelScopes } from '../../shared/prefs.ts';
import { createRegistry } from '../../shared/registry.ts';
import { useInvestSettings, type InvestSettingsStore } from '../settings.ts';
import { sessionIdOfSlot } from '../slot-session.ts';
import type { ClientCtx } from '../types.ts';
import type { InvestSessionPanel, SessionPanelView } from './types.ts';

export interface PanelWorkspace {
  readonly workspaceId: string;
  readonly title: string;
  readonly sessionIds: readonly string[];
}

interface WorkspaceList {
  getSnapshot(): { items: readonly PanelWorkspace[] };
  subscribe(listener: () => void): () => void;
}

export function createSessionPanel(ctx: ClientCtx, settings: InvestSettingsStore, warn: (message: string) => void) {
  const views = createRegistry<SessionPanelView>('会话面板', warn);
  let snapshot: { views: readonly SessionPanelView[]; workspaces: readonly PanelWorkspace[] } = { views: [], workspaces: [] };
  const listeners = new Set<() => void>();
  const publish = (workspaces = snapshot.workspaces): void => {
    snapshot = { views: [...views.list()].sort((a, b) => a.order - b.order), workspaces };
    for (const listener of listeners) listener();
  };
  views.subscribe(publish);
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const getSnapshot = () => snapshot;

  // 同一目录可能属于多个工作区。跟随宿主的会话归属列表，不能用 cwd 推断。
  ctx.inject?.(['workspaces'], (scope) => {
    const list = (scope.get('workspaces') as { list?: WorkspaceList } | undefined)?.list;
    if (typeof list?.getSnapshot !== 'function' || typeof list.subscribe !== 'function') return;
    const sync = (): void => {
      const items = list.getSnapshot()?.items;
      publish(Array.isArray(items) ? items.filter((item) => typeof item?.workspaceId === 'string'
        && typeof item.title === 'string' && Array.isArray(item.sessionIds)) : []);
    };
    const unsubscribe = list.subscribe(sync);
    sync();
    return () => { unsubscribe(); publish([]); };
  });

  const View: InvestSessionPanel['View'] = ({ id, session, children }) => {
    const sessionId = sessionIdOfSlot(session);
    const { sessionPanelViews } = useInvestSettings(settings);
    const selected = useMemo(() => panelScopes(sessionPanelViews).get(id), [sessionPanelViews, id]);
    const { workspaces } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    if (selected === undefined) return children ?? null;
    if (!sessionId || !selected.length) return null;
    const visible = workspaces.some((item) => selected.includes(item.workspaceId) && item.sessionIds.includes(sessionId));
    return visible ? children ?? null : null;
  };
  return { register: views.register, View, subscribe, getSnapshot };
}

export type SessionPanelStore = ReturnType<typeof createSessionPanel>;
