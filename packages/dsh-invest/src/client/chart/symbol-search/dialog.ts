/**
 * 核心自己的标的搜索弹窗 —— 与 Vela 内置 `SymbolPicker` 行为对等的一份 DOM 实现。
 *
 * 为什么是 DOM 而不是 React:入口在 Vela 的 widget 回调里,而且打开/关闭要碰
 * `renderer.closeDialogs()` 与 `keymap.pushScope('dialog')` 这些 Vela 侧能力;做成
 * 页面里的 React 模态,这些能力反而要先穿过控制器端口。DOM 弹窗与既有的
 * `order-panel.ts` / `extensions.ts` 是同一条路,也能在 jsdom 里直接测。
 *
 * 弹窗挂到 `document.body`:图表容器带 `container-type`,会成为 `position: fixed`
 * 后代的包含块。
 *
 * 每次 `open()` 重建、`close()` 即移除:页签/展开/查询状态天然回到初始,文案也在
 * 打开时重读(与 Vela 的 `relabel()` 同一时机)。
 *
 * ## 两种容器
 *
 * 默认是模态弹窗;`mode: 'panel'` 去掉遮罩、关闭头与焦点陷阱,只把搜索本体铺进
 * 调用方给的 `host`,供页面栈的一整页复用(首页的 `home-search` 就是这一态)。
 * 面板模式的 Esc/返回归所在页面,不在这里抢。
 *
 * @module dsh-invest/client/chart/symbol-search/dialog
 */

import type { Translate } from '../../i18n.ts';
import { probabilityText } from '../prediction-view.ts';
import {
  SYMBOL_TABS,
  TOP_TICKERS,
  availableTabs,
  avatarColor,
  baseOf,
  compactSymbolText,
  dedupeSymbols,
  defaultMemberOf,
  filterSymbols,
  foldGroups,
  groupKeyOf,
  isGroupRow,
  rowsOfTab,
  symbolKey,
  venueOf,
  venuesOf,
  type SymbolRow,
  type SymbolTab,
} from './model.ts';

/** 一页多少行:滚动近底再取一页。 */
const PAGE = 100;

/** 行高必须与 styles.ts 的 `.dsh-invest-symbol-search-row` 一致。 */
const ROW_HEIGHT = 44;

/** 一次最多挂多少个行节点;13k 标的也只留一个窗口。 */
const WINDOW_ROWS = 150;

/** 窗口上下各多留几行,避免一像素滚动就重排。 */
const OVERSCAN = 20;

/** 列表 padding(styles.ts 的 `.dsh-invest-symbol-search-list` 是 8px)。 */
const LIST_PAD = 8;

/** 最近选择的 `symbolKey` 列表;按页面(同源)存,最多 8 条。 */
const RECENT_KEY = 'dsh-invest:symbol-search:recent:v1';
const RECENT_MAX = 8;

/** 弹窗入参。 */
export interface SymbolSearchOptions {
  /** 当前语言下的翻译函数(每次打开/重绘时求值)。 */
  readonly t: () => Translate;
  /** 当前目录(Vela 的共享索引)。 */
  readonly source: () => readonly SymbolRow[];
  /** 索引落定;目录为空时弹窗显示「正在读取」。 */
  readonly ready?: () => Promise<void>;
  /**
   * 排序 hook(thunk:排名贡献可能在弹窗创建之后才注册)。
   * 返回 `undefined` 时用 {@link TOP_TICKERS} 钉头。
   */
  readonly ranking?: () => ((rows: readonly SymbolRow[]) => readonly SymbolRow[]) | undefined;
  /** 行图标(按行所属 provider 路由);缺省首字母。 */
  readonly iconFor?: (row: SymbolRow) => string | undefined;
  /** 当前标的(`VENUE:TICKER` 形态),用于标记当前行。 */
  readonly current?: () => string;
  /**
   * 是否用窄档(卡片铺满)。判据来自宿主**量测的面板/图表宽度**,不是视口 ——
   * 遮罩挂在 body 上,而侧栏宽度变化时视口宽度一动不动。
   */
  readonly compact?: () => boolean;
  /** 选中一行(提交形态由调用方决定)。 */
  readonly onSelect: (symbol: string) => void;
  /** 覆盖提交形态;缺省是 `provider/prefix:ticker`。 */
  readonly commit?: (row: SymbolRow) => string;
  /** 目录读取失败;空列表时显示错误而不是「暂无可用品种」。 */
  readonly error?: () => boolean;
  /** 重试读取;缺省退回 `ready`。 */
  readonly retry?: () => Promise<void>;
  /** 列表上方的状态提示(索引预热等);空串隐藏。 */
  readonly notice?: () => string | undefined;
  /** 当前自选(`venue:ticker` 原样);用于标出已在自选的行。 */
  readonly watchlist?: () => readonly string[] | undefined;
  /** 加入自选;给定时不在自选的行显示 +。 */
  readonly onAdd?: (symbol: string) => Promise<boolean>;
  /** 打开/关闭(只在真切换时各调一次)。 */
  readonly onOpenChange?: (open: boolean) => void;
  /**
   * 呈现方式。
   *
   * `dialog`(默认)是带遮罩、关闭键与焦点陷阱的模态弹窗;`panel` 去掉了弹窗外壳,
   * 只把搜索本体铺在 `host` 里,供页面栈的一整页复用同一份逻辑。面板模式不锁
   * 背景、不抢 Esc(页面栈自己处理返回),也不在触屏上自动聚焦输入框。
   */
  readonly mode?: 'dialog' | 'panel';
  /** 挂载点;缺省 `document.body`。 */
  readonly host?: HTMLElement;
  /** 诊断出口。 */
  readonly warn?: (message: string) => void;
}

