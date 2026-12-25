import {
  ChevronLeft,
  ChevronRight,
  PanelRight,
  Pause,
  Play,
} from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import {
  WORLD_LENSES,
  curatedMetricOf,
  type CuratedMetric,
} from '../../shared/metrics.ts';
import type { SnapshotRow } from '../../shared/contracts.ts';
import type { Translate } from '../i18n.ts';
import type { SnapshotModel } from '../snapshot-model.ts';
import { directionOf, formatMetricValue, formatSignedValue, yearLabel } from '../format.ts';
import { latestPointOf, type CountryProfileView } from '../use-country-profiles.tsx';
import { Movement } from './world-markets.tsx';
import type { MarketBook, MarketQuote } from '../markets.ts';
import { WORLD_TOUR_INTERVAL_MS, type TourStop } from '../tour.ts';

const LINKED_IDS = [
  'SP.DYN.LE00.IN',
  'IT.NET.USER.ZS',
  'EG.ELC.ACCS.ZS',
  'SP.URB.TOTL.IN.ZS',
  'EN.GHG.CO2.PC.CE.AR5',
  'SG.GEN.PARL.ZS',
] as const;

export interface WorldTourCardProps {
  readonly scene: TourStop;
  readonly index: number;
  readonly canGoBack: boolean;
  readonly market?: MarketBook;
  readonly quote?: MarketQuote;
  readonly playing: boolean;
  readonly held: boolean;
  readonly ready: boolean;
  readonly onRetry: (() => void) | undefined;
  readonly metric: CuratedMetric;
  readonly model: SnapshotModel | null;
  readonly row: SnapshotRow | undefined;
  readonly rank: number | undefined;
  readonly countryName: string | undefined;
  readonly profile: CountryProfileView | undefined;
  readonly locale: LocaleId;
  readonly t: Translate;
  readonly progressKey: string;
  readonly onProgressEnd: () => void;
  readonly nameOf: (id: string) => string;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onTogglePlay: () => void;
  readonly onOpenData: () => void;
}

