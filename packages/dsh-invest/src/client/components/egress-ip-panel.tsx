/**
 * 宿主出口 IP 面板。
 *
 * Binance 的 API Key 白名单要填这个地址;它同时是「代理到底有没有生效」最直观的
 * 证据 —— 开了代理后 IP 变了,说明请求确实从代理出去。
 *
 * @module dsh-invest/client/components/egress-ip-panel
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import type { Translate } from '../i18n.ts';
import type { TradingApi } from '../trading-api.ts';

/** 入参。 */
export interface EgressIpPanelProps {
  readonly t: Translate;
  readonly api?: TradingApi;
}

/**
 * 出口 IP 面板。
 * @param props - 见 {@link EgressIpPanelProps}。
 * @returns IP、复制与重试。
 */
export function EgressIpPanel({ t, api }: EgressIpPanelProps): ReactElement {
  const [ip, setIp] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const probe = useCallback(async (): Promise<void> => {
    if (api === undefined) { setLoading(false); return; }
    setLoading(true);
    try {
      const result = await api.egressIp();
      setIp(result.ip);
    } catch {
      setIp(undefined);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void probe(); }, [probe]);

  async function copy(): Promise<void> {
    if (ip === undefined) return;
    try {
      await navigator.clipboard.writeText(ip);
    } catch {
      const area = document.createElement('textarea');
      area.value = ip;
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => { setCopied(false); }, 2000);
  }

  return (
    <div className="dsh-invest-connect-ip">
      <div className="dsh-invest-connect-ip-head">
        <span className="dsh-invest-connect-section">{t('trading.connect.ipTitle')}</span>
        <button type="button" className="dsh-invest-connect-ip-refresh" aria-label={t('trading.connect.retry')} onClick={() => { void probe(); }} disabled={loading}>
          <RefreshCw size={12} aria-hidden="true" />
        </button>
      </div>
      {loading ? <p className="dsh-invest-connect-ip-note">{t('trading.connect.ipLoading')}</p> : null}
      {!loading && ip === undefined ? (
        <p className="dsh-invest-connect-ip-note">{t('trading.connect.ipUnavailable')} <button type="button" className="dsh-invest-connect-ip-link" onClick={() => { void probe(); }}>{t('trading.connect.retry')}</button></p>
      ) : null}
      {ip === undefined ? null : (
        <div className="dsh-invest-connect-ip-row">
          <code>{ip}</code>
          <button type="button" className="dsh-invest-connect-copy" onClick={() => { void copy(); }} aria-label={t('trading.connect.copyIp')}>
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? t('trading.connect.copied') : t('trading.connect.copyIp')}
          </button>
        </div>
      )}
      <p className="dsh-invest-connect-ip-hint">{t('trading.connect.ipHint')}</p>
    </div>
  );
}
