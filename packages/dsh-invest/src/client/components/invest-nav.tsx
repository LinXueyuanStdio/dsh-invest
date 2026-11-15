/**
 * 一级导航组：左侧竖排（宽）/ 底部横排（窄），以及它的自定义弹层宿主。
 *
 * 导航条只认 {@link InvestNavRegistry} 里的条目，不认任何具体页面 —— 核心注册
 * 图表/策略，自选页由 `dsh-invest-watchlist` 注册。顺序与显隐来自一份**全局**
 * 偏好（`/dsh-invest/nav-preferences`，SQLite 的 `nav_preferences` 表）。
 *
 * 布局分档在样式表里（`data-layout`），这里刻意不按宽度分支渲染：同一份 DOM 在
 * 宽档是竖排、窄档是底部横排，切宽度不 remount、不丢焦点。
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
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { describeError } from '../../shared/errors.ts';
import type { NavPreferenceInput, NavPreferenceRow } from '../../shared/nav.ts';
import { mergeNavPreferences } from '../../shared/nav.ts';
import type { InvestNavEntry, InvestNavRegistry } from '../invest/nav.ts';
import type { Translate } from '../i18n.ts';
import type { NavPreferencesApi } from '../nav-api.ts';
import { NavEditor, type NavEditorRow } from './nav-editor.tsx';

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

/**
 * 读全局导航偏好。读失败时**不**挡住界面：按注册顺序显示（默认行为），
 * 编辑器里给一句可重试的说明；在读到之前也不允许保存，免得用默认顺序覆盖掉
 * 用户已存的顺序。
 * @param api - 偏好客户端；缺席表示这个部署没有偏好库。
 */
function useNavPreferences(api: NavPreferencesApi | undefined): {
  readonly pages: readonly NavPreferenceRow[];
  readonly loading: boolean;
  readonly loadError: string | null;
  readonly saving: boolean;
  readonly saveError: string | null;
  readonly reload: () => void;
  readonly save: (pages: readonly NavPreferenceInput[]) => Promise<boolean>;
} {
  const [pages, setPages] = useState<readonly NavPreferenceRow[]>([]);
  const [loading, setLoading] = useState(api !== undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** 只认最后一次读请求：快速重试时旧响应不能盖掉新结果。 */
  const requestId = useRef(0);

  const load = useCallback((): void => {
    if (api === undefined) {
      setLoading(false);
      return;
    }
    const id = requestId.current + 1;
    requestId.current = id;
    setLoading(true);
    setLoadError(null);
    void api.read().then((document) => {
      if (requestId.current !== id) return;
      setPages(document.pages);
      setLoading(false);
    }, (error: unknown) => {
      if (requestId.current !== id) return;
      setLoadError(describeError(error));
      setLoading(false);
    });
  }, [api]);

  useEffect(() => { load(); }, [load]);

  const save = useCallback(async (next: readonly NavPreferenceInput[]): Promise<boolean> => {
    if (api === undefined) return false;
    setSaving(true);
    setSaveError(null);
    try {
      const document = await api.write(next);
      setPages(document.pages);
      setLoadError(null);
      return true;
    } catch (error) {
      setSaveError(describeError(error));
      return false;
    } finally {
      setSaving(false);
    }
  }, [api]);

  return { pages, loading, loadError, saving, saveError, reload: load, save };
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
export function InvestNav({ entries, active, onSelect, onLongPress, t }: InvestNavProps): ReactElement | null {
  const timer = useRef<number | undefined>(undefined);
  const origin = useRef<{ x: number; y: number } | undefined>(undefined);
  /** 这一次 pointerdown 已经变成长按：随后的 click 不能再切页。 */
  const longPressed = useRef(false);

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
              {entry.icon?.(18)}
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
  /** 全局导航偏好客户端；缺席时只显示默认顺序、不能保存。 */
  readonly api?: NavPreferencesApi;
  /** 当前页面的节点。 */
  readonly children: ReactNode;
}

/**
 * 页面与导航组的共同父元素：量宽度、写 `data-layout`、画两半，并托管自定义弹层。
 * @param props - 见 {@link InvestAppProps}。
 * @returns 页面壳。
 */
export function InvestApp({ nav, active, onSelect, t, api, children }: InvestAppProps): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const layout = useNavLayout(ref);
  const entries = useSyncExternalStore(nav.subscribe, nav.list, nav.list);
  const { pages, loading, loadError, saving, saveError, reload, save } = useNavPreferences(api);
  const [editorOpen, setEditorOpen] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);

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
    { ref, className: 'dsh-invest-app', 'data-layout': layout },
    createElement(InvestNav, {
      entries: visibleEntries,
      active,
      t,
      onSelect,
      onLongPress: openEditor,
    }),
    createElement('div', { className: 'dsh-invest-app-body' }, children),
    editorOpen
      ? createElement(NavEditor, {
          rows: editorRows,
          t,
          loading,
          saving,
          ...(loadError === null ? {} : { loadError }),
          unavailable: api === undefined,
          ...(saveError === null ? {} : { error: saveError }),
          onRetryLoad: reload,
          onCancel: () => { setEditorOpen(false); },
          onConfirm: async (next: readonly NavPreferenceInput[]) => {
            const ok = await save(next);
            if (ok) setEditorOpen(false);
          },
        })
      : null,
  );
}
