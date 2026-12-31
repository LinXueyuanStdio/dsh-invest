/**
 * 海外报价板：港股 / 美股 / 期货 / 黄金四个分类共用的一条分组报价板。
 *
 * 与「全球指数」同一种格：名字 / 价格 / 涨跌药丸。四页只是**资产表不同**（指数、
 * 蓝筹、国内商品、外盘、贵金属现货……），所以这里只收一份资产清单与分组，
 * 不按分类各写一套。载荷里没有名字（新浪的行情端点是 GBK，名字解码必然乱码），
 * 标签由页面按 id 给。
 *
 * @module dsh-invest-market/client/components/modules/quote-board
 */

import { SCENE_FUTURES } from '../../../shared/surface-scenes.ts';
import { SCENE_US_QUOTES } from '../../../shared/board-scenes.ts';
import { ModuleGrid, ModuleTile } from '../module-slot.tsx';
import { MetalComparison } from '../metal-comparison.tsx';
import { GroupFilter, QuoteComparison, rangePosition, useComparison } from '../quote-comparison.tsx';
import { useState, type ReactNode } from 'react';
import { DayRange } from '../day-range.tsx';
import { formatEtfPrice, formatPct, formatPrice, toneOf } from '../../format.ts';
import type { DictKey, Translate } from '../../i18n.ts';
import type { OverseasPayload, OverseasQuote } from '../../market-data.ts';
import { EmptyState, listOf } from './shared.tsx';

/** 一组资产与它的标题。 */
export interface QuoteBoardGroup {
  readonly id: string;
  /** 组标题；单组且外层 Section 已经有标题时省略，避免同一行字出现两次。 */
  readonly titleKey?: DictKey;
  readonly ids: readonly string[];
}

// 部分能源合约精确到万分位，固定两位会把小幅波动画成零。
function futuresPrice(value: number): string {
  return String(Number(value.toFixed(4)));
}

/** 一格报价。 */
function QuoteCell(props: {
  readonly id: string;
  readonly quote: OverseasQuote | undefined;
  readonly t: Translate;
  readonly locale: string;
  readonly onOpen?: () => void;
  readonly expanded: boolean;
  readonly range: boolean;
  readonly fund: boolean;
  readonly futures: boolean;
  readonly label: string;
}): ReactNode {
  const { id, quote, t, locale, onOpen } = props;
  const label = props.label;
  const tone = toneOf(quote?.changePct);
  const format = props.futures ? futuresPrice : props.fund ? formatEtfPrice : formatPrice;
  const missing = quote === undefined;
  const position = quote && props.range ? rangePosition(quote) : undefined;
  const detail = quote === undefined
    ? undefined
    : t('quote.ohlc', {
      open: quote.open == null ? '—' : format(quote.open, locale),
      high: quote.high == null ? '—' : format(quote.high, locale),
      low: quote.low == null ? '—' : format(quote.low, locale),
      prevClose: quote.previousClose == null ? '—' : format(quote.previousClose, locale),
    });
  const content = (
    <>
      <span className="dsh-invest-market-quote-name">{label}</span>
      <span className={`dsh-invest-market-quote-price${missing ? ' is-flat' : tone === 'up' ? ' is-up' : tone === 'down' ? ' is-down' : ''}`}>
        {missing ? '—' : format(quote.price, locale)}
      </span>
      <span className="dsh-invest-market-quote-meta">
        {missing ? (
          <span className="dsh-invest-market-quote-pct">{t('state.unavailable')}</span>
        ) : (
          <>
            <span className={`dsh-invest-market-quote-change${tone === 'up' ? ' is-up' : tone === 'down' ? ' is-down' : ''}`}>
              {quote.change > 0 ? '+' : ''}{format(quote.change, locale)}
            </span>
            <span className={`dsh-invest-market-quote-pct ${tone === 'up' ? ' is-up' : tone === 'down' ? ' is-down' : ''}`}>
              {formatPct(quote.changePct)}
            </span>
          </>
        )}
      </span>
      {props.range && quote && <span className="dsh-invest-market-quote-position">
        {t('lens.range')} {position == null ? '—' : position.toFixed(1) + '%'}
      </span>}
      {props.expanded && quote && (
        <span className="dsh-invest-market-day">
          <DayRange low={quote.low} high={quote.high} price={quote.price} t={t} locale={locale}
            tone={tone} format={format} compact />
          <span className="dsh-invest-market-day-facts">
            {quote.open != null && <span>{t('etf.detail.open')} {format(quote.open, locale)}</span>}
            {quote.previousClose != null && <span>{t('etf.detail.prevClose')} {format(quote.previousClose, locale)}</span>}
          </span>
          {quote.marketTime && <span>{quote.marketTime}</span>}
        </span>
      )}
    </>
  );
  if (onOpen === undefined) {
    return <div className="dsh-invest-market-quote-item" data-quote-id={id} title={detail}>{content}</div>;
  }
  return (
    <button
      type="button"
      className="dsh-invest-market-quote-item is-clickable"
      data-quote-id={id}
      aria-label={t('instrument.open', { name: label })}
      aria-description={quote && [format(quote.price, locale), formatPct(quote.changePct), detail, quote.marketTime].filter(Boolean).join(' · ')}
      title={detail}
      onClick={onOpen}
    >
      {content}
    </button>
  );
}

/**
 * 分组的排法。
 *
 * 全球指数按区域排版，窄屏每行三格，宽屏每个区域单独一栏。
 */
export type QuoteBoardLayout = 'grid' | 'regions';

