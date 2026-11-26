/**
 * 插件级通知:一个 toaster,挂在 `shell.overlay` 的席位上。
 *
 * 为什么不是图表页自己建:失败发生在切走 tab 之后也要看得见(宿主唯一的帧级浮层
 * 才是活得过页面的承载面)。为什么不是 Vela 图内那个胶囊:它只有一行、3 秒、无按钮,
 * 装不下「原因 + 关闭」,见 docs/superpowers/specs/2026-11-27-chart-notifications-design.md。
 *
 * 配色走用户的涨跌配色(`upDownColorsOf`):两套方案里「跌色」都是坏消息,所以 error
 * 在 `cn` 下是绿、`intl` 下是红,不另造一套语义色。toaster 不在 Vela 的主题根里,
 * 换配色/换深浅都要手动 `applyTheme`,否则会停在创建时的那一套。
 *
 * @module dsh-invest/client/notifications
 */

import { DARK_THEME, LIGHT_THEME, type VelaTheme } from '@luxalgo/vela';
import { applyTheme } from '@luxalgo/vela/ui';
import { createToaster, toast, type ToasterHandle } from '@luxalgo/vela-ui/toast';

import { readDocumentTheme } from './chart/theme.ts';
import { subscribeColorScheme, upDownColorsOf } from './color-scheme.ts';
import type { Translate } from './i18n.ts';

/** 通知类型。`warning` 目前没有调用方,留着是因为套件同名 API 就在手边。 */
export type ToastKind = 'info' | 'success' | 'warning' | 'error';

/** 带名字的 toaster:通知只会落到我们这一摞,不会串进 Vela 图内的告警。 */
export const INVEST_TOASTER_ID = 'dsh-invest';

/** 一条通知。`id` 相同表示「同一个事情的后续」,原地更新而不是再叠一张。 */
export interface ToastRequest {
  readonly title: string;
  readonly kind?: ToastKind;
  readonly description?: string;
  /** 毫秒;缺省 4000。 */
  readonly duration?: number;
  readonly id?: string;
}

/** 宿主组件的依赖:翻译与语言变化订阅。 */
export interface ToasterHostOptions {
  readonly translate: Translate;
  readonly subscribeLocale?: (listener: () => void) => () => void;
}

/** 套件的两条界面文案落在我们字典的哪两个 key。 */
const TOASTER_TEXT: Readonly<Record<string, string>> = {
  'ui.toast.region': 'vela.toast.region',
  'ui.toast.close': 'vela.toast.close',
};

/** 发一条通知。 */
export function showToast(request: ToastRequest): void {
  const kind: ToastKind = request.kind ?? 'info';
  toast[kind](request.title, {
    ...(request.description === undefined ? {} : { description: request.description }),
    duration: request.duration ?? 4000,
    ...(request.id === undefined ? {} : { id: request.id }),
    toasterId: INVEST_TOASTER_ID,
    closeButton: true,
  });
}

/** 关掉一条按 id 发出去的通知(例如那次失败已经自愈)。 */
export function dismissToast(id: string): void {
  toast.dismiss(id);
}

/**
 * 标的详情页的 `ctx.toast` 落到同一面。
 * 一条 id:详情页的失败通常成串出现(取数 + 补数据),不该一人一张卡。
 */
export function showDetailToast(message: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  showToast({
    kind,
    title: message,
    duration: kind === 'error' ? 6000 : 4000,
    id: 'detail',
  });
}

function investToastTheme(): VelaTheme {
  const colors = upDownColorsOf();
  return {
    ...(readDocumentTheme() === 'dark' ? DARK_THEME : LIGHT_THEME),
    upColor: colors.up,
    downColor: colors.down,
  };
}

/**
 * 在 `host` 里挂一个 toaster,返回拆掉它的函数。
 * @param host - 承载元素;`shell.overlay` 的席位里那层 div。
 * @param options - 翻译与语言变化订阅。
 * @returns 清理函数:退订、断 observer、清掉本插件的通知、销毁 toaster。
 */
export function mountInvestToaster(host: HTMLElement, options: ToasterHostOptions): () => void {
  const { translate, subscribeLocale } = options;
  const i18n = {
    t(message: string | { readonly id: string; readonly defaultMessage: string }): string {
      if (typeof message === 'string') return message;
      const key = TOASTER_TEXT[message.id];
      return key === undefined ? message.defaultMessage : translate(key);
    },
  };
  const handle: ToasterHandle = createToaster({
    host,
    id: INVEST_TOASTER_ID,
    position: 'bottom-right',
    contained: false,
    closeButton: true,
    visibleToasts: 3,
    // 抬到宿主底栏之上:右下角常驻的是主导航/交易面板的操作行,通知不该压住它们。
    offset: { bottom: 72, right: 16 },
    richColors: true,
    theme: investToastTheme(),
    i18n,
  });

  /** 深浅色与涨跌配色都可能在线变;两处都重上色。 */
  const retheme = (): void => { applyTheme(handle.el, investToastTheme()); };
  const offScheme = subscribeColorScheme(retheme);
  const observer = new MutationObserver(retheme);
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-theme'] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const offLocale = subscribeLocale?.(() => { handle.relabel(); });

  return () => {
    offScheme();
    offLocale?.();
    observer.disconnect();
    // 只清自己的:图里的告警 toast 不归这里管。
    for (const one of toast.getToasts()) {
      if (one.toasterId === INVEST_TOASTER_ID) toast.dismiss(one.id);
    }
    handle.destroy();
  };
}