/** 弹窗句柄。 */
export interface SymbolSearchHandle {
  open(query?: string): void;
  close(): void;
  /** 源数据变了但弹窗仍开着时重画(索引补齐、重试完成)。 */
  refresh(): void;
  readonly isOpen: boolean;
  destroy(): void;
}

/** 类名前缀。 */
const C = 'dsh-invest-symbol-search';

/** 同一页面里可能有多个弹窗实例(多张图),id 必须互不冲突。 */
let instanceSequence = 0;

/**
 * 建不出图的 URL。
 *
 * 按 URL 记(不按行):同一个坏 CDN 不该在每次打开、每一行上重新发一次注定失败的
 * 请求。与 Vela 的 `symbol-icon.ts` 同一取舍,缓存跨弹窗实例共享。
 */
const failedIcons = new Set<string>();

/**
 * 建一个带类名的元素(用宿主文档建,iframe 里也能用)。
 * @param doc - 元素所属文档。
 * @param tag - 标签名。
 * @param className - 类名(带前缀)。
 * @returns 元素。
 */
function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}

/**
 * 首字母(最多两个,大写);没有字母数字时给 `?`。
 *
 * 按 Unicode 字母/数字取:A 股与预测市场的中文名否则一律退成 `?`。
 * @param name - 基础资产或 ticker。
 * @returns 徽标文字。
 */
function initialsOf(name: string): string {
  const cleaned = (name === '' ? '?' : name).replace(/[^\p{L}\p{N}]/gu, '');
  return Array.from(cleaned).slice(0, 2).join('').toUpperCase() || '?';
}

/**
 * 把命中片段标出来;归一化(分隔符折叠)命中时整体标出。
 * @param parent - 目标元素。
 * @param text - 原文。
 * @param query - 输入框原文。
 */
function appendHighlighted(parent: HTMLElement, text: string, query: string): void {
  const needle = query.trim();
  if (needle === '' || text === '') {
    parent.textContent = text;
    return;
  }
  const at = text.toUpperCase().indexOf(needle.toUpperCase());
  if (at >= 0) {
    parent.append(text.slice(0, at));
    const mark = parent.ownerDocument.createElement('mark');
    mark.className = `${C}-hit`;
    mark.textContent = text.slice(at, at + needle.length);
    parent.append(mark, text.slice(at + needle.length));
    return;
  }
  if (compactSymbolText(text).includes(compactSymbolText(needle))) {
    const mark = parent.ownerDocument.createElement('mark');
    mark.className = `${C}-hit`;
    mark.textContent = text;
    parent.append(mark);
    return;
  }
  parent.textContent = text;
}

/**
 * 造一个标的搜索弹窗。
 * @param options - 见 {@link SymbolSearchOptions}。
 * @returns 句柄。
 */
