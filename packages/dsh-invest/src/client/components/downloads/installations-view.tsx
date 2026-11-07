/**
 * 本地模拟盘安装页：首屏只读市场安装状态，不解析 Intent/series 明细。
 *
 * 这是产品的主界面；旧的下载任务/覆盖/存储面板降级到「高级维护」。
 *
 * @module dsh-invest/client/components/downloads/installations-view
 */

import { useState, type ReactElement } from 'react';
import { ArrowLeft, Search, X } from 'lucide-react';
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { InstallationView } from '../../downloads-api.ts';
import type { Translate } from '../../i18n.ts';

/** 安装页入参。 */
export interface InstallationsViewProps {
  readonly t: Translate;
  readonly rows: readonly InstallationView[];
  readonly loading: boolean;
  readonly error: string | undefined;
  readonly readOnly: boolean;
  readonly canInstall: boolean;
  readonly onBack: () => void;
  readonly onInstall: () => void;
  readonly onAdvanced: () => void;
}

function bytesText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toneOf(state: InstallationView['state']): 'success' | 'info' | 'warning' | 'danger' | 'neutral' {
  if (state === 'installed') return 'success';
  if (state === 'installing') return 'info';
  if (state === 'incomplete' || state === 'paused') return 'warning';
  if (state === 'failed') return 'danger';
  return 'neutral';
}

function installationStatus(t: Translate, row: InstallationView): string {
  if (row.state === 'installed') return t('downloads.install.state.installed');
  if (row.state === 'installing') return `${t('downloads.install.state.installing')} · ${row.coveragePct}%`;
  if (row.state === 'incomplete') return `${t('downloads.install.state.incomplete')} · ${row.coveragePct}%`;
  if (row.state === 'paused') return t('downloads.install.state.paused');
  return t('downloads.install.state.failed');
}

function InstallationCard({ t, row, onManage }: {
  readonly t: Translate;
  readonly row: InstallationView;
  readonly onManage: (row: InstallationView) => void;
}): ReactElement {
  const action = row.state !== 'installed' && row.state !== 'installing';
  return (
    <article className="dsh-invest-install-market" data-installation={row.id} data-state={row.state}>
      <div className="dsh-invest-install-market-head">
        <span className="dsh-invest-install-mark" aria-hidden="true">{row.venue.slice(0, 1).toUpperCase()}</span>
        <div className="dsh-invest-install-identity">
          <div><span className="dsh-invest-install-name">{row.venue}</span><span className="dsh-invest-install-kind">{row.marketType}</span></div>
          <p>{t('downloads.install.symbols', { done: row.symbolsDone.toLocaleString(), total: row.symbolsTotal.toLocaleString() })}</p>
        </div>
        <Tag tone={toneOf(row.state)}>{installationStatus(t, row)}</Tag>
      </div>
      <div className="dsh-invest-install-progress">
        <div className="dsh-invest-install-bar"><i style={{ width: `${row.coveragePct}%` }} /></div>
        <span>{row.coveragePct}%</span>
      </div>
      <div className="dsh-invest-install-metrics">
        <span><b>{bytesText(row.bytes)}</b> {t('downloads.install.bytes')}</span>
        <span>{t('downloads.install.series', { done: row.seriesDone.toLocaleString(), total: row.seriesTotal.toLocaleString() })}</span>
        <span>{t('downloads.install.executor', { id: row.paperExecutorId })}</span>
      </div>
      <div className="dsh-invest-install-foot">
        <span className="dsh-invest-install-hint">
          {row.state === 'installed' ? t('downloads.install.readyHint') : action ? t('downloads.install.actionHint') : t('downloads.install.installingHint')}
        </span>
        {row.state === 'installed' ? null : (
          <Button size="sm" variant={row.state === 'incomplete' ? 'primary' : 'outline'} disabled={row.state === 'installing'} onClick={() => { onManage(row); }}>
            {row.state === 'incomplete' ? t('downloads.install.repair') : t('downloads.install.manage')}
          </Button>
        )}
        {row.state === 'installed' ? (
          <Button size="sm" variant="outline" onClick={() => { onManage(row); }}>{t('downloads.install.manage')}</Button>
        ) : null}
      </div>
    </article>
  );
}

/**
 * 安装页。
 * @param props - 见 {@link InstallationsViewProps}。
 * @returns 页面。
 */