/** 分组报价板。 */
export function QuoteBoard(props: {
  readonly value: OverseasPayload;
  readonly groups: readonly QuoteBoardGroup[];
  readonly t: Translate;
  readonly locale: string;
  readonly layout?: QuoteBoardLayout;
  readonly scene: string;
  readonly preview?: number;
  readonly labelOf?: (id: string) => string;
  readonly retry?: () => void;
  readonly canOpen?: (id: string) => boolean;
  readonly onOpen?: (id: string, quote: OverseasQuote) => void;
}): ReactNode {
  const { value, groups, t, locale } = props;
  const [unfolded, setUnfolded] = useState<readonly string[]>([]);
  const [selected, choose] = useState('');
  const first = groups[0]?.id;
  const compare = first === 'asiaPacific' ? 'world' : first === 'indexFutures' ? 'futures'
    : first === 'indices' ? (props.scene === SCENE_US_QUOTES ? 'us' : 'hk') : undefined;
  const [expanded, setExpanded] = useState(false);
  const quotes = listOf(value.quotes);
  const byId = new Map(quotes.map((quote) => [quote.id, quote]));
  const active = compare && groups.find(g => g.id === selected)?.ids.some(id => byId.has(id)) ? selected : '';
  // 全球页和期货页共用同一帧，统计范围只含当前板块列出的品种。
  const counts = { up: 0, flat: 0, down: 0, missing: 0 };
  let hasDetails = false;
  const displayed = groups.filter(g => !active || active === g.id);
  const groupQuotes = (g: QuoteBoardGroup) => g.ids.flatMap(id => byId.get(id) ?? []);
  const sample = compare ? groups.flatMap(groupQuotes) : [];
  const comparison = useComparison(sample, active ? displayed.flatMap(groupQuotes) : sample);
  const counted = new Set<string>();
  for (const group of displayed) {
    for (const id of group.ids) {
      if (counted.has(id)) continue;
      counted.add(id);
      const quote = byId.get(id);
      if (!quote) {
        counts.missing++;
        continue;
      }
      counts[toneOf(quote.changePct)]++;
      hasDetails ||= quote.open != null || quote.previousClose != null || !!quote.marketTime
        || (quote.low != null && quote.high != null && quote.high > quote.low);
    }
  }
  if (props.preview && !counts.up && !counts.down && !counts.flat) {
    return <div role="status" className="dsh-invest-market-notice">
      {t('futures.empty')}
      <button type="button" className="dsh-invest-market-text-button" onClick={props.retry}>{t('state.retry')}</button>
    </div>;
  }
  if (quotes.length === 0) return <EmptyState t={t} closed={false} />;
  return (
    <div className="dsh-invest-market-quote-board" data-layout={active ? 'grid' : props.layout ?? 'grid'} data-expanded={expanded} data-preview={props.preview}>
      <div className="dsh-invest-market-board-info">
        <span className="dsh-invest-market-sample" role="group" aria-label={t('board.sample')}>
          <span className="is-up">{t('board.up', { count: counts.up })}</span>
          <span>{t('board.flat', { count: counts.flat })}</span>
          <span className="is-down">{t('board.down', { count: counts.down })}</span>
          {counts.missing > 0 && <span>{t('board.missing', { count: counts.missing })}</span>}
        </span>
        {hasDetails && <button type="button" className="dsh-invest-market-segment"
          aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>{t('board.details')}</button>}
      </div>
      {groups[0]?.id === 'spot' && <MetalComparison quotes={byId} t={t} />}
      {compare && <QuoteComparison market={compare} comparison={comparison} t={t} reset={() => choose('')} />}
      <ModuleGrid columns={displayed.length}>
        {displayed.map((group) => {
          const open = unfolded.includes(group.id);
          const more = props.preview !== undefined && group.ids.length > props.preview;
          const action = more ? t(open ? 'futures.less' : 'futures.more', { count: group.ids.length }) : undefined;
          const ids = more && !open ? group.ids.slice(0, props.preview) : group.ids;
          return (
            <ModuleTile key={group.id} id={group.id} scenes={[props.scene]}>
              <section className="dsh-invest-market-quote-region" data-group={group.id}>
                {compare && groups.length > 1 ? (
                  <GroupFilter name={t(group.titleKey ?? 'lens.sample')} market={compare} range={comparison.range}
                    active={active === group.id} choose={() => choose(active ? '' : group.id)} t={t} quotes={groupQuotes(group)} />
                ) : group.titleKey === undefined ? null : (
                  <h4 className="dsh-invest-market-quote-region-title">
                    {t(group.titleKey)}
                    {action && <button type="button" className="dsh-invest-market-text-button" aria-expanded={open}
                      aria-label={t(group.titleKey) + ' · ' + action}
                      onClick={() => setUnfolded(prev => open ? prev.filter(id => id !== group.id) : [...prev, group.id])}>
                      {action}
                    </button>}
                  </h4>
                )}
                <div className="dsh-invest-market-quote-grid">
                  {ids.map((id) => {
                    const quote = byId.get(id);
                    return (
                      <QuoteCell
                        key={id}
                        id={id}
                        quote={quote}
                        expanded={expanded}
                        range={comparison.range}
                        label={props.labelOf?.(id) ?? t(`quote.${id}`)}
                        futures={props.scene === SCENE_FUTURES}
                        fund={group.id === 'etf'}
                        t={t}
                        locale={locale}
                        {...(quote === undefined || props.onOpen === undefined || props.canOpen?.(id) === false
                          ? {}
                          : {
                            onOpen: () => { props.onOpen?.(id, quote); },
                          })}
                      />
                    );
                  })}
                </div>
              </section>
            </ModuleTile>
          );
        })}
      </ModuleGrid>
    </div>
  );
}