export function createSymbolSearch(options: SymbolSearchOptions): SymbolSearchHandle {
  let layer: HTMLDivElement | null = null;
  let card: HTMLDivElement | null = null;
  let input: HTMLInputElement | null = null;
  let list: HTMLDivElement | null = null;
  let notice: HTMLDivElement | null = null;
  let live: HTMLDivElement | null = null;
  let count: HTMLSpanElement | null = null;
  let rows: readonly SymbolRow[] = [];
  let catalogPool: readonly SymbolRow[] = [];
  let expanded = new Set<string>();
  let ranked: { key: string; rows: readonly SymbolRow[] } | undefined;
  let activeTab: SymbolTab = 'all';
  let visible = PAGE;
  let exhausted = false;
  let highlighted = 0;
  /** 当前 DOM 窗口覆盖的 rows 下标区间(右开)。 */
  let windowStart = 0;
  let windowEnd = 0;
  /** 上一次高亮的节点与下标;避免每次 ↑↓ 遍历全部子节点。 */
  let highlightedEl: HTMLElement | null = null;
  let highlightedAtIndex = -1;
  /** 输入合并到下一帧,连续敲键不逐字符重画。 */
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let recent = new Set<string>();
  /** 本次弹窗内成功加入自选的 key;不重读整份自选文档。 */
  const added = new Set<string>();
  /** 打开期间被 inert 的背景节点与 body 原来的 overflow。 */
  let inerted: Array<{ el: HTMLElement; hadInert: boolean; ariaHidden: string | null }> = [];
  let previousOverflow: string | undefined;
  let pending = false;
  /** `ready()` 还没落定;有半份目录时用它给提示,不把列表冻住。 */
  let catalogPending = false;
  let readyFailure = false;
  let readyToken = 0;
  /** 当前池里哪些页签有内容;`all` 恒在。 */
  let tabsAvailable: ReadonlySet<SymbolTab> = new Set(['all']);
  /** 池不变时复用场馆表、页签过滤结果与可用页签。 */
  let venueCache: { key: string; venues: readonly string[] } | undefined;
  let tabCache: { key: string; rows: readonly SymbolRow[] } | undefined;
  let tabsCache: { key: string; tabs: ReadonlySet<SymbolTab> } | undefined;
  let opener: HTMLElement | null = null;
  let onDocumentKeydown: ((event: KeyboardEvent) => void) | null = null;
  let destroyed = false;
  /** 元素、监听与焦点都用宿主文档 —— `host` 在 iframe 里时不能碰上层 document。 */
  const doc = (options.host ?? document.body).ownerDocument;
  const idBase = `${C}-${(instanceSequence += 1)}`;
  /** 页面栈里的嵌入面板:没有遮罩/关闭头,也不抢页面栈的 Esc。 */
  const panel = options.mode === 'panel';
  const coarsePointer = (): boolean => {
    try {
      return doc.defaultView?.matchMedia('(pointer: coarse)').matches === true;
    } catch {
      return false;
    }
  };

  /** 当前语言下的文案。 */
  const t = (key: string, params?: Record<string, string | number>): string => options.t()(key, params);

  const keyOfText = (value: string): string => {
    const colon = value.indexOf(':');
    return colon > 0 ? `${value.slice(0, colon).toLowerCase()}:${value.slice(colon + 1).toUpperCase()}` : value.toUpperCase();
  };

  /** 加入自选:分组 root 落到默认成员,提交形态仍走 commitOf。 */
  const addRow = async (row: SymbolRow): Promise<void> => {
    const onAdd = options.onAdd;
    if (onAdd === undefined) return;
    const target = isGroupRow(row) ? defaultMemberOf(catalogPool, row) ?? row : row;
    const key = symbolKey(target);
    if (added.has(key)) return;
    try {
      if (await onAdd(commitOf(target))) {
        added.add(key);
        render();
        focusInput();
      }
    } catch (error) {
      options.warn?.(`加入自选失败: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const storage = (): Storage | undefined => {
    try {
      return doc.defaultView?.localStorage;
    } catch {
      return undefined;
    }
  };

  const readRecent = (): Set<string> => {
    try {
      const raw = storage()?.getItem(RECENT_KEY);
      if (raw === null || raw === undefined) return new Set();
      const parsed = JSON.parse(raw) as unknown;
      return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []);
    } catch {
      return new Set();
    }
  };

  const rememberRecent = (key: string): Set<string> => {
    const next = [key, ...[...recent].filter((value) => value !== key)].slice(0, RECENT_MAX);
    recent = new Set(next);
    try {
      storage()?.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* 隐私模式/配额:最近选择只是增强,失败不影响搜索 */
    }
    return recent;
  };

  /**
   * 池指纹:长度 + 首/尾/四分位/中位。源数组可能在原地增删(Vela 索引),所以缓存
   * 不能只靠数组身份。
   * @param rows - 池。
   * @returns 指纹。
   */
  const poolKeyOf = (rows: readonly SymbolRow[]): string => {
    if (rows.length === 0) return '0';
    const at = [0, rows.length >> 2, rows.length >> 1, (rows.length * 3) >> 2, rows.length - 1];
    return `${rows.length}:${at.map((index) => symbolKey(rows[index]!)).join('|')}`;
  };

  /**
   * 目录 + 排序(每次刷新读一次源;排序按池指纹缓存,敲键只重过滤)。
   *
   * 指纹采样首/尾/四分位/中位:上游的 `长度 + 首尾` 在同长度中间重排时看不见,
   * 这里用 O(1) 的几个点把大部分中间变化抓出来。
   * @param hook - 本次刷新取到的排序函数。
   * @returns 排好序的池。
   */
  const rankedPool = (
    hook: ((rows: readonly SymbolRow[]) => readonly SymbolRow[]) | undefined,
  ): readonly SymbolRow[] => {
    const raw = options.source();
    if (hook === undefined) return raw;
    const key = poolKeyOf(raw);
    if (ranked === undefined || ranked.key !== key) ranked = { key, rows: dedupeSymbols(hook(raw)) };
    return ranked.rows;
  };

  /**
   * 把已展开分组的成员插到它的 root 行下面。
   *
   * 成员从**整个池**取(当前页/查询没匹配到的成员也要列出来),已经单独出现在
   * 列表里的行跳过,避免同一行出现两次。
   * @param folded - 折叠后的行。
   * @param pool - 整个池。
   * @returns 可以渲染的行。
   */
  const expandRows = (
    folded: readonly SymbolRow[],
    pool: readonly SymbolRow[],
  ): readonly SymbolRow[] => {
    if (expanded.size === 0) return folded;
    const present = new Set(folded.map((row) => symbolKey(row)));
    const groups = new Map<string, SymbolRow[]>();
    for (const row of pool) {
      if (row.group == null || isGroupRow(row)) continue;
      const key = groupKeyOf(row);
      const list = groups.get(key);
      if (list === undefined) groups.set(key, [row]);
      else list.push(row);
    }
    const out: SymbolRow[] = [];
    for (const row of folded) {
      out.push(row);
      if (!isGroupRow(row) || !expanded.has(groupKeyOf(row))) continue;
      for (const member of groups.get(groupKeyOf(row)) ?? []) {
        const key = symbolKey(member);
        if (present.has(key)) continue;
        present.add(key);
        out.push(member);
      }
    }
    return out;
  };

  /**
   * 算一页结果。
   * @param limit - 这一页最多多少行。
   * @returns 折叠后的行。
   */
  const computeRows = (limit: number): readonly SymbolRow[] => {
    const hook = options.ranking?.();
    const pool = rankedPool(hook);
    catalogPool = pool;
    const poolKey = poolKeyOf(pool);
    tabsAvailable = tabsCache?.key === poolKey ? tabsCache.tabs : availableTabs(pool);
    tabsCache = { key: poolKey, tabs: tabsAvailable };
    if (!tabsAvailable.has(activeTab)) activeTab = 'all';
    const tabKey = `${poolKey}:${activeTab}`;
    const tabbed = tabCache?.key === tabKey ? tabCache.rows : rowsOfTab(pool, activeTab);
    tabCache = { key: tabKey, rows: tabbed };
    const venues = venueCache?.key === poolKey ? venueCache.venues : venuesOf(pool);
    venueCache = { key: poolKey, venues };
    const filtered = filterSymbols(
      tabbed,
      input?.value ?? '',
      limit,
      hook === undefined ? TOP_TICKERS : false,
      venues,
      recent,
    );
    exhausted = filtered.length < limit;
    return expandRows(foldGroups(filtered), pool);
  };

  /** 空态文案:目录还没落定 -> 读取中;有查询 -> 没有匹配;否则暂无可用。 */
  const emptyText = (): string => {
    if (pending) return t('symbolSearch.loading');
    if (readyFailure || options.error?.() === true) return t('symbolSearch.error');
    return t((input?.value ?? '') === '' ? 'symbolSearch.empty' : 'symbolSearch.noMatch');
  };

  /** 把高亮落到第 `highlighted` 行并滚进视野;只改前后两个节点。 */
  const renderHighlight = (): void => {
    if (list === null) return;
    if (highlightedAtIndex === highlighted && highlightedEl?.isConnected === true) return;
    if (highlightedEl !== null && highlightedEl.isConnected) {
      delete highlightedEl.dataset['highlighted'];
      highlightedEl.setAttribute('aria-selected', 'false');
    }
    const next = list.querySelector<HTMLElement>(`[data-i="${highlighted}"]`);
    if (next === null) {
      highlightedEl = null;
      highlightedAtIndex = -1;
      input?.removeAttribute('aria-activedescendant');
      return;
    }
    next.dataset['highlighted'] = '1';
    next.setAttribute('aria-selected', 'true');
    input?.setAttribute('aria-activedescendant', next.id);
    next.scrollIntoView({ block: 'nearest' });
    highlightedEl = next;
    highlightedAtIndex = highlighted;
  };

  /**
   * 选中一行要提交的形态:provider 优先(核心的 venue id 就是 provider 注册名),
   * 其次 listing 前缀,都没有就裸 ticker。
   * @param row - 被选中的行。
   * @returns 提交串。
   */
  const commitOf = (row: SymbolRow): string => {
    if (options.commit !== undefined) return options.commit(row);
    const venue = row.provider ?? row.prefix;
    return venue === undefined ? row.ticker : `${venue}:${row.ticker}`;
  };

  /**
   * 选中一行:分组 root 加载它标记的默认成员,其它行就是自己。
   * @param row - 被点/被回车选中的行。
   */
  const chooseRow = (row: SymbolRow): void => {
    const target = isGroupRow(row) ? defaultMemberOf(catalogPool, row) ?? row : row;
    rememberRecent(symbolKey(target));
    options.onSelect(commitOf(target));
    closeDialog();
  };

  /**
   * 移动高亮(夹在列表边界内)。
   * @param delta - +1 下移,-1 上移。
   */
  const moveHighlight = (delta: number): void => {
    if (rows.length === 0) return;
    const next = Math.min(rows.length - 1, Math.max(0, highlighted + delta));
    if (next === highlighted) return;
    highlighted = next;
    if (list !== null && (next < windowStart || next >= windowEnd)) {
      const maxStart = Math.max(0, rows.length - WINDOW_ROWS);
      const start = Math.min(maxStart, Math.max(0, next - Math.floor(WINDOW_ROWS / 2)));
      list.scrollTop = start * ROW_HEIGHT + LIST_PAD;
      render();
      return;
    }
    renderHighlight();
  };

  /**
   * 原地展开/收起一个分组:滚动位置与高亮行都保持原处。
   * @param row - root 行。
   */
  const toggleExpand = (row: SymbolRow): void => {
    const node = list;
    if (node === null) return;
    const key = groupKeyOf(row);
    if (!expanded.delete(key)) expanded.add(key);
    const scrollTop = node.scrollTop;
    const previous = rows[highlighted];
    rows = computeRows(visible);
    const at = previous === undefined ? -1 : rows.indexOf(previous);
    highlighted = at >= 0 ? at : Math.min(highlighted, Math.max(0, rows.length - 1));
    syncTabs();
    render();
    node.scrollTop = scrollTop;
  };

  /** 当前标的的 `symbolKey` 形态(大写场馆比较);空串表示没有当前项。 */
  const currentKey = (): string => {
    const current = options.current?.() ?? '';
    const colon = current.indexOf(':');
    return colon > 0
      ? `${current.slice(0, colon).toLowerCase()}:${current.slice(colon + 1).toUpperCase()}`
      : current.toUpperCase();
  };

  /**
   * 首字母头像(图标缺席或加载失败时)。
   * @param node - 头像元素。
   * @param row - 行数据。
   */
  const paintInitials = (node: HTMLElement, row: SymbolRow): void => {
    node.textContent = initialsOf(baseOf(row));
    node.style.background = avatarColor(row.ticker);
  };

  /**
   * 一行的 DOM。
   * @param row - 行数据。
   * @param index - 在当前列表里的下标(高亮/事件靠它)。
   * @param current - 当前标的的 `symbolKey` 形态(整次渲染只算一次)。
   * @param query - 输入框原文(命中高亮)。
   * @param inWatchlist - 这一行 / 它的默认成员是否已在自选。
   * @param canAdd - 是否显示加入自选按钮。
   * @returns 行元素。
   */
  const rowEl = (
    row: SymbolRow,
    index: number,
    current: string,
    query: string,
    inWatchlist: boolean,
    canAdd: boolean,
  ): HTMLElement => {
    const node = el(doc, 'div', `${C}-row`);
    node.id = `${idBase}-opt-${index}`;
    node.setAttribute('role', 'option');
    node.setAttribute('aria-selected', 'false');
    node.dataset['i'] = String(index);
    node.dataset['ticker'] = row.ticker;
    const avatar = el(doc, 'span', `${C}-avatar`);
    const icon = options.iconFor?.(row);
    if (icon !== undefined && icon !== '' && !failedIcons.has(icon)) {
      const img = doc.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      // 与 Vela 一样带 CORS:不带的话这张图会把整张画布标脏,PNG 导出就带不上它。
      img.crossOrigin = 'anonymous';
      img.src = icon;
      img.addEventListener('error', () => {
        failedIcons.add(icon);
        img.remove();
        paintInitials(avatar, row);
      }, { once: true });
      avatar.append(img);
    } else {
      paintInitials(avatar, row);
    }
    const main = el(doc, 'span', `${C}-main`);
    const prediction = (row.type ?? '').toLowerCase() === 'prediction';
    const ticker = el(doc, 'span', `${C}-ticker`);
    // 预测市场的 ticker 是市场 id,主行给事件标题;没有事件标题时退回 ticker。
    appendHighlighted(ticker, prediction ? (row.eventTitle?.trim() || row.ticker) : row.ticker, query);
    main.append(ticker);
    const secondary = prediction
      ? row.description ?? row.ticker
      : row.description ?? row.type;
    if (secondary !== undefined && secondary !== '') {
      const desc = el(doc, 'span', `${C}-desc`);
      appendHighlighted(desc, secondary, query);
      main.append(desc);
    }
    node.append(avatar, main);
    if (prediction) {
      node.dataset['prediction'] = '1';
      if (row.price !== undefined && Number.isFinite(row.price)) {
        const probability = probabilityText(row.price);
        const prob = el(doc, 'span', `${C}-prob`);
        prob.textContent = probability;
        const label = t('symbolSearch.probability', { p: probability });
        prob.setAttribute('aria-label', label);
        prob.title = label;
        node.append(prob);
      }
    }
    if (isGroupRow(row)) {
      node.dataset['group'] = '1';
      const expander = el(doc, 'button', `${C}-expander`);
      expander.type = 'button';
      expander.setAttribute('aria-label', t('symbolSearch.showContracts'));
      expander.setAttribute('aria-expanded', String(expanded.has(groupKeyOf(row))));
      expander.textContent = expanded.has(groupKeyOf(row)) ? '▾' : '▸';
      node.append(expander);
    } else if (row.group != null && expanded.has(groupKeyOf(row))) {
      node.dataset['member'] = '1';
    }
    if (inWatchlist) {
      node.dataset['inWatchlist'] = '1';
      const mark = el(doc, 'span', `${C}-in-watchlist`);
      mark.textContent = '✓';
      const label = t('symbolSearch.inWatchlist');
      mark.setAttribute('aria-label', label);
      mark.title = label;
      node.append(mark);
    } else if (canAdd) {
      const add = el(doc, 'button', `${C}-add`);
      add.type = 'button';
      add.textContent = '+';
      const label = t('symbolSearch.addToWatchlist');
      add.setAttribute('aria-label', label);
      add.title = label;
      node.append(add);
    }
    const venue = venueOf(row);
    if (venue !== undefined && venue !== '') {
      node.dataset['venue'] = venue;
      const badge = el(doc, 'span', `${C}-badge`);
      badge.dataset['p'] = row.provider ?? venue;
      badge.textContent = venue;
      node.append(badge);
    }
    const currentTicker = current.includes(':') ? current.slice(current.lastIndexOf(':') + 1) : current;
    const exactCurrent = symbolKey(row) === current;
    // 没有场馆的行(执行票据)只能按 ticker 认当前项;有场馆的行必须精确匹配,
    // 否则同一个 ticker 在多个源里会同时被标成当前。
    const bareCurrent = row.provider === undefined && row.prefix === undefined
      && row.ticker.toUpperCase() === currentTicker;
    if (exactCurrent || bareCurrent) {
      node.dataset['current'] = '1';
      node.setAttribute('aria-current', 'true');
    }
    return node;
  };

  /** 可见的结果数(读屏播报走 live region,这里 aria-hidden)。 */
  const syncCount = (): void => {
    if (count === null) return;
    count.hidden = rows.length === 0;
    count.textContent = rows.length === 0 ? '' : `${rows.length}${exhausted ? '' : '+'}`;
  };

  /** 稳定 live region:空态与结果数在这里播报,不随列表重建。 */
  const syncLive = (): void => {
    if (live === null) return;
    live.textContent = rows.length === 0
      ? emptyText()
      : t('symbolSearch.results', { n: exhausted ? String(rows.length) : `${rows.length}+` });
  };

  /** 同步列表上方的状态提示。 */
  const syncNotice = (): void => {
    if (notice === null) return;
    const text = options.notice?.()
      ?? (catalogPending && rows.length > 0 ? t('symbolSearch.loading') : '');
    notice.hidden = text === '';
    notice.textContent = text;
  };

  /** 重画当前窗口(空态也在这里)。 */
  const render = (): void => {
    const node = list;
    if (node === null) return;
    syncNotice();
    syncLive();
    syncCount();
    input?.setAttribute('aria-expanded', String(rows.length > 0));
    highlightedEl = null;
    highlightedAtIndex = -1;
    node.replaceChildren();
    if (rows.length === 0) {
      const empty = el(doc, 'div', `${C}-empty`);
      empty.textContent = emptyText();
      node.append(empty);
      const retry = options.retry ?? options.ready;
      if (retry !== undefined && !pending && (readyFailure || options.error?.() === true)) {
        const button = el(doc, 'button', `${C}-retry`);
        button.type = 'button';
        button.textContent = t('symbolSearch.retry');
        button.addEventListener('click', () => {
          pending = true;
          readyFailure = false;
          render();
          void retry().then(() => {
            pending = false;
            refresh();
          }, () => {
            pending = false;
            readyFailure = true;
            refresh();
          });
        });
        node.append(button);
      }
      return;
    }
    const current = currentKey();
    const query = (input?.value ?? '').trim();
    const watchlist = new Set([...(options.watchlist?.() ?? []).map(keyOfText), ...added]);
    const canAdd = options.onAdd !== undefined;
    const maxStart = Math.max(0, rows.length - WINDOW_ROWS);
    const topRow = Math.max(0, Math.floor((node.scrollTop - LIST_PAD) / ROW_HEIGHT));
    windowStart = Math.min(maxStart, Math.max(0, topRow - OVERSCAN));
    windowEnd = Math.min(rows.length, windowStart + WINDOW_ROWS);
    const fragment = doc.createDocumentFragment();
    if (windowStart > 0) {
      const spacer = el(doc, 'div', `${C}-spacer`);
      spacer.setAttribute('aria-hidden', 'true');
      spacer.style.height = `${windowStart * ROW_HEIGHT}px`;
      fragment.append(spacer);
    }
    for (let index = windowStart; index < windowEnd; index += 1) {
      const row = rows[index]!;
      const target = isGroupRow(row) ? defaultMemberOf(catalogPool, row) ?? row : row;
      fragment.append(rowEl(row, index, current, query, watchlist.has(symbolKey(target)), canAdd));
    }
    if (windowEnd < rows.length) {
      const spacer = el(doc, 'div', `${C}-spacer`);
      spacer.setAttribute('aria-hidden', 'true');
      spacer.style.height = `${(rows.length - windowEnd) * ROW_HEIGHT}px`;
      fragment.append(spacer);
    }
    node.append(fragment);
    renderHighlight();
  };

  /** 取消尚未执行的输入重画。 */
  const cancelScheduled = (): void => {
    if (refreshTimer === undefined) return;
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
  };

  /** 输入合并到下一帧。 */
  const scheduleRefresh = (): void => {
    cancelScheduled();
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      if (layer !== null) refresh();
    }, 16);
  };

  /** 重算一页并整表重画(输入/切页签都走它)。 */
  const refresh = (): void => {
    cancelScheduled();
    if (list === null) return;
    visible = PAGE;
    highlighted = 0;
    rows = computeRows(visible);
    syncTabs();
    list.scrollTop = 0;
    render();
  };

  /**
   * 追加新一页:只 append 多出来的行,已上屏的行不重排。
   *
   * `computeRows` 的顺序在 limit 变大时是稳定超集,这是能只 append 的前提。
   */
  const grow = (): void => {
    if (list === null) return;
    rows = computeRows(visible);
    syncTabs();
    render();
  };

  /**
   * 等索引落定后重画。
   *
   * **总是**订阅,而不是只在目录为空时:多个源里只要有一个先落了,`source()` 就
   * 非空,但其余源还在建 —— 不订阅的话首屏会冻在半份目录上,而且短于 PAGE 的
   * 半份目录会让 `exhausted` 提前为真,滚动再也长不出来。
   */
  const startReady = (): void => {
    const ready = options.ready;
    readyFailure = false;
    catalogPending = ready !== undefined;
    pending = ready !== undefined && options.source().length === 0;
    if (ready === undefined) return;
    const token = (readyToken += 1);
    const settle = (): void => {
      if (token !== readyToken || layer === null) return;
      pending = false;
      catalogPending = false;
      refresh();
    };
    void ready().then(settle, (error: unknown) => {
      options.warn?.(`标的目录读取失败: ${error instanceof Error ? error.message : String(error)}`);
      readyFailure = true;
      settle();
    });
  };

  /** 把输入框的值换成大写查询词,光标放到末尾。 */
  const setInput = (value: string): void => {
    if (input === null) return;
    input.value = value.toUpperCase();
    input.setSelectionRange(input.value.length, input.value.length);
  };

  /** 聚焦输入框并把光标放到末尾。 */
  const focusInput = (): void => {
    if (input === null) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };

  /** 切换页签的选中态。 */
  const syncTabs = (): void => {
    if (card === null) return;
    for (const node of card.querySelectorAll<HTMLElement>(`.${C}-tab`)) {
      const tab = node.dataset['tab'] as SymbolTab;
      node.hidden = !tabsAvailable.has(tab);
      node.setAttribute('aria-selected', String(tab === activeTab));
      node.tabIndex = tab === activeTab ? 0 : -1;
      if (list !== null) node.setAttribute('aria-controls', list.id);
    }
  };

  /** 建 DOM(每次打开一次)。 */
  const build = (): void => {
    const text = options.t();
    layer = el(doc, 'div', panel ? `${C}-layer is-panel` : `${C}-layer`);
    if (panel) {
      layer.setAttribute('role', 'search');
    } else {
      // 窄档由宿主的量测结果决定;拿不到量测(测试替身/隐藏面板)时保持宽档。
      layer.dataset['mode'] = options.compact?.() === true ? 'compact' : 'wide';
    }
    card = el(doc, 'div', panel ? `${C}-card is-panel` : `${C}-card`);
    if (!panel) {
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', text('symbolSearch.title'));
    }

    // 面板模式由页面的 header 提供标题与返回,不再画第二套头。
    let head: HTMLDivElement | null = null;
    if (!panel) {
      head = el(doc, 'div', `${C}-head`);
      const title = el(doc, 'h2', `${C}-title`);
      title.textContent = text('symbolSearch.title');
      const close = el(doc, 'button', `${C}-close`);
      close.type = 'button';
      close.setAttribute('aria-label', text('symbolSearch.close'));
      close.textContent = '×';
      close.addEventListener('click', () => { closeDialog(); });
      head.append(title, close);
    }

    const searchRow = el(doc, 'div', `${C}-searchrow`);
    input = el(doc, 'input', `${C}-input`);
    input.type = 'text';
    input.placeholder = text('symbolSearch.searchPlaceholder');
    input.setAttribute('aria-label', text('symbolSearch.search'));
    input.title = text('symbolSearch.searchHint');
    input.setAttribute('spellcheck', 'false');
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', () => {
      if (input === null) return;
      const upper = input.value.toUpperCase();
      if (input.value !== upper) {
        const start = input.selectionStart;
        const end = input.selectionEnd;
        input.value = upper;
        if (start !== null && end !== null) input.setSelectionRange(start, end);
      }
      scheduleRefresh();
    });
    input.addEventListener('keydown', (event) => {
      // 输入法合成期间方向键/回车属于候选词窗口,不是列表导航。
      if (input === null || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'ArrowDown') moveHighlight(1);
      else if (event.key === 'ArrowUp') moveHighlight(-1);
      else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const pick = rows[highlighted];
        if (pick === undefined || !isGroupRow(pick)) return;
        const key = groupKeyOf(pick);
        const atEnd = (input.selectionStart ?? 0) === input.value.length;
        const atStart = (input.selectionStart ?? 0) === 0;
        if (event.key === 'ArrowRight' && atEnd && !expanded.has(key)) {
          event.preventDefault();
          toggleExpand(pick);
        } else if (event.key === 'ArrowLeft' && atStart && expanded.has(key)) {
          event.preventDefault();
          toggleExpand(pick);
        }
        return;
      } else if (event.key === 'Enter') {
        const pick = rows[highlighted];
        if (pick !== undefined) chooseRow(pick);
        return;
      } else return;
      event.preventDefault();
    });
    count = el(doc, 'span', `${C}-count`);
    count.setAttribute('aria-hidden', 'true');
    count.hidden = true;
    searchRow.append(input, count);

    const tabs = el(doc, 'div', `${C}-tabs`);
    tabs.setAttribute('role', 'tablist');
    for (const tab of SYMBOL_TABS) {
      const button = el(doc, 'button', `${C}-tab`);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.dataset['tab'] = tab.id;
      button.id = `${idBase}-tab-${tab.id}`;
      button.textContent = text(tab.labelKey);
      button.addEventListener('click', () => {
        activeTab = tab.id;
        syncTabs();
        refresh();
      });
      tabs.append(button);
    }

    live = el(doc, 'div', `${C}-sr`);
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');

    tabs.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
      const buttons = [...tabs.querySelectorAll<HTMLButtonElement>(`.${C}-tab`)].filter((node) => !node.hidden);
      if (buttons.length === 0) return;
      const at = buttons.findIndex((node) => node.getAttribute('aria-selected') === 'true');
      const next = event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (at + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      event.preventDefault();
      const button = buttons[next]!;
      button.focus();
      button.click();
    });

    notice = el(doc, 'div', `${C}-notice`);
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.hidden = true;

    list = el(doc, 'div', `${C}-list`);
    list.id = `${idBase}-list`;
    list.setAttribute('role', 'listbox');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', list.id);
    list.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      const row = target?.closest<HTMLElement>(`.${C}-row`);
      if (row === null || row === undefined) return;
      const index = Number(row.dataset['i']);
      const entry = rows[index];
      if (entry === undefined) return;
      const add = target?.closest(`.${C}-add`);
      if (add !== null && add !== undefined) {
        void addRow(entry);
        return;
      }
      const expander = target?.closest(`.${C}-expander`);
      if (expander !== null && expander !== undefined) {
        toggleExpand(entry);
        return;
      }
      chooseRow(entry);
    });
    list.addEventListener('scroll', () => {
      const node = list;
      if (node === null) return;
      const topRow = Math.max(0, Math.floor((node.scrollTop - LIST_PAD) / ROW_HEIGHT));
      if (topRow <= windowStart - OVERSCAN || topRow >= windowEnd - OVERSCAN) render();
      if (exhausted) return;
      // 触底前 200px 就加载:13k 标的的场馆靠它一页页长到完整目录。
      if (node.scrollTop + node.clientHeight < node.scrollHeight - 200) return;
      visible += PAGE;
      grow();
    });

    if (head !== null) card.append(head);
    card.append(searchRow, tabs, notice, live, list);
    syncNotice();
    layer.append(card);
    if (!panel) {
      card.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab' || card === null) return;
        const focusable = [...card.querySelectorAll<HTMLElement>('button, input')]
          .filter((node) => !node.hasAttribute('disabled'));
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (!event.shiftKey && doc.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && doc.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      });
      layer.addEventListener('mousedown', (event) => {
        // 只有点在遮罩本身才算外面;点在卡片里(冒泡到这里)不关。
        if (event.target === layer) closeDialog();
      });
    }
    syncTabs();
  };

  /** 打开时把背景移出可交互/可读树,并锁住 body 滚动。 */
  const lockBackground = (): void => {
    const body = doc.body;
    if (body === null || layer === null) return;
    const top = layer.parentElement;
    for (const child of [...body.children]) {
      if (child === layer || (top !== null && (child === top || child.contains(top)))) continue;
      if (child.nodeType !== 1) continue;
      const element = child as HTMLElement;
      inerted.push({
        el: element,
        hadInert: element.hasAttribute('inert'),
        ariaHidden: element.getAttribute('aria-hidden'),
      });
      element.setAttribute('inert', '');
      element.setAttribute('aria-hidden', 'true');
    }
    if (body.style.overflow !== 'hidden') {
      previousOverflow = body.style.overflow;
      body.style.overflow = 'hidden';
    }
  };

  const unlockBackground = (): void => {
    for (const entry of inerted) {
      if (!entry.hadInert) entry.el.removeAttribute('inert');
      if (entry.ariaHidden === null) entry.el.removeAttribute('aria-hidden');
      else entry.el.setAttribute('aria-hidden', entry.ariaHidden);
    }
    inerted = [];
    if (previousOverflow !== undefined) {
      doc.body.style.overflow = previousOverflow;
      previousOverflow = undefined;
    }
  };

  /** 关掉弹窗:摘监听、移除节点、还焦点、通知一次。 */
  function closeDialog(): void {
    if (layer === null) return;
    if (onDocumentKeydown !== null) {
      doc.removeEventListener('keydown', onDocumentKeydown, true);
      onDocumentKeydown = null;
    }
    readyToken += 1;
    pending = false;
    unlockBackground();
    const focusBack = opener;
    opener = null;
    layer.remove();
    layer = null;
    card = null;
    input = null;
    list = null;
    notice = null;
    live = null;
    count = null;
    rows = [];
    highlighted = 0;
    if (focusBack !== null && focusBack.isConnected) focusBack.focus();
    options.onOpenChange?.(false);
  }

  /**
   * 打开弹窗。
   * @param query - 预填查询词;已打开时替换当前查询。
   */
  function open(query?: string): void {
    if (destroyed) return;
    if (layer !== null) {
      if (query !== undefined) setInput(query);
      if (!coarsePointer()) focusInput();
      refresh();
      return;
    }
    recent = readRecent();
    // 面板模式不抢焦点归还:页面栈自己记着打开它的控件。
    const active = panel ? null : doc.activeElement;
    opener = active !== null && typeof (active as HTMLElement).focus === 'function' ? active as HTMLElement : null;
    build();
    (options.host ?? doc.body).append(layer!);
    if (!panel) lockBackground();
    setInput(query ?? '');
    if (panel) {
      // Esc / 返回手势归所在页面;面板只画搜索本体。
      onDocumentKeydown = null;
    } else {
      onDocumentKeydown = (event) => {
        // 合成中的 Escape 是在关候选词,不是在关弹窗。
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key !== 'Escape') return;
        event.preventDefault();
        closeDialog();
      };
      doc.addEventListener('keydown', onDocumentKeydown, true);
    }
    startReady();
    // 触屏不自动聚焦输入框(避免键盘突然弹出);页面/浮层都靠用户点输入框。
    if (!panel || !coarsePointer()) focusInput();
    refresh();
    options.onOpenChange?.(true);
  }

  /** 关闭并释放。 */
  function destroy(): void {
    if (destroyed) return;
    closeDialog();
    destroyed = true;
  }

  return {
    open,
    close: closeDialog,
    refresh,
    get isOpen(): boolean {
      return layer !== null;
    },
    destroy,
  };
}
