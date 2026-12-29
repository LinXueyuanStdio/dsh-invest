import { useEffect, useState } from 'react';
import { createTradingApi } from '../trading-api.ts';
import type { Translate } from '../i18n.ts';

/** Only the executor header identifies a workspace document. External names are opaque. */
export function SessionStrategyDocument({ strategyId, t }: { strategyId: string; t: Translate }) {
  const [open, setOpen] = useState(false);
  const [document, setDocument] = useState<{ markdown: string } | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let closed = false;
    setDocument(undefined);
    async function load() {
      const api = createTradingApi();
      // The editor's document endpoint initializes missing files. An inspection must not do that.
      const listing = await api.readStrategyFiles?.(strategyId);
      if (closed || !listing?.files.some(file => file.kind === 'file' && file.name === 'strategy.md')) return null;
      return (await api.readStrategyDocument?.(strategyId)) ?? null;
    }
    void load().then(
      content => { if (!closed) setDocument(content); },
      () => { if (!closed) setDocument(null); },
    );
    return () => { closed = true; };
  }, [open, strategyId, attempt]);

  return (
    <details data-session-document="" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <b>{t('executor.document.title')}</b>
        <span>{strategyId}</span>
        <code>strategy.md</code>
      </summary>
      {open && (document === undefined ? <p role="status">{t('trading.files.loading')}</p> :
        document === null ? <p>{t('executor.document.missing')} <button type="button"
          onClick={() => setAttempt(value => value + 1)}>{t('retry')}</button></p> :
          <pre>{document.markdown || t('executor.document.empty')}</pre>)}
    </details>
  );
}
