/**
 * 浏览器半入口：注册「世界」一级页面，并把 AI 动作的展示请求接到页面栈。
 */
import { createElement, type ReactElement } from 'react';
import { Globe2 } from 'lucide-react';
import { quoteColorSource } from 'dsh-invest-ui-primitives/quote-colors';
import type {
  ClientCtx,
  InvestDataApi,
  InvestNavPageProps,
  InvestPagesApi,
  InvestWorkbenchServiceLike,
  LocaleFace,
  PageRenderProps,
} from 'dsh-invest/client/service';
import type { WorldFocus } from '../shared/contracts.ts';
import {
  WORLD_NAV_ID,
  WORLD_NAV_ORDER,
  WORLD_PAGE_KIND,
} from '../shared/world.ts';
import {
  boundTranslate,
  createLocaleSource,
  DICT_EN,
  DICT_ZH,
  NAMESPACE,
  translateWith,
  type LocaleSource,
} from './i18n.ts';
import { ensureStyles } from './styles.ts';
import { warmOpening } from './prewarm.ts';
import { WorldSurface } from './world-surface.tsx';

/** 插件名。 */
export const name = 'dsh-invest-app-world';

const localeSource: LocaleSource = createLocaleSource();

type StartSession = (
  workspaceId?: string,
  options?: {
    readonly prompt?: string;
    readonly whenDraftExists?: 'append' | 'replace' | 'keep';
    readonly agentPreset?: string;
  },
) => boolean;

interface UiWorkspaceLike {
  startSession?: StartSession;
}

function icon(size: number, selected: boolean): ReactElement {
  return createElement(Globe2, {
    size,
    strokeWidth: selected ? 2.2 : 1.75,
    'aria-hidden': true,
    style: { flex: 'none' },
  });
}

function localeFaceOf(value: unknown): LocaleFace | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const face = value as Partial<LocaleFace>;
  if (typeof face.register !== 'function' || typeof face.bind !== 'function'
    || typeof face.getSnapshot !== 'function' || typeof face.subscribe !== 'function') return undefined;
  return value as LocaleFace;
}

function investOf(value: unknown): InvestWorkbenchServiceLike | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Partial<InvestWorkbenchServiceLike>;
  if (record.data === undefined || record.nav === undefined || !Array.isArray(record.features)) return undefined;
  if (typeof record.nav.register !== 'function') return undefined;
  return value as InvestWorkbenchServiceLike;
}

function pagesOf(value: InvestWorkbenchServiceLike): InvestPagesApi | undefined {
  const pages = value.pages;
  if (pages === undefined || typeof pages.register !== 'function') return undefined;
  return pages;
}

/**
 * 插件入口。
 *
 * 静态 `inject` 刻意为空：世界页只消费可选服务（语言、工作台、uiWorkspace），
 * 任何一条缺席都只让某个能力降级，不阻塞客户端启动链。
 */
