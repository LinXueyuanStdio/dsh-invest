import { useMemo, useState } from 'react';
import type { HeatSnapshot } from '../../shared/heat.ts';
import { SCENE_WORLD_INDICES } from '../../shared/board-scenes.ts';
import { SCENE_SECTOR_FLOW } from '../../shared/surface-scenes.ts';
import { layout, tilesOf, type Tile } from '../heat-layout.ts';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import { worldIndexTargetOf } from '../instrument-link.ts';
import { aShareStockTargetOf } from '../instrument-target.ts';
import type { BoardFlowPayload, OverseasPayload } from '../market-data.ts';
import type { MarketSurfaceProps } from '../components/market-surface.tsx';
import { Section, SectionBody, SkeletonRows, dataChip, maybeChip, retryActionOf, useLocale } from '../components/modules/shared.tsx';
import { SectorHeatmap } from '../components/modules/sector-heat.tsx';
import { CrossAssetStrip } from '../components/modules/cross-asset.tsx';
import { useDataset } from '../use-dataset.ts';

type Props = MarketSurfaceProps & { nonce: number; industry?: string; full?: boolean };

function Stamp({ state, ...props }: Props & { state: { status: string; source?: string; asOf?: number } }) {
  const { t, locale } = useLocale(props.localeSource);
  if (!props.full || state.asOf === undefined) return null;
  return <small>{t('heat.stamp', {
    source: state.source?.split(':')[0] ?? '—',
    time: new Date(state.asOf).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }),
  })}</small>;
}

function Legend() {
  return <div className="dsh-invest-market-heat-world" aria-hidden="true">
    {[-3, 0, 3].map(pct => <small key={pct} className={tint(pct, false)}>
      {pct > 0 ? '+' : ''}{pct}%
    </small>)}
  </div>;
}

function tint(pct: number, clickable = true) {
  const tone = toneOf(pct);
  return 'dsh-invest-market-heat-cell ' + (clickable ? 'is-clickable ' : '') + 'is-' +
    (tone === 'flat' ? tone : tone + '-' + Math.min(4, Math.ceil(Math.abs(pct))));
}

export function More(props: MarketSurfaceProps & { mode: 'world' | 'stocks' | 'boards' }) {
  const { t } = useLocale(props.localeSource);
  const title = t(props.mode === 'boards' ? 'section.sectorHeat' : `heat.${props.mode}`);
  return props.onHeat ? <button type="button" className="dsh-invest-market-chip is-action"
    onClick={() => props.onHeat?.(props.mode, title)}>{t('heat.more')} ›</button> : null;
}

const regions = [
  ['asiaPacific', ['hsi', 'hscei', 'nikkei']],
  ['europe', ['ftse', 'dax', 'cac']],
  ['americas', ['dji', 'nasdaq', 'sp500']],
] as const;

export function WorldHeat(props: Props & { value: OverseasPayload }) {
  const { t } = useLocale(props.localeSource);
  return <>{regions.map(([region, ids]) => <div key={region}>
    {props.full && <h4>{t(`region.${region}`)}</h4>}
    <div className="dsh-invest-market-heat-world">{ids.map(id => {
      const q = props.value.quotes.find(row => row.id === id);
      const name = t(`quote.${id}`);
      return <button type="button" key={id} disabled={!q || !props.onOpenInstrument}
        className={tint(q?.changePct ?? 0)}
        onClick={() => q && props.onOpenInstrument?.({ ...worldIndexTargetOf(id), name, price: q.price, changePct: q.changePct })}>
        <span className="dsh-invest-market-heat-name">{name}</span>
        <strong className={`is-${toneOf(q?.changePct)}`}>{q ? formatPct(q.changePct) : '—'}</strong>
        {props.full && q?.price}
      </button>;
    })}</div>
  </div>)}</>;
}

