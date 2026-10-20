/**
 * `strategy.md` 编辑器。
 *
 * 保存前不做“看起来像策略”的校验 —— 正文是用户/Agent 的自由文本;只拒绝空文件和
 * host 返回的错误。保存成功后把新正文交回调用方,避免详情页显示旧内容。
 *
 * @module dsh-invest/client/components/strategy-editor
 */

import { useEffect, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { Translate } from '../i18n.ts';
import type { TradingApi } from '../trading-api.ts';

/** 入参。 */
export interface StrategyEditorProps {
  readonly t: Translate;
  readonly api: TradingApi;
  readonly strategyId: string;
  readonly onClose: () => void;
  readonly onSaved?: (markdown: string) => void;
}

/**
 * 编辑器弹窗。
 * @param props - 见 {@link StrategyEditorProps}。
 * @returns 对话框。
 */
export function StrategyEditor({ t, api, strategyId, onClose, onSaved }: StrategyEditorProps): ReactElement {
  const [markdown, setMarkdown] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (api.readStrategyDocument === undefined) { setLoading(false); return undefined; }
    let cancelled = false;
    void api.readStrategyDocument(strategyId).then((doc) => {
      if (!cancelled) { setMarkdown(doc.markdown); setLoading(false); }
    }).catch((caught: unknown) => {
      if (!cancelled) { setError(caught instanceof Error ? caught.message : String(caught)); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [api, strategyId]);

  async function save(): Promise<void> {
    /* v8 ignore next -- 保存按钮在没有 writer 时是 disabled。 */
    if (api.writeStrategyDocument === undefined) return;
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api.writeStrategyDocument(strategyId, markdown);
      onSaved?.(saved.markdown);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  /*
   * portal 到 body:交易页根开了 container-type,它因此成了 fixed 后代的包含块 ——
   * 留在树里,编辑器的遮罩只盖住侧栏那一栏。
   */
  return createPortal(
    <div className="dsh-invest-backtest-overlay" role="dialog" aria-modal="true" aria-label={t('trading.strategy.editTitle')}>
      <section className="dsh-invest-backtest-card dsh-invest-editor-card">
        <header>
          <h2>{t('trading.strategy.editTitle')}</h2>
          <button type="button" aria-label={t('trading.strategy.closeEditor')} onClick={onClose}><X size={12} aria-hidden="true" /></button>
        </header>
        {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
        {loading ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : (
          <textarea
            className="dsh-invest-editor-textarea"
            aria-label={t('trading.strategy.editTitle')}
            value={markdown}
            onChange={(event) => { setMarkdown(event.target.value); }}
            spellCheck={false}
          />
        )}
        <div className="dsh-invest-editor-actions">
          <button type="button" onClick={onClose}>{t('trading.strategy.cancel')}</button>
          <button type="button" disabled={busy || loading || markdown.trim() === '' || api.writeStrategyDocument === undefined} onClick={() => { void save(); }}>{t('trading.strategy.save')}</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
