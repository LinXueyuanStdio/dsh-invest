/**
 * 首页自己的搜索面板(回退路径):输入、防抖、键盘与五态 —— 回退弹窗与回退页面
 * 共用的那一份。
 *
 * 当前核心优先用 `createGlobalSymbolSearch`(图表/自选同一套 symbol search);只有
 * 老核心缺这条公开面时,首页才用这份自带结果面的搜索。
 *
 * ## 为什么把面板抽出来
 *
 * 同一个回退搜索既要能在宽屏以模态浮层出现,也要能在窄屏作为页面栈的一整页出现。
 * 两份实现迟早会在「防抖有没有 abort」「disabled 行跳不跳过」上分叉,所以界面
 * 只有一份;外壳(`SearchOverlay` 的 `Modal`,`SearchPage` 的 `PageHeader`)只决定
 * 它长在哪个容器里。
 *
 * ## 五态 + 两种前置态
 *
 * 需求里的五态是 loading / ready / empty / error / warming。输入为空时是 idle
 * (不画结果区),没有 provider 时是 unavailable(说清楚缺什么,不转圈)。
 *
 * ## 一次性查询
 *
 * 输入停 250ms 才查一次;新查询立刻 abort 旧查询;结果落定后不再发请求。刷新不是
 * 搜索的职责。
 *
 * @module dsh-invest-home/client/discover/search-panel
 */

import {
  createElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { fallbackTranslate, type Translate } from '../i18n.ts';
import type {
  HomeSearchResult,
  InvestHomeSearchHub,
  InvestHomeSearchProvider,
} from './search.ts';

/** 输入停顿多久才发查询。 */
export const SEARCH_DEBOUNCE_MS = 250;

/** 面板 props。 */
export interface SearchPanelProps {
  /** 是否处于打开态:为真时重置输入并聚焦(页面恒为真)。 */
  readonly open?: boolean;
  /** 生效的来源;缺席时画 unavailable 而不是转圈。 */
  readonly provider?: InvestHomeSearchProvider;
  /**
   * 离开搜索:选中结果、Esc、或弹窗按 Tab 交还焦点时调用。
   *
   * 弹窗传关闭函数,页面传退栈 —— 面板不关心外面是哪一种。
   */
  onDone(): void;
  /** 文案;缺席时用本地默认字典(英文)。 */
  readonly t?: Translate;
  /**
   * Tab 是否算「离开搜索」。
   *
   * 模态浮层里 Tab 要交还焦点,所以关闭;页面里 Tab 只是移动焦点,不该退栈。
   */
  readonly closeOnTab?: boolean;
}

/** 结果区的状态。 */
type Phase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly results: readonly HomeSearchResult[] }
  | { readonly kind: 'empty' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'warming' }
  | { readonly kind: 'unavailable' };

/** 没有搜索来源注册表时的空订阅/空快照(让 hooks 无条件调用)。 */
const NO_SEARCH_SUBSCRIBE = (): (() => void) => () => undefined;
const NO_SEARCH_PROVIDER = (): undefined => undefined;

/**
 * 订阅搜索来源注册表。
 *
 * 来源可能迟到(provider 在首页之后挂载),所以读注册表而不是只取一次。
 * @param hub - 注册表;缺席时恒 undefined。
 * @returns 当前生效的来源。
 */
export function useSearchProvider(hub: InvestHomeSearchHub | undefined): InvestHomeSearchProvider | undefined {
  return useSyncExternalStore(
    hub?.subscribe ?? NO_SEARCH_SUBSCRIBE,
    hub?.active ?? NO_SEARCH_PROVIDER,
    hub?.active ?? NO_SEARCH_PROVIDER,
  );
}

