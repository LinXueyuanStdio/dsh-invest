/**
 * 一级导航组：左侧竖排（宽）/ 底部横排（窄）。
 *
 * 它只认 {@link InvestNavRegistry} 里的条目，不认任何具体页面 —— 核心注册图表/
 * 策略，自选页由 `dsh-invest-watchlist` 注册。所以「往组里加一个按钮」对插件
 * 来说就是一次 `register`，与宿主 `sidebar.panellist` 的扩展方式同形。
 *
 * 布局分档在样式表里（`@container dsh-invest-page`），这里刻意不按宽度分支渲染：
 * 同一份 DOM 在宽档是竖排、窄档是底部横排，切宽度不 remount、不丢焦点。
 *
 * @module dsh-invest/client/components/invest-nav
 */

import {
  createElement,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import type { InvestNavEntry, InvestNavRegistry } from '../invest/nav.ts';
import type { Translate } from '../i18n.ts';

/** 入参。 */
export interface InvestNavProps {
  /** 页面注册表。 */
  readonly nav: InvestNavRegistry;
  /** 当前页面的 id（与壳的 `snapshot.path` 同值）。 */
  readonly active: string;
  /** 切页；由页面壳接到 `shell.navigate`。 */
  readonly onSelect: (id: string) => void;
  /** 界面装饰词的翻译函数（导航组的 aria-label）。 */
  readonly t: Translate;
}

/**
 * 宽档下限：面板宽度超过它才用左侧竖排。
 *
 * 取 720 而不是更小的值，是因为竖栏本身要吃掉 72px：默认右侧栏约 600px 时，
 * 600 - 72 = 528 会把 Vela 挤进手机布局（桌面端看到手机工具栏，是一次可见的
 * 回归）。窄侧栏与默认侧栏因此统一走底部横排；全屏/拖宽的侧栏才出现左侧竖栏。
 */
const BOTTOM_MAX_WIDTH = 720;

/**
 * 矮档上限：手机横屏这类「够宽但很矮」的面板也走底部横排。
 *
 * 只看宽度会把 844×390 判成宽屏，而那里最缺的正是高度 —— 底部一条 56px 的
 * 导航比左侧一条 72px 的竖栏更划算。平板竖屏(768×1024)不会被它命中。
 */
const BOTTOM_MAX_HEIGHT = 520;

/** 导航组的两档形态。 */
type NavLayout = 'rail' | 'bottom';

/**
 * 量容器宽度，决定竖排还是底部横排。
 *
 * 为什么不用容器查询：`container-type` 会让元素成为所有 `position: fixed` 后代的
 * 包含块，而自选页的三个弹层（添加/动态分组/表格设置）是页面内联的 fixed 覆盖层
 * —— 被换掉包含块就会缩进面板里。这里只写一个 `data-layout` 属性，不动包含块，
 * 也不产生视口断点。
 * @param ref - 页面与导航的共同父元素。
 * @returns 当前形态（宽度还没量到时按宽档）。
 */
function useNavLayout(ref: RefObject<HTMLDivElement | null>): NavLayout {
  const [layout, setLayout] = useState<NavLayout>('rail');
  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null) return undefined;
    const measure = (): void => {
      const box = node.getBoundingClientRect();
      const narrow = box.width > 0 && box.width <= BOTTOM_MAX_WIDTH;
      const short = box.height > 0 && box.height <= BOTTOM_MAX_HEIGHT;
      const next: NavLayout = narrow || short ? 'bottom' : 'rail';
      setLayout((current) => (current === next ? current : next));
    };
    measure();
    // jsdom/旧内核没有 ResizeObserver：宽度不会变，量一次就够。
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => { observer.disconnect(); };
  }, [ref]);
  return layout;
}

/** 取出条目的当前标题（thunk 跟随语言）。 */
function titleOf(entry: InvestNavEntry): string {
  return typeof entry.title === 'function' ? entry.title() : entry.title;
}

/**
 * 导航组。
 * @param props - 见 {@link InvestNavProps}。
 * @returns 导航条；一个条目都没有时什么都不画（旧核心/精简部署）。
 */
export function InvestNav({ nav, active, onSelect, t }: InvestNavProps): ReactElement | null {
  const entries = useSyncExternalStore(nav.subscribe, nav.list, nav.list);
  if (entries.length === 0) return null;
  return (
    <nav className="dsh-invest-nav" aria-label={t('nav.label')}>
      {entries.map((entry) => {
        const label = titleOf(entry);
        const selected = entry.id === active;
        return (
          <button
            key={entry.id}
            type="button"
            className="dsh-invest-nav-item"
            data-nav-id={entry.id}
            aria-current={selected ? 'page' : undefined}
            /*
             * 文字标签在窄档永远显示（图标下文字），但英文长标签会截断 —— title
             * 与 aria-label 保证全名仍可读到，不是把信息藏进悬停。
             */
            title={label}
            aria-label={label}
            onClick={() => { onSelect(entry.id); }}
          >
            <span className="dsh-invest-nav-icon" aria-hidden="true">
              {entry.icon?.(18)}
            </span>
            <span className="dsh-invest-nav-label">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** 导航组 + 页面的组合入参。 */
export interface InvestAppProps extends InvestNavProps {
  /** 当前页面的节点。 */
  readonly children: ReactNode;
}

/**
 * 页面与导航组的共同父元素：量宽度、写 `data-layout`、再画两半。
 * @param props - 见 {@link InvestAppProps}。
 * @returns 页面壳。
 */
export function InvestApp({ nav, active, onSelect, t, children }: InvestAppProps): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const layout = useNavLayout(ref);
  return createElement(
    'div',
    { ref, className: 'dsh-invest-app', 'data-layout': layout },
    createElement(InvestNav, { nav, active, onSelect, t }),
    createElement('div', { className: 'dsh-invest-app-body' }, children),
  );
}
