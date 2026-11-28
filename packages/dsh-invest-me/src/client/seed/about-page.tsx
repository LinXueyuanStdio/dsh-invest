/**
 * 「更新与关于」二级页。
 *
 * 只读:版本、通道、检查结论,以及一次手动检查。安装仍归宿主的「设置 → 关于」——
 * 那条链带确认、进度与重启提示,不在导航面里再写一份。
 *
 * @module dsh-invest-me/client/seed/about-page
 */

import { createElement, Fragment, useSyncExternalStore, type ReactElement } from 'react';
import { PageHeader } from 'dsh-invest/client';
import type {
  InvestUpdateCheck,
  InvestUpdateFace,
  InvestUpdateState,
  PageRenderProps,
} from 'dsh-invest/client/service';
import { MeField, MePageContent } from '../components/page-frame.tsx';
import type { Translate } from '../i18n.ts';
import { useValue } from '../hooks.ts';
import type { ValueStore } from '../store.ts';

/** 从检查结论里取已装版本。 */
function installedOf(check: InvestUpdateCheck | undefined): string | undefined {
  if (check === undefined) return undefined;
  switch (check.state) {
    case 'available':
    case 'up-to-date':
    case 'blocked':
      return check.bundle.installed;
    case 'error':
      return check.bundle?.installed;
    default:
      return undefined;
  }
}

/** 阶段 → 一行文案。 */
function phaseText(state: InvestUpdateState, t: Translate): string {
  switch (state.phase) {
    case 'available': {
      const check = state.check?.check;
      const version = check !== undefined && check.state === 'available' ? check.latest : '';
      return t('page.about.state.available', { version });
    }
    case 'up-to-date': return t('page.about.state.upToDate');
    case 'checking': return t('page.about.state.checking');
    case 'updating': return t('page.about.state.updating');
    case 'restart-required': return t('page.about.state.restartRequired');
    case 'blocked': return t('page.about.state.blocked');
    case 'unavailable': return t('page.about.state.unavailable');
    case 'error': return t('page.about.state.error');
    case 'failed': return t('page.about.state.failed');
    case 'idle':
    default: return t('page.about.state.idle');
  }
}

/** 有更新面时的那一半(订阅要一直挂,不能按状态分支)。 */
function AboutBody(props: {
  readonly update: InvestUpdateFace;
  readonly t: Translate;
}): ReactElement {
  const { update, t } = props;
  const state = useSyncExternalStore(
    (listener) => update.subscribe(listener),
    () => update.getSnapshot(),
    () => update.getSnapshot(),
  );
  const check = state.check?.check;
  const installed = installedOf(check);
  const busy = state.phase === 'checking' || state.phase === 'updating' || state.channelSwitching;
  return createElement(
    Fragment,
    null,
    createElement(MeField, { label: t('page.about.version') }, installed ?? t('page.about.unknown')),
    createElement(MeField, { label: t('page.about.channel') }, state.channel),
    createElement(MeField, {
      label: t('page.about.status'),
      action: createElement('button', {
        type: 'button',
        className: 'dsh-invest-me-button',
        disabled: busy,
        onClick: () => { void update.check({ force: true }); },
      }, busy ? t('page.about.checking') : t('page.about.check')),
    }, createElement('span', { role: 'status' }, phaseText(state, t))),
    createElement('p', { className: 'dsh-invest-me-note' }, t('page.about.note')),
  );
}

/**
 * 造「更新与关于」页面。
 * @param updateStore - 更新面的晚到持有者。
 * @param t - 当前语言的翻译函数。
 * @returns 页面组件。
 */
export function createAboutPage(
  updateStore: ValueStore<InvestUpdateFace | undefined>,
  t: Translate,
): (props: PageRenderProps<Record<string, never>>) => ReactElement {
  return function AboutPage({ back, t: coreT }: PageRenderProps<Record<string, never>>): ReactElement {
    const update = useValue(updateStore);
    return createElement(
      MePageContent,
      null,
      createElement(PageHeader, { title: t('page.about.title'), back, t: coreT }),
      createElement(
        'div',
        { className: 'dsh-invest-me-body' },
        update === undefined
          ? createElement('p', { className: 'dsh-invest-me-note' }, t('page.about.unavailable'))
          : createElement(AboutBody, { update, t }),
      ),
    );
  };
}
