import { WORLD_GROUPS, useWorldIndices, worldBoard } from '../world-boards.ts';
import { useMemo, useState, type ReactNode } from 'react';
import type { HeatSnapshot } from '../../shared/heat.ts';
import { PageHeader } from 'dsh-invest/client';
import { CardSources, FrameSources, useSourceHeader } from '../components/card-sources.tsx';
import { CARD_SCENES } from '../card-scenes.ts';
import { HeatCanvas, HeatCell, HeatLegend, position } from '../components/heat-map.tsx';
import { layout, stockLayout, tilesOf, type Rect, type Tile } from '../heat-layout.ts';
import { formatAmount, formatPct, formatPrice, toneOf } from '../format.ts';
import { worldIndexTargetOf } from '../instrument-link.ts';
import { aShareStockTargetOf } from '../instrument-target.ts';
import type { BoardFlowPayload, OverseasPayload } from '../market-data.ts';
import type { MarketSurfaceProps } from '../components/market-surface.tsx';
import { Chip, Section, SectionBody, SkeletonRows, dataChip, maybeChip, retryActionOf, useLocale } from '../components/modules/shared.tsx';
import { SectorHeatmap } from '../components/modules/sector-heat.tsx';
import { CrossAssetStrip } from '../components/modules/cross-asset.tsx';
import { hiddenByConfiguration, useDataset, type DatasetState } from '../use-dataset.ts';

type Props = MarketSurfaceProps & { nonce: number; industry?: string; full?: boolean };

type HeatRoute = NonNullable<MarketSurfaceProps['heatPage']>;

function HeatSection({ kind, title, state, children, after, ...props }: Props & {
  kind: string; title: string; state: DatasetState<unknown>; children: ReactNode; after?: ReactNode;
}) {
  const { t, locale } = useLocale(props.localeSource);
  const sources = useSourceHeader();
  const pending = state.status === 'error' && state.code === 'timeout';
  const chip = pending ? { tone: 'loading' as const, label: t('state.loading') } : dataChip(t, state, locale);
  const retry = pending ? { label: t('state.retry'), onClick: state.retry } : retryActionOf(t, state);
  const content = pending ? <p role="status">{t('heat.waiting')}</p> : children;
  if (!props.heatPage) return <Section kind={kind} title={title} more={<More {...props} mode="stocks" />}
    chips={maybeChip(chip)} retry={retry}>{content}</Section>;
  const { back, coreT } = props.heatPage;
  const value = state.status === 'ready' ? state.value : undefined;
  const date = value && typeof value === 'object' && 'tradeDate' in value ? value.tradeDate : undefined;
  return <div className="dsh-invest-market-root">
    <PageHeader title={title} back={back} t={coreT} actions={chip || retry ? <>
      {chip && <Chip spec={chip} />}
      {retry && <button type="button" className="dsh-invest-market-chip is-action" onClick={retry.onClick}>{retry.label}</button>}
    </> : undefined} />
    <div className="dsh-invest-market-heat-page">
      <section {...sources.events} className="dsh-invest-market-section" data-section={kind} aria-label={title}>
        <CardSources.Provider value={sources.report}><FrameSources t={t} states={[state]} /></CardSources.Provider>
        {sources.menu}
        {state.status === 'ready' && <small>
          {sources.label && <>{sources.label} · </>}
          {typeof date === 'string' ? t('heat.close', { date }) : t('heat.updated', {
            time: new Date(state.asOf).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }),
          })}
        </small>}
        {content}
        {hiddenByConfiguration(state) && <p role="status">{t('error.not-covered')}</p>}
      </section>
      {after}
    </div>
  </div>;
}

export function More(props: MarketSurfaceProps & { mode: 'world' | 'stocks' | 'boards' }) {
  const { t } = useLocale(props.localeSource);
  const title = t(props.mode === 'boards' ? 'section.sectorHeat' : `heat.${props.mode}`);
  return props.onHeat ? <button type="button" className="dsh-invest-market-chip is-action"
    onClick={() => props.onHeat?.(props.mode, title)}>{t('heat.more')} ›</button> : null;
}

