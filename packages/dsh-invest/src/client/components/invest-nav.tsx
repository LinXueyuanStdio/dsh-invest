/**
 * 一级导航组：左侧竖排（宽）/ 底部横排（窄），以及它的自定义弹层宿主。
 *
 * 导航条只认 {@link InvestNavRegistry} 里的条目，不认任何具体页面 —— 核心注册
 * 图表/策略，自选页由 `dsh-invest-watchlist` 注册。顺序与显隐来自一份**全局**
 * 偏好（浏览器 `localStorage`，与图表布局同一层，见 `nav-storage.ts`）。
 *
 * 布局分档在样式表里（`data-layout`），这里刻意不按宽度分支渲染：同一份 DOM 在
 * 宽档是竖排、窄档是底部横排，切宽度不 remount、不丢焦点。
 *
 * 导航条是**浮层**：它盖在 tab 页面内容之上，不占页面的布局。页面自己决定让不让位，
 * 见 {@link NavGeometry} 与 `--dsh-invest-nav-inset-*`。
 *
 * 长按任意导航按钮（桌面也可右键 / Shift+F10）打开 {@link NavEditor}。
 *
 * @module dsh-invest/client/components/invest-nav
 */

import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MutableRefObject,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import type { NavPreferenceInput, NavPreferenceRow } from '../../shared/nav.ts';
import { mergeNavPreferences } from '../../shared/nav.ts';
import type { InvestNavEntry, InvestNavRegistry } from '../invest/nav.ts';
import {
  NAV_GEOMETRY_NONE,
  navGeometryOf,
  sameNavGeometry,
  type NavGeometry,
} from '../invest/nav-geometry.ts';
import type { Translate } from '../i18n.ts';
import { readNavPreferences, writeNavPreferences } from '../nav-storage.ts';
import { NavEditor, type NavEditorRow } from './nav-editor.tsx';

/**
 * 宽档下限：面板宽度超过它才用左侧竖排。
 *
 * 取 720 而不是更小的值，是因为竖栏本身要吃掉 60px：默认右侧栏约 600px 时，
 * 600 - 60 = 540 仍会把 Vela 挤进手机布局（桌面端看到手机工具栏，是一次可见的
 * 回归）。窄侧栏与默认侧栏因此统一走底部横排；全屏/拖宽的侧栏才出现左侧竖栏。
 */
const BOTTOM_MAX_WIDTH = 720;

/**
 * 矮档上限：手机横屏这类「够宽但很矮」的面板也走底部横排。
 *
 * 只看宽度会把 844×390 判成宽屏，而那里最缺的正是高度 —— 底部一条 56px 的
 * 导航比左侧一条 60px 的竖栏更划算。平板竖屏(768×1024)不会被它命中。
 */
const BOTTOM_MAX_HEIGHT = 520;

/** 长按打开自定义弹层的阈值。 */
const LONG_PRESS_MS = 550;

/** 手指/鼠标移动超过它就不再算长按（留给点击/滚动）。 */
const LONG_PRESS_CANCEL_PX = 8;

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
 * @param onNarrow - 量到形态变化时回报（引导据此决定弹窗还是整页）。
 * @returns 当前形态（宽度还没量到时按宽档）。
 */
function useNavLayout(ref: RefObject<HTMLDivElement | null>, onNarrow?: (narrow: boolean) => void): NavLayout {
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
      onNarrow?.(next === 'bottom');
    };
    measure();
    // jsdom/旧内核没有 ResizeObserver：宽度不会变，量一次就够。
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => { observer.disconnect(); };
  }, [ref, onNarrow]);
  return layout;
}

/**
 * 读全局导航偏好。
 *
 * `localStorage` 是同步的，所以首次渲染就能拿到已保存的顺序 —— 没有 loading，
 * 也不会先画一遍默认顺序再跳。读不到（隐私模式/被禁用）时 `unavailable` 为
 * true：界面仍按注册顺序显示，编辑器禁用保存并说明原因。
 */