/** 自动播放时覆盖在球面上的数据卡。每一幕用同一份横截面和画像派生全部数字。 */
export function WorldTourCard({
  scene,
  index,
  canGoBack,
  market,
  quote,
  playing,
  held,
  ready,
  onRetry,
  metric,
  model,
  row,
  rank,
  countryName,
  profile,
  locale,
  t,
  progressKey,
  onProgressEnd,
  nameOf,
  onPrev,
  onNext,
  onTogglePlay,
  onOpenData,
}: WorldTourCardProps) {
  const lensName = 'market' in scene ? t(`markets.${scene.market}Title`)
    : WORLD_LENSES.find(lens => lens.id === scene.lens)?.name[locale] ?? scene.lens;
  const stats = model?.stats;
  const leader = model?.top[0];
  const laggard = model?.bottom[0];
  const linked = LINKED_IDS
    .filter((id) => id !== metric.id)
    .map((id) => {
      const linkedMetric = curatedMetricOf(id);
      const point = latestPointOf(profile?.readings.get(id));
      return { id, metric: linkedMetric, point };
    })
    .filter((item) => item.metric !== undefined)
    .slice(0, 3);
  const change = row?.change ?? null;
  const modeLabel = 'mode' in scene && scene.mode === 'change' ? t('globe.change') : t('globe.level');

  return (
    <section
      className="dsh-invest-world-tour"
      data-testid="world-tour"
      data-scene={scene.id}
      data-loading={ready ? 'false' : 'true'}
      data-playing={playing ? 'true' : 'false'}
      aria-label={t('tour.title')}
    >
      <div className="dsh-invest-world-tour-top">
        <span className="dsh-invest-world-tour-badge"><i aria-hidden="true" />{t('tour.shuffle')}</span>
        <span className="dsh-invest-world-tour-count">{String(index + 1).padStart(2, '0')} / ∞</span>
        <span className="dsh-invest-world-tour-progress" aria-hidden="true">
          <i
            key={progressKey}
            style={{
              animationDuration: `${WORLD_TOUR_INTERVAL_MS}ms`,
              animationPlayState: playing && !held && ready ? 'running' : 'paused',
            }}
            onAnimationEnd={onProgressEnd}
          />
        </span>
        <div className="dsh-invest-world-tour-controls">
          <button type="button" className="dsh-invest-world-tour-button" data-testid="world-tour-prev" disabled={!canGoBack} aria-label={t('tour.prev')} title={t('tour.prev')} onClick={onPrev}>
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <button type="button" className="dsh-invest-world-tour-button is-primary" data-testid="world-tour-toggle" aria-label={playing ? t('tour.pause') : t('tour.resume')} aria-pressed={playing} title={playing ? t('tour.pause') : t('tour.resume')} onClick={onTogglePlay}>
            {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
          </button>
          <button type="button" className="dsh-invest-world-tour-button" data-testid="world-tour-next" aria-label={t('tour.next')} title={t('tour.next')} onClick={onNext}>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {market ? (
        <>
          <div className="dsh-invest-world-tour-main">
            <div className="dsh-invest-world-tour-heading">
              <span className="dsh-invest-world-tour-eyebrow">{lensName}</span>
              <strong className="dsh-invest-world-tour-country">{quote?.name ?? '—'}</strong>
              <span className="dsh-invest-world-tour-metric">{quote?.source} {quote?.time}</span>
            </div>
            <div className="dsh-invest-world-tour-measure">
              <strong className="dsh-invest-world-tour-value">{quote?.price ?? '—'}</strong>
              {quote && <Movement quote={quote} />}
            </div>
          </div>
          <div className="dsh-invest-world-tour-linked">
            {market.rows.filter(other => other.id !== quote?.id && !other.stale).slice(0, 3).map(other => (
              <div key={other.id} className="dsh-invest-world-tour-link">
                <span>{other.name}</span><strong>{other.price}</strong>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="dsh-invest-world-tour-main">
            <div className="dsh-invest-world-tour-heading">
              <span className="dsh-invest-world-tour-eyebrow">{lensName} · {modeLabel}</span>
              <strong className="dsh-invest-world-tour-country">{countryName ?? t('tour.world')}</strong>
              <span className="dsh-invest-world-tour-metric">{metric.name[locale]}</span>
            </div>
            <div
              key={`${row?.date ?? 'world'}:${row?.value ?? 'loading'}`}
              className="dsh-invest-world-tour-measure"
            >
              {onRetry ? (
                <button type="button" className="dsh-invest-world-text-button" onClick={onRetry}>
                  {t('overview.retry')}
                </button>
              ) : row !== undefined ? (
                <>
                  <strong className="dsh-invest-world-tour-value">{formatMetricValue(row.value, metric.unit, locale)}</strong>
                  <span className="dsh-invest-world-tour-sub">
                    {yearLabel(row.date)}
                    {change !== null ? (
                      <span className={`dsh-invest-world-change is-${directionOf(change)}`}>{formatSignedValue(change, metric.unit, locale)}</span>
                    ) : null}
                    {rank !== undefined && stats !== null && stats !== undefined ? <span>#{rank} / {stats.count}</span> : null}
                  </span>
                </>
              ) : scene.country === null && stats !== null && stats !== undefined ? (
                <>
                  <strong className="dsh-invest-world-tour-value">{formatMetricValue(stats.median, metric.unit, locale)}</strong>
                  <span className="dsh-invest-world-tour-sub"><span>{t('tour.median')}</span></span>
                </>
              ) : (
                <strong className="dsh-invest-world-tour-value is-loading">{ready ? t('globe.noData') : '…'}</strong>
              )}
            </div>
          </div>

          <div className="dsh-invest-world-tour-linked">
            {row !== undefined ? (
              linked.map((item) => (
                <div key={item.id} className="dsh-invest-world-tour-link">
                  <span title={item.metric?.name[locale] ?? item.id}>{item.metric?.name[locale] ?? item.id}</span>
                  <strong>{item.point === undefined ? '—' : formatMetricValue(item.point.value, item.metric?.unit ?? 'decimal', locale)}</strong>
                </div>
              ))
            ) : (
              <>
                <div className="dsh-invest-world-tour-link">
                  <span>{t('tour.leaders')}</span>
                  <strong>{leader === undefined ? '—' : nameOf(leader.id)}</strong>
                </div>
                <div className="dsh-invest-world-tour-link">
                  <span>{t('tour.laggards')}</span>
                  <strong>{laggard === undefined ? '—' : nameOf(laggard.id)}</strong>
                </div>
                <div className="dsh-invest-world-tour-link">
                  <span>{t('tour.countries')}</span>
                  <strong>{stats?.count ?? '—'}</strong>
                </div>
              </>
            )}
          </div>
        </>
      )}
      <div className="dsh-invest-world-tour-foot">
        <span>{market ? (quote?.stale ? t('globe.stale') : t(market.kind === 'fx' ? 'markets.bp' : 'markets.pct')) : row !== undefined ? t('tour.linked') : t('overview.title')}</span>
        <button type="button" className="dsh-invest-world-tour-open" data-testid="world-tour-open" onClick={onOpenData}>
          <PanelRight size={13} aria-hidden="true" />{t(market ? 'markets.open' : 'tour.data')}
        </button>
      </div>
    </section>
  );
}
