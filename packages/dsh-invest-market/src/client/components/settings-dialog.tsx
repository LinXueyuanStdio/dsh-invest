import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Input, Menu, Modal, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, EyeOff, GripVertical, RotateCcw, Search, X } from 'lucide-react';
import type { LocaleSource, Translate } from '../i18n.ts';
import { defaultOrderOf, PAGE_MODULES, resetPages, useModulePrefs, type ModulePrefsView } from '../module-prefs.ts';
import { useReorderHandle } from 'dsh-invest-ui-primitives';
import { useLocale } from './modules/shared.tsx';

export interface SettingsTarget {
  readonly pageKey: string;
  readonly id?: string;
}

// 关闭最后一张榜单会卸载它的整个网格，设置窗口由行情页持有。
export const OpenSettings = createContext<(target: SettingsTarget) => void>(() => {});

function OrderMenu({ prefs, id, title, t, initial }: {
  prefs: ModulePrefsView;
  id: string;
  title: string;
  t: Translate;
  initial: boolean;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  const handle = useReorderHandle(prefs.reorder, () => setOpen(value => !value));
  const label = t('settings.reorder', { title });
  const index = prefs.order(id);
  const last = prefs.rows.length - 1;
  const directions = { first: 'first', up: -1, down: 1, last: 'last' } as const;
  useLayoutEffect(() => {
    if (moved.current) anchor.current?.scrollIntoView?.({ block: 'nearest' });
    moved.current = false;
  }, [index]);

  return (
    <Menu open={open} portal align="start" onClose={() => setOpen(false)}
      anchor={
        <button ref={anchor} type="button" className="dsh-invest-market-settings-grip" title={label} aria-label={label}
          aria-haspopup="menu" aria-expanded={open} data-modal-autofocus={initial ? '' : undefined} {...handle}>
          <GripVertical size={16} aria-hidden="true" />
        </button>
      }
      items={[
        { id: 'first', label: t('settings.first'), disabled: index === 0, icon: <ArrowUpToLine size={16} /> },
        { id: 'up', label: t('settings.moveUp'), disabled: index === 0, icon: <ArrowUp size={16} /> },
        { id: 'down', label: t('settings.moveDown'), disabled: index === last, icon: <ArrowDown size={16} /> },
        { id: 'last', label: t('settings.last'), disabled: index === last, icon: <ArrowDownToLine size={16} /> },
      ]}
      onSelect={key => {
        setOpen(false);
        moved.current = true;
        prefs.move(id, directions[key as keyof typeof directions]);
      }}
    />
  );
}

function PageSettings({ pageKey, initialId, query, clearQuery, t }: {
  pageKey: string;
  initialId: string | undefined;
  query: string;
  clearQuery(): void;
  t: Translate;
}) {
  const prefs = useModulePrefs(pageKey);
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const filter = useRef<HTMLButtonElement>(null);
  const initial = useRef<HTMLLIElement>(null);
  const page = PAGE_MODULES[pageKey];
  const count = prefs.rows.filter(row => row.enabled).length;
  const rows = prefs.rows.filter(row => (!hiddenOnly || !row.enabled)
    && t(row.titleKey).toLocaleLowerCase().includes(query));

  useLayoutEffect(() => {
    if (!query && !hiddenOnly && initial.current) {
      initial.current.scrollIntoView?.({ block: 'center' });
    } else if (query || hiddenOnly) {
      const body = filter.current?.closest('.dsh-invest-market-settings-body');
      if (body) body.scrollTop = 0;
    }
  }, [hiddenOnly, query, initialId]);

  if (!page) return null;
  const category = t(page.titleKey);
  return (
    <section className="dsh-invest-market-settings-group" aria-label={category}>
      <div className="dsh-invest-market-settings-summary">
        <h3>{category}</h3>
        <span aria-live="polite">{t('settings.count', { visible: count, total: prefs.rows.length })}</span>
        <button ref={filter} className="dsh-invest-market-settings-filter" type="button"
          aria-pressed={hiddenOnly} onClick={() => setHiddenOnly(value => !value)}>
          <EyeOff size={14} aria-hidden="true" />
          {t('settings.hidden')}
        </button>
      </div>
      <ul className="dsh-invest-market-settings-list">
        {rows.map(row => {
          const title = t(row.titleKey);
          const selected = row.id === initialId;
          return (
            <li key={row.id} className="dsh-invest-market-settings-row" ref={selected ? initial : undefined}
              data-settings-row={row.id} data-sort-ids={row.id} data-initial={selected || undefined}
              style={{ order: prefs.order(row.id) }}>
              <OrderMenu prefs={prefs} id={row.id} title={title} t={t} initial={selected} />
              <label data-settings-toggle={row.id} className="dsh-invest-market-settings-toggle">
                <span>{title}</span>
                <Switch checked={row.enabled} label={title} onChange={() => {
                  if (hiddenOnly) filter.current?.focus();
                  prefs.toggle(row.id);
                }} />
              </label>
            </li>
          );
        })}
        {rows.length === 0 && <li className="dsh-invest-market-settings-empty">
          <span role="status">{t(query ? 'settings.noMatches' : 'settings.noHidden')}</span>
          <Button variant="outline" size="sm" onClick={() => {
            filter.current?.focus();
            clearQuery();
            setHiddenOnly(false);
          }}>
            {t('settings.clear')}
          </Button>
        </li>}
      </ul>
    </section>
  );
}

export function SettingsDialog({ open, onClose, pageKeys, initialId, localeSource }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly pageKeys: readonly string[];
  readonly initialId?: string | undefined;
  readonly localeSource: LocaleSource;
}): ReactNode {
  const { t } = useLocale(localeSource);
  const [search, setSearch] = useState('');
  if (!open) return null;
  const keys = pageKeys.filter(key => PAGE_MODULES[key] !== undefined);
  const searchable = keys.flatMap(defaultOrderOf).length > 8;
  const query = searchable ? search.trim().toLocaleLowerCase() : '';
  return (
    <Modal open headless title={t('settings.title')} onClose={onClose} className="dsh-invest-market-settings-modal">
      <div className="dsh-invest-market-settings" data-testid="market-settings-dialog" data-long={searchable}>
        <header className="dsh-invest-market-settings-head">
          <div className="dsh-invest-market-settings-title">
            <h2>{t('settings.title')}</h2>
            <Button size="sm" aria-label={t('settings.close')} title={t('settings.close')}
              data-testid="market-settings-close" onClick={onClose} icon={<X size={16} aria-hidden="true" />} />
          </div>
          <p>{t('settings.hint')}</p>
          {searchable && <Input type="search" icon={<Search size={16} aria-hidden="true" />}
            aria-label={t('settings.search')} placeholder={t('settings.search')}
            value={search} onChange={event => setSearch(event.currentTarget.value)} />}
        </header>
        <div className="dsh-invest-market-settings-body">
          {keys.map(pageKey => <PageSettings key={pageKey} pageKey={pageKey} t={t}
            initialId={initialId} query={query} clearQuery={() => setSearch('')} />)}
          {!keys.length && <p className="dsh-invest-market-settings-empty">{t('settings.empty')}</p>}
        </div>
        <footer className="dsh-invest-market-settings-foot">
          <Button icon={<RotateCcw size={15} aria-hidden="true" />} onClick={() => resetPages(keys)}>
            {t('settings.reset')}
          </Button>
          <Button variant="primary" onClick={onClose}>{t('settings.done')}</Button>
        </footer>
      </div>
    </Modal>
  );
}
