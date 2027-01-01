/** 全球行情。共享同一份快照的卡片仅在全部关闭后退订。 */

import { useGlobalScenes } from '../global/visible-scenes.ts';
import { Insights } from '../global/insights.tsx';
import { GLOBAL, type Curve, type Hours, type Fixing, type MacroEvent, type Point } from '../../shared/global-scenes.ts';
import type { YieldPayload } from '../../shared/yields.ts';
import { SCENE_CRYPTO_TOP } from '../../shared/scenes.ts';
import { formatAmount, formatPct, formatPrice } from '../format.ts';
import { WORLD_GROUPS, mergedBoard, useWorldIndices, worldBoard } from '../world-boards.ts';
import { Clocks, Events, Metric, Part, Quotes, Rate, Treasury } from '../components/modules/world.tsx';
import { More, WorldHeat } from '../pages/heat.tsx';
import type { ReactNode } from 'react';
import {
  HK_MOVERS_PARAMS,
  US_MOVERS_PARAMS,
} from '../dataset-params.ts';
import { useDataset } from '../use-dataset.ts';
import { SCENE_HK_QUOTES, SCENE_WORLD_INDICES } from '../../shared/board-scenes.ts';
import { SCENE_CRYPTO_GLOBAL, SCENE_FUTURES, SCENE_HK_MOVERS, SCENE_US_MOVERS } from '../../shared/surface-scenes.ts';
import { useModulePrefs } from '../module-prefs.ts';
import { LayoutFooter } from '../components/layout-footer.tsx';
import { futuresInstrumentOf, MAJOR_FX, YUAN, worldIndexTargetOf } from '../instrument-link.ts';
import { ModuleGrid, ModuleTile } from '../components/module-slot.tsx';
import type { DictKey } from '../i18n.ts';
import type { GlobalStatsPayload, TopCoinsPayload, OverseasPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { QuoteBoard, type QuoteBoardGroup } from '../components/modules/quote-board.tsx';
import { CrossAssetStrip } from '../components/modules/cross-asset.tsx';
import { crossInstruments } from '../cross-asset.ts';
import { OverseasMoversBoard } from '../components/modules/overseas-movers.tsx';
import {
  EmptyCard,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  maybeChip,
  retryActionOf,
  useLocale,
  useReportDataTime,
} from '../components/modules/shared.tsx';

const INDEX_FUTURES_GROUP: readonly QuoteBoardGroup[] = [
  { id: 'indexFutures', ids: ['a50', 'hsiF', 'ym', 'nkF', 'es', 'nq', 'rty', 'if', 'ic', 'ih', 'im'] },
];

/**
 * 全球页。
 * @param props - 数据面、语言面、刷新 nonce 与打开动作。
 * @returns 页面内容。
 */
export function GlobalTab(props: MarketTabProps): ReactNode {
  const { data, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const prefs = useModulePrefs('global');

  const copy = { t, locale };
  const { root, scene, visible } = useGlobalScenes(prefs);
  const indices = useWorldIndices(props, scene(SCENE_WORLD_INDICES), scene(SCENE_HK_QUOTES));
  const world = worldBoard(indices);
  const baseFutures = useDataset<OverseasPayload>(data, SCENE_FUTURES, undefined, nonce, scene(SCENE_FUTURES));
  const asia = useDataset<OverseasPayload>(data, GLOBAL.asia, undefined, nonce, scene(GLOBAL.asia));
  const domestic = mergedBoard(baseFutures, asia);
  const overseas = useDataset<OverseasPayload>(data, GLOBAL.contracts, undefined, nonce, scene(GLOBAL.contracts));
  const russell = useDataset<OverseasPayload>(data, GLOBAL.russell, undefined, nonce, scene(GLOBAL.russell));
  const futures = mergedBoard(domestic, overseas.status === 'ready' ? {
    ...overseas, value: { ...overseas.value, quotes: overseas.value.quotes.filter(q => ['es', 'nq', 'rty'].includes(q.id)) },
  } : overseas, russell);
  const hours = useDataset<Hours[]>(data, GLOBAL.hours, undefined, nonce, scene(GLOBAL.hours));
  const fx = useDataset<OverseasPayload>(data, GLOBAL.fx, undefined, nonce, scene(GLOBAL.fx));
  const fixing = useDataset<Fixing>(data, GLOBAL.fixing, undefined, nonce, scene(GLOBAL.fixing));
  const us = useDataset<Curve>(data, GLOBAL.curve, undefined, nonce, scene(GLOBAL.curve));
  const china = useDataset<YieldPayload>(data, 'market:yield-curves', { curve: 'all' }, nonce, scene('market:yield-curves'));
  const euro = useDataset<Point[]>(data, GLOBAL.euro, undefined, nonce, scene(GLOBAL.euro));
  const stats = useDataset<GlobalStatsPayload>(data, SCENE_CRYPTO_GLOBAL, undefined, nonce, scene(SCENE_CRYPTO_GLOBAL));
  const coins = useDataset<TopCoinsPayload>(data, SCENE_CRYPTO_TOP, { limit: 50, sort: 'volume' }, nonce, scene(SCENE_CRYPTO_TOP));
  const events = useDataset<{ rows: MacroEvent[] }>(data, GLOBAL.events, { limit: 200 }, nonce, scene(GLOBAL.events));
  const states = [world, futures, fx, fixing, us, china, euro, stats, coins, events] as const;
  useReportDataTime(states, props.onDataTime);

  const allEmpty = hours.status !== 'ready' && states.every((one) => one.status === 'empty');
  const open = props.onOpenInstrument;
  const cryptoOverview = { onClick: () => props.selectTab('crypto'), title: t('category.crypto') };
  const card = (key: 'clock' | 'cny' | 'fx' | 'bonds' | 'curve' | 'commodities' | 'crypto' | 'events', body: ReactNode) =>
    <ModuleTile id={`global.${key}` as const} prefs={prefs} full={key === 'clock'} wide={key === 'events' || key === 'commodities'}>
      <Section kind={key} title={t(`world.${key}`)}>
        <div className="dsh-invest-market-world-panel">{body}</div>
      </Section>
    </ModuleTile>;

  return (
    <div ref={root} className="dsh-invest-market-page">
      {allEmpty ? (
        <EmptyCard
          title={t('emptyCard.title')}
          body={t('emptyCard.body')}
          actionLabel={t('emptyCard.action')}
          {...(props.onRestartGuide === undefined ? {} : { onAction: props.onRestartGuide })}
        />
      ) : null}

      <ModuleGrid columns={5} localeSource={localeSource}>
        <ModuleTile prefs={prefs} id="global.cross-asset" visibleOnly full>
          <Section kind="cross-asset" title={t('section.crossAsset')}>
            <CrossAssetStrip data={data} nonce={nonce} localeSource={localeSource} onOpenInstrument={open} />
          </Section>
        </ModuleTile>

        {card('clock', <Part {...copy} state={hours}>{clocks => <Clocks clocks={clocks} t={t} />}</Part>)}

        <ModuleTile prefs={prefs} id="global.heat" wide>
          <Section kind="world-heat" title={t('heat.world')} more={<More {...props} mode="world" />}
            chips={maybeChip(dataChip(t, world, locale))} retry={retryActionOf(t, world)}>
            <SectionBody state={world} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
              {value => <WorldHeat {...props} value={value} />}
            </SectionBody>
          </Section>
        </ModuleTile>

        <ModuleTile prefs={prefs} id="global.indices" wide>
          <Section
            kind="global-indices"
            title={t('section.globalIndices')}
            chips={maybeChip(dataChip(t, world, locale))}
            retry={retryActionOf(t, world)}
          >
            <SectionBody state={world} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
              {(value) => (
                <QuoteBoard
                  scene={SCENE_WORLD_INDICES}
                  value={value}
                  groups={WORLD_GROUPS}
                  layout="regions"
                  t={t}
                  locale={locale}
                  {...(open === undefined
                    ? {}
                    : {
                      onOpen: (id, quote) => {
                        open({
                          ...worldIndexTargetOf(id),
                          name: t(`quote.${id}` as DictKey),
                          price: quote.price,
                          changePct: quote.changePct,
                        });
                      },
                    })}
                />
              )}
            </SectionBody>
          </Section>
        </ModuleTile>

        <ModuleTile prefs={prefs} id="global.futures">
          <Section
            kind="index-futures"
            title={t('section.indexFutures')}
            chips={maybeChip(dataChip(t, futures, locale))}
            retry={retryActionOf(t, futures)}
          >
            <SectionBody state={futures} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
              {(value) => (
                <QuoteBoard
                  scene={SCENE_FUTURES}
                  value={value}
                  groups={INDEX_FUTURES_GROUP}
                  t={t}
                  locale={locale}
                  {...(open === undefined
                    ? {}
                    : {
                      onOpen: (id, quote) => {
                        open({
                          ...(id === 'rty' ? { venue: 'market.world-contracts', ticker: id, template: 'market:quote' }
                            : { ...futuresInstrumentOf(id), template: 'market:index' }),
                          name: t(`quote.${id}` as DictKey),
                          price: quote.price,
                          changePct: quote.changePct,
                        });
                      },
                    })}
                />
              )}
            </SectionBody>
          </Section>
        </ModuleTile>

        {card('cny', <>
          <Part {...copy} state={fx}>{value => {
            const price = (id: string) => value.quotes.find(q => q.id === id)?.price;
            const cny = price('cny');
            const cnh = price('cnh');
            return <>
              <Quotes data={value} {...copy} open={open} fx names={YUAN} />
              <Metric label={t('world.spread')} title="USD/CNH − USD/CNY" value={cny && cnh ? (cnh - cny).toFixed(4) : '—'} />
            </>;
          }}</Part>
          <Part {...copy} state={fixing} label={t('world.fixing')}>{value =>
            <Metric label={t('world.fixing')} value={value.rows.find(row => row.pair === 'USD/CNY')?.price.toFixed(4) ?? '—'} detail={value.date} />
          }</Part>
        </>)}
        {card('fx', <Part {...copy} state={fx}>{value =>
          <Quotes data={value} {...copy} open={open} fx names={MAJOR_FX} />
        }</Part>)}
        {card('bonds', <>
          <Part {...copy} state={china} label={t('world.china')}>{value => <Rate label={t('world.china')} points={value.rows.flatMap(row =>
            row.curve === 'treasury' && row.y10 != null ? [{ date: row.date, value: row.y10 }] : []
          ).sort((a, b) => a.date.localeCompare(b.date))} />}</Part>
          <Part {...copy} state={us} label={t('world.us')}>{curve => <Rate label={t('world.us')} points={curve['10y'] ?? []}
            onOpen={open && (price => open({ ...crossInstruments.us10y, template: 'market:index', name: t('world.us') + ' 10Y', price }))} />}</Part>
          <Part {...copy} state={euro} label={t('world.euro')}>{points => <Rate label={t('world.euro')} points={points} />}</Part>
        </>)}
        {card('curve', <Part {...copy} state={us}>{curve => <Treasury curve={curve} t={t} />}</Part>)}
        {card('commodities', <div className="dsh-invest-market-world-pairs">
          <div><Part {...copy} state={domestic}>{value => <Quotes data={value} {...copy} open={open} names={{
            cl: t('quote.cl'), oil: t('quote.oil'), gc: t('quote.gc'), si: t('quote.si'), i: t('quote.i'),
          }} />}</Part></div>
          <div><Part {...copy} state={overseas}>{value => <Quotes data={value} {...copy} open={open} names={{
            ng: t('world.gas'), hg: t('world.copper'), corn: t('world.corn'), wheat: t('world.wheat'), soy: t('world.soy'),
          }} />}</Part></div>
        </div>)}
        {card('crypto', <>
          <Part {...copy} state={coins}>{value => <>{['BTC', 'ETH', 'SOL'].map(symbol => {
            const coin = value.rows.find(row => row.symbol.toUpperCase() === symbol);
            const usdt = coins.status === 'ready' && coins.source === 'binance:top-tickers';
            const pair = symbol + (usdt ? '/USDT' : '/USD');
            return <Metric key={symbol} title={coin && t('instrument.open', { name: pair })}
              onClick={coin && open ? () => open({
                venue: usdt ? 'binance' : 'yahoo.crypto', market: 'spot', ticker: usdt ? pair : symbol + '-USD',
                name: pair, price: coin.price, changePct: coin.changePct24h, template: 'stock',
              }) : undefined} label={symbol} value={coin ? formatPrice(coin.price, locale) + (usdt ? ' USDT' : ' USD') : '—'}
              change={coin?.changePct24h} detail={coin ? formatPct(coin.changePct24h) : '—'} />;
          })}</>}</Part>
          <Part {...copy} state={stats} label={t('crypto.stats.cap')}>{value => <>
            <Metric {...cryptoOverview} label={t('crypto.stats.cap')} value={'$' + formatAmount(value.totalMarketCapUsd, locale)}
              change={value.marketCapChangePct24h} detail={Number.isFinite(value.marketCapChangePct24h) ? formatPct(value.marketCapChangePct24h) : '—'} />
            <Metric {...cryptoOverview} label={t('crypto.stats.volume')} value={'$' + formatAmount(value.totalVolumeUsd, locale)} />
            <Metric {...cryptoOverview} label={t('crypto.stats.dominance')} value={value.btcDominancePct.toFixed(1) + '%'} />
          </>}</Part>
        </>)}
        <Insights visible={visible} scene={scene} page={props} prefs={prefs} {...copy} world={world} hk={indices.hk} hours={hours} china={china} us={us} />
        {card('events', <Part {...copy} state={events}>{value => <Events events={value.rows} t={t} />}</Part>)}

        <ModuleTile prefs={prefs} id="global.movers" visibleOnly full>
          <Section kind="global-movers" title={t('section.globalMovers')}>
            <ModuleGrid columns={2}>
              <ModuleTile id="global.us-movers" scenes={[SCENE_US_MOVERS]}>
                <OverseasMoversBoard
                  sceneId={SCENE_US_MOVERS}
                  params={US_MOVERS_PARAMS}
                  titleKey="section.usMovers"
                  kind="us-movers"
                  emptyHintKey="movers.usEmpty"
                  data={data}
                  nonce={nonce}
                  localeSource={localeSource}
                  {...(open === undefined ? {} : { onOpenInstrument: open })}
                  targetOf={(row) => ({ venue: 'eastmoney.us.stock', ticker: row.code.toUpperCase() })}
                  template="market:index"
                />
              </ModuleTile>
              <ModuleTile id="global.hk-movers" scenes={[SCENE_HK_MOVERS]}>
                <OverseasMoversBoard
                  sceneId={SCENE_HK_MOVERS}
                  params={HK_MOVERS_PARAMS}
                  titleKey="section.hkMovers"
                  kind="hk-movers"
                  emptyHintKey="movers.hkEmpty"
                  data={data}
                  nonce={nonce}
                  localeSource={localeSource}
                  {...(open === undefined ? {} : { onOpenInstrument: open })}
                  targetOf={(row) => ({ venue: 'eastmoney.hk.stock', ticker: row.code })}
                  template="market:index"
                />
              </ModuleTile>
            </ModuleGrid>
          </Section>
        </ModuleTile>
      </ModuleGrid>
      <LayoutFooter pageKey="global" localeSource={localeSource} />
    </div>
  );
}
