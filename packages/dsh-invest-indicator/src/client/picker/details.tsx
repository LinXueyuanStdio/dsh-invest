/**
 * 指标详情：说明、公式 / Pine 源码、参数、读法、场景、注意事项与来源。
 *
 * @module dsh-invest-indicator/client/picker/details
 */

import type { ReactElement, ReactNode } from 'react';
import type { Translate } from '../i18n.ts';
import { PineCode } from './code.tsx';
import { ArrowLeftIcon, ChevronDownIcon, StarIcon } from './icons.tsx';
import { guideOf, relatedOf } from './guides.ts';
import { displayTitle } from './catalog.ts';
import { IndicatorPreview } from './preview.tsx';
import type { PickerEntry } from './types.ts';

/** 详情依赖。 */
export interface IndicatorDetailsProps {
  readonly entry: PickerEntry;
  readonly t: Translate;
  readonly locale: 'zh' | 'en';
  readonly relatedEntries: readonly PickerEntry[];
  readonly sourceText?: string;
  readonly sourceTextError?: string;
  readonly onOpenSource: () => void;
  readonly favorite: boolean;
  readonly onFavorite: () => void;
  readonly onSelectRelated: (entry: PickerEntry) => void;
  readonly onDelete?: () => void;
  readonly onEdit?: () => void;
  readonly onSaveAs?: () => void;
  readonly onBack?: () => void;
}

/** 详情图标。 */
function DetailIcon({ script }: { script: boolean }): ReactElement {
  return script
    ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 8-4 4 4 4" /><path d="m16 8 4 4-4 4" /></svg>
    : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17l4-5 3 2 5-7 6 4" /></svg>;
}

/** 小标题。 */
function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }): ReactElement {
  return (
    <section className={`dsh-invest-indicator-detail-section${className === undefined ? '' : ` ${className}`}`}>
      <h4>{title}</h4>
      {children}
    </section>
  );
}

