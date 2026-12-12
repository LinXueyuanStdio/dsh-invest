/**
 * Native 指标选择器。
 *
 * 只认 ChartApi：目录、handle、添加与移除都走 api.indicators，自己不知道 Vela。
 * 这一版只做 native；官方源/我的/收藏与样例预览留给后续计划。
 *
 * @module dsh-invest/client/chart/indicator-picker/picker
 */

import {
  useCallback, useEffect, useMemo, useRef, useState,
  type ReactElement,
} from 'react';
import type { ChartApi, IndicatorHandleView } from '../../../shared/chart-contributions/types.ts';
import type { Translate } from '../../i18n.ts';
import {
  FAMILIES, POPULAR_TYPES, filterEntries, nativeEntries,
} from './catalog.ts';
import type { IndicatorFamily, IndicatorTab, NativeEntry } from './types.ts';

export interface IndicatorPickerProps {
  readonly api: ChartApi;
  readonly t: Translate;
  readonly close: () => void;
}

const TABS: readonly IndicatorTab[] = ['onChart', 'popular', 'all'];

/** 一个 native 条目行。 */
function rowOf(entry: NativeEntry, t: Translate): ReactElement {
  const present = entry.presentCount > 0;
  return (
    <div className="dsh-invest-indicator-row-name">
      <strong>{entry.title}</strong>
      <small>
        {t(`indicatorPicker.family.${entry.family}`)} · {entry.overlay ? t('indicatorPicker.placement.main') : t('indicatorPicker.placement.subchart')}
        {present ? ` · ${t('indicatorPicker.added')}${entry.presentCount > 1 ? ` ×${entry.presentCount}` : ''}` : ''}
      </small>
    </div>
  );
}

