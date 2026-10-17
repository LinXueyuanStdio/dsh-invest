/**
 * 右侧栏 tab 的正文根:把环境能力组装进受错误边界保护的面板。
 *
 * 分成「tab 根」与「面板」两层的原因是**依赖方向**:面板只认识
 * {@link InvestPageProps} 那三个东西(翻译、双语读取、偏好),它完全不知道
 * 宿主服务长什么样。宿主契约的知情面因此收窄到这一个文件。
 *
 * ## 有壳 / 没壳
 *
 * 页面级 `apply` 会挂一个 {@link Shell};有壳时正文画当前路径的页面,并且只有
 * **真的页面组件**挂载后才回报 ready。没有壳(apply 没跑、或壳已卸载)时保持旧行为:
 * 直接画静态 `InvestPage` —— 这是 fail open:连接问题不该让整个 tab 变成空白。
 *
 * @module dsh-invest/client/components/invest-tab
 */

import {
  createElement,
  useEffect,
  useSyncExternalStore,
  type ComponentType,
  type ReactElement,
} from 'react';
import { NAMESPACE } from '../constants.ts';
import type { Translate } from '../i18n.ts';
import type { LocaleSource } from '../locale-source.ts';
import type { InvestSettingsStore } from '../settings.ts';
import { getShell, type Shell } from '../shell.ts';
import { useInvestKit } from '../viewkit.ts';
import { InvestErrorBoundary } from './error-boundary.tsx';
import { InvestPage } from './invest-page.tsx';

/** tab 正文根的入参。 */
export interface InvestTabProps {
  /** 语言面持有者(语言服务可能晚到)。 */
  localeSource: LocaleSource;
  /** 偏好 store。 */
  settings: InvestSettingsStore;
}

/**
 * tab 正文根。
 * @param props - 见 {@link InvestTabProps}。
 * @returns 受保护的面板。
 */
export function InvestTab({ localeSource, settings }: InvestTabProps): ReactElement {
  const kit = useInvestKit(localeSource, NAMESPACE);
  const shell = getShell();
  return (
    <InvestErrorBoundary t={kit.t}>
      {shell === undefined
        ? <InvestPage t={kit.t} text={kit.text} settings={settings} />
        : <ShellBody shell={shell} t={kit.t} />}
    </InvestErrorBoundary>
  );
}

/** 正文里画壳的那一半。 */
interface ShellBodyProps {
  shell: Shell;
  t: Translate;
}

/**
 * 订阅壳的路径 store,画当前页面。
 *
 * ready/not-ready 必须跟着**页面组件的挂载**走,所以它放在 effect 里:
 * 占位不算就绪(宿主据此回 ui-not-ready),组件替换/卸载时清理旧页面。
 * @param props - 壳与翻译函数。
 * @returns 当前页面(或占位)。
 */
function ShellBody({ shell, t }: ShellBodyProps): ReactElement {
  const snapshot = useSyncExternalStore(shell.subscribe, shell.getSnapshot, shell.getSnapshot);
  const page = shell.resolvePage(snapshot.path);

  useEffect(() => {
    if (page === undefined) return undefined;
    shell.pageReady(snapshot.path);
    return () => { shell.pageUnmounted(snapshot.path); };
  }, [shell, snapshot.path, page]);

  return createElement(
    'div',
    { className: 'dsh-invest-page-root', 'data-page': snapshot.path },
    snapshot.readonly
      ? createElement('div', { className: 'dsh-invest-readonly', role: 'status' }, t('page.readonly'))
      : null,
    page === undefined
      ? createElement(
          'div',
          { className: 'dsh-invest-root' },
          createElement('p', { className: 'dsh-invest-placeholder' }, t('page.pending')),
        )
      /*
       * 页面拿到 `t`:语言面持有者只在 tab 根手里(它是 tab 注册时建的),而页面组件
       * 是**零入参**注册进路由表的。把翻译函数随渲染传下去,页面就跟界面同一门语言;
       * 不传也不会坏(ChartPage 的 `t` 可选,缺省走默认语言字典)。
       */
      : createElement(page as ComponentType<{ t: Translate }>, { key: snapshot.path, t }),
  );
}
