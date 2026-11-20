/**
 * 「当前出口 IP」一小块：交易所申请 API Key 时要填进 IP 白名单的地址。
 *
 * 它是**宿主**的出口，不是浏览器的，所以只能问 host；探测目标写死在 host 侧
 * （`host/trading/egress.ts`），这里只决定「从哪出去」。同一个表单里换了出站代理，
 * 这个地址就会变，所以探测跟着 `egress` 走，而不是一次算完一直显示。
 *
 * 失败不编 IP：只给一句可重试的说明。IP 探测依赖外部回显服务，失败是常态之一。
 *
 * @module dsh-invest/client/components/egress-ip
 */

import { useEffect, useState, type ReactElement } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { describeError } from '../../shared/errors.ts';
import type { EgressIpQuery, TradingApi } from '../trading-api.ts';
import type { Translate } from '../i18n.ts';

/** 入参。 */
export interface EgressIpRowProps {
  readonly t: Translate;
  /** 旧 host 没有 `egressIp` 时整块不渲染，而不是画一个永远失败的按钮。 */
  readonly api?: TradingApi;
  /** 这次连接会走的出站路径；缺省跟随全局代理。 */
  readonly egress?: EgressIpQuery;
}

/** 一块自己的状态机：探测中 / 有 IP / 失败 / 等专用代理地址。 */
type EgressState =
  | { readonly kind: 'probing' }
  | { readonly kind: 'done'; readonly ip: string }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'pending' };

/** 复制按钮的短暂反馈。 */
type CopyState = 'idle' | 'copied' | 'failed';

/** 专用代理地址是逐字输入的：停手后再探，免得每敲一个字符就出一次网。 */
const CUSTOM_PROXY_SETTLE_MS = 400;

/**
 * 当前出口 IP。
 * @param props - 见 {@link EgressIpRowProps}。
 * @returns 一小块探测结果；宿主没有这个能力时 null。
 */
export function EgressIpRow({ t, api, egress }: EgressIpRowProps): ReactElement | null {
  const mode = egress?.mode ?? 'global';
  const url = (egress?.url ?? '').trim();
  const probe = api?.egressIp;
  const [state, setState] = useState<EgressState>({ kind: 'probing' });
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (probe === undefined) return undefined;
    if (mode === 'custom' && url === '') {
      setState({ kind: 'pending' });
      return undefined;
    }
    let cancelled = false;
    setState({ kind: 'probing' });
    setCopyState('idle');
    const run = async (): Promise<void> => {
      try {
        const result = await probe(mode === 'custom' ? { mode, url } : { mode });
        if (!cancelled) setState({ kind: 'done', ip: result.ip });
      } catch (failure) {
        if (!cancelled) setState({ kind: 'failed', message: describeError(failure) });
      }
    };
    const timer = mode === 'custom' ? setTimeout(() => { void run(); }, CUSTOM_PROXY_SETTLE_MS) : undefined;
    if (timer === undefined) void run();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [probe, mode, url, nonce]);

  useEffect(() => {
    if (copyState === 'idle') return undefined;
    const timer = setTimeout(() => { setCopyState('idle'); }, 2000);
    return () => { clearTimeout(timer); };
  }, [copyState]);

  if (probe === undefined) return null;

  function copy(ip: string): void {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) { setCopyState('failed'); return; }
    void clipboard.writeText(ip).then(() => { setCopyState('copied'); }, () => { setCopyState('failed'); });
  }

  function retry(): void {
    setNonce((current) => current + 1);
  }

  return (
    <div className="dsh-invest-connect-ip" data-testid="egress-ip" data-state={state.kind}>
      <div className="dsh-invest-connect-ip-head">
        <span className="dsh-invest-connect-section">{t('trading.connect.ipTitle')}</span>
        <button
          type="button"
          className="dsh-invest-connect-ip-refresh"
          aria-label={t('trading.connect.retry')}
          disabled={state.kind === 'probing'}
          onClick={retry}
        >
          <RefreshCw size={12} className={state.kind === 'probing' ? 'dsh-invest-exchange-spin' : undefined} aria-hidden="true" />
        </button>
      </div>
      {state.kind === 'probing' ? <p className="dsh-invest-connect-ip-note">{t('trading.connect.ipLoading')}</p> : null}
      {state.kind === 'pending' ? <p className="dsh-invest-connect-ip-note">{t('trading.connect.ipPending')}</p> : null}
      {state.kind === 'failed' ? (
        <p className="dsh-invest-connect-ip-note" role="status" title={state.message}>
          {t('trading.connect.ipUnavailable')}{' '}
          <button type="button" className="dsh-invest-connect-ip-link" onClick={retry}>{t('trading.connect.retry')}</button>
        </p>
      ) : null}
      {state.kind !== 'done' ? null : (
        <>
          <div className="dsh-invest-connect-ip-row">
            <code data-testid="egress-ip-value">{state.ip}</code>
            <button
              type="button"
              className="dsh-invest-connect-copy"
              aria-label={t('trading.connect.copyIp')}
              onClick={() => { copy(state.ip); }}
            >
              {copyState === 'copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              {copyState === 'copied'
                ? t('trading.connect.copied')
                : copyState === 'failed' ? t('trading.connect.copyFailed') : t('trading.connect.copyIp')}
            </button>
          </div>
          <p className="dsh-invest-connect-ip-hint">{t('trading.connect.ipHint')}</p>
        </>
      )}
    </div>
  );
}