function Tree(props: Props & { value: HeatSnapshot }) {
  const { t, locale } = useLocale(props.localeSource);
  const { rows, total } = props.value;
  const tiles = useMemo(() => tilesOf(rows, props.industry), [rows, props.industry]);
  const nameOf = (tile: Tile) => tile.name || t('heat.unknown');
  const open = (tile: Tile) => {
    if (!tile.stock) return props.onHeat?.('stocks', nameOf(tile), tile.name);
    const target = aShareStockTargetOf(tile.stock);
    if (target) props.onOpenInstrument?.(target);
  };
  if (!tiles.length) return <p>{t('state.empty')}</p>;
  return <>
    <small>{t('heat.coverage', { n: String(rows.length), total: String(total ?? '—') })} · {t(props.industry === undefined ? 'heat.weight' : 'heat.rank')}</small>
    <div className="dsh-invest-market-tree" style={{ height: props.full ? 'min(65vh, 680px)' : 244 }}>
      {layout(tiles, props.full ? 1 : 1.6).map(({ tile, x, y, w, h }) =>
        <button type="button" disabled={tile.stock ? !props.onOpenInstrument : !props.onHeat}
          key={tile.stock?.ticker ?? tile.name} className={tint(tile.changePct)}
          title={`${nameOf(tile)} ${formatPct(tile.changePct)} · ${formatAmount(tile.amount, locale)}`}
          style={{ left: x + '%', top: y + '%', width: w + '%', height: h + '%' }}
          onClick={() => open(tile)}>
          <span>{nameOf(tile)}</span><strong>{formatPct(tile.changePct)}</strong>
        </button>)}
    </div>
    {props.full && <Legend />}
    {props.full && tiles.map(tile => <button type="button" key={tile.stock?.ticker ?? tile.name}
      className="dsh-invest-market-heat-line" onClick={() => open(tile)}>
      <span>{nameOf(tile)} {tile.stock?.ticker}</span><span>{formatAmount(tile.amount, locale)}</span>
      <strong className={`is-${toneOf(tile.changePct)}`}>{formatPct(tile.changePct)}</strong>
    </button>)}
  </>;
}

export function StockHeat(props: Props) {
  const { t, locale } = useLocale(props.localeSource);
  const state = useDataset<HeatSnapshot>(props.data, 'market:a-share-heat', undefined, props.nonce, {});
  return <Section kind="market-heat" title={props.industry === undefined ? t('heat.stocks') : props.industry || t('heat.unknown')}
    more={!props.full && <More {...props} mode="stocks" />}
    chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    <Stamp {...props} state={state} />
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={4} />}>
      {value => <Tree {...props} value={value} />}
    </SectionBody>
  </Section>;
}

function BoardPage(props: Props) {
  const { t, locale } = useLocale(props.localeSource);
  const [boardType, setType] = useState<BoardFlowPayload['boardType']>('industry');
  const [period, setPeriod] = useState<BoardFlowPayload['period']>('today');
  const [flow, setFlow] = useState(false);
  const params = useMemo(() => ({ boardType, period, limit: 100 }), [boardType, period]);
  const state = useDataset<BoardFlowPayload>(props.data, SCENE_SECTOR_FLOW, params, props.nonce, {});
  return <Section kind="sector-heat" title={t('section.sectorHeat')} chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    <Stamp {...props} state={state} />
    <div className="dsh-invest-market-heat-filters">
      {(['industry', 'concept', 'region'] as const).map(k => <button key={k} type="button" aria-pressed={boardType === k} onClick={() => setType(k)}>{t(`research.${k}`)}</button>)}
      {(['today', '5d', '10d'] as const).map(k => <button key={k} type="button" aria-pressed={period === k} onClick={() => setPeriod(k)}>{t(`heat.${k}`)}</button>)}
      <button type="button" aria-pressed={flow} onClick={() => setFlow(!flow)}>{t(flow ? 'heat.flow' : 'heat.change')} ⇄</button>
    </div>
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={4} />}>
      {value => <><small>{t('heat.top', { n: String(value.rows.length) })}</small>
        <SectorHeatmap key={boardType + period + flow} value={value} flow={flow} closed={false} t={t} locale={locale}
          {...(props.onOpenInstrument && { onOpenInstrument: props.onOpenInstrument })} /></>}
    </SectionBody>
  </Section>;
}

function WorldPage(props: Props) {
  const { t, locale } = useLocale(props.localeSource);
  const state = useDataset<OverseasPayload>(props.data, SCENE_WORLD_INDICES, undefined, props.nonce, {});
  return <>
    <Section kind="world-heat" title={t('heat.world')} chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
      <Stamp {...props} state={state} />
      <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
        {value => <><WorldHeat {...props} value={value} /><Legend /></>}
      </SectionBody>
    </Section>
    <Section kind="cross-asset" title={t('section.crossAsset')}><CrossAssetStrip {...props} /></Section>
  </>;
}

export function HeatPage(props: MarketSurfaceProps & NonNullable<MarketSurfaceProps['heatPage']>) {
  const { t } = useLocale(props.localeSource);
  const Page = props.mode === 'world' ? WorldPage : props.mode === 'boards' ? BoardPage : StockHeat;
  return <div className="dsh-invest-market-root">
    <div className="dsh-invest-market-heat-page">
      <button type="button" className="dsh-invest-market-chip is-action" onClick={props.back}>‹ {t('heat.back')}</button>
      <Page {...props} nonce={0} full />
    </div>
  </div>;
}