/** 主组件。 */
export function IndicatorPicker({ api, t, close }: IndicatorPickerProps): ReactElement {
  const [metas, setMetas] = useState<readonly NativeEntry[]>([]);
  const [handles, setHandles] = useState<readonly IndicatorHandleView[]>(() => api.indicators.handles());
  const [tab, setTab] = useState<IndicatorTab>('popular');
  const [query, setQuery] = useState('');
  const [families, setFamilies] = useState<Set<IndicatorFamily>>(() => new Set());
  const [selected, setSelected] = useState<string | undefined>();
  const [selectedHandle, setSelectedHandle] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null);

  const refresh = useCallback((): void => {
    setHandles(api.indicators.handles());
  }, [api]);

  useEffect(() => {
    let live = true;
    void api.indicators.native().then(
      (items) => { if (live) { setMetas(nativeEntries(items, api.indicators.handles())); setLoading(false); } },
      (reason: unknown) => { if (live) { setError(reason instanceof Error ? reason.message : String(reason)); setLoading(false); } },
    );
    return () => { live = false; };
  }, [api]);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [close]);

  const entries = useMemo(() => nativeEntries(
    metas.map((entry) => ({
      type: entry.type, title: entry.title, supported: entry.supported,
      present: entry.presentCount > 0, multiInstance: entry.multiInstance,
      ...(entry.beta === true ? { beta: true } : {}),
    })),
    handles,
  ), [metas, handles]);

  const rows = useMemo(() => filterEntries(entries, { tab, query, families }), [entries, tab, query, families]);
  const selectedEntry = entries.find((entry) => entry.id === selected);
  const selectedOnChart = handles.find((handle) => handle.id === selectedHandle);

  useEffect(() => {
    if (tab === 'onChart') {
      setSelected(undefined);
      setSelectedHandle((current) => current ?? handles[0]?.id);
      return;
    }
    setSelectedHandle(undefined);
    setSelected((current) => (current !== undefined && rows.some((entry) => entry.id === current) ? current : rows[0]?.id));
  }, [tab, rows, handles]);

  const toggleFamily = (family: IndicatorFamily): void => {
    setFamilies((current) => {
      const next = new Set(current);
      if (next.has(family)) next.delete(family); else next.add(family);
      return next;
    });
  };

  const add = async (entry: NativeEntry): Promise<void> => {
    if (!entry.supported || entry.presentCount > 0 && !entry.multiInstance) return;
    setAdding(entry.id);
    setError(undefined);
    try {
      const handleId = await api.indicators.add({ kind: 'native', type: entry.type });
      setHandles(api.indicators.handles());
      setSelected(entry.id);
      setSelectedHandle(handleId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setAdding(undefined);
    }
  };

  const remove = (handleId: string): void => {
    api.indicators.remove(handleId);
    refresh();
    setSelectedHandle((current) => current === handleId ? undefined : current);
  };

  const move = (delta: number): void => {
    if (tab === 'onChart') {
      const index = handles.findIndex((handle) => handle.id === selectedHandle);
      if (handles.length === 0) return;
      const next = (index + delta + handles.length) % handles.length;
      setSelectedHandle(handles[next]?.id);
      return;
    }
    const index = rows.findIndex((entry) => entry.id === selected);
    if (rows.length === 0) return;
    const next = (index + delta + rows.length) % rows.length;
    setSelected(rows[next]?.id);
  };

  const primary = (): { label: string; disabled: boolean; run: () => void } => {
    if (tab === 'onChart') {
      return {
        label: t('indicatorPicker.remove'),
        disabled: selectedHandle === undefined,
        run: () => { if (selectedHandle !== undefined) remove(selectedHandle); },
      };
    }
    const entry = selectedEntry;
    if (entry === undefined || !entry.supported) {
      return { label: t('indicatorPicker.add'), disabled: true, run: () => {} };
    }
    if (entry.presentCount > 0 && !entry.multiInstance) {
      return { label: t('indicatorPicker.added'), disabled: true, run: () => {} };
    }
    return { label: adding === entry.id ? t('indicatorPicker.adding') : t('indicatorPicker.add'), disabled: adding !== undefined, run: () => { void add(entry); } };
  };

  const action = primary();
  return (
    <div className="dsh-invest-indicator-dialog" role="dialog" aria-modal="true" aria-label={t('indicatorPicker.title')}>
      <header className="dsh-invest-indicator-search">
        <span className="dsh-invest-indicator-search-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        </span>
        <input
          ref={input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); move(event.key === 'ArrowDown' ? 1 : -1); }
            else if (event.key === 'Home' || event.key === 'End') {
              event.preventDefault();
              if (tab === 'onChart') setSelectedHandle(handles[event.key === 'Home' ? 0 : handles.length - 1]?.id);
              else setSelected(rows[event.key === 'Home' ? 0 : rows.length - 1]?.id);
            } else if (event.key === 'Enter') { event.preventDefault(); action.run(); }
            else if (event.key === 'Escape') { event.preventDefault(); close(); }
          }}
          placeholder={t('indicatorPicker.search')}
          aria-label={t('indicatorPicker.search')}
        />
        <span className="dsh-invest-indicator-count">{t('indicatorPicker.count', { n: tab === 'onChart' ? handles.length : rows.length })}</span>
        <button type="button" className="dsh-invest-indicator-close" onClick={close} aria-label={t('indicatorPicker.close')}>×</button>
      </header>
      <div className="dsh-invest-indicator-filters">
        <div className="dsh-invest-indicator-tabs" role="tablist" aria-label={t('indicatorPicker.tabs.label')}>
          {TABS.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              className={`dsh-invest-indicator-tab${tab === value ? ' is-active' : ''}`}
              aria-selected={tab === value}
              onClick={() => setTab(value)}
            >
              {value === 'onChart'
                ? t('indicatorPicker.tab.onChart', { n: handles.length })
                : t(`indicatorPicker.tab.${value}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="dsh-invest-indicator-categories">
        <div className="dsh-invest-indicator-category-scroll">
          <button type="button" className={`dsh-invest-indicator-category${families.size === 0 ? ' is-active' : ''}`} aria-pressed={families.size === 0} onClick={() => setFamilies(new Set())}>{t('indicatorPicker.category.all')}</button>
          {FAMILIES.map((family) => (
            <button key={family} type="button" className={`dsh-invest-indicator-category${families.has(family) ? ' is-active' : ''}`} aria-pressed={families.has(family)} onClick={() => toggleFamily(family)}>
              {t(`indicatorPicker.family.${family}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="dsh-invest-indicator-body">
        <section className="dsh-invest-indicator-list" role="listbox" aria-label={t('indicatorPicker.list')}>
          {loading ? <div className="dsh-invest-indicator-empty">{t('indicatorPicker.loading')}</div> : null}
          {error === undefined ? null : <div className="dsh-invest-indicator-banner" role="alert">{error}</div>}
          {!loading && tab === 'onChart' ? handles.map((handle) => (
            <button
              key={handle.id}
              type="button"
              role="option"
              aria-selected={selectedHandle === handle.id}
              className={`dsh-invest-indicator-row${selectedHandle === handle.id ? ' is-focused' : ''}`}
              onClick={() => setSelectedHandle(handle.id)}
              onDoubleClick={() => remove(handle.id)}
            >
              <span className="dsh-invest-indicator-row-name"><strong>{handle.title}</strong><small>{handle.nativeType ?? t('indicatorPicker.source.script')}</small></span>
              <span className="dsh-invest-indicator-state">{handle.visible ? t('indicatorPicker.added') : t('indicatorPicker.hidden')}</span>
            </button>
          )) : null}
          {!loading && tab !== 'onChart' ? rows.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="option"
              aria-selected={selected === entry.id}
              className={`dsh-invest-indicator-row${selected === entry.id ? ' is-focused' : ''}${entry.supported ? '' : ' is-disabled'}`}
              onClick={() => setSelected(entry.id)}
              onDoubleClick={() => { if (entry.supported) void add(entry); }}
              disabled={!entry.supported}
            >
              {rowOf(entry, t)}
              <span className="dsh-invest-indicator-add" aria-hidden="true">+</span>
            </button>
          )) : null}
          {!loading && tab === 'onChart' && handles.length === 0 ? <div className="dsh-invest-indicator-empty">{t('indicatorPicker.onChart.empty')}</div> : null}
          {!loading && tab !== 'onChart' && rows.length === 0 ? <div className="dsh-invest-indicator-empty">{t('indicatorPicker.empty')}</div> : null}
        </section>
        <aside className="dsh-invest-indicator-detail" aria-label={t('indicatorPicker.detail')}>
          {tab === 'onChart' && selectedOnChart !== undefined ? (
            <>
              <div className="dsh-invest-indicator-detail-title">{selectedOnChart.title}</div>
              <div className="dsh-invest-indicator-detail-sub">{selectedOnChart.nativeType ?? t('indicatorPicker.source.script')}</div>
              <p className="dsh-invest-indicator-desc">{selectedOnChart.nativeType === undefined ? t('indicatorPicker.source.script') : t('indicatorPicker.source.native')}</p>
            </>
          ) : selectedEntry !== undefined ? (
            <>
              <div className="dsh-invest-indicator-detail-title">{selectedEntry.title}</div>
              <div className="dsh-invest-indicator-detail-sub">{t('indicatorPicker.source.native')} · {selectedEntry.type}</div>
              <div className="dsh-invest-indicator-badges">
                <span className="dsh-invest-indicator-badge">{t(`indicatorPicker.family.${selectedEntry.family}`)}</span>
                <span className="dsh-invest-indicator-badge">{selectedEntry.overlay ? t('indicatorPicker.placement.main') : t('indicatorPicker.placement.subchart')}</span>
                {selectedEntry.beta === true ? <span className="dsh-invest-indicator-badge">beta</span> : null}
              </div>
              {selectedEntry.supported ? null : <p className="dsh-invest-indicator-desc">{t('indicatorPicker.unsupported')}</p>}
            </>
          ) : <div className="dsh-invest-indicator-empty">{t('indicatorPicker.select')}</div>}
        </aside>
      </div>
      <footer className="dsh-invest-indicator-footer">
        <span className="dsh-invest-indicator-hints"><kbd>↑↓</kbd> {t('indicatorPicker.hint.nav')} <kbd>Enter</kbd> {t('indicatorPicker.hint.add')}</span>
        <div className="dsh-invest-indicator-actions">
          <button type="button" className="dsh-invest-indicator-btn is-ghost" onClick={close}>{t('indicatorPicker.close')}</button>
          <button type="button" className={`dsh-invest-indicator-btn ${tab === 'onChart' ? 'is-danger' : 'is-primary'}`} disabled={action.disabled} onClick={action.run}>{action.label}</button>
        </div>
      </footer>
    </div>
  );
}
