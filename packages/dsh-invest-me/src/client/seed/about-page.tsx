/**
 * @module dsh-invest-me/client/seed/about-page
 */

import { useCallback, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { ArrowUpRight, BookOpen, CodeXml, History, MessageCircle, Tag } from 'lucide-react';
import { PageHeader } from 'dsh-invest/client';
import type {
  InvestUpdateFace,
  InvestUpdateState,
  PageRenderProps,
  UpdateChannel,
} from 'dsh-invest/client/service';
import { MeField, MePageContent } from '../components/page-frame.tsx';
import { AboutCoast } from '../components/about-coast.tsx';
import type { Translate } from '../i18n.ts';
import { useValue } from '../hooks.ts';
import type { ValueStore } from '../store.ts';
import { useCopy } from './use-copy.ts';
import {
  ME_AUTHOR,
  ME_CHANGELOG,
  ME_GITHUB,
  ME_HOME,
  ME_ISSUES,
  ME_LICENSE,
  ME_LICENSE_URL,
  ME_RELEASES,
  ME_SETTINGS_FILE,
} from '../about.ts';

const LINKS = [
  [ME_HOME, 'page.about.website', BookOpen],
  [ME_GITHUB, 'page.about.github', CodeXml],
  [ME_RELEASES, 'page.about.release', Tag],
  [ME_CHANGELOG, 'page.about.changelog', History],
  [ME_ISSUES, 'page.about.issues', MessageCircle],
] as const;

function phaseText(state: InvestUpdateState, t: Translate): string {
  const check = state.check?.check;
  if (state.channelSwitching) return t('page.about.channelBusy');
  switch (state.phase) {
    case 'checking': return t('page.about.state.checking');
    case 'updating': return t(state.step ? `page.about.step.${state.step}` : 'page.about.state.updating');
    case 'restart-required':
      return state.receipt ? t('page.about.restart', { version: state.receipt.to }) : t('page.about.state.restartRequired');
    case 'error': return t('page.about.state.error');
    case 'failed':
      return t(state.receipt?.outcome === 'cancelled' ? 'page.about.cancelled' : 'page.about.state.failed');
    case 'idle':
      return state.receipt?.outcome === 'applied'
        ? t('page.about.applied', { version: state.receipt.to })
        : t('page.about.state.idle');
  }
  if (state.check?.channel !== state.channel) return t('page.about.state.idle');
  switch (check?.state) {
    case 'available': return t('page.about.state.available', { version: check.latest });
    case 'up-to-date': return t('page.about.state.upToDate');
    case 'blocked': return check.required
      ? t('page.about.requires', { version: check.latest, required: check.required })
      : t('page.about.state.blocked');
    case 'unavailable': return t('page.about.state.unavailable');
    default: return t('page.about.state.idle');
  }
}

function UpdateSection({ update, state, t }: {
  readonly update: InvestUpdateFace;
  readonly state: InvestUpdateState;
  readonly t: Translate;
}): ReactElement {
  // 检查和切换通道时 store 保留上次结果。确认只对打开时那份快照有效。
  const [confirmation, setConfirmation] = useState<InvestUpdateState>();
  const restoreFocus = useRef(false);
  const check = state.check?.check;
  const current = state.channel === state.check?.channel;
  const busy = state.phase === 'checking' || state.phase === 'updating' || state.channelSwitching;
  const available = current && check?.state === 'available' && !busy
    && (state.phase === 'available' || state.phase === 'failed') ? check : undefined;
  const confirming = confirmation === state && available !== undefined && state.allowed;
  const candidate = state.channel === 'next';
  const failure = state.phase === 'failed' ? state.receipt?.message ?? state.failure
    : state.phase === 'error' ? state.failure ?? (check?.state === 'error' ? check.message : undefined)
    : undefined;
  const checkedAt = current && state.check && state.check.checkedAt > 0
    ? new Date(state.check.checkedAt) : undefined;
  const restart = state.phase === 'restart-required';
  const unavailable = current && state.phase === 'unavailable';

  // 未读回执会让 store 保持上次安装的阶段，主动重查前先收起回执。
  function recheck(channel?: UpdateChannel): void {
    if (state.receipt) update.dismiss();
    if (channel) void update.setChannel(channel);
    else void update.check({ force: true });
  }

  return (
    <section className="dsh-invest-me-about-update" aria-label={t('page.about.update')}>
      <div className="dsh-invest-me-about-row">
        <div className="dsh-invest-me-about-status" role="status" data-phase={state.phase}>
          <strong>{phaseText(state, t)}</strong>
          {failure && <span>{failure}</span>}
          {available && !state.allowed && <span>{t('page.about.updatePermission')}</span>}
          {checkedAt && Number.isFinite(checkedAt.getTime()) && !busy && !restart && !unavailable && !failure && (
            <time dateTime={checkedAt.toISOString()}>
              {t('page.about.checkedAt', { time: checkedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })}
            </time>
          )}
        </div>
        {!unavailable && !restart && !confirming && (
          <div className="dsh-invest-me-actions">
            <Button variant="outline" disabled={busy} onClick={() => recheck()}>
              {t('page.about.check')}
            </Button>
            {available && state.allowed && (
              <Button variant="primary" ref={button => {
                if (button && restoreFocus.current) {
                  restoreFocus.current = false;
                  button.focus();
                }
              }}
                onClick={() => setConfirmation(state)}>
                {state.phase === 'failed' ? t('page.about.retryUpdate')
                  : t(candidate ? 'page.about.updateNowNext' : 'page.about.updateNow', { version: available.latest })}
              </Button>
            )}
          </div>
        )}
      </div>
      {confirming && available && (
        <div className="dsh-invest-me-confirm">
          <span>{t(candidate ? 'page.about.updateConfirmNext' : 'page.about.updateConfirm',
            { from: available.bundle.installed, to: available.latest })}</span>
          <div className="dsh-invest-me-actions">
            <Button variant="outline" autoFocus onClick={() => {
              restoreFocus.current = true;
              setConfirmation(undefined);
            }}>
              {t('page.about.updateCancel')}
            </Button>
            <Button variant="primary" onClick={() => {
              setConfirmation(undefined);
              if (update.getSnapshot() === state) void update.start();
            }}>{t('page.about.updateConfirmAction')}</Button>
          </div>
        </div>
      )}
      {!unavailable && (
        <div className="dsh-invest-me-about-row">
          <span>{t('page.about.channel')}</span>
          <div className="dsh-invest-me-channel" role="group" aria-label={t('page.about.channel')}>
            {(['latest', 'next'] as const).map(channel => (
              <button key={channel} type="button" className="dsh-invest-me-channel-button"
                aria-pressed={state.channel === channel}
                disabled={!state.channelWritable || busy || restart || confirming}
                onClick={() => { if (channel !== state.channel) recheck(channel); }}>
                {channel}
              </button>
            ))}
          </div>
        </div>
      )}
      {state.channelFailure !== undefined && (
        <p className="dsh-invest-me-error" role="alert">{t('page.about.channelFailed')}</p>
      )}
    </section>
  );
}

function AboutBody({ update, t }: {
  readonly update: InvestUpdateFace | undefined;
  readonly t: Translate;
}): ReactElement {
  const subscribe = useCallback(
    (listener: () => void) => update?.subscribe(listener) ?? (() => undefined), [update],
  );
  const getSnapshot = useCallback(() => update?.getSnapshot(), [update]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const check = state?.check?.check;
  const bundle = check && 'bundle' in check ? check.bundle : undefined;
  const installed = state?.receipt?.outcome === 'applied' ? state.receipt.to : bundle?.installed;
  const clipboard = useCopy();

  return (
    <div className="dsh-invest-me-body dsh-invest-me-about">
      <div className="dsh-invest-me-about-hero">
        <AboutCoast />
        <div className="dsh-invest-me-about-name">
          <h2>DSH <em>Invest</em></h2>
          <b>{bundle?.name ?? state?.receipt?.bundle ?? 'dsh-invest'}</b>
          <span>{installed ? `v${installed}` : '—'}</span>
        </div>
      </div>
      {update && state
        ? <UpdateSection update={update} state={state} t={t} />
        : <p className="dsh-invest-me-note">{t('page.about.unavailable')}</p>}
      <section className="dsh-invest-me-about-section">
        <h2>{t('page.about.info')}</h2>
        <MeField label={t('page.about.author')}>
          <a className="dsh-invest-me-link" href={ME_AUTHOR.url} target="_blank" rel="noreferrer">{ME_AUTHOR.name}</a>
        </MeField>
        <MeField label={t('page.about.license')}>
          <a className="dsh-invest-me-link" href={ME_LICENSE_URL} target="_blank" rel="noreferrer">{ME_LICENSE}</a>
        </MeField>
        <MeField label={t('page.about.settingsFile')} action={
          <Button variant="outline" size="sm" onClick={() => clipboard.copy('settings', ME_SETTINGS_FILE)}>
            {t(clipboard.state.copied ? 'page.diagnostics.copiedPath' : 'page.diagnostics.copyPath')}
          </Button>
        }>
          <code className="dsh-invest-me-code">{ME_SETTINGS_FILE}</code>
          {clipboard.state.failed && <span role="alert" className="dsh-invest-me-error">{t('page.diagnostics.failed')}</span>}
        </MeField>
      </section>
      <section className="dsh-invest-me-about-section">
        <h2>{t('page.about.links')}</h2>
        <div className="dsh-invest-me-about-links">
          {LINKS.map(([href, key, Icon]) => (
            <a key={key} href={href} target="_blank" rel="noreferrer">
              <Icon size={16} strokeWidth={1.7} aria-hidden />
              {t(key)}<ArrowUpRight size={13} aria-hidden />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}

/** 更新服务可能晚于页面注册。 */
export function createAboutPage(
  updateStore: ValueStore<InvestUpdateFace | undefined>,
  t: Translate,
): (props: PageRenderProps<Record<string, never>>) => ReactElement {
  return function AboutPage({ back, t: coreT }: PageRenderProps<Record<string, never>>): ReactElement {
    const update = useValue(updateStore);
    return (
      <MePageContent>
        <PageHeader title={t('page.about.title')} back={back} t={coreT} />
        <AboutBody update={update} t={t} />
      </MePageContent>
    );
  };
}
