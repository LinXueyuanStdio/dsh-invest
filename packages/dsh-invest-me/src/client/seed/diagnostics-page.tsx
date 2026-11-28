/**
 * 「诊断与日志」二级页。
 *
 * 读一次 `/dsh-invest/health`(只读、loopback),把版本/构建时间/存储状态与日志
 * 位置摆出来,并允许复制成一段可粘贴的诊断文本。健康检查失败是可重试的读失败,
 * 不是空白。
 *
 * @module dsh-invest-me/client/seed/diagnostics-page
 */

import { createElement, useEffect, useState, type ReactElement } from 'react';
import { PageHeader } from 'dsh-invest/client';
import type { PageRenderProps } from 'dsh-invest/client/service';
import { MeField, MePageContent } from '../components/page-frame.tsx';
import type { Translate } from '../i18n.ts';
import type { MeWorkspacePageParams } from './data-page.tsx';
import { useCopy } from './use-copy.ts';

/** `/health` 里本页用到的字段。 */
interface HealthBody {
  readonly ok?: boolean;
  readonly name?: string;
  readonly version?: string;
  readonly build?: string;
  readonly storage?: { readonly state?: string };
}

/** 一次读取的状态。 */
type HealthState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly body: HealthBody }
  | { readonly kind: 'error' };

/** 读取时限:挂住的请求要变成一次可重试的失败说明。 */
const HEALTH_TIMEOUT_MS = 8_000;

/** 存储状态只取 state 字段。 */
function storageStateOf(body: HealthBody): string | undefined {
  const state = body.storage?.state;
  return typeof state === 'string' && state.trim() !== '' ? state : undefined;
}

/** 文本字段。 */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * 造「诊断与日志」页面。
 * @param t - 当前语言的翻译函数。
 * @returns 页面组件。
 */
export function createDiagnosticsPage(
  t: Translate,
): (props: PageRenderProps<MeWorkspacePageParams>) => ReactElement {
  return function DiagnosticsPage({ params, back, locale, t: coreT }: PageRenderProps<MeWorkspacePageParams>): ReactElement {
    const [state, setState] = useState<HealthState>({ kind: 'loading' });
    const [reload, setReload] = useState(0);
    const { state: copy, copy: onCopy } = useCopy();

    useEffect(() => {
      const controller = new AbortController();
      const timer = setTimeout(() => { controller.abort(); }, HEALTH_TIMEOUT_MS);
      setState({ kind: 'loading' });
      void (async () => {
        try {
          const response = await fetch('/dsh-invest/health', {
            method: 'GET',
            headers: { accept: 'application/json' },
            signal: controller.signal,
          });
          if (!response.ok) throw new Error(`health-http-${String(response.status)}`);
          const body = await response.json() as unknown;
          if (typeof body !== 'object' || body === null || Array.isArray(body)) {
            throw new Error('health-shape');
          }
          if (controller.signal.aborted) return;
          setState({ kind: 'ready', body: body as HealthBody });
        } catch {
          if (controller.signal.aborted) return;
          setState({ kind: 'error' });
        } finally {
          clearTimeout(timer);
        }
      })();
      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    }, [reload]);

    const workspace = params.workspace;
    const base = workspace === undefined || workspace.trim() === ''
      ? undefined
      : workspace.replace(/[\\/]+$/, '');
    const clientLog = base === undefined ? undefined : `${base}/.dsh/invest/client.log`;
    const hostLogs = '$DSH_HOME/invest/logs';
    const body = state.kind === 'ready' ? state.body : undefined;
    const ok = body?.ok === true;
    const version = textOf(body?.version);
    const build = textOf(body?.build);
    const storage = body === undefined ? undefined : storageStateOf(body);

    const diagnostics = (): string => [
      'dsh-invest diagnostics',
      `ok: ${body === undefined ? 'unknown' : String(body.ok === true)}`,
      `plugin: ${textOf(body?.name) ?? 'dsh-invest'}@${version ?? 'unknown'}`,
      `build: ${build ?? 'unknown'}`,
      `storage: ${storage ?? 'unknown'}`,
      `locale: ${locale ?? 'unknown'}`,
      `client log: ${clientLog ?? 'unknown'}`,
      `host logs: ${hostLogs}`,
    ].join('\n');

    return createElement(
      MePageContent,
      null,
      createElement(PageHeader, { title: t('page.diagnostics.title'), back, t: coreT }),
      createElement(
        'div',
        { className: 'dsh-invest-me-body' },
        state.kind === 'loading'
        ? createElement('p', { className: 'dsh-invest-me-loading', role: 'status' }, t('page.diagnostics.loading'))
        : state.kind === 'error'
          ? createElement(
              'div',
              { className: 'dsh-invest-me-status-row', 'data-state': 'error' },
              createElement('span', { className: 'dsh-invest-me-status-dot', 'aria-hidden': 'true' }),
              createElement('span', { role: 'status' }, t('page.diagnostics.healthFailed')),
              createElement('button', {
                type: 'button',
                className: 'dsh-invest-me-button',
                onClick: () => { setReload((value) => value + 1); },
              }, t('page.diagnostics.retry')),
            )
          : createElement(
              'div',
              { className: 'dsh-invest-me-status-row', 'data-state': ok ? 'ok' : 'error' },
              createElement('span', { className: 'dsh-invest-me-status-dot', 'aria-hidden': 'true' }),
              createElement('span', null, `${t('page.diagnostics.health')}: ${ok ? t('page.diagnostics.healthOk') : t('page.diagnostics.healthFailed')}`),
            ),
      body === undefined ? null : createElement(MeField, { label: t('page.diagnostics.version') }, version ?? t('page.about.unknown')),
      body === undefined ? null : createElement(MeField, { label: t('page.diagnostics.build') }, build ?? t('page.about.unknown')),
      storage === undefined ? null : createElement(MeField, { label: t('page.diagnostics.storage') }, storage),
      createElement(MeField, { label: t('page.diagnostics.locale') }, locale ?? t('page.about.unknown')),
      clientLog === undefined
        ? createElement('p', { className: 'dsh-invest-me-note' }, t('page.diagnostics.noWorkspace'))
        : createElement(MeField, {
            label: t('page.diagnostics.clientLog'),
            action: createElement('button', {
              type: 'button',
              className: 'dsh-invest-me-button',
              onClick: () => { onCopy('client-log', clientLog); },
            }, copy.copied && copy.key === 'client-log' ? t('page.data.copied') : t('page.data.copy')),
          }, createElement('code', { className: 'dsh-invest-me-code' }, clientLog)),
      createElement(MeField, {
        label: t('page.diagnostics.hostLogs'),
        action: createElement('button', {
          type: 'button',
          className: 'dsh-invest-me-button',
          onClick: () => { onCopy('host-logs', hostLogs); },
        }, copy.copied && copy.key === 'host-logs' ? t('page.data.copied') : t('page.data.copy')),
      }, createElement('code', { className: 'dsh-invest-me-code' }, hostLogs)),
      createElement('div', { className: 'dsh-invest-me-field' },
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-me-button',
          onClick: () => { onCopy('diagnostics', diagnostics()); },
        }, copy.copied && copy.key === 'diagnostics' ? t('page.diagnostics.copied') : t('page.diagnostics.copy'))),
        copy.failed
          ? createElement('p', { className: 'dsh-invest-me-error', role: 'status' }, t('page.diagnostics.failed'))
          : null,
      ),
    );
  };
}
