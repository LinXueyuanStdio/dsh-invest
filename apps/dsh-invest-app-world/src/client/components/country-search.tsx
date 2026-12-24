import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import type { CountryInfo, NaturalEarthCountry } from '../../shared/contracts.ts';
import { countryMatches, countryNameOf } from '../country-utils.ts';
import type { Translate } from '../i18n.ts';

export interface CountrySearchProps {
  readonly countries: readonly CountryInfo[];
  readonly shapes: ReadonlyMap<string, NaturalEarthCountry>;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onSelect: (id: string) => void;
  readonly onInteract?: () => void;
}

const MAX_RESULTS = 8;

/** 国家搜索：名称、ISO2 / ISO3 与首都都能找到。 */
export function CountrySearch({ countries, shapes, t, locale, onSelect, onInteract }: CountrySearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const results = useMemo(() => {
    const matched = countries.filter((info) => countryMatches(info, shapes.get(info.id), query));
    const ordered = query.trim() === ''
      ? matched
      : [...matched].sort((left, right) => {
        const needle = query.trim().toLowerCase();
        const leftStart = left.id.toLowerCase().startsWith(needle) || left.name.toLowerCase().startsWith(needle) ? 0 : 1;
        const rightStart = right.id.toLowerCase().startsWith(needle) || right.name.toLowerCase().startsWith(needle) ? 0 : 1;
        return leftStart - rightStart || left.name.localeCompare(right.name);
      });
    return ordered.slice(0, MAX_RESULTS);
  }, [countries, shapes, query]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); };
  }, [open]);

  const choose = (id: string): void => {
    onSelect(id);
    setQuery('');
    setOpen(false);
    setActiveIndex(0);
  };

  return (
    <div ref={rootRef} className="dsh-invest-world-country-search">
      <label className="dsh-invest-world-sr-only" htmlFor="dsh-invest-world-country-input">{t('search.country.label')}</label>
      <Search size={15} aria-hidden="true" className="dsh-invest-world-search-icon" />
      <input
        id="dsh-invest-world-country-input"
        data-testid="world-country-search"
        className="dsh-invest-world-search-input"
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls="dsh-invest-world-country-results"
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={t('search.country.placeholder')}
        value={query}
        onFocus={() => { setOpen(true); onInteract?.(); }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActiveIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIndex((index) => Math.min(results.length - 1, index + 1));
            setOpen(true);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((index) => Math.max(0, index - 1));
          } else if (event.key === 'Enter' && results[activeIndex] !== undefined) {
            event.preventDefault();
            choose(results[activeIndex]!.id);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {query !== '' ? (
        <button
          type="button"
          className="dsh-invest-world-search-clear"
          aria-label={t('search.country.clear')}
          title={t('search.country.clear')}
          onClick={() => { setQuery(''); setOpen(true); }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
      {open ? (
        <div id="dsh-invest-world-country-results" className="dsh-invest-world-search-pop" role="listbox" aria-label={t('search.country.label')}>
          {results.length === 0 ? (
            <p className="dsh-invest-world-search-empty">{t('search.country.empty')}</p>
          ) : results.map((info, index) => {
            const shape = shapes.get(info.id);
            return (
              <button
                key={info.id}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className="dsh-invest-world-search-result"
                data-testid={`world-country-result-${info.id}`}
                onPointerDown={(event) => { event.preventDefault(); }}
                onMouseEnter={() => { setActiveIndex(index); }}
                onClick={() => { choose(info.id); }}
              >
                <span className="dsh-invest-world-search-code">{info.id}</span>
                <span className="dsh-invest-world-search-copy">
                  <span className="dsh-invest-world-search-name">{countryNameOf(info, shape, locale)}</span>
                  <span className="dsh-invest-world-search-sub">{info.name}{info.capitalCity === null ? '' : ` · ${info.capitalCity}`}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
