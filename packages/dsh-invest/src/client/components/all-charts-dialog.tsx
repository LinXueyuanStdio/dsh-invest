/**
 * 「我的全部布局」：磁盘上所有的图，包括此刻没打开的。
 *
 * 与标签条的区别是**范围**：标签条只管开着的，这里管全部。删除做成两步确认，并且
 * 文案里写明「文件会移到回收站」—— 后端确实是搬进 `.trash`，界面不该让人以为
 * 点一下文件就没了。
 *
 * @module dsh-invest/client/components/all-charts-dialog
 */

import { useState, type ReactElement } from 'react';
import type { ChartSummary } from '../../shared/charts.ts';
import type { Translate } from '../i18n.ts';

/** 入参。 */
export interface AllChartsDialogProps {
  readonly t: Translate;
  readonly charts: readonly ChartSummary[];
  readonly open: readonly string[];
  readonly active: string | null;
  readonly onOpen: (slug: string) => void;
  readonly onRename: (slug: string, name: string) => void;
  readonly onDelete: (slug: string) => void;
  readonly onClose: () => void;
  readonly onImport?: () => void;
}

/** 全部图表对话框。 */
export function AllChartsDialog(props: AllChartsDialogProps): ReactElement {
  const { t, charts } = props;
  const [confirming, setConfirming] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ slug: string; value: string } | null>(null);

  const submitRename = (): void => {
    const next = renaming?.value.trim();
    const slug = renaming?.slug;
    setRenaming(null);
    if (slug !== undefined && next !== undefined && next !== '') props.onRename(slug, next);
  };

  return (
    <div className="dsh-invest-all-charts" role="dialog" aria-label={t('workspace.mine')}>
      <div className="dsh-invest-all-charts-title">{t('workspace.mine')}</div>
      <div className="dsh-invest-all-charts-list">
        {charts.map((chart) => (
          <div className="dsh-invest-all-charts-row" data-slug={chart.slug} key={chart.slug}>
            <div className="dsh-invest-all-charts-meta">
              <span className="dsh-invest-all-charts-name">{chart.name}</span>
              <span className="dsh-invest-all-charts-sub">
                {chart.symbol} · {chart.timeframe}
                {chart.broken === undefined ? null : ` · ${t('chartTabs.broken')}`}
                {props.open.includes(chart.slug) ? ` · ${t('chartTabs.opened')}` : null}
              </span>
            </div>
            {renaming?.slug === chart.slug ? (
              <input
                className="dsh-invest-all-charts-rename-input"
                aria-label={t('chartTabs.rename')}
                value={renaming.value}
                autoFocus
                onChange={(event) => setRenaming({ slug: chart.slug, value: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submitRename();
                  if (event.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <button
                type="button"
                className="dsh-invest-all-charts-rename"
                onClick={() => setRenaming({ slug: chart.slug, value: chart.name })}
              >
                {t('chartTabs.rename')}
              </button>
            )}
            <button
              type="button"
              className="dsh-invest-all-charts-open"
              onClick={() => props.onOpen(chart.slug)}
            >
              {t('chartTabs.open')}
            </button>
            <button
              type="button"
              className="dsh-invest-all-charts-delete"
              onClick={() => setConfirming(chart.slug)}
            >
              {t('chartTabs.delete')}
            </button>
            {confirming === chart.slug ? (
              <div className="dsh-invest-all-charts-confirm" role="alertdialog">
                <span>{t('chartTabs.deleteConfirm')}</span>
                <button
                  type="button"
                  className="dsh-invest-all-charts-confirmed"
                  onClick={() => { setConfirming(null); props.onDelete(chart.slug); }}
                >
                  {t('chartTabs.deleteYes')}
                </button>
                <button
                  type="button"
                  className="dsh-invest-all-charts-cancel"
                  onClick={() => setConfirming(null)}
                >
                  {t('chartTabs.importCancel')}
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="dsh-invest-all-charts-actions">
        {props.onImport === undefined ? null : (
          <button type="button" className="dsh-invest-all-charts-import" onClick={props.onImport}>
            {t('chartTabs.import')}
          </button>
        )}
        <button type="button" className="dsh-invest-all-charts-close" onClick={props.onClose}>
          {t('chartTabs.closeMenu')}
        </button>
      </div>
    </div>
  );
}
