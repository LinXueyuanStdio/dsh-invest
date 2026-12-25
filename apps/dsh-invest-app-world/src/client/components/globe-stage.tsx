import { useMemo, useRef, useState } from 'react';
import {
  MapPin,
  Minus,
  PanelRight,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Table2,
} from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import type {
  CountryInfo,
  NaturalEarthCountry,
  NaturalEarthCountriesPayload,
  SnapshotPayload,
} from '../../shared/contracts.ts';
import { curatedMetricOf, type CuratedMetric } from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';
import type { DatasetView } from '../use-dataset.ts';
import type { SnapshotModel } from '../snapshot-model.ts';
import { changeFraction, levelFraction } from '../snapshot-model.ts';
import {
  changeColor,
  changeScaleStops,
  levelColor,
  levelScaleStops,
  type UpDownColors,
} from '../color.ts';
import {
  directionOf,
  formatMetricValue,
  formatSignedValue,
  yearLabel,
} from '../format.ts';
import { countryNameOf } from '../country-utils.ts';
import {
  latestPointOf,
  type CountryProfileView,
} from '../use-country-profiles.tsx';
import {
  GlobeCanvas,
  type CenterRequest,
  type GlobeHandle,
} from './globe-canvas.tsx';

const TOOLTIP_METRICS = [
  'NY.GDP.PCAP.PP.CD',
  'SP.DYN.LE00.IN',
  'IT.NET.USER.ZS',
  'EG.ELC.ACCS.ZS',
  'SH.DYN.MORT',
  'EN.GHG.CO2.PC.CE.AR5',
] as const;

export interface GlobeStageProps {
  readonly shapesState: DatasetView<NaturalEarthCountriesPayload>;
  readonly snapshotState: DatasetView<SnapshotPayload>;
  /** 与当前指标身份匹配的横截面；加载新指标时可能为 undefined。 */
  readonly snapshot: SnapshotPayload | undefined;
  readonly model: SnapshotModel | null;
  readonly metric: CuratedMetric;
  readonly mode: 'level' | 'change';
  readonly colors: UpDownColors;
  readonly selectedId: string | null;
  readonly countryById: ReadonlyMap<string, CountryInfo>;
  readonly shapeById: ReadonlyMap<string, NaturalEarthCountry>;
  readonly profileOf: (id: string) => CountryProfileView | undefined;
  readonly centerOn: CenterRequest | null;
  readonly autoRotate: boolean;
  readonly reducedMotion: boolean;
  readonly showLabels: boolean;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onHoverCountry: (id: string | null) => void;
  readonly onSelectCountry: (id: string | null) => void;
  readonly onAutoRotateChange: (next: boolean) => void;
  readonly onShowLabelsChange: (next: boolean) => void;
  readonly onInteract?: () => void;
  readonly sidePanelOpen: boolean;
  readonly deckId: string;
  readonly onOpenData: () => void;
  readonly onOpenTable: () => void;
  readonly previewCountryId: string | null;
}

