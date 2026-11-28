/**
 * 首批六个条目。
 *
 * 它们走**同一条公开路径**注册(席位 + 描述符),没有内部特权:所属插件将来用同
 * 一个 id、更低的 priority 注册,就能接手标题、状态与去处,而「我的」列表页一行
 * 都不用改。
 *
 * 自动化任务与复盘的二级页由后续插件提供;在那之前条目仍在,状态如实说「尚未
 * 接入」,点击落一行提示,而不是假装能打开。
 *
 * @module dsh-invest-me/client/seed/entries
 */

import { createElement } from 'react';
import { Activity, FolderOpen, History, Info, Wallet, Workflow } from 'lucide-react';
import { meEntry, type MeEntryDescriptor, type MeEntryStatusSource } from '../../entries.ts';
import type { Translate } from '../i18n.ts';

/** 一条种子条目的注册形状。 */
export interface SeedEntry {
  readonly id: string;
  readonly order: number;
  readonly component: ReturnType<typeof meEntry>;
}

/** 一个图标工厂。 */
function icon(glyph: typeof Workflow): (size: number) => ReturnType<typeof createElement> {
  return (size) => createElement(glyph, { size, strokeWidth: 1.75, 'aria-hidden': 'true' });
}

/**
 * 造首批条目。
 * @param t - 当前语言的翻译函数(内部每次求值)。
 * @param aboutStatus - 「更新与关于」的状态源。
 * @returns 按 order 排好的条目。
 */
export function seedEntries(t: Translate, aboutStatus: MeEntryStatusSource): readonly SeedEntry[] {
  const entries: Array<{ id: string; order: number; descriptor: MeEntryDescriptor }> = [
    {
      id: 'automation',
      order: 10,
      descriptor: {
        title: () => t('entry.automation.title'),
        icon: icon(Workflow),
        status: () => ({ text: t('entry.automation.status') }),
        target: { kind: 'page', pageKind: 'me:automation' },
      },
    },
    {
      id: 'review',
      order: 20,
      descriptor: {
        title: () => t('entry.review.title'),
        icon: icon(History),
        status: () => ({ text: t('entry.review.status') }),
        target: { kind: 'page', pageKind: 'me:review' },
      },
    },
    {
      id: 'wallet',
      order: 30,
      descriptor: {
        title: () => t('entry.wallet.title'),
        icon: icon(Wallet),
        status: () => ({ text: t('entry.wallet.status') }),
        target: { kind: 'nav', navId: 'assets' },
      },
    },
    {
      id: 'about',
      order: 40,
      descriptor: {
        title: () => t('entry.about.title'),
        icon: icon(Info),
        status: aboutStatus,
        target: { kind: 'page', pageKind: 'me:about' },
      },
    },
    {
      id: 'data',
      order: 50,
      descriptor: {
        title: () => t('entry.data.title'),
        icon: icon(FolderOpen),
        status: () => ({ text: t('entry.data.status') }),
        target: {
          kind: 'page',
          pageKind: 'me:data',
          params: (context) => ({
            ...(context.workspace === undefined ? {} : { workspace: context.workspace }),
          }),
        },
      },
    },
    {
      id: 'diagnostics',
      order: 60,
      descriptor: {
        title: () => t('entry.diagnostics.title'),
        icon: icon(Activity),
        status: () => ({ text: t('entry.diagnostics.status') }),
        target: {
          kind: 'page',
          pageKind: 'me:diagnostics',
          params: (context) => ({
            ...(context.workspace === undefined ? {} : { workspace: context.workspace }),
          }),
        },
      },
    },
  ];
  return entries.map(({ id, order, descriptor }) => ({
    id,
    order,
    component: meEntry(descriptor),
  }));
}