export function apply(ctx: ClientCtx): void {
  ctx.effect(() => {
    let localeDispose: (() => void) | undefined;
    let navDispose: (() => void) | undefined;
    let pageDispose: (() => void) | undefined;
    let localeFace: LocaleFace | undefined;
    let startSession: StartSession | undefined;
    const injections: Array<{ dispose?: () => void }> = [];

    const offLocale = ctx.inject?.(['locale'], (injected) => {
      const face = localeFaceOf(injected.get('locale'));
      if (face === undefined) return;
      if (localeFace === face) return;
      localeFace = face;
      localeSource.set(face);
      localeDispose?.();
      localeDispose = undefined;
      try {
        localeDispose = face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
      } catch {
        /* 词典注册失败就先用离线回退 */
      }
    });
    if (offLocale !== undefined) injections.push(offLocale);

    const offUi = ctx.inject?.(['uiWorkspace'], (injected) => {
      const face = injected.get('uiWorkspace') as UiWorkspaceLike | undefined;
      if (face === undefined || typeof face.startSession !== 'function') return;
      const fn = face.startSession;
      startSession = (workspaceId, options) => {
        try {
          fn.call(face, workspaceId, options);
          return true;
        } catch {
          /* 宿主的新对话入口失败时，界面会退回复制提示词 */
          return false;
        }
      };
      return () => {
        if (startSession === undefined) return;
        startSession = undefined;
      };
    });
    if (offUi !== undefined) injections.push(offUi);

    const offInvest = ctx.inject?.(['invest'], (injected) => {
      const invest = investOf(injected.get('invest'));
      if (invest === undefined || invest.data === undefined) return;
      if (!invest.features.includes('nav') || !invest.features.includes('datasets')) return;
      if (typeof invest.data?.scene?.subscribe !== 'function') return;
      ensureStyles();
      const data: InvestDataApi = invest.data;
      const colorScheme = quoteColorSource('colorScheme' in invest ? invest.colorScheme : undefined);
      const cancelWarmup = warmOpening(data);
      const askAi = (workspace: string | undefined) => (prompt: string): boolean => {
        if (startSession === undefined) return false;
        return startSession(workspace, { prompt, whenDraftExists: 'append' });
      };
      const component = (navProps: InvestNavPageProps): ReactElement => {
        ensureStyles();
        return createElement(WorldSurface, {
          data,
          colorScheme,
          localeSource,
          askAi: askAi(navProps.workspace),
          ...(navProps.locale === undefined ? {} : { fallbackLocale: navProps.locale }),
        });
      };

      try {
        navDispose = invest.nav.register({
          id: WORLD_NAV_ID,
          order: WORLD_NAV_ORDER,
          title: () => translateWith(localeSource, 'nav.title'),
          description: () => translateWith(localeSource, 'nav.description'),
          icon,
          component,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const logger = ctx.logger as { warn?: (text: string) => void } | undefined;
        if (typeof logger?.warn === 'function') logger.warn(`世界页注册被拒：${message}`);
        else console.warn(`[dsh-invest-app-world] 世界页注册被拒：${message}`);
      }

      const pages = pagesOf(invest);
      if (pages !== undefined) {
        try {
          pageDispose = pages.register<WorldFocus>({
            kind: WORLD_PAGE_KIND,
            title: (params) => params?.country === undefined
              ? translateWith(localeSource, 'nav.title')
              : translateWith(localeSource, 'country.stackFocus', { country: params.country }),
            component: (pageProps: PageRenderProps<WorldFocus>) => {
              ensureStyles();
              return createElement(WorldSurface, {
                data,
                colorScheme,
                localeSource,
                initialFocus: pageProps.params,
                askAi: askAi(pageProps.workspace),
                onCloseStack: pageProps.back,
                ...(pageProps.locale === undefined ? {} : { fallbackLocale: pageProps.locale }),
              });
            },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const logger = ctx.logger as { warn?: (text: string) => void } | undefined;
          if (typeof logger?.warn === 'function') logger.warn(`世界聚焦页注册被拒：${message}`);
          else console.warn(`[dsh-invest-app-world] 世界聚焦页注册被拒：${message}`);
        }
      }

      return () => {
        cancelWarmup();
        try {
          navDispose?.();
        } catch {
          /* 已撤销 */
        }
        navDispose = undefined;
        try {
          pageDispose?.();
        } catch {
          /* 已撤销 */
        }
        pageDispose = undefined;
      };
    });
    if (offInvest !== undefined) injections.push(offInvest);

    return () => {
      for (const injection of injections) {
        try {
          injection.dispose?.();
        } catch {
          /* 已撤销 */
        }
      }
      injections.length = 0;
      try {
        navDispose?.();
      } catch {
        /* 已撤销 */
      }
      navDispose = undefined;
      try {
        pageDispose?.();
      } catch {
        /* 已撤销 */
      }
      pageDispose = undefined;
      localeDispose?.();
      localeDispose = undefined;
      localeFace = undefined;
      startSession = undefined;
      localeSource.set(undefined);
    };
  }, 'dsh-invest-app-world: client');
}

/** 当前语言下的导航标题（测试读取）。 */
export function navTitleForTest(): string {
  return boundTranslate(localeSource.getSnapshot())('nav.title');
}
