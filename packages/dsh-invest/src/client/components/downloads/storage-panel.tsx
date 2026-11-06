/**
 * 存储面板:湖占用了多少、花在哪、哪些序列该压实。
 *
 * ### 为什么这一面自己读
 *
 * 页面加载时只读任务与序列:存储分解不是任务进度的一部分,把它塞进首屏读会让下载页
 * 多一次没人看的请求。所以这里自己 `getStorage()`,并且**只在第一次打开存储 tab 时**
 * 读 —— `active` 由页面给(所有面板都渲染,非当前的用 hidden 藏起来)。
 *
 * ### 读不到要说出来,并且能重试
 *
 * 读失败落一句可断言的话 + 重试按钮(重试点跟着失败点走,不让用户刷新整页)。
 * 读成功之后不再重读:存储数字是快照,刷不刷新由用户重开这一页决定。
 *
 * ### 未知与未索引
 *
 * `unknownParts` / `unindexedSeries` 不是错误,是「这些字节还没被归到任何市场头上」。
 * 不显示它们会让逐市场之和与合计对不上,而用户会以为是漏算。
 *
 * @module dsh-invest/client/components/downloads/storage-panel
 */

import { useEffect, useState, type ReactElement } from 'react';
import type { CompactionCandidateView, DownloadsApi, StorageView } from '../../downloads-api.ts';
import { formatBytes } from '../../downloads-workspace.ts';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '../../i18n.ts';

/** 破折号:`freeBytes` 未知时不能写 0 —— 那是「磁盘满了」。 */
const MISSING = '—';

/** 面板入参。 */
export interface StoragePanelProps {
  readonly t: Translate;
  readonly api: DownloadsApi;
  /** 这个 tab 现在可见吗;第一次变成 true 时读一次。 */
  readonly active: boolean;
  /** 从覆盖跳过来时的市场过滤。 */
  readonly focusMarket?: { readonly venue: string; readonly marketType: string };
  readonly onClearFocus?: () => void;
  /** 点市场：切到覆盖并只看这个市场。 */
  readonly onOpenCoverage?: (market: { readonly venue: string; readonly marketType: string }) => void;
  /** 点压实候选：切到覆盖并只看这条序列。 */
  readonly onOpenSeries?: (seriesId: string) => void;
}

/** 面板的读状态。 */
type LoadState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly storage: StorageView }
  | { readonly kind: 'error'; readonly message: string };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 存储面板。
 * @param props - 见 {@link StoragePanelProps}。
 * @returns 合计、逐市场与待压实候选。
 */
export function StoragePanel({ t, api, active, focusMarket, onClearFocus, onOpenCoverage, onOpenSeries }: StoragePanelProps): ReactElement {
  const [state, setState] = useState<LoadState>({ kind: 'idle' });
  const [reloadKey, setReloadKey] = useState(0);
  const loaded = state.kind === 'ready';

  useEffect(() => {
    // 没打开过就不读;读到了就不再重读(快照不追着变)。
    if (!active || loaded) return;
    let cancelled = false;
    setState({ kind: 'loading' });
    void api.getStorage().then(
      (result) => { if (!cancelled) setState({ kind: 'ready', storage: result.storage }); },
      (error: unknown) => { if (!cancelled) setState({ kind: 'error', message: messageOf(error) }); },
    );
    return () => { cancelled = true; };
  }, [active, api, loaded, reloadKey]);

  return (
    <section className="dsh-invest-downloads-storage" data-testid="downloads-storage">
      {state.kind === 'idle' || state.kind === 'loading' ? (
        <p className="dsh-invest-downloads-placeholder" data-testid="downloads-storage-loading">{t('downloads.storage.loading')}</p>
      ) : null}
      {state.kind === 'error' ? (
        <div className="dsh-invest-downloads-error" data-testid="downloads-storage-error" role="alert">
          <p>{t('downloads.storage.error')} {state.message}</p>
          <Button
            size="sm"
            variant="outline"
            data-action="retry-storage"
            onClick={() => { setReloadKey((count) => count + 1); }}
          >
            {t('error.retry')}
          </Button>
        </div>
      ) : null}
      {state.kind === 'ready' ? (
        <StorageFacts
          t={t}
          storage={state.storage}
          {...(focusMarket === undefined ? {} : { focusMarket })}
          {...(onClearFocus === undefined ? {} : { onClearFocus })}
          {...(onOpenCoverage === undefined ? {} : { onOpenCoverage })}
          {...(onOpenSeries === undefined ? {} : { onOpenSeries })}
        />
      ) : null}
    </section>
  );
}

