import { useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import type { MarketBook, MarketQuote } from '../markets.ts';
import { Movement } from './world-markets.tsx';
import type { Translate } from '../i18n.ts';
import type { DatasetView } from '../use-dataset.ts';
import type { SnapshotModel } from '../snapshot-model.ts';
import { changeCap, changeFraction, levelFraction } from '../snapshot-model.ts';
import {
  changeColor,
  changeScaleStops,
  levelColor,
  levelScaleStops,
  movementInk,
  type UpDownColors,
} from '../color.ts';
import {
  directionOf,
  formatMetricValue,
  formatSignedPercent,
  yearLabel,
} from '../format.ts';
import type { GlobeBounds } from '../globe/framing.ts';
import type { Reading } from '../globe/labels.ts';
import { countryNameOf, localizedRef } from '../country-utils.ts';
import {
  latestPointOf,
  type CountryProfileView,
} from '../use-country-profiles.tsx';
import {
  GlobeCanvas,
  type CenterRequest,
  type GlobeHandle,
} from './globe-canvas.tsx';

const EMPTY_COUNTRIES: readonly NaturalEarthCountry[] = [];

const TOOLTIP_METRICS = [
  'NY.GDP.PCAP.PP.CD',
  'SP.DYN.LE00.IN',
  'IT.NET.USER.ZS',
  'EG.ELC.ACCS.ZS',
  'SH.DYN.MORT',
  'EN.GHG.CO2.PC.CE.AR5',
] as const;

export interface GlobeStageProps {
  readonly market?: MarketBook;
  readonly quote?: MarketQuote;
  readonly catalogPending: boolean;
  readonly catalogFailed: boolean;
  readonly retryCatalog: () => void;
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
  readonly tourActive: boolean;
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
  market,
  quote,
  shapesState,
  catalogPending,
  catalogFailed,
  retryCatalog,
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
  tourActive,
  deckId,
  onOpenData,
  onOpenTable,
  previewCountryId,
}: GlobeStageProps) {
  const handleRef = useRef<GlobeHandle | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const [pointerHover, setPointerHover] = useState<HoverState | null>(null);
  const countries = shapesState.value?.countries ?? EMPTY_COUNTRIES;
  const { fills, readings, positions, ticks } = useMemo(() => {
    const fills = new Map<string, string>();
    const readings = new Map<string, Reading>();
    const positions = new Map<string, number>();
    const ticks: string[] = [];
    if (market) {
      // 同一市场只着色一次，选中报价优先。商品不对应国家。
      const byCountry = new Map<string, MarketQuote>();
      for (const row of market.rows) {
        if (row.country && (!byCountry.has(row.country) || row.id === quote?.id)) byCountry.set(row.country, row);
      }
      const cap = changeCap([...byCountry.values()].flatMap(row => row.delta ?? []));
      if (cap !== undefined) {
        ticks.push(...[-cap, 0, cap].map(n => market.kind === 'fx' ? `${Number(n.toFixed(2))} bp` : formatSignedPercent(n, locale)));
      }
      for (const [country, row] of byCountry) {
        const fraction = changeFraction(row.delta, cap);
        if (fraction !== undefined) {
          fills.set(country, changeColor(fraction, colors));
          positions.set(country, (fraction + 1) / 2);
        }
        readings.set(country, {
          metric: row.name, year: row.movement, value: row.price, quote: row,
          movementInk: movementInk(row.delta, colors),
        });
      }
    } else if (model) {
      const cap = mode === 'change'
        ? changeCap(model.rows.flatMap(row => row.changePct ?? []))
        : undefined;
      const level = (value: number) => formatMetricValue(value, metric.unit, locale);
      if (mode === 'change' && cap !== undefined) {
        ticks.push(formatSignedPercent(-cap, locale), '0%', formatSignedPercent(cap, locale));
      } else if (mode === 'level' && model.domain) {
        const { low, high } = model.domain;
        for (const tick of [low, (low + high) / 2, high]) {
          ticks.push(level(model.scale === 'log' ? 10 ** tick : tick));
        }
      }
      for (const row of model.rows) {
        const fraction = mode === 'change'
          ? changeFraction(row.changePct, cap)
          : levelFraction(row.value, model);
        if (fraction === undefined || !Number.isFinite(fraction)) continue;
        fills.set(row.id, mode === 'change' ? changeColor(fraction, colors) : levelColor(fraction));
        positions.set(row.id, mode === 'change' ? (fraction + 1) / 2 : fraction);
        readings.set(row.id, {
          movementInk: mode === 'change' ? movementInk(row.changePct, colors) : undefined,
          year: mode === 'change' && row.previous
            ? `${yearLabel(row.previous.date)}→${yearLabel(row.date)}` : yearLabel(row.date),
          value: mode === 'change' ? formatSignedPercent(row.changePct!, locale) : level(row.value),
        });
      }
    }
    return { fills, readings, positions, ticks };
  }, [model, metric.unit, locale, mode, colors, market, quote]);

  const dataReady = snapshot !== undefined && snapshot.rows.length > 0 && model !== null;
  const hasShapes = countries.length > 0;
  const boundariesError = shapesState.status !== 'loading' && !hasShapes;
  const snapshotError = snapshotState.status === 'error' && snapshot === undefined;
  const snapshotEmpty = snapshot === undefined && snapshotState.status === 'empty';
  const loadingSnapshot = !boundariesError && snapshot === undefined && !snapshotError && !snapshotEmpty;
  const stats = model?.stats;
  // 面板有滑入动画，按布局坐标（不含 transform）一次性为标注和卡片让位。
  const [bounds, setBounds] = useState<GlobeBounds>({ top: 0, right: 0, bottom: 0, obstacles: [] });
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const root = stage?.closest('.dsh-invest-world-root');
    if (!stage || !root) return;
    const find = (part: string) => root.querySelector<HTMLElement>('.dsh-invest-world-' + part);
    const hud = find('hud');
    const panel = sidePanelOpen ? find('side') : null;
    const measure = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const docked = panel && panel.offsetWidth < width / 2;
      const rectOf = (part: string) => {
        const el = find(part);
        if (!el?.offsetWidth) return undefined;
        return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      };
      const tour = rectOf('tour-wrap');
      const obstacles = [rectOf('globe-controls'), tour, rectOf('legend')].filter(rect => rect !== undefined);
      setBounds({
        top: hud?.offsetHeight ?? 0,
        right: docked ? panel.offsetLeft : width,
        bottom: panel && !docked ? panel.offsetTop : height,
        tour, obstacles,
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const el of [stage, hud, panel, find('globe-controls'), find('tour-wrap'), find('legend')]) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [sidePanelOpen, hasShapes, tourActive]);
  const stageWidth = bounds.right;
  const previewHover: HoverState | null = previewCountryId === null
    ? null
    : { id: previewCountryId, x: 8, y: 0 };
  const hover = pointerHover ?? previewHover;
  const marker = positions.get(hover?.id ?? selectedId ?? '');
  const hoverShape = hover === null ? undefined : shapeById.get(hover.id);
  const hoverInfo = hover === null ? undefined : countryById.get(hover.id);
  const hoverRow = hover === null ? undefined : model?.byId.get(hover.id);
  const hoverProfile = hover === null ? undefined : profileOf(hover.id);
  const hoverName = hover === null
    ? ''
    : (countryNameOf(hoverInfo, hoverShape, locale)
      || hoverRow?.name
      || hover.id);
  const hoverRank = catalogPending || hover === null || mode === 'change' ? undefined : model?.ranks.get(hover.id);
  const hoverProfileLoading = hoverProfile === undefined
    || (hoverProfile.status === 'loading' && hoverProfile.readings.size === 0);
  const hoverProfileError = hoverProfile?.status === 'error' && hoverProfile.readings.size === 0;
  const tooltipWidth = sidePanelOpen
    ? Math.min(310, Math.max(212, Math.round(stageWidth * .38)))
    : Math.min(310, Math.max(200, stageWidth - 16));
  let tooltipLeft = 8;
  if (hover !== null) {
    tooltipLeft = hover.x + 12;
    if (tooltipLeft + tooltipWidth > stageWidth - 8) tooltipLeft = hover.x - 12 - tooltipWidth;
    tooltipLeft = Math.max(8, Math.min(tooltipLeft, Math.max(8, stageWidth - 8 - tooltipWidth)));
  }
  // 表格预览固定在左侧，可为它让位。球面自身的悬停卡不移动镜头，避免指针反复进出。
  const tooltipSpace = bounds.bottom - bounds.top - 16;
  const dockPreview = previewCountryId !== null && stageWidth >= 520 && tooltipSpace >= 150;
  const globeBounds = useMemo(() => dockPreview ? { ...bounds, left: tooltipWidth + 28 } : bounds,
    [bounds, dockPreview, tooltipWidth]);
  const compactTooltip = tooltipSpace < 320;
  const tooltipTop = Math.max(bounds.top + 8, Math.min(
    (hover?.y ?? 0) - 18, bounds.bottom - (compactTooltip ? 150 : 320),
  ));
  const stops = market || mode === 'change'
    ? changeScaleStops(colors)
    : levelScaleStops();
  const gradient = ticks.length === 0 ? undefined : ticks[0] === ticks[2]
    ? `linear-gradient(${stops[1]}, ${stops[1]})`
    : `linear-gradient(90deg, ${stops.join(', ')})`;
  const legendSource = [
    mode === 'change' ? t('globe.legend.changeCap') : (stats?.count ?? 0) >= 20 ? t('globe.legend.peek') : undefined,
    snapshot?.lastUpdated === undefined || snapshot?.lastUpdated === null
      ? t('source.worldbank')
      : t('source.worldbankUpdated', { date: snapshot.lastUpdated }),
    snapshot?.year === null ? t('globe.latest') : snapshot?.year,
  ].filter((part): part is string => part !== undefined && part !== '').join(' · ');
  const showEmptyChange = mode === 'change' && dataReady && fills.size === 0;
  const marketTitle = market ? t(market.kind === 'fx' ? 'markets.bp' : 'markets.pct') : undefined;
  const hoverQuote = hover && readings.get(hover.id)?.quote;
  const metricLabel = marketTitle ?? (mode === 'change' ? `${t('table.change')} · ${metric.name[locale]}` : metric.name[locale]);
  const ariaLabel = `${metricLabel} · ${t('globe.aria', { count: countries.length })} ${t('globe.keyboardHint')}`;

  const onHoverFromCanvas = (id: string | null, x: number, y: number): void => {
    if (id === null) {
      setPointerHover(null);
      onHoverCountry(null);
      return;
    }
    setPointerHover(prev => prev?.id === id ? prev : { id, x, y });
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
          readings={readings}
          metricLabel={metricLabel}
          bounds={globeBounds}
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
        {!market && hasShapes && loadingSnapshot ? (
          <div className="dsh-invest-world-globe-state" role="status">
            <span className="dsh-invest-world-spinner" />{t('globe.loading')}
          </div>
        ) : null}
        {!market && hasShapes && snapshotError ? (
          <div className="dsh-invest-world-globe-state dsh-invest-world-inline-error" role="alert">
            <span>{snapshotState.error?.code === 'unconfigured' ? t('globe.unconfigured') : t('globe.error')}</span>
            <button type="button" className="dsh-invest-world-text-button" onClick={snapshotState.retry}>{t('common.retry')}</button>
          </div>
        ) : null}
        {!market && hasShapes && (snapshotEmpty || (snapshot !== undefined && !catalogPending && !model?.rows.length)) ? (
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

        {market ? null : catalogPending && hasShapes ? (
          <div className="dsh-invest-world-globe-note" role={catalogFailed ? 'alert' : 'status'}>
            <span>{t(catalogFailed ? 'globe.catalogError' : 'globe.catalogLoading')}</span>
            {catalogFailed ? (
              <button type="button" className="dsh-invest-world-text-button" onClick={retryCatalog}>{t('common.retry')}</button>
            ) : null}
          </div>
        ) : snapshotState.stale && snapshot !== undefined ? (
          <div className="dsh-invest-world-globe-note" role="status">
            <span>{t('globe.stale')}</span>
            <button type="button" className="dsh-invest-world-text-button" onClick={snapshotState.retry}>
              <RefreshCw size={12} aria-hidden="true" />{t('common.retry')}
            </button>
          </div>
        ) : null}

        {hasShapes ? (
          <div className="dsh-invest-world-legend" data-testid="world-legend" title={marketTitle ?? legendSource}>
            <div className="dsh-invest-world-legend-head">
              <span>{marketTitle ?? (mode === 'change' ? t('globe.legend.change') : model?.scale === 'log' ? t('globe.legend.log') : t('globe.legend.level'))}</span>
              <span className="dsh-invest-world-legend-better">
                {market || mode === 'change'
                  ? (
                    <span className="dsh-invest-world-legend-directions" title={t('globe.legend.changeNote')}>
                      <span className="dsh-invest-world-change is-down">↓ {t('table.falling')}</span>
                      <span className="dsh-invest-world-change is-up">↑ {t('table.rising')}</span>
                    </span>
                  )
                  : metric.better === 'high'
                    ? t('globe.legend.betterHigh')
                    : metric.better === 'low'
                      ? t('globe.legend.betterLow')
                      : t('globe.legend.neutral')}
              </span>
            </div>
            {ticks.length > 0 ? (
              <div className="dsh-invest-world-legend-scale">
                <div className="dsh-invest-world-legend-bar" style={{ backgroundImage: gradient }}>
                  {marker === undefined ? null : (
                    <i aria-hidden="true" style={{ left: `${marker * 100}%` }} />
                  )}
                </div>
                <div className="dsh-invest-world-legend-ticks">
                  {ticks.map((tick, i) => <span key={i}>{tick}</span>)}
                </div>
              </div>
            ) : null}
            <div className="dsh-invest-world-legend-foot">
              <span className="dsh-invest-world-legend-nodata"><i aria-hidden="true" />{t('globe.legend.noData')}</span>
              <span className="dsh-invest-world-legend-source">{market ? quote?.source : t('source.worldbank')}</span>
              {sidePanelOpen || market ? null : (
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
            {!market && showEmptyChange ? <p className="dsh-invest-world-legend-note">{t('overview.noMovers')}</p> : null}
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
            data-compact={compactTooltip}
            hidden={pointerHover === null && !dockPreview}
            role="tooltip"
            data-testid="world-hover-card"
            style={{
              left: `${tooltipLeft}px`,
              top: `${tooltipTop}px`,
              width: `${tooltipWidth}px`,
            }}
          >
            <div className="dsh-invest-world-tooltip-head">
              <strong>{hoverQuote?.anchor?.[locale] ?? hoverName}</strong>
              <span>{hoverInfo?.id ?? hover.id}</span>
            </div>
            {market ? hoverQuote ? (
              <div className="dsh-invest-world-tooltip-metric">
                <span className="dsh-invest-world-tooltip-metric-label">{hoverQuote.name} · {marketTitle}</span>
                <strong className="dsh-invest-world-tooltip-metric-value">{hoverQuote.price}</strong>
                <Movement quote={hoverQuote} />
                <span className="dsh-invest-world-tooltip-metric-label">{hoverQuote.stale && t('globe.stale')} {hoverQuote.source} {hoverQuote.time}</span>
              </div>
            ) : <span className="dsh-invest-world-tooltip-missing">{t('globe.noData')}</span> : (
              <>
                <div className="dsh-invest-world-tooltip-meta">
                  {localizedRef('income', hoverInfo?.incomeLevel ?? null, locale, t) || t('income.NA')}
                </div>
                <div className="dsh-invest-world-tooltip-metric">
                  {hoverRow === undefined ? (
                    <span className="dsh-invest-world-tooltip-missing">
                      {snapshot === undefined ? t('globe.tooltip.loadingProfile') : t('globe.noData')}
                    </span>
                  ) : (
                    <>
                      <span className="dsh-invest-world-tooltip-metric-label">
                        {metric.name[locale]} · {mode === 'change' && hoverRow.previous ? `${yearLabel(hoverRow.previous.date)} → ` : ''}{yearLabel(hoverRow.date)}
                      </span>
                      <span className={`dsh-invest-world-tooltip-metric-value${mode === 'change' ? ' dsh-invest-world-change is-' + directionOf(hoverRow.changePct) : ''}`}>
                        {readings.get(hoverRow.id)?.value ?? '—'}
                      </span>
                      {mode === 'change' ? (
                        <span>{formatMetricValue(hoverRow.value, metric.unit, locale)}</span>
                      ) : hoverRow.changePct === null ? null : (
                        <span className={`dsh-invest-world-change is-${directionOf(hoverRow.changePct)}`}>
                          {t('globe.tooltip.change', { value: formatSignedPercent(hoverRow.changePct, locale) })}
                        </span>
                      )}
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
              </>
            )}
          </div>
        ) : null}
      </div>
      {!market && <div className="dsh-invest-world-stage-foot">
        <span>{t('globe.current')} · {metric.name[locale]} · {mode === 'change' ? t('globe.change') : t('globe.level')}</span>
        <span>{snapshot === undefined ? t('globe.latest') : snapshot.year ?? t('globe.latest')}</span>
      </div>}
    </section>
  );
}
