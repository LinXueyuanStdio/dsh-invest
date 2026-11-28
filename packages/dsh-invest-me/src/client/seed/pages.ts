/**
 * 首批条目自带的三个二级页。
 *
 * 页面注册进**核心页面栈**(`ctx.invest.pages`),所以返回、Esc、窄屏手势与浏览器
 * 返回都由核心负责;「我的」只负责在点击时 `open`。
 *
 * @module dsh-invest-me/client/seed/pages
 */

import type { InvestPagesApi, InvestUpdateFace } from 'dsh-invest/client/service';
import type { Translate } from '../i18n.ts';
import type { ValueStore } from '../store.ts';
import { ME_PAGE_ABOUT, ME_PAGE_DATA, ME_PAGE_DIAGNOSTICS } from '../constants.ts';
import { createAboutPage } from './about-page.tsx';
import { createDataPage, type MeWorkspacePageParams } from './data-page.tsx';
import { createDiagnosticsPage } from './diagnostics-page.tsx';

/** 注册三个页面所需的依赖。 */
export interface SeedPageDeps {
  readonly pages: InvestPagesApi;
  readonly updateStore: ValueStore<InvestUpdateFace | undefined>;
  readonly translate: Translate;
  readonly warn?: (message: string) => void;
}

/**
 * 注册三个二级页(幂等:同 kind 已存在就跳过)。
 * @param deps - 见 {@link SeedPageDeps}。
 * @returns 撤销函数。
 */
export function registerSeedPages(deps: SeedPageDeps): () => void {
  const { pages, updateStore, translate } = deps;
  const registrations = [
    {
      kind: ME_PAGE_ABOUT,
      title: () => translate('page.about.title'),
      component: createAboutPage(updateStore, translate),
    },
    {
      kind: ME_PAGE_DATA,
      title: () => translate('page.data.title'),
      component: createDataPage(translate),
    },
    {
      kind: ME_PAGE_DIAGNOSTICS,
      title: () => translate('page.diagnostics.title'),
      component: createDiagnosticsPage(translate),
    },
  ];

  const disposers: Array<() => void> = [];
  for (const registration of registrations) {
    try {
      if (pages.registration(registration.kind) !== undefined) continue;
      disposers.push(pages.register(registration));
    } catch (error) {
      deps.warn?.(`二级页 ${registration.kind} 注册被拒(条目点击时只会提示未接入):${String(error)}`);
    }
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose();
      } catch {
        /* 已清理 */
      }
    }
  };
}

export type { MeWorkspacePageParams };
