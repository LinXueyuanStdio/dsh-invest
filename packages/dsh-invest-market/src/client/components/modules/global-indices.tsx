/**
 * 全球指数：按区域分组的一条报价板。
 *
 * 七个资产分属三个交易时段，摊成一排时读者只能逐个找；按「亚太 / 欧非中东 /
 * 美洲」分组之后，同一时段的行情自然落在一起，也解释了为什么有的格子标着
 * 「休市」——那是**它那个市场**的收盘，不是数据源坏了。
 *
 * 「是不是今天」的判断：新浪的时间戳不保证是交易所当地时钟还是北京时间，所以
 * 当地与北京两个日期任一与报价日期相同就算今天；两个都不是，才说明这条至少隔了
 * 一个交易日，该说「休市」，而不是把昨天的价格冒充成刚取到的。没有 `marketTime`
 * 的旧载荷不猜。
 *
 * @module dsh-invest-market/client/components/modules/global-indices
 */

import type { ReactNode } from 'react';
import { formatPct, formatPrice, toneOf } from '../../format.ts';
import type { DictKey, Translate } from '../../i18n.ts';
import type { GlobalAssetId, GlobalPayload, GlobalQuote } from '../../market-data.ts';
import type { OpenInstrumentTarget } from '../../types.ts';
import { EmptyState, listOf, toneClass } from './shared.tsx';

/** 一个区域的资产与标题。 */
export interface GlobalRegion {
  readonly id: 'asiaPacific' | 'europe' | 'americas';
  readonly titleKey: DictKey;
  readonly assets: readonly GlobalAssetId[];
}

/** 三个交易时段；顺序就是页面上的阅读顺序。 */
export const GLOBAL_REGIONS: readonly GlobalRegion[] = [
  { id: 'asiaPacific', titleKey: 'region.asiaPacific', assets: ['sse', 'hangSeng', 'kospi', 'nikkei'] },
  { id: 'europe', titleKey: 'region.europe', assets: ['brent'] },
  { id: 'americas', titleKey: 'region.americas', assets: ['nasdaq', 'newYorkGold'] },
];

/** 每个资产所在市场的时区：判断「这条报价是不是今天的」只看当地日期。 */
const GLOBAL_ZONES: Readonly<Record<GlobalAssetId, string>> = {
  sse: 'Asia/Shanghai',
  hangSeng: 'Asia/Hong_Kong',
  nasdaq: 'America/New_York',
  kospi: 'Asia/Seoul',
  nikkei: 'Asia/Tokyo',
  brent: 'Europe/London',
  newYorkGold: 'America/New_York',
};

/** 当地日期 `YYYY-MM-DD`。 */
function localDate(now: number, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now));
}

/**
 * 这条全球报价是不是「今天」的。
 * @param quote - 一条全球报价。
 * @param now - 当前时刻。
 * @returns 已知来源日期时给 true/false；没有时间戳时 undefined。
 */
export function quoteFromToday(quote: GlobalQuote, now: number): boolean | undefined {
  if (typeof quote.marketTime !== 'string' || quote.marketTime.length < 10) return undefined;
  const date = quote.marketTime.slice(0, 10);
  return date === localDate(now, GLOBAL_ZONES[quote.id])
    || date === localDate(now, 'Asia/Shanghai');
}

/**
 * 点一个全球资产要打开的标的。
 *
 * 上证走东财指数（有 K 线与成分），其余六个没有统一 venue，走 quote-only 模板。
 * @param id - 资产 id。
 * @param quote - 这一帧的报价（作为首屏 hint）。
 * @param name - 当前语言下的名字。
 * @returns 打开请求。
 */
export function targetOfGlobal(
  id: GlobalAssetId,
  quote: GlobalQuote,
  name: string,
): OpenInstrumentTarget {
  return id === 'sse'
    ? {
      instrumentId: 'eastmoney.index:000001',
      template: 'index',
      assetClass: 'index',
      name,
      price: quote.price,
      changePct: quote.changePct,
    }
    : {
      instrumentId: `sina-global:${id}`,
      template: 'market:quote',
      name,
      price: quote.price,
      changePct: quote.changePct,
    };
}

/** 一格报价：名字 / 价格 / 涨跌药丸，休市与不可用在行内小字标。 */
export function GlobalQuoteCell(props: {
  id: GlobalAssetId;
  quote: GlobalQuote | undefined;
  missing: boolean;
  closed: boolean;
  t: Translate;
  locale: string;
  onOpen?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { id, quote, missing, closed, t, locale, onOpen } = props;
  const name = t(`global.${id}`);
  const tone = toneOf(quote?.changePct);
  const stateLabel = missing
    ? t('state.unavailable')
    : closed
      ? t('state.closed')
      : undefined;
  const content = (
    <>
      <span className="dsh-invest-market-global-name">{name}</span>
      <span className={`dsh-invest-market-global-price ${toneClass(tone)}`}>
        {quote === undefined ? '—' : formatPrice(quote.price, locale)}
      </span>
      <span className="dsh-invest-market-global-meta">
        <span className={`dsh-invest-market-global-pct ${toneClass(tone)}`}>
          {quote === undefined ? '—' : formatPct(quote.changePct)}
        </span>
        {stateLabel === undefined ? null : (
          <span className="dsh-invest-market-item-state">{stateLabel}</span>
        )}
      </span>
    </>
  );
  const className = `dsh-invest-market-global-item${missing ? ' is-unavailable' : ''}`;
  if (onOpen === undefined || quote === undefined) {
    return (
      <div key={id} className={className} data-global-id={id} title={stateLabel}>
        {content}
      </div>
    );
  }
  return (
    <button
      key={id}
      type="button"
      data-global-id={id}
      className={`${className} is-clickable`}
      aria-label={t('instrument.open', { name })}
      onClick={() => { onOpen(targetOfGlobal(id, quote, name)); }}
    >
      {content}
    </button>
  );
}

/** 全球指数板：三个区域。 */
export function GlobalIndices(props: {
  value: GlobalPayload;
  t: Translate;
  locale: string;
  now: number;
  onOpen?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, locale, now } = props;
  const quotes = listOf<GlobalQuote>(value.quotes);
  const unavailable = listOf<GlobalAssetId>(value.unavailable);
  // 整份载荷一条报价都没有：是空态，不是七格「—」（那会让人以为七个市场都不可用）。
  if (quotes.length === 0) return <EmptyState t={t} closed={false} />;
  return (
    <div className="dsh-invest-market-global" role="group" aria-label={t('section.globalIndices')}>
      {GLOBAL_REGIONS.map((region) => (
        <section
          key={region.id}
          className="dsh-invest-market-global-region"
          data-region={region.id}
          aria-label={t(region.titleKey)}
        >
          <h4 className="dsh-invest-market-global-region-title">{t(region.titleKey)}</h4>
          <div className="dsh-invest-market-global-grid">
            {region.assets.map((id) => {
              const quote = quotes.find((one) => one.id === id);
              const missing = quote === undefined || unavailable.includes(id);
              return (
                <GlobalQuoteCell
                  key={id}
                  id={id}
                  quote={quote}
                  missing={missing}
                  closed={quote !== undefined && quoteFromToday(quote, now) === false}
                  t={t}
                  locale={locale}
                  {...(props.onOpen === undefined ? {} : { onOpen: props.onOpen })}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