/** 读成功之后的全部事实。 */
function StorageFacts({
  t, storage, focusMarket, onClearFocus, onOpenCoverage, onOpenSeries,
}: {
  readonly t: Translate;
  readonly storage: StorageView;
  readonly focusMarket?: { readonly venue: string; readonly marketType: string };
  readonly onClearFocus?: () => void;
  readonly onOpenCoverage?: (market: { readonly venue: string; readonly marketType: string }) => void;
  readonly onOpenSeries?: (seriesId: string) => void;
}): ReactElement {
  const { bytes, compaction, cache, series } = storage;
  const markets = focusMarket === undefined
    ? storage.markets
    : storage.markets.filter((one) => one.venue === focusMarket.venue && one.marketType === focusMarket.marketType);
  const candidates = focusMarket === undefined
    ? compaction.candidates
    : compaction.candidates.filter((one) => one.seriesId.startsWith(`${focusMarket.venue}:${focusMarket.marketType}:`));
  const candidateBytes = candidates.reduce((sum, one) => sum + one.tailBytes, 0);
  return (
    <div className="dsh-invest-downloads-storage-body">
      <dl className="dsh-invest-downloads-storage-totals" data-testid="downloads-storage-totals">
        <Total label={t('downloads.storage.parts')} value={formatBytes(bytes.parts)} kind="parts" />
        <Total label={t('downloads.storage.tail')} value={formatBytes(bytes.tail)} kind="tail" />
        <Total label={t('downloads.storage.cache')} value={formatBytes(bytes.cache)} kind="cache" />
        <Total label={t('downloads.storage.meta')} value={formatBytes(bytes.meta)} kind="meta" />
        <Total label={t('downloads.storage.total')} value={formatBytes(bytes.total)} kind="total" />
        <Total
          label={t('downloads.storage.free')}
          value={storage.freeBytes === null ? MISSING : formatBytes(storage.freeBytes)}
          kind="free"
        />
      </dl>

      <p className="dsh-invest-downloads-storage-series" data-testid="downloads-storage-series">
        {t('downloads.storage.series', { total: series.total, indexed: series.indexed, unindexed: series.unindexed, wanted: series.wanted ?? 0 })}
        {' · '}
        {t('downloads.storage.cacheSeries', { count: cache.series })}
      </p>

      {focusMarket === undefined ? null : (
        <div className="dsh-invest-downloads-filter" data-testid="downloads-storage-filter">
          <span>{t('downloads.storage.filter', { market: `${focusMarket.venue} · ${focusMarket.marketType}` })}</span>
          {onClearFocus === undefined ? null : (
            <Button size="sm" variant="outline" data-action="storage-clear-filter" onClick={onClearFocus}>
              {t('downloads.storage.clearFilter')}
            </Button>
          )}
        </div>
      )}

      <div className="dsh-invest-downloads-storage-compaction" data-testid="downloads-storage-compaction">
        <p className="dsh-invest-downloads-storage-head">
          {t('downloads.storage.compaction', { count: candidates.length, size: formatBytes(candidateBytes) })}
        </p>
        {candidates.length === 0 ? (
          <p className="dsh-invest-downloads-storage-empty">{t('downloads.storage.compactionEmpty')}</p>
        ) : (
          <ul className="dsh-invest-downloads-storage-candidates">
            {candidates.map((candidate) => (
              <Candidate key={candidate.seriesId} t={t} candidate={candidate} onOpenSeries={onOpenSeries} />
            ))}
          </ul>
        )}
      </div>

      <div className="dsh-invest-downloads-storage-compaction">
        <p className="dsh-invest-downloads-storage-head">{t('downloads.storage.markets')}</p>
        {markets.length === 0 ? (
          <p className="dsh-invest-downloads-storage-empty">{t('downloads.storage.marketsEmpty')}</p>
        ) : (
          <ul className="dsh-invest-downloads-storage-candidates">
            {markets.map((market) => (
              <li key={`${market.venue}::${market.marketType}`}>
                <button
                  type="button"
                  className="dsh-invest-downloads-storage-market"
                  data-testid="downloads-storage-market"
                  data-market={`${market.venue}::${market.marketType}`}
                  disabled={onOpenCoverage === undefined}
                  onClick={() => { onOpenCoverage?.({ venue: market.venue, marketType: market.marketType }); }}
                >
                  <span className="dsh-invest-downloads-storage-market-head">
                    {market.venue} · {market.marketType}
                  </span>
                  <span className="dsh-invest-downloads-storage-market-sub">
                    {t('downloads.storage.marketBytes', {
                      series: market.series,
                      parts: formatBytes(market.bytes.parts),
                      tail: formatBytes(market.bytes.tail),
                      total: formatBytes(market.bytes.total),
                    })}
                  </span>
                  <span className="dsh-invest-downloads-storage-market-sub">
                    {t('downloads.storage.marketUnaccounted', {
                      parts: market.unknownParts,
                      series: market.unindexedSeries,
                    })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** 一项合计。 */
function Total({ label, value, kind }: { readonly label: string; readonly value: string; readonly kind: string }): ReactElement {
  return (
    <div className="dsh-invest-downloads-storage-total" data-bytes={kind}>
      <dt className="dsh-invest-downloads-storage-total-label">{label}</dt>
      <dd className="dsh-invest-downloads-storage-total-value">{value}</dd>
    </div>
  );
}

/** 一条待压实候选。 */
function Candidate({ t, candidate, onOpenSeries }: {
  readonly t: Translate;
  readonly candidate: CompactionCandidateView;
  readonly onOpenSeries?: (seriesId: string) => void;
}): ReactElement {
  return (
    <li>
      <button
        type="button"
        className="dsh-invest-downloads-storage-candidate"
        data-series-id={candidate.seriesId}
        disabled={onOpenSeries === undefined}
        onClick={() => { onOpenSeries?.(candidate.seriesId); }}
      >
        <span className="dsh-invest-downloads-storage-candidate-id" title={candidate.seriesId}>{candidate.seriesId}</span>
        <span className="dsh-invest-downloads-storage-candidate-size">
          {t('downloads.storage.candidate', {
            rows: candidate.tailRows,
            size: formatBytes(candidate.tailBytes),
          })}
        </span>
      </button>
    </li>
  );
}
