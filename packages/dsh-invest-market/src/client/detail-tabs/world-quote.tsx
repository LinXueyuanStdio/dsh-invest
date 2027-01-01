/** 全球报价详情跟随列表使用的场景，图表由详情模板提供。 */

import type { ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import { useDetailDataset } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import { fxIdOf, worldIndexIdOf } from '../instrument-link.ts';
import { GLOBAL, REGIONAL_INDICES } from '../../shared/global-scenes.ts';
import { SCENE_HK_QUOTES, SCENE_WORLD_INDICES } from '../../shared/board-scenes.ts';
import { DayRange } from './global-quote.tsx';
import type { OverseasPayload, OverseasQuote } from '../market-data.ts';

/** 缺失给破折号，不补 0。 */
function value(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? '—'
    : value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

/** 有指数 id 后的主体。 */
function WorldBody(props: {
  readonly deps: DetailTabDeps;
  readonly id: string;
  readonly scene: string;
  readonly hint: string;
  readonly t: (key: string) => string;
}): ReactNode {
  const { deps, id, scene, hint, t } = props;
  const digits = scene === GLOBAL.fx ? 4 : 2;
  const price = (n: number | null) => digits === 4 && n != null ? n.toFixed(4) : value(n);
  const state = useDetailDataset<OverseasPayload>(deps.data, { id: scene, params: {} });
  const quote: OverseasQuote | undefined = state.status === 'ready'
    ? state.value.quotes.find((one) => one.id === id)
    : undefined;
  return (
    <DetailTabFrame
      state={state}
      t={t}
      testId="market-world-quote"
      emptyHint={t('globalQuote.emptyHint')}
      errorHint={t('globalQuote.errorHint')}
    >
      {quote === undefined ? (
        <p className="dsh-invest-market-empty">
          <strong className="dsh-invest-market-empty-title">{t('state.empty')}</strong>
          <span className="dsh-invest-market-empty-detail">{t('globalQuote.emptyHint')}</span>
        </p>
      ) : (
        <div className="dsh-invest-market-quote">
          <dl className="dsh-invest-market-facts is-quote">
            <div><dt>{t('globalQuote.last')}</dt><dd>{price(quote.price)}</dd></div>
            <div><dt>{t('globalQuote.change')}</dt><dd>{price(quote.change)}</dd></div>
            <div><dt>{t('globalQuote.pct')}</dt><dd>{value(quote.changePct)}%</dd></div>
            <div><dt>{t('globalQuote.prevClose')}</dt><dd>{price(quote.previousClose)}</dd></div>
          </dl>
          <DayRange digits={digits} quote={quote} t={t} />
          {quote.open === null && quote.high === null && quote.low === null ? null : (
            <dl className="dsh-invest-market-facts is-quote">
              <div><dt>{t('globalQuote.open')}</dt><dd>{price(quote.open)}</dd></div>
              <div><dt>{t('globalQuote.high')}</dt><dd>{price(quote.high)}</dd></div>
              <div><dt>{t('globalQuote.low')}</dt><dd>{price(quote.low)}</dd></div>
            </dl>
          )}
          {quote.marketTime && <p className="dsh-invest-market-hint">{quote.marketTime}</p>}
          {hint && <p className="dsh-invest-market-hint">{hint}</p>}
        </div>
      )}
    </DetailTabFrame>
  );
}

/**
 * 渲染全球指数报价 tab。
 * @param props - 详情 context 与数据依赖。
 * @returns React 节点。
 */
export function WorldQuoteTab(props: { ctx: DetailContext; deps: DetailTabDeps }): ReactNode {
  const { t } = useDetailLocale(props.deps.localeSource);
  const fx = fxIdOf(props.ctx.target);
  if (fx) return <WorldBody deps={props.deps} id={fx} scene={GLOBAL.fx} hint="" t={t} />;
  const id = worldIndexIdOf(props.ctx.target);
  if (id === undefined) return <p className="dsh-invest-market-empty">{t('globalQuote.notGlobal')}</p>;
  const venue = props.ctx.target.venue?.toLowerCase();
  const scene = REGIONAL_INDICES.includes(id) ? GLOBAL.regional
    : id === 'rty' ? GLOBAL.russell
    : venue === 'market.world-contracts' ? GLOBAL.contracts
    : venue === 'market.world-extra' || venue === 'yahoo.index' ? GLOBAL.indices
    : id === 'hstech' ? SCENE_HK_QUOTES : SCENE_WORLD_INDICES;
  const hint = id === 'tasi' ? t('world.tasiHourly') : props.ctx.template === 'market:index'
    ? scene === SCENE_WORLD_INDICES ? t('globalQuote.worldSource') : ''
    : t(venue === 'market.world-contracts' ? 'globalQuote.noChart' : 'globalQuote.worldNoChart');
  return <WorldBody deps={props.deps} id={id} scene={scene} hint={hint} t={t} />;
}