/** 触屏设备不自动聚焦输入框(否则会弹键盘)。 */
function coarsePointer(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** 错误是不是「标的库正在准备」(provider 可以抛普通错误对象,只认 code)。 */
function isWarming(error: unknown): boolean {
  return typeof error === 'object' && error !== null
    && (error as { readonly code?: unknown }).code === 'warming';
}

/** 一句异常文本。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 从当前项往一个方向找下一条可选项(跳过 disabled;找不到返回 -1)。
 * @param results - 结果。
 * @param current - 当前项下标(-1 = 还没有)。
 * @param delta - 1 = ↓,-1 = ↑。
 * @returns 下一条可选项下标。
 */
function nextEnabled(
  results: readonly HomeSearchResult[],
  current: number,
  delta: 1 | -1,
): number {
  const count = results.length;
  if (count === 0) return -1;
  const start = current < 0 ? (delta > 0 ? -1 : 0) : current;
  for (let step = 1; step <= count; step += 1) {
    const index = ((start + delta * step) % count + count) % count;
    if (results[index]?.disabled !== true) return index;
  }
  return -1;
}

/**
 * 搜索面板。
 * @param props - 开关、来源与文案。
 * @returns combobox/listbox;容器由调用方决定。
 */
export function SearchPanel(props: SearchPanelProps): ReactElement {
  const t = props.t ?? fallbackTranslate;
  const { provider, onDone, closeOnTab } = props;
  const open = props.open ?? true;
  const base = useId().replace(/:/g, '');
  const listId = `${base}-results`;
  const optionId = (index: number): string => `${base}-option-${index}`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const [query, setQuery] = useState('');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [activeIndex, setActiveIndex] = useState(-1);

  /** 立刻发一次查询(防抖到点或重试按钮)。 */
  const run = useCallback((text: string): void => {
    if (provider === undefined) {
      setPhase({ kind: 'unavailable' });
      return;
    }
    seqRef.current += 1;
    const seq = seqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase({ kind: 'loading' });
    setActiveIndex(-1);
    void Promise.resolve()
      .then(() => provider.search(text, controller.signal))
      .then((results) => {
        // 旧查询的落定必须被丢弃:它可能比新查询晚到。
        if (seq !== seqRef.current || controller.signal.aborted) return;
        if (results.length === 0) {
          setPhase({ kind: 'empty' });
          return;
        }
        setActiveIndex(results.findIndex((one) => one.disabled !== true));
        setPhase({ kind: 'ready', results });
      }, (error: unknown) => {
        if (seq !== seqRef.current || controller.signal.aborted) return;
        if (isWarming(error)) {
          setPhase({ kind: 'warming' });
          return;
        }
        setPhase({ kind: 'error', message: messageOf(error) });
      });
  }, [provider]);

  // 打开时重置;关闭时取消在途查询。触屏不抢焦点(会弹键盘)。
  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setPhase({ kind: 'idle' });
    setActiveIndex(-1);
    seqRef.current += 1;
    abortRef.current?.abort();
    if (coarsePointer()) return undefined;
    inputRef.current?.focus();
    return undefined;
  }, [open]);

  // 输入 250ms 内没有新按键才查;新查询立刻取消旧查询。
  useEffect(() => {
    if (!open) {
      seqRef.current += 1;
      abortRef.current?.abort();
      return undefined;
    }
    const text = query.trim();
    seqRef.current += 1;
    abortRef.current?.abort();
    if (text === '') {
      setPhase(provider === undefined ? { kind: 'unavailable' } : { kind: 'idle' });
      setActiveIndex(-1);
      return undefined;
    }
    if (provider === undefined) {
      setPhase({ kind: 'unavailable' });
      return undefined;
    }
    const timer = setTimeout(() => { run(text); }, SEARCH_DEBOUNCE_MS);
    return () => { clearTimeout(timer); };
  }, [open, provider, query, run]);

  // 卸载时取消在途查询(面板关掉后网络请求不该继续跑)。
  useEffect(() => () => {
    seqRef.current += 1;
    abortRef.current?.abort();
  }, []);

  const choose = useCallback((index: number): void => {
    if (phase.kind !== 'ready') return;
    const picked = phase.results[index];
    if (picked === undefined || picked.disabled === true) return;
    try {
      picked.open();
    } catch {
      /* 结果自己回答失败;搜索面不吞第二条错误路径 */
    }
    onDone();
  }, [onDone, phase]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    /*
     * 输入法组合中的按键属于候选词,不是面板的快捷键:中文输入按 Enter 选词时
     * 顺手打开第一条结果是最容易踩的一次误操作。
     */
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'Escape') {
      // 宿主 Modal / PageStackView 也在 document 上监听 Esc;不拦住会退两次。
      event.preventDefault();
      event.stopPropagation();
      onDone();
      return;
    }
    if (event.key === 'Tab') {
      if (closeOnTab === true) onDone();
      return;
    }
    if (phase.kind !== 'ready') return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => nextEnabled(phase.results, current, event.key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      choose(activeIndex);
    }
  };

  const expanded = phase.kind !== 'idle' && phase.kind !== 'unavailable';
  const activeOption = phase.kind === 'ready' && activeIndex >= 0 && activeIndex < phase.results.length
    ? optionId(activeIndex)
    : undefined;

  /** 非 ready 态的结果区(每种都有可断言的文本)。 */
  const stateBlock = ((): ReactElement | null => {
    if (phase.kind === 'loading') {
      return createElement('div', {
        className: 'dsh-invest-home-search-state',
        role: 'status',
      }, t('search.loading'));
    }
    if (phase.kind === 'warming') {
      return createElement('div', { className: 'dsh-invest-home-search-state', role: 'status' },
        createElement('div', null, t('search.warming')),
        createElement('div', { className: 'dsh-invest-home-search-state-hint' }, t('search.warmingHint')));
    }
    if (phase.kind === 'empty') {
      return createElement('div', { className: 'dsh-invest-home-search-state', role: 'status' },
        createElement('div', null, t('search.empty')),
        createElement('div', { className: 'dsh-invest-home-search-state-hint' }, t('search.emptyHint')));
    }
    if (phase.kind === 'unavailable') {
      return createElement('div', { className: 'dsh-invest-home-search-state', role: 'status' },
        createElement('div', null, t('search.unavailable')),
        createElement('div', { className: 'dsh-invest-home-search-state-hint' }, t('search.unavailableHint')));
    }
    if (phase.kind === 'error') {
      return createElement('div', { className: 'dsh-invest-home-search-state', role: 'alert' },
        createElement('div', { className: 'dsh-invest-home-search-error' },
          t('search.error', { message: phase.message })),
        createElement(Button, {
          variant: 'ghost',
          size: 'sm',
          className: 'dsh-invest-home-search-retry',
          onClick: () => {
            const text = query.trim();
            if (text !== '') run(text);
          },
        }, t('search.retry')));
    }
    return null;
  })();

  const list = phase.kind === 'ready'
    ? createElement('ul', {
      id: listId,
      role: 'listbox',
      className: 'dsh-invest-home-search-results',
      'aria-label': t('search.resultsLabel'),
    }, phase.results.map((one, index) => createElement('li', {
      key: one.id,
      id: optionId(index),
      role: 'option',
      'aria-selected': index === activeIndex,
      ...(one.disabled === true ? { 'aria-disabled': true } : {}),
      'data-active': index === activeIndex ? 'true' : 'false',
      className: 'dsh-invest-home-search-option',
      onMouseEnter: () => { setActiveIndex(index); },
      onMouseDown: (event: { preventDefault(): void }) => { event.preventDefault(); },
      onClick: () => { choose(index); },
    },
    one.icon === undefined
      ? null
      : createElement('span', {
        className: 'dsh-invest-home-search-option-icon',
        'aria-hidden': true,
      }, one.icon),
    createElement('span', { className: 'dsh-invest-home-search-option-title' }, one.title),
    one.subtitle === undefined
      ? null
      : createElement('span', { className: 'dsh-invest-home-search-option-subtitle' }, one.subtitle))))
    : null;

  return createElement('div', { className: 'dsh-invest-home-search' },
    createElement('div', { className: 'dsh-invest-home-search-field' },
      createElement(Search, {
        size: 16,
        strokeWidth: 1.75,
        'aria-hidden': true,
        className: 'dsh-invest-home-search-glyph',
      }),
      createElement('input', {
        ref: inputRef,
        type: 'text',
        role: 'combobox',
        className: 'dsh-invest-home-search-input',
        value: query,
        placeholder: t('search.placeholder'),
        'aria-label': t('search.placeholder'),
        'aria-autocomplete': 'list',
        'aria-expanded': expanded,
        ...(expanded ? { 'aria-controls': listId } : {}),
        ...(activeOption === undefined ? {} : { 'aria-activedescendant': activeOption }),
        onChange: (event: { target: { value: string } }) => { setQuery(event.target.value); },
        onKeyDown,
      }),
      query === ''
        ? null
        : createElement('button', {
          type: 'button',
          className: 'dsh-invest-home-search-clear',
          'aria-label': t('search.clear'),
          onClick: () => {
            setQuery('');
            inputRef.current?.focus();
          },
        }, createElement(X, { size: 15, 'aria-hidden': true }))),
    stateBlock,
    list);
}
