/**
 * Vela 的宿主扩展:顶层工具按钮 + 右侧面板。
 *
 * 这些能力属于 **Vela 的 contribution 面**(`registerWidgetAction` /
 * `registerSidePanel`),不是核心库自带的按钮。注册必须发生在 workspace 构造之前
 * (`refreshActions` 只补晚注册的按钮,面板按钮的初始投影仍以构造时为准),所以入口
 * 由 `createVelaController` 在 `new VelaWorkspace` 之前调用一次。
 *
 * @module dsh-invest/client/chart/extensions
 */

import {
  registerIcon,
  registerLegendAction,
  registerSidePanel,
  registerWidgetAction,
  type SidePanelDescriptor,
  type WidgetContext,
} from '@luxalgo/vela/plugin';

/** 面板 id —— 页面/动作只认这些字符串。 */
export const VELA_PANELS = {
  watchlist: 'dsh-invest-watchlist',
  orders: 'dsh-invest-orders',
  journal: 'dsh-invest-journal',
  pine: 'dsh-invest-pine',
} as const;

/** 面板 id 的类型。 */
export type VelaPanelId = (typeof VELA_PANELS)[keyof typeof VELA_PANELS];

/** 已经装过吗:同一页面里重复构造 workspace 不该重复注册。 */
let installed = false;

/** `WidgetContext` 的公开类型还没补上 replay,但文档/运行时给了它;这里按形状取。 */
interface ReplayContext {
  readonly state: { readonly active: boolean };
  readonly bounds: { readonly first: number } | null;
  start(opts: { from: number }): Promise<void>;
  stop(): void;
}

/** 取 context 上的 replay。 */
function replayOf(ctx: WidgetContext): ReplayContext {
  return (ctx as unknown as { replay: ReplayContext }).replay;
}

/** 常用标的:没有真实 watchlist 后端时先给一个能点的起点。 */
const WATCH_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'] as const;

/** 纸面订单只活在这个页面里;真正的 paper 账本在第二阶段接。 */
interface PaperOrder {
  side: 'buy' | 'sell';
  qty: string;
  price: string;
  at: number;
}

const paperOrders: PaperOrder[] = [];

/** 图例里「看源码」要先把源码交给 Pine 面板。 */
let pendingPineSource: string | undefined;

