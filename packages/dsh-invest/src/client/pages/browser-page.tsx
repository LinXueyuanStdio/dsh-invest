/**
 * `browser` 页面（应用内浏览器）：偏好 `externalLinkOpening = in-app` 时，
 * 左栏全局面板里点外部链接就压这一页进页面栈。
 *
 * 只做「看」:没有前进/后退/地址栏编辑 —— 那是一个完整的浏览器,宿主自己已经有
 * (右栏 tab 里点链接走的正是那一个)。这一页要回答的是「别离开工作台也能看原文」,
 * 所以只有 back、标题与「在浏览器打开」(站点禁止内嵌时唯一的出路)。
 *
 * iframe 的沙箱与 referrer 策略照宿主右栏浏览器的 `IframePresentation`:
 * 同一套 `WEB_BROWSER_SANDBOX` 常量,不在这里另发明一份更松的口子。
 *
 * @module dsh-invest/client/pages/browser-page
 */

import { createElement, type ReactNode } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PageRenderProps } from '../invest/pages.ts';
import type { Translate } from '../i18n.ts';
import { openInSystemBrowser } from '../external-link.ts';
import { PageHeader } from './page-header.tsx';

/** `browser` 页的入口参数。 */
export interface BrowserPageParams {
  /** 绝对 http(s) 地址。 */
  readonly url: string;
  /** 链接文字(标题的优先来源)。 */
  readonly title?: string;
}

/**
 * 与宿主右栏浏览器一致的 iframe 沙箱:允许脚本/表单/同源/弹窗,不给顶层导航。
 * @see 参考 `references/deepseek-harness` 的 `ui-sidebar-browser/.../IframePresentation.ts`。
 */
export const BROWSER_PAGE_SANDBOX =
  'allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox';

/** 地址里的 host;解析不出来时退回整个地址(它可能是相对/畸形,但至少要显示点什么)。 */
function hostOf(url: string): string | undefined {
  if (typeof URL !== 'function') return undefined;
  try {
    return new URL(url).host;
  } catch {
    return undefined;
  }
}

/**
 * 页面标题:链接文字 → host → 兜底文案。
 * @param params - 页面参数。
 * @param t - 翻译函数。
 * @returns 标题。
 */
export function browserPageTitle(params: BrowserPageParams, t: Translate): string {
  const title = params.title?.trim();
  if (title !== undefined && title !== '') return title;
  return hostOf(params.url) ?? t('browserPage.title');
}

/**
 * 画应用内浏览器页。
 * @param props - 页面栈给的渲染入参。
 * @returns 整页内容。
 */
export function BrowserPageView({ params, back, t }: PageRenderProps<BrowserPageParams>): ReactNode {
  const title = browserPageTitle(params, t);
  const host = hostOf(params.url);
  return createElement('div', { className: 'dsh-invest-browser-page' },
    createElement(PageHeader, {
      title,
      back,
      t,
      actions: createElement(Button, {
        type: 'button',
        variant: 'outline',
        size: 'sm',
        onClick: () => { openInSystemBrowser(params.url); },
      }, t('browserPage.openExternal')),
    }),
    createElement('div', {
      className: 'dsh-invest-browser-page-address',
      title: params.url,
    }, host ?? params.url),
    createElement('iframe', {
      className: 'dsh-invest-browser-page-frame',
      src: params.url,
      title,
      sandbox: BROWSER_PAGE_SANDBOX,
      referrerPolicy: 'no-referrer',
    }));
}
