/**
 * 指标库管理：列出来源、添加 JSON / Git 源、移除第三方源。
 *
 * 表单值留在组件里；失败时保留输入并显示原因。来源列表由上层刷新，组件不直接
 * 发请求，便于测试替换。
 *
 * @module dsh-invest/client/chart/indicator-picker/source-dialog
 */

import { useState, type ReactElement } from 'react';
import type { Translate } from '../../i18n.ts';
import type { LibrarySource } from './library.ts';

/** 添加来源的输入。 */
export interface SourceFormInput {
  readonly url: string;
  readonly path?: string;
  readonly ref?: string;
}

/** 管理弹窗依赖。 */
export interface SourceDialogProps {
  readonly sources: readonly LibrarySource[];
  readonly loading: boolean;
  readonly locale: 'zh' | 'en';
  readonly t: Translate;
  readonly close: () => void;
  readonly add: (input: SourceFormInput) => Promise<void>;
  readonly remove: (id: string) => Promise<void>;
}

/** 来源管理弹窗。 */
export function SourceDialog({ sources, loading, locale, t, close, add, remove }: SourceDialogProps): ReactElement {
  const [url, setUrl] = useState('');
  const [path, setPath] = useState('');
  const [ref, setRef] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (url.trim() === '') {
      setError(t('indicatorPicker.source.failed', { reason: t('indicatorPicker.source.url') }));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await add({
        url: url.trim(),
        ...(path.trim() === '' ? {} : { path: path.trim() }),
        ...(ref.trim() === '' ? {} : { ref: ref.trim() }),
      });
      setUrl('');
      setPath('');
      setRef('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const drop = async (id: string): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await remove(id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dsh-invest-source-backdrop">
      <div className="dsh-invest-source-dialog" role="dialog" aria-modal="true" aria-label={t('indicatorPicker.source.title')}>
        <div className="dsh-invest-source-head">
          <div>
            <h2>{t('indicatorPicker.source.title')}</h2>
            <p>{t('indicatorPicker.source.desc')}</p>
          </div>
          <button type="button" className="dsh-invest-indicator-close" onClick={close} aria-label={t('indicatorPicker.close')}>×</button>
        </div>
        <div className="dsh-invest-source-body">
          <ul className="dsh-invest-source-list" aria-label={t('indicatorPicker.source.title')}>
            {loading ? <li className="dsh-invest-source-row">{t('indicatorPicker.loading.library')}</li> : null}
            {sources.map((source) => (
              <li className="dsh-invest-source-row" key={source.id}>
                <span className="dsh-invest-source-mark">{source.kind === 'official' ? '官' : '库'}</span>
                <span className="dsh-invest-source-main">
                  <b>
                    {source.kind === 'official'
                      ? t('indicatorPicker.source.officialLibrary')
                      : ((locale === 'en' ? source.title.en : source.title.zh) || source.slug)}
                    <span className="dsh-invest-source-badge">
                      {source.kind === 'official' ? t('indicatorPicker.source.builtin') : t('indicatorPicker.source.trusted')}
                    </span>
                  </b>
                  <small>{source.url || source.slug}</small>
                  {source.lastError === undefined ? null : <span className="dsh-invest-source-error">{source.lastError}</span>}
                </span>
                {source.kind === 'official' ? null : (
                  <button type="button" className="dsh-invest-source-remove" aria-label={`${t('indicatorPicker.source.remove')} ${source.slug}`} onClick={() => { void drop(source.id); }}>
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
          <form className="dsh-invest-source-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            <label className="dsh-invest-source-field">
              {t('indicatorPicker.source.url')}
              <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/indicators/index.json" spellCheck={false} />
            </label>
            <label className="dsh-invest-source-field">
              {t('indicatorPicker.source.path')}
              <input value={path} onChange={(event) => setPath(event.target.value)} placeholder="index.json" spellCheck={false} />
            </label>
            <label className="dsh-invest-source-field">
              {t('indicatorPicker.source.ref')}
              <input value={ref} onChange={(event) => setRef(event.target.value)} placeholder="main" spellCheck={false} />
            </label>
            <div className="dsh-invest-source-actions">
              <button type="submit" disabled={busy}>{busy ? t('indicatorPicker.adding') : t('indicatorPicker.source.submit')}</button>
            </div>
          </form>
          {error === undefined ? null : <p className="dsh-invest-source-error-text" role="alert">{error}</p>}
          <p className="dsh-invest-source-notice">{t('indicatorPicker.source.trust')}</p>
        </div>
      </div>
    </div>
  );
}
