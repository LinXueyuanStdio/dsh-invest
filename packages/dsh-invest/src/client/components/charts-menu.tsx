/**
 * 布局菜单（视觉目标：`docs/openchart/charts.png` 的下拉）。
 *
 * 结构照参考图：搜索 → 「已打开的标签页」→ 新建 / 复制 / 改名 / 我的全部布局 /
 * 导入 / 探索。**不抄**参考图里的 `. ` 快捷键提示 —— 我们没有那个快捷键，画一个
 * 按不动的提示就是在骗人。
 *
 * 「我的全部布局」与「导入」只在宿主给了回调时才出现：多图的第一天它们还没接线，
 * 与其放一个点了没反应的入口，不如先没有。
 *
 * @module dsh-invest/client/components/charts-menu
 */

import { Search, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { ChartSummary } from '../../shared/charts.ts';
import type { Translate } from '../i18n.ts';

/** 入参。 */
export interface ChartsMenuProps {
  readonly t: Translate;
  /** 已打开的图（顺序即 tab 顺序）。 */
  readonly open: readonly ChartSummary[];
  readonly active: string | null;
  /** 当前图的显示名（改名输入框的初值）。 */
  readonly activeName: string;
  readonly onSelect: (slug: string) => void;
  readonly onCreate: () => void;
  readonly onDuplicate: () => void;
  readonly onRename: (name: string) => void;
  readonly onExplore: () => void;
  readonly onClose: () => void;
  readonly onAll?: () => void;
  readonly onImport?: () => void;
}

/** 标的的 ticker 段。 */
function tickerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? symbol : symbol.slice(at + 1);
}

/** 布局菜单。 */
export function ChartsMenu(props: ChartsMenuProps): ReactElement {
  const { t, open, active } = props;
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose();
    };
    const onPointerDown = (event: Event): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target) === true) return;
      if (target instanceof Element && target.closest('.dsh-invest-chart-tabs') !== null) return;
      props.onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [props]);

  const needle = query.trim().toLowerCase();
  const visible = needle === ''
    ? open
    : open.filter((chart) => `${chart.name} ${chart.symbol}`.toLowerCase().includes(needle));

  const submitRename = (): void => {
    const next = renaming?.trim();
    setRenaming(null);
    if (next !== undefined && next !== '') props.onRename(next);
  };

  return (
    <div className="dsh-invest-workspace-popover" role="dialog" aria-label={t('chartTabs.menu')} ref={popoverRef}>
      <label className="dsh-invest-workspace-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          className="dsh-invest-workspace-search-input"
          placeholder={t('workspace.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoFocus
        />
      </label>
      <div className="dsh-invest-workspace-label">{t('chartTabs.openTabs')}</div>
      <div className="dsh-invest-workspace-list">
        {visible.map((chart) => (
          <div
            key={chart.slug}
            role="button"
            tabIndex={0}
            className="dsh-invest-workspace-row"
            data-active={chart.slug === active}
            data-slug={chart.slug}
            onClick={() => props.onSelect(chart.slug)}
            onKeyDown={(event) => { if (event.key === 'Enter') props.onSelect(chart.slug); }}
          >
            <button type="button" className="dsh-invest-workspace-item">
              <span className="dsh-invest-workspace-name">{chart.name}</span>
              <span className="dsh-invest-workspace-date">
                {chart.name === tickerOf(chart.symbol)
                  ? chart.timeframe
                  : `${tickerOf(chart.symbol)} · ${chart.timeframe}`}
              </span>
            </button>
          </div>
        ))}
        {visible.length === 0 ? <div className="dsh-invest-workspace-empty">{t('chartTabs.noMatch')}</div> : null}
      </div>
      <button type="button" className="dsh-invest-workspace-item" data-role="new" onClick={props.onCreate}>
        {t('workspace.new')}
      </button>
      <button type="button" className="dsh-invest-workspace-item" data-role="duplicate" onClick={props.onDuplicate}>
        {t('chartTabs.duplicate')}
      </button>
      {renaming === null ? (
        <button
          type="button"
          className="dsh-invest-workspace-item"
          data-role="rename"
          onClick={() => setRenaming(props.activeName)}
        >
          {t('chartTabs.rename')}
        </button>
      ) : (
        <input
          className="dsh-invest-workspace-search-input"
          data-role="rename-input"
          value={renaming}
          onChange={(event) => setRenaming(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submitRename();
            if (event.key === 'Escape') setRenaming(null);
          }}
          aria-label={t('chartTabs.rename')}
        />
      )}
      {props.onAll === undefined ? null : (
        <button type="button" className="dsh-invest-workspace-item" data-role="all" onClick={props.onAll}>
          {t('workspace.mine')}
        </button>
      )}
      {props.onImport === undefined ? null : (
        <button type="button" className="dsh-invest-workspace-item" data-role="import" onClick={props.onImport}>
          <Upload size={12} aria-hidden="true" />
          {t('chartTabs.import')}
        </button>
      )}
      <button type="button" className="dsh-invest-workspace-item" data-role="explore" onClick={props.onExplore}>
        {t('workspace.explore')}
        <span className="dsh-invest-workspace-soon">{t('chartTabs.exploreCloud')}</span>
      </button>
      <button type="button" className="dsh-invest-workspace-close" aria-label={t('workspace.close')} onClick={props.onClose}>
        {t('chartTabs.closeMenu')}
      </button>
    </div>
  );
}
