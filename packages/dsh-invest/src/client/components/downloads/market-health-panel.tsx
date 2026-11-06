/**
 * 市场健康面板:每个市场的同步状态、退避、最近错误与吞吐。
 *
 * ### 只读
 *
 * 这一面**没有**任何写入口:暂停一个市场、清退避、改速率都是运行期写,而本页的职责
 * 是「看清楚现在怎么了」。把按钮放上来会让人以为点一下就能救 —— 真正该做的是等退避
 * 结束或去数据源侧修。
 *
 * ### 空值与 0 不是一回事
 *
 * `barsPerMinute` / `requestsPerMinute` 可能是 `null`(还没测出来),`lagMs` 同理;
 * 而 `weightPerMinute` / `pendingJobs` 是 0 就是 0。空值写破折号、0 写 0,不能都写成
 * 一个「—」—— 那会让「没有滞后」与「不知道」看起来一样。
 *
 * @module dsh-invest/client/components/downloads/market-health-panel
 */

import type { ReactElement } from 'react';
import type { MarketView, SyncState } from '../../downloads-api.ts';
import { formatDuration } from '../../downloads-workspace.ts';
import type { Translate } from '../../i18n.ts';
import { formatDay } from './date-picker-dialog.tsx';

/** 破折号:空值(与真实的 0 区分)。 */
const MISSING = '—';

/** 面板入参。 */
export interface MarketHealthPanelProps {
  readonly t: Translate;
  readonly markets: readonly MarketView[];
  /**
   * `listMarkets()` 的失败原因。
   *
   * 非 undefined 时**不能**画「还没有可用的市场」:市场表读失败与真的没有市场是两件事,
   * 而前者会被读成「这台机器没接数据源」。
   */
  readonly marketsError?: string;
  /** 重读市场表(重试点跟着失败点走,不让用户刷新整页)。 */
  readonly onRetry?: () => void;
  /** 点一行：切到覆盖并只看这个市场。 */
  readonly onOpenCoverage?: (market: { readonly venue: string; readonly marketType: string }) => void;
}

/** 同步状态的显示顺序:出事的最先看。 */
const STATE_ORDER: readonly SyncState[] = ['error', 'backfilling', 'paused', 'live', 'idle'];

/** 一个可能为空的计数。 */
function countOrDash(value: number | null): string {
  return value === null ? MISSING : String(value);
}

/** 退避到什么时候(本地日 + 时分)。 */
function momentText(ts: number): string {
  const date = new Date(ts);
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${formatDay(ts)} ${hour}:${minute}`;
}

/**
 * 市场健康面板。
 * @param props - 见 {@link MarketHealthPanelProps}。
 * @returns 按状态排序的市场行。
 */
export function MarketHealthPanel({ t, markets, marketsError, onRetry, onOpenCoverage }: MarketHealthPanelProps): ReactElement {
  const ordered = [...markets].sort((left, right) =>
    STATE_ORDER.indexOf(left.health.state) - STATE_ORDER.indexOf(right.health.state)
    || compareText(left.venue, right.venue)
    || compareText(left.marketType, right.marketType));
  return (
    <section className="dsh-invest-downloads-markets" data-testid="downloads-markets">
      {marketsError === undefined ? null : (
        <div className="dsh-invest-downloads-error" data-testid="downloads-markets-panel-error" role="alert">
          <p>{t('downloads.market.error')} {marketsError}</p>
          {onRetry === undefined ? null : (
            <button
              type="button"
              className="dsh-invest-downloads-action"
              data-action="retry-markets-panel"
              onClick={onRetry}
            >
              {t('error.retry')}
            </button>
          )}
        </div>
      )}
      {ordered.length === 0 && marketsError === undefined ? (
        <p className="dsh-invest-downloads-market-empty" data-testid="downloads-markets-empty">
          {t('downloads.market.empty')}
        </p>
      ) : ordered.length === 0 ? null : (
        <ul className="dsh-invest-downloads-market-list">
          {ordered.map((market) => (
            <MarketRow key={`${market.venue}::${market.marketType}`} t={t} market={market} {...(onOpenCoverage === undefined ? {} : { onOpen: onOpenCoverage })} />
          ))}
        </ul>
      )}
    </section>
  );
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** 一个市场的健康行。 */
function MarketRow({ t, market, onOpen }: {
  readonly t: Translate;
  readonly market: MarketView;
  readonly onOpen?: (market: { readonly venue: string; readonly marketType: string }) => void;
}): ReactElement {
  const health = market.health;
  return (
    <li>
      <button
        type="button"
        className="dsh-invest-downloads-market"
        data-testid="downloads-market-row"
        data-state={health.state}
        data-market={`${market.venue}::${market.marketType}`}
        disabled={onOpen === undefined}
        onClick={() => { onOpen?.({ venue: market.venue, marketType: market.marketType }); }}
      >
      <div className="dsh-invest-downloads-market-head">
        <span className="dsh-invest-downloads-market-label">{market.label}</span>
        <span className="dsh-invest-downloads-market-state" data-state={health.state}>
          {t(`downloads.market.state.${health.state}`)}
        </span>
        {market.enabled ? null : (
          <span className="dsh-invest-downloads-market-disabled">{t('downloads.market.disabled')}</span>
        )}
      </div>
      <p className="dsh-invest-downloads-market-sub">
        {market.venue} · {market.marketType} · {t('downloads.market.symbols', { count: market.symbols })} · {t('downloads.market.pending', { count: health.pendingJobs })}
        {health.lagMs === null ? '' : ` · ${t('downloads.market.lag', { lag: formatDuration(health.lagMs) })}`}
      </p>
      {health.backoffUntil === null ? null : (
        <p className="dsh-invest-downloads-market-backoff" data-testid="downloads-market-backoff">
          {t('downloads.market.backoff', { time: momentText(health.backoffUntil) })}
        </p>
      )}
      {/* 最近错误原样透传:它是数据源说的话,改写成一句「同步失败」会丢诊断信息。 */}
      {health.lastError === null ? null : (
        <p className="dsh-invest-downloads-market-error" data-testid="downloads-market-error" role="alert">
          {t('downloads.market.lastError', { message: health.lastError })}
        </p>
      )}
      <p className="dsh-invest-downloads-market-rate" data-testid="downloads-market-rate">
        {t('downloads.market.rate', {
          bars: countOrDash(health.rate.barsPerMinute),
          requests: countOrDash(health.rate.requestsPerMinute),
          weight: health.rate.weightPerMinute,
        })}
      </p>
      </button>
    </li>
  );
}
