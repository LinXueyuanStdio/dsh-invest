import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import type { IndicatorCatalogPayload } from '../../shared/contracts.ts';
import type { Translate } from '../i18n.ts';
import { useDebounced } from '../hooks.ts';
import { useDataset } from '../use-dataset.ts';

export interface IndicatorSearchProps {
  readonly data: InvestDataApi;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onSelect: (id: string, name: string) => void;
  readonly onInteract?: () => void;
}

/**
 * 全量 WDI 指标搜索：服务端没有关键字过滤，provider 按既有 dataset 契约在内部筛。
 * 输入不足 2 个字符时不发请求，避免空查询把 1498 条目录拖回来。
 */
export function IndicatorSearch({ data, t, locale, onSelect, onInteract }: IndicatorSearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const debounced = useDebounced(query, 260);
  const term = debounced.trim();
  const enabled = term.length >= 2;
  const params = useMemo(() => ({ source: '2', query: term.slice(0, 64), limit: 24 }), [term]);
  const view = useDataset<IndicatorCatalogPayload>(data, 'worldbank:indicators', params, { enabled, timeoutMs: 20_000 });
  const results = view.status === 'ready' ? view.value?.indicators ?? [] : [];

  useEffect(() => {
    setActiveIndex(0);
  }, [debounced]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); };
  }, [open]);

  const choose = (id: string, name: string): void => {
    onSelect(id, name);
    setQuery('');
    setOpen(false);
    setActiveIndex(0);
  };

  return (
    <div ref={rootRef} className="dsh-invest-world-indicator-search">
      <Search size={15} aria-hidden="true" className="dsh-invest-world-search-icon" />
      <label className="dsh-invest-world-sr-only" htmlFor="dsh-invest-world-indicator-input">{t('search.indicator.label')}</label>
      <input
        id="dsh-invest-world-indicator-input"
        data-testid="world-indicator-search"
        className="dsh-invest-world-search-input"
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls="dsh-invest-world-indicator-results"
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={t('search.indicator.placeholder')}
        value={query}
        onFocus={() => { setOpen(true); onInteract?.(); }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIndex((index) => Math.min(Math.max(0, results.length - 1), index + 1));
            setOpen(true);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((index) => Math.max(0, index - 1));
          } else if (event.key === 'Enter' && results[activeIndex] !== undefined) {
            event.preventDefault();
            choose(results[activeIndex]!.id, results[activeIndex]!.name);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {query !== '' ? (
        <button
          type="button"
          className="dsh-invest-world-search-clear"
          aria-label={t('search.indicator.clear')}
          title={t('search.indicator.clear')}
          onClick={() => { setQuery(''); setOpen(true); }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
      {open ? (
        <div
          id="dsh-invest-world-indicator-results"
          className="dsh-invest-world-search-pop dsh-invest-world-indicator-pop"
          role="listbox"
          aria-label={t('search.indicator.label')}
        >
          <div className="dsh-invest-world-search-pop-head">
            <span>{t('search.indicator.source')}</span>
            {term.length >= 2 ? <span>{view.status === 'ready' ? `${view.value?.matched ?? 0} / ${view.value?.total ?? 0}` : ''}</span> : null}
          </div>
          {term.length < 2 ? (
            <p className="dsh-invest-world-search-empty">{t('search.indicator.hint')}</p>
          ) : view.status === 'error' ? (
            <div className="dsh-invest-world-search-empty" role="alert">
              <span>{t('search.indicator.error')}</span>
              <button type="button" className="dsh-invest-world-text-button" onClick={view.retry}>{t('common.retry')}</button>
            </div>
          ) : view.status === 'loading' ? (
            <p className="dsh-invest-world-search-empty" role="status">{t('search.indicator.loading')}</p>
          ) : results.length === 0 ? (
            <p className="dsh-invest-world-search-empty">{t('search.indicator.empty')}</p>
          ) : (
            results.map((info, index) => (
              <button
                key={info.id}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className="dsh-invest-world-search-result dsh-invest-world-indicator-result"
                data-testid={`world-indicator-result-${info.id}`}
                onPointerDown={(event) => { event.preventDefault(); }}
                onMouseEnter={() => { setActiveIndex(index); }}
                onClick={() => { choose(info.id, info.name); }}
              >
                <span className="dsh-invest-world-search-copy">
                  <span className="dsh-invest-world-search-name">{locale === 'zh' ? info.name : info.name}</span>
                  <span className="dsh-invest-world-search-sub">
                    {t('search.indicator.officialCode', { id: info.id })}
                    {info.topics.length > 0 ? ` · ${info.topics.slice(0, 2).join(' / ')}` : ''}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
