/**
 * 资产页的告警区:读取失败、宿主的逐条 failures、页级对账残差。
 *
 * 对账从组合体底部升到这里:它是「账户对不上」的判断,不该藏在某个组合的展开体里。
 *
 * @module dsh-invest-asset/client/components/warnings
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { AssetFailure, AssetReadResult } from '../api.ts';
import { formatQty } from '../format.ts';
import type { Translate } from '../i18n.ts';
import type { AssetReconRow } from '../model.ts';
import { toneClass } from './shared.tsx';

/** 读取失败。 */
export type AssetError = Extract<AssetReadResult, { ok: false }>;

/** 对账残差只是警告,显示这么久后自动消失。 */
export const RECON_TTL_MS = 30_000;

/** 失败横幅 props。 */
export interface ErrorBannerProps {
  readonly error: AssetError;
  /** 还有旧数据:说明下面显示的可能已过期。 */
  readonly stale: boolean;
  readonly t: Translate;
  readonly onRetry: () => void;
}

/**
 * 读取失败横幅。
 * @param props - 见 {@link ErrorBannerProps}。
 * @returns 横幅。
 */
export function ErrorBanner(props: ErrorBannerProps): ReactElement {
  const { error, stale, t, onRetry } = props;
  return (
    <div className="dsh-invest-asset-banner is-error" role="alert">
      <div className="dsh-invest-asset-banner-main">
        <div className="dsh-invest-asset-banner-title">{t('asset.error.title')}</div>
        <div className="dsh-invest-asset-banner-hint">
          {stale
            ? `${error.message} ${t('asset.error.stale')}`
            : `${error.message} · ${t('asset.error.code', { code: error.code })}`}
        </div>
      </div>
      {error.retryable ? (
        <button type="button" className="dsh-invest-asset-inline-button" onClick={onRetry}>
          {t('asset.retry')}
        </button>
      ) : null}
    </div>
  );
}

/** 宿主 failures props。 */
export interface FailureListProps {
  readonly failures: readonly AssetFailure[];
  readonly t: Translate;
}

/**
 * 宿主逐条 failures。
 * @param props - 见 {@link FailureListProps}。
 * @returns 列表;没有失败时 null。
 */
export function FailureList(props: FailureListProps): ReactElement | null {
  const { failures, t } = props;
  if (failures.length === 0) return null;
  return (
    <section className="dsh-invest-asset-failures" aria-label={t('asset.failures.title', { n: failures.length })}>
      <div className="dsh-invest-asset-banner-title">
        {t('asset.failures.title', { n: failures.length })}
      </div>
      <ul className="dsh-invest-asset-failure-list">
        {failures.map((failure) => (
          <li className="dsh-invest-asset-failure-item" key={failure.id}>
            <span className="dsh-invest-asset-failure-id">{failure.id}</span>
            <span>{failure.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 对账倒计时:回调只走 ref,父组件重渲染不会重置计时器。 */
function useRemainingSec(expiresAt: number, onExpire: () => void): number {
  const remainingOf = (): number => Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
  const [remaining, setRemaining] = useState(remainingOf);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;
  useEffect(() => {
    const tick = (): void => {
      const next = remainingOf();
      setRemaining(next);
      if (next === 0) expireRef.current();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => { clearInterval(timer); };
  }, [expiresAt]);
  return remaining;
}

/** 对账残差 props。 */
export interface ReconciliationProps {
  readonly rows: readonly AssetReconRow[];
  /** 多于一个账户时才画账户列。 */
  readonly showPortfolio: boolean;
  /** 自动消失的时刻(epoch ms);到点后由父组件停止渲染。 */
  readonly expiresAt: number;
  readonly onExpire: () => void;
  readonly onDismiss: () => void;
  readonly t: Translate;
}

/**
 * 页级对账残差。
 * @param props - 见 {@link ReconciliationProps}。
 * @returns 块;没有差额行时 null。
 */
export function Reconciliation(props: ReconciliationProps): ReactElement | null {
  const { rows, showPortfolio, expiresAt, onExpire, onDismiss, t } = props;
  const remaining = useRemainingSec(expiresAt, onExpire);
  if (rows.length === 0) return null;
  return (
    <section
      className="dsh-invest-asset-recon"
      aria-label={t('asset.recon.title', { n: rows.length })}
    >
      <div className="dsh-invest-asset-recon-head">
        <AlertTriangle size={13} aria-hidden="true" />
        <span className="dsh-invest-asset-recon-title">{t('asset.recon.title', { n: rows.length })}</span>
        <span className="dsh-invest-asset-recon-expiry">{t('asset.recon.expires', { sec: remaining })}</span>
        <button
          type="button"
          className="dsh-invest-asset-recon-dismiss"
          aria-label={t('asset.recon.dismiss')}
          title={t('asset.recon.dismiss')}
          onClick={onDismiss}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      <p className="dsh-invest-asset-recon-hint">{t('asset.recon.hint')}</p>
      <table className="dsh-invest-asset-recon-table">
        <thead>
          <tr>
            {showPortfolio ? <th>{t('asset.recon.portfolio')}</th> : null}
            <th>{t('asset.recon.instrument')}</th>
            <th className="dsh-invest-asset-num">{t('asset.recon.ours')}</th>
            <th className="dsh-invest-asset-num">{t('asset.recon.venue')}</th>
            <th className="dsh-invest-asset-num">{t('asset.recon.diff')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.portfolioId}/${row.instrumentId}`}>
              {showPortfolio ? <td>{row.portfolioLabel}</td> : null}
              <td className="dsh-invest-asset-symbol">{row.instrumentId}</td>
              <td className="dsh-invest-asset-num">{formatQty(row.oursQty)}</td>
              <td className="dsh-invest-asset-num">{formatQty(row.venueQty)}</td>
              <td className={`dsh-invest-asset-num ${toneClass(row.diffQty)}`}>{formatQty(row.diffQty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