/** 详情主体。 */
export function IndicatorDetails({
  entry, t, locale, relatedEntries, sourceText, sourceTextError,
  onOpenSource, favorite, onFavorite, onSelectRelated, onDelete, onEdit, onSaveAs, onBack,
}: IndicatorDetailsProps): ReactElement {
  const guide = guideOf(entry, locale, sourceText);
  const related = relatedOf(entry, relatedEntries);
  const isScript = entry.kind === 'script';
  return (
    <aside className="dsh-invest-indicator-detail" aria-label={t('indicatorPicker.detail')}>
      {onBack === undefined ? null : (
        <div className="dsh-invest-indicator-mobile-detail-head">
          <button type="button" className="dsh-invest-indicator-mobile-back" aria-label={t('indicatorPicker.back')} onClick={onBack}><ArrowLeftIcon size={18} /></button>
          <span>{t('indicatorPicker.detail')}</span>
        </div>
      )}
      <div className="dsh-invest-indicator-detail-head">
        <span className="dsh-invest-indicator-tile is-lg" aria-hidden="true"><DetailIcon script={isScript} /></span>
        <span className="dsh-invest-indicator-heading">
          <span className="dsh-invest-indicator-detail-title">{displayTitle(entry, locale)}</span>
          <span className="dsh-invest-indicator-detail-sub">
            {isScript
              ? `${t(`indicatorPicker.source.${entry.source}`)} · ${entry.externalKey} · ${t('indicatorPicker.meta.script')}`
              : `${t('indicatorPicker.source.native')} · ${entry.type}`}
          </span>
        </span>
        <button
          type="button"
          className="dsh-invest-indicator-favorite"
          aria-pressed={favorite}
          aria-label={favorite ? t('indicatorPicker.favorite.remove') : t('indicatorPicker.favorite.add')}
          onClick={onFavorite}
        ><StarIcon filled={favorite} /></button>
      </div>

      <div className="dsh-invest-indicator-badges">
        <span className="dsh-invest-indicator-badge">{t(`indicatorPicker.family.${entry.family}`)}</span>
        <span className="dsh-invest-indicator-badge">{entry.overlay ? t('indicatorPicker.placement.main') : t('indicatorPicker.placement.subchart')}</span>
        <span className="dsh-invest-indicator-badge">{isScript ? t('indicatorPicker.meta.script') : t('indicatorPicker.source.native')}</span>
        {guide.params.length === 0 ? null : <span className="dsh-invest-indicator-badge">{t('indicatorPicker.meta.params', { n: guide.params.length })}</span>}
        {entry.kind === 'native' && entry.beta === true ? <span className="dsh-invest-indicator-badge">beta</span> : null}
      </div>

      <IndicatorPreview entry={entry} label={t('indicatorPicker.preview.sample')} />

      <p className="dsh-invest-indicator-desc">{guide.summary}</p>
      {entry.kind === 'native' && !entry.supported ? <p className="dsh-invest-indicator-desc">{t('indicatorPicker.unsupported')}</p> : null}

      {guide.formula === undefined ? null : (
        <Section title={t('indicatorPicker.detail.formula')}>
          <pre className="dsh-invest-indicator-formula">{guide.formula}</pre>
        </Section>
      )}

      {guide.params.length === 0 ? null : (
        <Section title={t('indicatorPicker.detail.params')}>
          <div className="dsh-invest-indicator-params">
            {guide.params.slice(0, 6).map((param) => (
              <div className="dsh-invest-indicator-param" key={`${param.name}-${param.value}`}>
                <div><b>{param.name}</b><span>{param.value}</span></div>
                {param.description === undefined ? null : <small>{param.description}</small>}
              </div>
            ))}
          </div>
          {guide.params.length > 6 ? <p className="dsh-invest-indicator-more">{t('indicatorPicker.params.more', { n: guide.params.length - 6 })}</p> : null}
        </Section>
      )}

      <Section title={t('indicatorPicker.detail.usage')}>
        <ul className="dsh-invest-indicator-guide">{guide.usage.map((line) => <li key={line}>{line}</li>)}</ul>
      </Section>

      <Section title={t('indicatorPicker.detail.scenarios')}>
        <div className="dsh-invest-indicator-tags">{guide.scenarios.map((line) => <span key={line}>{line}</span>)}</div>
      </Section>

      {guide.cautions.length === 0 ? null : (
        <Section title={t('indicatorPicker.detail.cautions')}>
          <ul className="dsh-invest-indicator-guide is-caution">{guide.cautions.map((line) => <li key={line}>{line}</li>)}</ul>
        </Section>
      )}

      {isScript && entry.plots.length > 0 ? (
        <Section title={t('indicatorPicker.detail.outputs')}>
          <div className="dsh-invest-indicator-tags">
            {entry.plots.map((plot) => <span key={plot.id}>{locale === 'en' ? plot.title.en : plot.title.zh}</span>)}
          </div>
        </Section>
      ) : null}

      {related.length === 0 ? null : (
        <Section title={t('indicatorPicker.detail.related')}>
          <div className="dsh-invest-indicator-related">
            {related.map((one) => (
              <button type="button" key={one.id} onClick={() => onSelectRelated(one)}>{displayTitle(one, locale)}</button>
            ))}
          </div>
        </Section>
      )}

      {!isScript ? (
        <Section title={t('indicatorPicker.detail.source')} className="is-source">
          <div className="dsh-invest-indicator-attribution">
            {t('indicatorPicker.source.vela')} · {t(`indicatorPicker.family.${entry.family}`)} · {t('indicatorPicker.placement.' + (entry.overlay ? 'main' : 'subchart'))}
          </div>
        </Section>
      ) : null}

      {isScript ? (
        <Section title={t('indicatorPicker.detail.source')} className="is-source">
          <div className="dsh-invest-indicator-attribution">
            {entry.sourceName} · {t('indicatorPicker.hash')} {entry.sourceHash.slice(0, 12)}… · v{entry.version}
            {entry.updatedAt === '' ? '' : ` · ${new Date(entry.updatedAt).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US')}`}
            {[entry.origin, entry.license].filter((one) => one !== undefined).length === 0
              ? ''
              : ` · ${[entry.origin, entry.license].filter((one) => one !== undefined).join(' · ')}`}
          </div>
          <details className="dsh-invest-indicator-code" onToggle={(event) => { if ((event.currentTarget as HTMLDetailsElement).open) onOpenSource(); }}>
            <summary><span>{t('indicatorPicker.code')}</span><ChevronDownIcon size={12} /></summary>
            {sourceTextError === undefined ? null : <p className="dsh-invest-indicator-desc" role="alert">{t('indicatorPicker.failed.source')}</p>}
            {sourceText === undefined ? null : <PineCode source={sourceText} copyLabel={t('indicatorPicker.copy')} copiedLabel={t('indicatorPicker.copied')} />}
          </details>
        </Section>
      ) : null}

      {isScript && entry.source === 'my' && (onDelete !== undefined || onEdit !== undefined || onSaveAs !== undefined) ? (
        <div className="dsh-invest-indicator-my-actions">
          {onEdit === undefined ? null : <button type="button" className="dsh-invest-indicator-btn is-outline" onClick={onEdit}>{t('indicatorPicker.edit')}</button>}
          {onSaveAs === undefined ? null : <button type="button" className="dsh-invest-indicator-btn is-outline" onClick={onSaveAs}>{t('indicatorPicker.saveAs')}</button>}
          {onDelete === undefined ? null : <button type="button" className="dsh-invest-indicator-btn is-danger" onClick={onDelete}>{t('indicatorPicker.delete')}</button>}
        </div>
      ) : null}
    </aside>
  );
}