function useNavPreferences(): {
  readonly pages: readonly NavPreferenceRow[];
  readonly unavailable: boolean;
  readonly saving: boolean;
  readonly saveError: string | null;
  readonly save: (pages: readonly NavPreferenceInput[]) => Promise<boolean>;
} {
  const [initial] = useState(() => readNavPreferences());
  const [pages, setPages] = useState(initial.pages);
  const [unavailable] = useState(!initial.available);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const save = useCallback(async (next: readonly NavPreferenceInput[]): Promise<boolean> => {
    setSaving(true);
    setSaveError(null);
    // 写入是同步的；保留 async 签名只是为了让编辑器不用区分存储实现。
    const result = writeNavPreferences(next);
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.message);
      return false;
    }
    setPages(result.pages);
    return true;
  }, []);

  return { pages, unavailable, saving, saveError, save };
}

/** 导航组入参。 */
export interface InvestNavProps {
  /** 已经按偏好过滤/排序的页面。 */
  readonly entries: readonly InvestNavEntry[];
  /** 当前页面 id（与壳的 `snapshot.path` 同值）。 */
  readonly active: string;
  /** 切页；由页面壳接到 `shell.navigate`。 */
  readonly onSelect: (id: string) => void;
  /** 长按（或右键 / Shift+F10）打开自定义弹层。 */
  readonly onLongPress?: (trigger: HTMLElement) => void;
  /** 界面装饰词的翻译函数（导航组的 aria-label）。 */
  readonly t: Translate;
  /** 让外层量导航条矩形用的引用。 */
  readonly elementRef?: MutableRefObject<HTMLElement | null>;
  /**
   * 被整页（页面栈）盖住：不可点、不可聚焦，也不画。
   *
   * 整页是模态的，导航条留在它下面只会让键盘 Tab 摸到看不见的按钮。
   */
  readonly covered?: boolean;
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
export function InvestNav({
  entries,
  active,
  onSelect,
  onLongPress,
  t,
  elementRef,
  covered = false,
}: InvestNavProps): ReactElement | null {
  const timer = useRef<number | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | undefined>(undefined);
  /** 这一次 pointerdown 已经变成长按：随后的 click 不能再切页。 */
  const longPressed = useRef(false);

  /*
   * 把节点写给外层。用回调 ref 而不是直接把 RefObject 交给 JSX：仓库的 React 类型
   * 还停在 RefObject<T> 不接受 null 的那一版，直接传会得到一个只为类型服务的断言。
   */
  const attachElement = useCallback((node: HTMLElement | null): void => {
    if (elementRef !== undefined) elementRef.current = node;
  }, [elementRef]);

  /*
   * inert 走 DOM 属性，不靠 JSX：宿主 React 版本不一定把它作为自家 prop 渲染出来。
   * 与页面壳的同一条做法（见 ShellBody）。
   */
  useLayoutEffect(() => {
    const element = elementRef?.current;
    if (element != null) element.inert = covered;
    // 元素可能晚于这次挂载才出现（空注册表之后才注册页面），那时补一次。
  }, [elementRef, covered, entries.length]);

  const cancelTimer = useCallback((): void => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  useEffect(() => () => { cancelTimer(); }, [cancelTimer]);

  const start = (event: React.PointerEvent<HTMLButtonElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (onLongPress === undefined) return;
    origin.current = { x: event.clientX, y: event.clientY };
    longPressed.current = false;
    cancelTimer();
    const button = event.currentTarget;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      longPressed.current = true;
      onLongPress(button);
    }, LONG_PRESS_MS);
  };

  const move = (event: React.PointerEvent<HTMLButtonElement>): void => {
    const from = origin.current;
    if (from === undefined) return;
    if (Math.abs(event.clientX - from.x) > LONG_PRESS_CANCEL_PX
      || Math.abs(event.clientY - from.y) > LONG_PRESS_CANCEL_PX) {
      cancelTimer();
    }
  };

  const end = (): void => {
    origin.current = undefined;
    cancelTimer();
  };