/** 一个元素。 */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 一个按钮。 */
function button(label: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', 'dsh-invest-ext-button', label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** 一条键值说明。 */
function muted(text: string): HTMLParagraphElement {
  return el('p', 'dsh-invest-ext-muted', text);
}

/** 记一条纸面订单;没有执行引擎时至少留下可审计的意图。 */
function placePaperOrder(side: 'buy' | 'sell', qty: string, price: string): void {
  paperOrders.unshift({ side, qty, price, at: Date.now() });
}

/** 画订单列表。 */
function renderOrders(list: HTMLElement): void {
  list.replaceChildren();
  if (paperOrders.length === 0) {
    list.append(muted('还没有纸面订单。'));
    return;
  }
  for (const order of paperOrders) {
    const row = el('div', 'dsh-invest-ext-row');
    row.append(
      el('span', 'dsh-invest-ext-badge', order.side === 'buy' ? 'BUY' : 'SELL'),
      el('span', 'dsh-invest-ext-title', `${order.qty} @ ${order.price}`),
      el('span', 'dsh-invest-ext-muted', new Date(order.at).toLocaleTimeString()),
    );
    list.append(row);
  }
}

/** 注册面板/按钮;只在第一次调用时生效。 */
export function installVelaExtensions(): void {
  if (installed) return;
  installed = true;

  registerIcon('dsh-replay', '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 5.5A5.5 5.5 0 1 1 2.5 8"/><path d="M3 2.5v3h3"/></svg>');
  registerIcon('dsh-pine', '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4"/></svg>');
  registerIcon('dsh-watchlist', '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h7"/></svg>');
  registerIcon('dsh-orders', '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M5 6h6M5 9h4"/></svg>');
  registerIcon('dsh-journal', '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2.5h7.5v11H4z"/><path d="M6 5h4M6 8h4M6 11h2"/></svg>');

  /** 打开/关闭一个面板。 */
  const toggle = (ctx: WidgetContext, id: string): void => { ctx.togglePanel(id); };

  registerWidgetAction({
    id: 'dsh-invest.replay',
    target: 'topbar',
    label: 'Replay',
    icon: 'dsh-replay',
    iconOnly: true,
    align: 'left',
    order: -10,
    mobile: 'bar',
    run: (ctx) => {
      const replay = replayOf(ctx);
      if (replay.state.active) {
        replay.stop();
        ctx.toast('Replay stopped');
        return;
      }
      const bounds = replay.bounds;
      if (bounds === null) {
        ctx.toast('No history to replay yet', 'error');
        return;
      }
      void replay.start({ from: bounds.first });
    },
  });

  registerWidgetAction({
    id: 'dsh-invest.pine',
    target: 'topbar',
    label: 'Pine Editor',
    icon: 'dsh-pine',
    iconOnly: true,
    align: 'left',
    order: -9,
    mobile: 'bar',
    run: (ctx) => { toggle(ctx, VELA_PANELS.pine); },
  });

  registerWidgetAction({
    id: 'dsh-invest.watchlist',
    target: 'topbar',
    label: 'Watchlist',
    icon: 'dsh-watchlist',
    iconOnly: true,
    align: 'right',
    order: -8,
    mobile: 'bar',
    run: (ctx) => { toggle(ctx, VELA_PANELS.watchlist); },
  });

  registerWidgetAction({
    id: 'dsh-invest.orders',
    target: 'topbar',
    label: 'Order Panel',
    icon: 'dsh-orders',
    iconOnly: true,
    align: 'right',
    order: -7,
    mobile: 'bar',
    run: (ctx) => { toggle(ctx, VELA_PANELS.orders); },
  });

  registerWidgetAction({
    id: 'dsh-invest.journal',
    target: 'topbar',
    label: 'Journal',
    icon: 'dsh-journal',
    iconOnly: true,
    align: 'right',
    order: -6,
    mobile: 'menu',
    run: (ctx) => { toggle(ctx, VELA_PANELS.journal); },
  });

  registerWidgetAction({
    id: 'dsh-invest.replay-from-here',
    target: 'context:body',
    label: 'Replay from here',
    icon: 'dsh-replay',
    order: -20,
    run: (ctx) => {
      const from = ctx.pointer?.time;
      if (from === null || from === undefined) return;
      void replayOf(ctx).start({ from });
    },
  });

  registerLegendAction({
    id: 'dsh-invest.indicator-source',
    icon: 'dsh-pine',
    tooltip: 'Open source in Pine Editor',
    when: (indicator) => indicator.source !== undefined,
    run: (ctx, indicator) => {
      pendingPineSource = indicator.source;
      ctx.togglePanel(VELA_PANELS.pine, true);
    },
  });

  const watchlist: SidePanelDescriptor = {
    id: VELA_PANELS.watchlist,
    title: 'Watchlist',
    icon: 'dsh-watchlist',
    order: 10,
    width: 240,
    resizable: true,
    mount(ctx, body) {
      const list = el('div', 'dsh-invest-ext-list');
      const current = muted('');
      const draw = (): void => {
        list.replaceChildren();
        for (const symbol of WATCH_SYMBOLS) {
          const row = el('button', 'dsh-invest-ext-row dsh-invest-ext-row-button');
          row.type = 'button';
          row.append(el('span', 'dsh-invest-ext-title', symbol));
          row.addEventListener('click', () => { ctx.setSymbol(symbol); });
          list.append(row);
        }
        current.textContent = `Current: ${ctx.symbol}`;
      };
      draw();
      body.append(current, list);
      return {
        onChart: () => { draw(); },
      };
    },
  };
  registerSidePanel(watchlist);

  const orders: SidePanelDescriptor = {
    id: VELA_PANELS.orders,
    title: 'Order Panel',
    icon: 'dsh-orders',
    order: 11,
    width: 260,
    mount(_ctx, body) {
      body.append(muted('纸面订单 · 未接执行引擎'));
      const form = el('div', 'dsh-invest-ext-form');
      const side = el('select', 'dsh-invest-ext-input');
      for (const value of ['buy', 'sell']) {
        const option = el('option', undefined, value.toUpperCase());
        option.value = value;
        side.append(option);
      }
      const qty = el('input', 'dsh-invest-ext-input');
      qty.placeholder = '数量';
      qty.inputMode = 'decimal';
      const price = el('input', 'dsh-invest-ext-input');
      price.placeholder = '价格';
      price.inputMode = 'decimal';
      const list = el('div', 'dsh-invest-ext-list');
      renderOrders(list);
      form.append(side, qty, price, button('记录纸面订单', () => {
        if (qty.value.trim() === '' || price.value.trim() === '') return;
        placePaperOrder(side.value as 'buy' | 'sell', qty.value.trim(), price.value.trim());
        renderOrders(list);
        qty.value = '';
        price.value = '';
      }));
      body.append(form, list);
    },
  };
  registerSidePanel(orders);

  const journal: SidePanelDescriptor = {
    id: VELA_PANELS.journal,
    title: 'Journal',
    icon: 'dsh-journal',
    order: 12,
    width: 280,
    resizable: true,
    mount(_ctx, body) {
      body.append(muted('交易日记 · 仅保存在本页'));
      const area = el('textarea', 'dsh-invest-ext-textarea dsh-invest-ext-multiline');
      area.placeholder = '记录这笔交易的理由、风险和复盘…';
      const key = 'dsh-invest.journal';
      try { area.value = window.localStorage.getItem(key) ?? ''; } catch { /* 存储不可用时仍可写 */ }
      area.addEventListener('input', () => {
        try { window.localStorage.setItem(key, area.value); } catch { /* 忽略 */ }
      });
      body.append(area);
    },
  };
  registerSidePanel(journal);

  const pine: SidePanelDescriptor = {
    id: VELA_PANELS.pine,
    title: 'Pine Editor',
    icon: 'dsh-pine',
    order: 9,
    width: 340,
    resizable: true,
    maximizable: true,
    mount(ctx, body) {
      const area = el('textarea', 'dsh-invest-ext-textarea dsh-invest-ext-code');
      area.spellcheck = false;
      area.value = '//@version=5\nindicator("My indicator", overlay=true)\nplot(close, "Close", color=color.blue)';
      const status = muted('');
      body.append(area, button('添加到图表', () => {
        const source = area.value.trim();
        if (source === '') return;
        try {
          ctx.addIndicator({ name: 'Custom indicator', script: source });
          status.textContent = '已添加;刷新后会随 chart.json 恢复。';
        } catch (error) {
          status.textContent = `添加失败:${error instanceof Error ? error.message : String(error)}`;
        }
      }), status);
      return {
        onOpen: () => {
          if (pendingPineSource !== undefined) {
            area.value = pendingPineSource;
            pendingPineSource = undefined;
            status.textContent = '';
          }
        },
      };
    },
  };
  registerSidePanel(pine);
}
