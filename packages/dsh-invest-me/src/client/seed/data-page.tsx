/**
 * 「数据目录」二级页:列出本会话会用到的几个绝对路径,并允许复制。
 *
 * 这里只**展示路径**,不列目录、不读文件 —— 文件系统属于宿主。复制不成功时给一句
 * 可读的失败说明,而不是让按钮看起来没反应。
 *
 * @module dsh-invest-me/client/seed/data-page
 */

import { createElement, type ReactElement } from 'react';
import { PageHeader } from 'dsh-invest/client';
import type { PageRenderProps } from 'dsh-invest/client/service';
import { MeField, MePageContent } from '../components/page-frame.tsx';
import type { Translate } from '../i18n.ts';
import { useCopy, type CopyState } from './use-copy.ts';

/** 页面参数。 */
export interface MeWorkspacePageParams {
  /** 本会话的工作区绝对路径;宿主没给时缺席。 */
  readonly workspace?: string;
}

/** 一个能复制的路径字段。 */
function PathField(props: {
  readonly label: string;
  readonly value: string;
  readonly t: Translate;
  readonly onCopy: (key: string, value: string) => void;
  readonly state: CopyState;
  readonly fieldKey: string;
}): ReactElement {
  const copied = props.state.copied && props.state.key === props.fieldKey;
  return createElement(
    MeField,
    {
      label: props.label,
      action: createElement('button', {
        type: 'button',
        className: 'dsh-invest-me-button dsh-invest-me-copy',
        onClick: () => { props.onCopy(props.fieldKey, props.value); },
      }, copied ? props.t('page.data.copied') : props.t('page.data.copy')),
    },
    createElement('code', { className: 'dsh-invest-me-code' }, props.value),
  );
}

/**
 * 造「数据目录」页面。
 * @param t - 当前语言的翻译函数。
 * @returns 页面组件。
 */
export function createDataPage(
  t: Translate,
): (props: PageRenderProps<MeWorkspacePageParams>) => ReactElement {
  return function DataPage({ params, back, t: coreT }: PageRenderProps<MeWorkspacePageParams>): ReactElement {
    const { state: copy, copy: onCopy } = useCopy();

    const workspace = params.workspace;
    const base = workspace === undefined || workspace.trim() === ''
      ? undefined
      : workspace.replace(/[\\/]+$/, '');
    const join = (suffix: string): string => `${base}/${suffix}`;

    const fields: ReactElement[] = [];
    if (base !== undefined) {
      fields.push(
        createElement(PathField, {
          key: 'workspace',
          fieldKey: 'workspace',
          label: t('page.data.workspace'),
          value: join('.dsh/invest'),
          t,
          onCopy,
          state: copy,
        }),
        createElement(PathField, {
          key: 'charts',
          fieldKey: 'charts',
          label: t('page.data.charts'),
          value: join('.dsh/invest/charts'),
          t,
          onCopy,
          state: copy,
        }),
        createElement(PathField, {
          key: 'client-log',
          fieldKey: 'client-log',
          label: t('page.data.clientLog'),
          value: join('.dsh/invest/client.log'),
          t,
          onCopy,
          state: copy,
        }),
      );
    }
    fields.push(createElement(PathField, {
      key: 'host-logs',
      fieldKey: 'host-logs',
      label: t('page.data.hostLogs'),
      value: '$DSH_HOME/invest/logs',
      t,
      onCopy,
      state: copy,
    }));

    return createElement(
      MePageContent,
      null,
      createElement(PageHeader, { title: t('page.data.title'), back, t: coreT }),
      createElement(
        'div',
        { className: 'dsh-invest-me-body' },
        base === undefined
          ? createElement('p', { className: 'dsh-invest-me-note' }, t('page.data.noWorkspace'))
          : null,
        ...fields,
        copy.failed
          ? createElement('p', { className: 'dsh-invest-me-error', role: 'status' }, t('page.data.copyFailed'))
          : null,
      ),
    );
  };
}