  if (entries.length === 0) return null;
  return (
    <nav
      ref={attachElement}
      className="dsh-invest-nav"
      aria-label={t('nav.label')}
      data-covered={covered ? 'true' : 'false'}
      {...(covered ? { 'aria-hidden': true } : {})}
    >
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
            aria-keyshortcuts={onLongPress === undefined ? undefined : 'Shift+F10'}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onPointerLeave={end}
            onContextMenu={(event) => {
              // 移动端长按会弹系统菜单；导航按钮上没有别的右键语义，直接换成自定义弹层。
              if (onLongPress === undefined) return;
              event.preventDefault();
              onLongPress(event.currentTarget);
            }}
            onKeyDown={(event) => {
              if (onLongPress === undefined) return;
              if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
              event.preventDefault();
              onLongPress(event.currentTarget);
            }}
            onClick={() => {
              if (longPressed.current) {
                longPressed.current = false;
                return;
              }
              onSelect(entry.id);
            }}
          >
            <span className="dsh-invest-nav-icon" aria-hidden="true">
              {entry.icon?.(18, entry.id === active)}
            </span>
            <span className="dsh-invest-nav-label">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** 导航组 + 页面 + 自定义弹层的组合入参。 */
export interface InvestAppProps {
  /** 一级页面注册表。 */
  readonly nav: InvestNavRegistry;
  /** 当前页面 id。 */
  readonly active: string;
  /** 切页。 */
  readonly onSelect: (id: string) => void;
  /** 界面装饰词的翻译函数。 */
  readonly t: Translate;
  /** 当前页面的节点。 */
  readonly children: ReactNode;
  /** 布局翻到窄档（底部导航）时回报；引导用它选整页而不是弹窗。 */
  readonly onNarrowChange?: (narrow: boolean) => void;
  /**
   * 导航条几何变了（首次量到、换档、尺寸变化）。
   *
   * 由页面壳转成 `navGeometry` 传给页面：CSS 自定义属性在 {@link InvestApp} 自己身上，
   * 这个回调是给需要按矩形排版的 JS 用的。
   */
  readonly onNavGeometry?: (geometry: NavGeometry) => void;
  /** 被整页盖住：导航条让位（见 {@link InvestNavProps.covered}）。 */
  readonly covered?: boolean;
}

/**
 * 造导航条几何的 CSS 自定义属性。
 *
 * 写在 app 根上，页面子树直接继承 —— 子插件不必 import 核心的运行期代码。
 * @param geometry - 当前几何。
 * @returns 可直接交给 `style` 的自定义属性。
 */
function navGeometryStyle(geometry: NavGeometry): CSSProperties {
  return {
    '--dsh-invest-nav-width': `${geometry.rect?.width ?? 0}px`,
    '--dsh-invest-nav-height': `${geometry.rect?.height ?? 0}px`,
    '--dsh-invest-nav-inset-top': `${geometry.inset.top}px`,
    '--dsh-invest-nav-inset-right': `${geometry.inset.right}px`,
    '--dsh-invest-nav-inset-bottom': `${geometry.inset.bottom}px`,
    '--dsh-invest-nav-inset-left': `${geometry.inset.left}px`,
  } as CSSProperties;
}

/**
 * 页面与导航组的共同父元素：量宽度、写 `data-layout`、画两半，并托管自定义弹层。
 * @param props - 见 {@link InvestAppProps}。
 * @returns 页面壳。
 */
export function InvestApp({
  nav,
  active,
  onSelect,
  t,
  children,
  onNarrowChange,
  onNavGeometry,
  covered = false,
}: InvestAppProps): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const layout = useNavLayout(ref, onNarrowChange);
  const entries = useSyncExternalStore(nav.subscribe, nav.list, nav.list);
  const { pages, unavailable, saving, saveError, save } = useNavPreferences();
  const [editorOpen, setEditorOpen] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [geometry, setGeometry] = useState<NavGeometry>(NAV_GEOMETRY_NONE);

  /*
   * 导航条是浮层，页面要按它的真实矩形让位，所以这里量的是**元素本身**而不是
   * 再算一遍常量：底部横栏的高度含安全区与 padding，写死 56 在 iPhone 上就会
   * 差一条 home indicator。
   *
   * 依赖里的 `entries.length` 是给「空注册表时整个导航条不画、之后才出现」那一
   * 刻用的：元素还不在 DOM 里时 ResizeObserver 观察不到它，只能靠这个重跑。
   */
  useLayoutEffect(() => {
    const app = ref.current;
    const element = navRef.current;
    if (app === null || element === null) {
      setGeometry((current) => (current === NAV_GEOMETRY_NONE ? current : NAV_GEOMETRY_NONE));
      return undefined;
    }
    const measure = (): void => {
      const appBox = app.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const next = navGeometryOf(layout, {
        left: box.left - appBox.left,
        top: box.top - appBox.top,
        width: box.width,
        height: box.height,
      }, { width: appBox.width, height: appBox.height });
      setGeometry((current) => (sameNavGeometry(current, next) ? current : next));
    };
    measure();
    // jsdom/旧内核没有 ResizeObserver：尺寸不会变，量一次就够。
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(app);
    observer.observe(element);
    return () => { observer.disconnect(); };
  }, [layout, entries.length]);

  // 先量到再通知页面壳：不在渲染期回调，避免一次提交里出现自我触发的更新链。
  useLayoutEffect(() => {
    onNavGeometry?.(geometry);
  }, [geometry, onNavGeometry]);

  const ordered = useMemo(() => mergeNavPreferences(entries, pages), [entries, pages]);
  const byId = useMemo(() => new Map(entries.map((entry) => [entry.id, entry])), [entries]);
  const visibleEntries = useMemo(
    () => ordered.flatMap((page) => {
      if (!page.visible) return [];
      const entry = byId.get(page.id);
      return entry === undefined ? [] : [entry];
    }),
    [ordered, byId],
  );
  const editorRows = useMemo<readonly NavEditorRow[]>(
    () => ordered.flatMap((page) => {
      const entry = byId.get(page.id);
      return entry === undefined ? [] : [{ entry, visible: page.visible }];
    }),
    [ordered, byId],
  );

  /*
   * 当前页被用户在自定义里隐藏时，切到第一个可见页面。不这么做的话，页面还在
   * 画、导航条上却没有任何一项是高亮的 —— 用户会以为当前页丢了。
   * 空的可见列表由 `mergeNavPreferences` 的 fail-open 兜住，不会走到这里。
   */
  useEffect(() => {
    if (visibleEntries.length === 0) return;
    if (visibleEntries.some((entry) => entry.id === active)) return;
    const first = visibleEntries[0];
    if (first !== undefined) onSelect(first.id);
  }, [visibleEntries, active, onSelect]);

  const openEditor = (trigger: HTMLElement): void => {
    triggerRef.current = trigger;
    setEditorOpen(true);
  };

  // 关闭后把焦点还给触发它的导航按钮（手柄/勾选都可能在弹层里，DOM 已经卸载）。
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !editorOpen) triggerRef.current?.focus();
    wasOpen.current = editorOpen;
  }, [editorOpen]);

  return createElement(
    'div',
    {
      ref,
      className: 'dsh-invest-app',
      'data-layout': layout,
      /* 整页打开时导航条让位；样式表据此连 transitional 帧都不画它。 */
      'data-nav-covered': covered ? 'true' : 'false',
      style: navGeometryStyle(geometry),
      // 弹层打开期间把它变成不可滚动的视口：sheet 的滑入/聚焦都不该让外层冒滚动条。
      'data-editor-open': editorOpen ? 'true' : 'false',
    },
    createElement(InvestNav, {
      entries: visibleEntries,
      active,
      t,
      onSelect,
      onLongPress: openEditor,
      elementRef: navRef,
      covered,
    }),
    createElement('div', { className: 'dsh-invest-app-body' }, children),
    editorOpen
      ? createElement(NavEditor, {
          rows: editorRows,
          t,
          saving,
          unavailable,
          ...(saveError === null ? {} : { error: saveError }),
          onCancel: () => { setEditorOpen(false); },
          onConfirm: async (next: readonly NavPreferenceInput[]) => {
            const ok = await save(next);
            if (ok) setEditorOpen(false);
          },
        })
      : null,
  );
}