export function WorldHeat(props: Props & { value: OverseasPayload }) {
  const { t, locale } = useLocale(props.localeSource);
  const quotes = new Map(props.value.quotes.map(q => [q.id, q]));
  return <>
    <div className="dsh-invest-market-heat-world" data-full={!!props.full}>
      {WORLD_GROUPS.map(region => {
        const counts = { up: 0, down: 0, flat: 0, missing: 0 };
        for (const id of region.ids) {
          const q = quotes.get(id);
          counts[q ? toneOf(q.changePct) : 'missing']++;
        }
        return <div key={region.id} data-region={region.id}>
          <div className="dsh-invest-market-heat-heading">
            <span>{t(region.titleKey)}</span>
            {(['up', 'down', 'flat', 'missing'] as const).map(kind => counts[kind] > 0 &&
              <b key={kind} className={'is-' + kind}>{t('board.' + kind, { count: counts[kind] })}</b>)}
          </div>
          {region.ids.map(id => {
            const q = quotes.get(id);
            const name = t(`quote.${id}`);
            return <HeatCell key={id} name={name} value={q ? formatPct(q.changePct) : '—'} change={q?.changePct}
              detail={props.full && q ? formatPrice(q.price, locale) : undefined}
              onClick={q && props.onOpenInstrument ? () => props.onOpenInstrument?.({
                ...worldIndexTargetOf(id), name, price: q.price, changePct: q.changePct,
              }) : undefined} />;
          })}
        </div>;
      })}
    </div>
    <HeatLegend />
  </>;
}

function Tree(props: Props & { value: HeatSnapshot }) {
  const { t, locale } = useLocale(props.localeSource);
  const { rows, total } = props.value;
  const { industry, onHeat, onOpenInstrument } = props;
  const tiles = useMemo(() => tilesOf(rows, industry), [rows, industry]);
  const nameOf = (tile: Tile) => tile.name || t('heat.unknown');
  const pct = (tile: Tile) => Math.abs(tile.changePct) < 0.005 ? 0 : tile.changePct;
  const titleOf = (tile: Tile) =>
    `${nameOf(tile)}${tile.stock ? ` ${tile.stock.ticker}` : ''} ${formatPct(pct(tile))} · ${formatAmount(tile.amount, locale)}`;
  const action = (tile: Tile) => {
    if (!tile.stock) return onHeat && (() => onHeat('stocks', nameOf(tile), tile.name));
    const target = aShareStockTargetOf(tile.stock);
    return target && onOpenInstrument ? () => onOpenInstrument(target) : undefined;
  };
  const cell = (tile: Tile, rect: Rect, parent?: Tile) =>
    <HeatCell key={tile.stock?.ticker ?? tile.name} rect={rect} name={nameOf(tile)}
      value={formatPct(pct(tile))} change={pct(tile)} title={parent ? `${nameOf(parent)} · ${titleOf(tile)}` : titleOf(tile)}
      onClick={action(tile)} />;
  if (!tiles.length) return <p>{t('state.empty')}</p>;
  const coverage = industry === undefined
    ? t('heat.coverage', { n: rows.length, total: total ?? '—' })
    : t('heat.members', { n: tiles.length, total: rows.length });
  return <>
    <small>{coverage} · {t(industry === undefined ? 'heat.weight' : 'heat.rank')}</small>
    <HeatCanvas full={props.full} label={industry === undefined ? t('heat.stocks') : industry || t('heat.unknown')}>
      {(width, height) => (industry === undefined ? layout(tiles, width / height) : stockLayout(tiles, width, height)).map(rect => {
        const { tile } = rect;
        const w = width * rect.w / 100;
        const h = height * rect.h / 100;
        if (!tile.members || w < 108 || h < 78 || w * h < 10_500) return cell(tile, rect);
        const innerHeight = h - 22; // .dsh-invest-market-heat-heading
        const stocks = stockLayout(tile.members, w, innerHeight);
        return <div key={tile.name} className="dsh-invest-market-heat-group" style={position(rect)}>
          <button type="button" className="dsh-invest-market-heat-heading" disabled={!onHeat}
            title={titleOf(tile)} onClick={action(tile)}>
            <span>{nameOf(tile)}</span>
            <b className={`is-${toneOf(pct(tile))}`}>{formatPct(pct(tile))}</b>
          </button>
          <div className="dsh-invest-market-heat-members">
            {stocks.map(box => cell({ ...box.tile, stock: box.tile }, box, tile))}
          </div>
        </div>;
      })}
    </HeatCanvas>
    <HeatLegend />
    {props.full && tiles.map(tile => <button type="button" key={tile.stock?.ticker ?? tile.name}
      className="dsh-invest-market-heat-line" disabled={tile.stock ? !onOpenInstrument : !onHeat} onClick={action(tile)}>
      <span>{nameOf(tile)} {tile.stock?.ticker}</span><span>{formatAmount(tile.amount, locale)}</span>
      <strong className={`is-${toneOf(pct(tile))}`}>{formatPct(pct(tile))}</strong>
    </button>)}
  </>;
}