interface HoverState {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

function TooltipFact({
  metricId,
  profile,
  locale,
  t,
}: {
  readonly metricId: string;
  readonly profile: CountryProfileView | undefined;
  readonly locale: LocaleId;
  readonly t: Translate;
}) {
  const metric = curatedMetricOf(metricId);
  const latest = latestPointOf(profile?.readings.get(metricId));
  return (
    <div className="dsh-invest-world-tooltip-fact">
      <span>{metric?.name[locale] ?? metricId}</span>
      <strong>{latest === undefined ? t('globe.tooltip.seriesUnavailable') : formatMetricValue(latest.value, metric?.unit ?? 'decimal', locale)}</strong>
    </div>
  );
}

/**
 * 地球阶段：画布、图例、视角按钮、图例与悬停卡。悬停卡把当前国家和 12 项画像的
 * 关键六项放在一起，完整档案仍在点击后的右栏。
 */
export function GlobeStage({
  shapesState,
  snapshotState,
  snapshot,
  model,
  metric,
  mode,
  colors,
  selectedId,
  countryById,
  shapeById,
  profileOf,
  centerOn,
  autoRotate,
  reducedMotion,
  showLabels,
  t,
  locale,
  onHoverCountry,
  onSelectCountry,
  onAutoRotateChange,
  onShowLabelsChange,
  onInteract,
  sidePanelOpen,
  deckId,
  onOpenData,
  onOpenTable,
  previewCountryId,
}: GlobeStageProps) {
  const handleRef = useRef<GlobeHandle | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const [pointerHover, setPointerHover] = useState<HoverState | null>(null);
  const countries = shapesState.value?.countries ?? [];

  const fills = useMemo(() => {
    const map = new Map<string, string>();
    if (snapshot === undefined || model === null) return map;
    if (mode === 'change') {
      const changes = model.rows
        .map((row) => row.changePct)
        .filter((value): value is number => value !== null && Number.isFinite(value));
      for (const row of model.rows) {
        const fraction = changeFraction(row.changePct, changes);
        if (fraction !== undefined) map.set(row.id, changeColor(fraction, colors));
      }
      return map;
    }
    for (const row of model.rows) {
      const fraction = levelFraction(row.value, model);
      if (fraction === undefined) continue;
      map.set(row.id, levelColor(fraction));
    }
    return map;
  }, [snapshot, model, mode, colors]);

  const dataReady = snapshot !== undefined && snapshot.rows.length > 0 && model !== null;
  const hasShapes = countries.length > 0;
  const boundariesError = shapesState.status === 'error' && !hasShapes;
  const snapshotError = snapshotState.status === 'error' && snapshot === undefined;
  const snapshotEmpty = snapshot === undefined && snapshotState.status === 'empty';
  const loadingSnapshot = !boundariesError && snapshot === undefined && !snapshotError && !snapshotEmpty;
  const stats = model?.stats;
  const stageRect = stageRef.current?.getBoundingClientRect();
  const stageTop = stageRect?.top ?? 0;
  const stageWidth = stageRect?.width ?? 640;
  const stageHeight = stageRect?.height ?? 0;
  const previewHover: HoverState | null = previewCountryId === null
    ? null
    : { id: previewCountryId, x: 8, y: 0 };
  const hover = pointerHover ?? previewHover;
  const hoverShape = hover === null ? undefined : shapeById.get(hover.id);
  const hoverInfo = hover === null ? undefined : countryById.get(hover.id);
  const hoverRow = hover === null ? undefined : snapshot?.rows.find((row) => row.id === hover.id);
  const hoverProfile = hover === null ? undefined : profileOf(hover.id);
  const hoverName = hover === null
    ? ''
    : (countryNameOf(hoverInfo, hoverShape, locale)
      || hoverRow?.name
      || hover.id);
  const hoverRank = hover === null ? undefined : model?.ranks.get(hover.id);
  const hoverProfileLoading = hoverProfile === undefined
    || (hoverProfile.status === 'loading' && hoverProfile.readings.size === 0);
  const hoverProfileError = hoverProfile?.status === 'error' && hoverProfile.readings.size === 0;
  const tooltipWidth = Math.min(310, Math.max(200, stageWidth - 16));
  let tooltipLeft = 8;
  if (hover !== null) {
    tooltipLeft = hover.x + 12;
    if (tooltipLeft + tooltipWidth > stageWidth - 8) tooltipLeft = hover.x - 12 - tooltipWidth;
    tooltipLeft = Math.max(8, Math.min(tooltipLeft, Math.max(8, stageWidth - 8 - tooltipWidth)));
  }
  const viewportHeight = typeof window === 'undefined' ? 900 : window.innerHeight;
  const rootElement = stageRef.current?.closest('.dsh-invest-world-root') as HTMLElement | null;
  const hudHeight = Number.parseFloat(rootElement?.style.getPropertyValue('--world-hud-height') ?? '') || 0;
  const minTooltipTop = Math.max(56, stageTop + hudHeight + 8);
  const preferredMax = Math.min(viewportHeight - 330, stageTop + stageHeight - 280);
  const maxTooltipTop = Math.max(minTooltipTop, preferredMax);
  const tooltipTop = hover === null
    ? 0
    : Math.min(Math.max(stageTop + hover.y - 18, minTooltipTop), maxTooltipTop) - stageTop;
  const stops = mode === 'change'
    ? changeScaleStops(colors)
    : levelScaleStops();
  const gradient = `linear-gradient(90deg, ${stops[0]} 0%, ${stops[1]} 52%, ${stops[2]} 100%)`;
  const legendSource = [
    snapshot?.lastUpdated === undefined || snapshot?.lastUpdated === null
      ? t('source.worldbank')
      : t('source.worldbankUpdated', { date: snapshot.lastUpdated }),
    snapshot?.year === null ? t('globe.latest') : snapshot?.year,
  ].filter((part): part is string => part !== undefined && part !== '').join(' · ');
  const showEmptyChange = mode === 'change' && dataReady && fills.size === 0;
  const ariaLabel = `${t('globe.aria', { count: countries.length })} ${t('globe.keyboardHint')}`;

  const onHoverFromCanvas = (id: string | null, x: number, y: number): void => {
    if (id === null) {
      setPointerHover(null);
      onHoverCountry(null);
      return;
    }
    setPointerHover({ id, x, y });
    onHoverCountry(id);
  };

  const onSelectFromCanvas = (id: string | null): void => {
    onSelectCountry(id);
  };

  return (
    <section
      ref={stageRef}
      className="dsh-invest-world-stage"
      data-testid="world-globe-stage"
      aria-label={t('nav.title')}
      onPointerDownCapture={(event) => {
        if ((event.target as Element | null)?.closest('.dsh-invest-world-globe-state, .dsh-invest-world-globe-note')) return;
        onInteract?.();
      }}
      onKeyDownCapture={(event) => {
        if ((event.target as Element | null)?.closest('.dsh-invest-world-globe-state, .dsh-invest-world-globe-note')) return;
        onInteract?.();
      }}
    >
      <div className="dsh-invest-world-globe">
        <GlobeCanvas
          ref={handleRef}
          countries={countries}
          fills={fills}
          selectedId={selectedId}
          hoveredId={hover?.id ?? null}
          autoRotate={autoRotate && !reducedMotion}
          reducedMotion={reducedMotion}
          showLabels={showLabels}
          locale={locale}
          ariaLabel={ariaLabel}
          active
          centerOn={centerOn}
          onHover={onHoverFromCanvas}
          onSelect={onSelectFromCanvas}
          onAutoRotateChange={onAutoRotateChange}
        />

        {!hasShapes && !boundariesError ? (
          <div className="dsh-invest-world-globe-state" role="status">
            <span className="dsh-invest-world-spinner" />{t('globe.boundariesLoading')}
          </div>
        ) : null}
        {boundariesError ? (
          <div className="dsh-invest-world-globe-state dsh-invest-world-inline-error" role="alert">
            <span>{t('globe.boundariesError')}</span>
            <button type="button" className="dsh-invest-world-text-button" onClick={shapesState.retry}>{t('common.retry')}</button>
          </div>
        ) : null}
        {hasShapes && loadingSnapshot ? (
          <div className="dsh-invest-world-globe-state" role="status">
            <span className="dsh-invest-world-spinner" />{t('globe.loading')}
          </div>
        ) : null}
        {hasShapes && snapshotError ? (
          <div className="dsh-invest-world-globe-state dsh-invest-world-inline-error" role="alert">
            <span>{t('globe.error')}</span>
            <button type="button" className="dsh-invest-world-text-button" onClick={snapshotState.retry}>{t('common.retry')}</button>
          </div>
        ) : null}
        {hasShapes && snapshotEmpty ? (
          <div className="dsh-invest-world-globe-state" role="status">{t('globe.empty')}</div>
        ) : null}
        {hasShapes && snapshot !== undefined && (snapshot.rows.length === 0 || model?.rows.length === 0) ? (
          <div className="dsh-invest-world-globe-state" role="status">{t('globe.empty')}</div>
        ) : null}

        <div className="dsh-invest-world-globe-controls" role="group" aria-label={t('globe.resetView')}>
          <button
            type="button"
            className="dsh-invest-world-icon-button"
            data-testid="world-zoom-in"
            aria-label={t('globe.zoomIn')}
            title={t('globe.zoomIn')}
            onClick={() => { handleRef.current?.zoomIn(); }}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="dsh-invest-world-icon-button"
            data-testid="world-zoom-out"
            aria-label={t('globe.zoomOut')}
            title={t('globe.zoomOut')}
            onClick={() => { handleRef.current?.zoomOut(); }}
          >
            <Minus size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="dsh-invest-world-icon-button"
            data-testid="world-view-reset"
            aria-label={t('globe.resetView')}
            title={t('globe.resetView')}
            onClick={() => { handleRef.current?.reset(); }}
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
          <span className="dsh-invest-world-control-divider" aria-hidden="true" />
          <button
            type="button"
            className="dsh-invest-world-icon-button"
            data-testid="world-autorotate"
            aria-label={reducedMotion ? t('globe.reducedMotion') : autoRotate ? t('globe.autoRotateOn') : t('globe.autoRotateOff')}
            aria-pressed={autoRotate && !reducedMotion}
            title={reducedMotion ? t('globe.reducedMotion') : autoRotate ? t('globe.autoRotateOn') : t('globe.autoRotateOff')}
            disabled={reducedMotion}
            onClick={() => { onAutoRotateChange(!autoRotate); }}
          >
            {autoRotate && !reducedMotion ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="dsh-invest-world-icon-button"
            data-testid="world-labels-toggle"
            aria-label={showLabels ? t('globe.labelsOn') : t('globe.labelsOff')}
            aria-pressed={showLabels}
            title={showLabels ? t('globe.labelsOn') : t('globe.labelsOff')}
            onClick={() => { onShowLabelsChange(!showLabels); }}
          >
            <MapPin size={15} aria-hidden="true" />
          </button>
        </div>

        {snapshotState.stale && snapshot !== undefined ? (
          <div className="dsh-invest-world-globe-note" role="status">
            <span>{t('globe.stale')}</span>
            <button type="button" className="dsh-invest-world-text-button" onClick={snapshotState.retry}>
              <RefreshCw size={12} aria-hidden="true" />{t('common.retry')}
            </button>
          </div>
        ) : null}

        {hasShapes ? (
          <div className="dsh-invest-world-legend" data-testid="world-legend" title={legendSource}>
            <div className="dsh-invest-world-legend-head">
              <span>{mode === 'change' ? t('globe.legend.change') : t('globe.legend.level')}</span>
              <span className="dsh-invest-world-legend-better">
                {mode === 'change'
                  ? t('globe.legend.changeNote')
                  : metric.better === 'high'
                    ? t('globe.legend.betterHigh')
                    : metric.better === 'low'
                      ? t('globe.legend.betterLow')
                      : t('globe.legend.neutral')}
              </span>
            </div>
            <div className="dsh-invest-world-legend-scale">
              <span>{mode === 'change' ? t('globe.legend.fall') : t('globe.legend.low')}</span>
              <div className="dsh-invest-world-legend-bar" style={{ backgroundImage: gradient }} />
              <span>{mode === 'change' ? t('globe.legend.rise') : t('globe.legend.high')}</span>
            </div>
            <div className="dsh-invest-world-legend-foot">
              <span className="dsh-invest-world-legend-nodata"><i aria-hidden="true" />{t('globe.legend.noData')}</span>
              <span className="dsh-invest-world-legend-source">{t('source.worldbank')}</span>
              {sidePanelOpen ? null : (
                <span className="dsh-invest-world-legend-actions">
                  <button
                    type="button"
                    className="dsh-invest-world-legend-data"
                    data-testid="world-deck-toggle"
                    aria-controls={deckId}
                    aria-expanded="false"
                    aria-label={t('header.openData')}
                    title={t('header.openData')}
                    onClick={onOpenData}
                  >
                    <PanelRight size={13} aria-hidden="true" />
                    <span>{t('header.data')}</span>
                  </button>
                  <button
                    type="button"
                    className="dsh-invest-world-legend-data"
                    data-testid="world-table-toggle"
                    aria-controls={deckId}
                    aria-expanded="false"
                    aria-label={t('header.openTable')}
                    title={t('header.openTable')}
                    onClick={onOpenTable}
                  >
                    <Table2 size={13} aria-hidden="true" />
                    <span>{t('header.table')}</span>
                  </button>
                </span>
              )}
            </div>
            {showEmptyChange ? <p className="dsh-invest-world-legend-note">{t('overview.noMovers')}</p> : null}
          </div>
        ) : null}
        {hasShapes ? (
          <div className="dsh-invest-world-globe-hint">
            <span>{t('globe.dragHint')}</span>
            <span className="dsh-invest-world-globe-hint-key">{t('globe.keyboardHint')}</span>
          </div>
        ) : null}

        {hover !== null && hasShapes ? (
          <div
            className="dsh-invest-world-tooltip"
            role="tooltip"
            data-testid="world-hover-card"
            style={{
              left: `${tooltipLeft}px`,
              top: `${tooltipTop}px`,
              width: `${tooltipWidth}px`,
            }}
          >
            <div className="dsh-invest-world-tooltip-head">
              <strong>{hoverName}</strong>
              <span>{hoverInfo?.id ?? hover.id}</span>
            </div>
            <div className="dsh-invest-world-tooltip-meta">
              {hoverInfo?.incomeLevel?.name ?? t('income.NA')}
            </div>
            <div className="dsh-invest-world-tooltip-metric">
              {hoverRow === undefined ? (
                <span className="dsh-invest-world-tooltip-missing">
                  {snapshot === undefined ? t('globe.tooltip.loadingProfile') : t('globe.noData')}
                </span>
              ) : (
                <>
                  <span className="dsh-invest-world-tooltip-metric-label">{metric.name[locale]} · {yearLabel(hoverRow.date)}</span>
                  <span className="dsh-invest-world-tooltip-metric-value">{formatMetricValue(hoverRow.value, metric.unit, locale)}</span>
                  <span className={`dsh-invest-world-change is-${directionOf(hoverRow.change)}`}>
                    {hoverRow.change === null ? '—' : formatSignedValue(hoverRow.change, metric.unit, locale)}
                  </span>
                  {hoverRank !== undefined && stats !== undefined && stats !== null ? (
                    <span className="dsh-invest-world-tooltip-rank">{t('globe.tooltip.rank', { rank: hoverRank, total: stats.count })}</span>
                  ) : null}
                </>
              )}
            </div>
            <div className="dsh-invest-world-tooltip-profile">
              <span className="dsh-invest-world-tooltip-section">{t('globe.tooltip.profile')}</span>
              {hoverProfileLoading ? (
                <span className="dsh-invest-world-tooltip-missing">{t('globe.tooltip.loadingProfile')}</span>
              ) : hoverProfileError ? (
                <span className="dsh-invest-world-tooltip-missing">{t('globe.tooltip.profileError')}</span>
              ) : (
                <div className="dsh-invest-world-tooltip-facts">
                  {TOOLTIP_METRICS.map((id) => (
                    <TooltipFact key={id} metricId={id} profile={hoverProfile} locale={locale} t={t} />
                  ))}
                </div>
              )}
            </div>
            <div className="dsh-invest-world-tooltip-foot">{t('globe.tooltip.click')}</div>
          </div>
        ) : null}
      </div>
      <div className="dsh-invest-world-stage-foot">
        <span>{t('globe.current')} · {metric.name[locale]} · {mode === 'change' ? t('globe.change') : t('globe.level')}</span>
        <span>{snapshot === undefined ? t('globe.latest') : snapshot.year ?? t('globe.latest')}</span>
      </div>
    </section>
  );
}