export function InstallationsView({
  t, rows, loading, error, readOnly, canInstall, onBack, onInstall, onAdvanced,
}: InstallationsViewProps): ReactElement {
  const [selected, setSelected] = useState<InstallationView | undefined>(undefined);
  const installed = rows.filter((row) => row.state === 'installed');
  const needs = rows.filter((row) => row.state !== 'installed');
  const covered = rows.reduce((sum, row) => sum + row.symbolsDone, 0);
  const total = rows.reduce((sum, row) => sum + row.symbolsTotal, 0);
  const bytes = rows.reduce((sum, row) => sum + row.bytes, 0);
  const pct = total === 0 ? 0 : Math.floor((covered / total) * 100);
  const section = (title: string, hint: string, list: readonly InstallationView[]): ReactElement => (
    <>
      <div className="dsh-invest-install-section">
        <h3>{title}<span>{list.length}</span></h3><p>{hint}</p>
      </div>
      <div className="dsh-invest-install-markets">
        {list.map((row) => <InstallationCard key={row.id} t={t} row={row} onManage={setSelected} />)}
      </div>
    </>
  );
  return (
    <section className="dsh-invest-downloads-page dsh-invest-install-page" data-testid="downloads-page" aria-label={t('downloads.install.title')}>
      <div className="dsh-invest-install-head">
        <Button size="sm" variant="outline" data-action="back" icon={<ArrowLeft size={12} aria-hidden="true" />} onClick={onBack}>{t('downloads.back')}</Button>
        <div>
          <h2>{t('downloads.install.title')}</h2>
          <p>{t('downloads.install.subtitle')}</p>
        </div>
        <div className="dsh-invest-install-actions">
          <Button size="sm" variant="outline" data-action="advanced-maintenance" onClick={onAdvanced}>{t('downloads.install.advanced')}</Button>
          <Button size="sm" variant="outline" data-action="new-download" disabled={readOnly || !canInstall} onClick={onInstall}>{t('downloads.install.install')}</Button>
        </div>
      </div>
      {readOnly ? <p className="dsh-invest-downloads-readonly" data-testid="downloads-readonly" role="status">{t('downloads.readonly')}</p> : null}
      {error === undefined ? null : <div className="dsh-invest-downloads-error" role="alert"><p>{error}</p></div>}
      <div className="dsh-invest-install-summary">
        <div className="dsh-invest-install-ring" style={{ '--pct': pct } as React.CSSProperties}><strong>{pct}%</strong></div>
        <div><h3>{t('downloads.install.coverage')}</h3><p>{t('downloads.install.covered', { done: covered.toLocaleString(), total: total.toLocaleString() })}</p></div>
        <div><span>{t('downloads.install.installedCount')}</span><strong>{installed.length}<small>/ {rows.length}</small></strong></div>
        <div><span>{t('downloads.install.space')}</span><strong>{bytesText(bytes)}</strong></div>
      </div>
      {loading ? <p className="dsh-invest-downloads-placeholder">{t('downloads.install.loading')}</p> : null}
      {!loading && rows.length === 0 && error === undefined ? (
        <div className="dsh-invest-downloads-empty"><p className="dsh-invest-downloads-empty-title">{t('downloads.install.emptyTitle')}</p><p className="dsh-invest-downloads-empty-body">{t('downloads.install.emptyBody')}</p><Button variant="primary" size="sm" data-action="template-90d" disabled={readOnly || !canInstall} onClick={onInstall}>{t('downloads.install.emptyCta')}</Button></div>
      ) : null}
      {!loading && needs.length > 0 ? section(t('downloads.install.needs'), t('downloads.install.needsHint'), needs) : null}
      {!loading && installed.length > 0 ? section(t('downloads.install.ready'), t('downloads.install.readyHintList'), installed) : null}
      {selected === undefined ? null : (
        <div className="dsh-invest-install-drawer-backdrop" onClick={() => { setSelected(undefined); }}>
          <aside className="dsh-invest-install-drawer" role="dialog" aria-modal="true" data-testid="downloads-installation-detail" onClick={(event) => { event.stopPropagation(); }}>
            <div className="dsh-invest-install-drawer-head"><div><h3>{selected.venue} · {selected.marketType}</h3><p>{installationStatus(t, selected)}</p></div><Button size="sm" variant="outline" data-action="installation-close" onClick={() => { setSelected(undefined); }}><X size={12} aria-hidden="true" /></Button></div>
            <div className="dsh-invest-install-drawer-body">
              <div className="dsh-invest-install-facts">
                <div><span>{t('downloads.install.symbolsLabel')}</span><strong>{selected.symbolsDone.toLocaleString()} / {selected.symbolsTotal.toLocaleString()}</strong></div>
                <div><span>{t('downloads.install.coverage')}</span><strong>{selected.coveragePct}%</strong></div>
                <div><span>{t('downloads.install.space')}</span><strong>{bytesText(selected.bytes)}</strong></div>
                <div><span>{t('downloads.install.executorLabel')}</span><strong>{selected.paperExecutorId}</strong></div>
              </div>
              <div className="dsh-invest-install-path"><span>{t('downloads.install.path')}</span><code>~/.dsh/invest/lake/{selected.venue}/{selected.marketType}/</code></div>
              <p className="dsh-invest-install-drawer-note">{t('downloads.install.detailHint')}</p>
            </div>
            <div className="dsh-invest-install-drawer-foot"><Button size="sm" variant="outline" onClick={() => { setSelected(undefined); onAdvanced(); }}>{t('downloads.install.advanced')}</Button><Button size="sm" variant="outline" onClick={() => { setSelected(undefined); onInstall(); }} disabled={readOnly || !canInstall}>{t('downloads.install.install')}</Button></div>
          </aside>
        </div>
      )}
    </section>
  );
}