export function StockHeat(props: Props) {
  const { t } = useLocale(props.localeSource);
  const state = useDataset<HeatSnapshot>(props.data, CARD_SCENES['a-share.heat'][0], undefined, props.nonce, {});
  return <HeatSection {...props} kind="market-heat" title={props.industry === undefined ? t('heat.stocks') : props.industry || t('heat.unknown')} state={state}>
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={4} />}>
      {value => <Tree {...props} value={value} />}
    </SectionBody>
  </HeatSection>;
}

function BoardPage(props: Props) {
  const { t, locale } = useLocale(props.localeSource);
  const [boardType, setType] = useState<BoardFlowPayload['boardType']>('industry');
  const [period, setPeriod] = useState<BoardFlowPayload['period']>('today');
  const [flow, setFlow] = useState(false);
  const params = useMemo(() => ({ boardType, period, limit: 100 }), [boardType, period]);
  const state = useDataset<BoardFlowPayload>(props.data, CARD_SCENES['a-share.sector-heat'][0], params, props.nonce, {});
  const canFlow = state.status === 'ready' && state.value.rows.some(row => Number.isFinite(row.mainPct));
  const showFlow = canFlow && flow;
  return <HeatSection {...props} kind="sector-heat" title={t('section.sectorHeat')} state={state}>
    <div className="dsh-invest-market-heat-filters">
      {(['industry', 'concept', 'region'] as const).map(k => <button key={k} type="button" aria-pressed={boardType === k} onClick={() => setType(k)}>{t(`research.${k}`)}</button>)}
      {(['today', '5d', '10d'] as const).map(k => <button key={k} type="button" aria-pressed={period === k} onClick={() => setPeriod(k)}>{t(`heat.${k}`)}</button>)}
      <button type="button" disabled={!canFlow} aria-pressed={showFlow} onClick={() => setFlow(!showFlow)}>{t(showFlow ? 'heat.flow' : 'heat.change')} ⇄</button>
    </div>
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={4} />}>
      {value => <SectorHeatmap key={boardType + period + showFlow} value={value} flow={showFlow} closed={false} t={t} locale={locale}
        onOpenInstrument={props.onOpenInstrument} />}
    </SectionBody>
  </HeatSection>;
}

function WorldPage(props: Props) {
  const { t } = useLocale(props.localeSource);
  const state = worldBoard(useWorldIndices(props));
  return <HeatSection {...props} kind="world-heat" title={t('heat.world')} state={state}
    after={<Section kind="cross-asset" title={t('section.crossAsset')}><CrossAssetStrip {...props} /></Section>}>
    <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
      {value => <WorldHeat {...props} value={value} />}
    </SectionBody>
  </HeatSection>;
}

export function HeatPage({ mode, back, coreT, industry, ...props }: MarketSurfaceProps & HeatRoute) {
  const Page = mode === 'world' ? WorldPage : mode === 'boards' ? BoardPage : StockHeat;
  return <Page {...props} heatPage={{ mode, back, coreT, industry }} industry={industry} nonce={0} full />;
}
