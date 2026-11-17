/**
 * 把 React 面板挂到 Vela 的侧栏 body 上。
 *
 * Vela 的 `mount(ctx, body, header)` 只给 body 与 header；这里负责开 host、接管
 * body 的 padding/overflow、把 tab 条 portal 到 header.slot，并在关闭/重建时清理。
 *
 * @module dsh-invest/client/chart/stock-detail-panel
 */

import { createElement, useState, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StockDetailPanel, type DetailTabStore, type StockDetailChart } from '../components/stock-detail-panel.tsx';
import type { DetailApi } from '../detail-api.ts';
import { resolveDetailColors, subscribeDetailColors } from '../detail-vela-colors.ts';
import type { InstrumentDetailFace, InstrumentDetailInstance } from '../instrument/types.ts';
import { currentInvestService } from '../invest/current.ts';
import type { DetailStream } from '../detail-stream.ts';

/** 挂载参数。 */
export interface StockDetailPanelMountOptions {
  readonly chart: StockDetailChart | undefined;
  readonly body: HTMLElement;
  readonly header: { readonly slot: HTMLElement; setTitle(title: string): void };
  readonly locale: 'zh' | 'en';
  readonly api: DetailApi;
  readonly tabStore: DetailTabStore;
  readonly stream?: DetailStream;
}

/** 挂载句柄。 */
export interface StockDetailPanelHandle {
  onChart(chart?: StockDetailChart): void;
  onOpen(): void;
  destroy(): void;
}

/** 包一层，让 onOpen 能触发一次 React 更新。 */
function Hosted(props: {
  readonly chart: StockDetailChart | undefined;
  readonly locale: 'zh' | 'en';
  readonly api: DetailApi;
  readonly tabStore: DetailTabStore;
  readonly stream?: DetailStream;
  readonly headerSlot: HTMLElement;
  readonly visibilityRoot: HTMLElement;
  readonly registerOpen: (open: () => void) => void;
}): ReactElement {
  const [openKey, setOpenKey] = useState(0);
  props.registerOpen(() => { setOpenKey((value) => value + 1); });
  return createElement(StockDetailPanel, {
    chart: props.chart,
    locale: props.locale,
    api: props.api,
    tabStore: props.tabStore,
    ...(props.stream === undefined ? {} : { stream: props.stream }),
    headerSlot: props.headerSlot,
    visibilityRoot: props.visibilityRoot,
    openKey,
  });
}

/**
 * 挂载面板。
 * @param options - 见 {@link StockDetailPanelMountOptions}。
 * @returns 句柄。
 */
export function mountStockDetailPanel(options: StockDetailPanelMountOptions): StockDetailPanelHandle {
  const face = currentInvestService()?.instrumentDetail;
  if (face !== undefined) return mountInstancePanel(options, face);
  return mountLegacyPanel(options);
}

/** 老核心/没有详情面时的回退：原来的 StockDetailPanel。 */
function mountLegacyPanel(options: StockDetailPanelMountOptions): StockDetailPanelHandle {
  const panel = options.body.closest('.vela-panel');
  const previousPadding = options.body.style.padding;
  const previousOverflow = options.body.style.overflow;
  panel?.classList.add('dsh-invest-stock-detail-panel');
  options.body.style.padding = '0';
  options.body.style.overflow = 'hidden';
  options.header.setTitle('');

  const host = document.createElement('div');
  host.className = 'dsh-invest-stock-detail-host';
  host.style.height = '100%';
  host.style.minHeight = '0';
  options.body.append(host);

  let chart = options.chart;
  let open: () => void = () => {};
  const root: Root = createRoot(host);
  const render = (): void => {
    root.render(createElement(Hosted, {
      chart,
      locale: options.locale,
      api: options.api,
      tabStore: options.tabStore,
      ...(options.stream === undefined ? {} : { stream: options.stream }),
      headerSlot: options.header.slot,
      visibilityRoot: options.body,
      registerOpen: (fn) => { open = fn; },
    }));
  };
  render();

  return {
    onChart(next) {
      chart = next ?? chart;
      render();
    },
    onOpen() {
      open();
    },
    destroy() {
      root.unmount();
      host.remove();
      panel?.classList.remove('dsh-invest-stock-detail-panel');
      options.body.style.padding = previousPadding;
      options.body.style.overflow = previousOverflow;
    },
  };
}


/**
 * 有核心详情面时的 dock 实现：新实例 + dock 模板。
 *
 * tab 条由 DockLayout portal 到 Vela header；body 只画当前 tab。主图已经是 Vela，
 * 不再画第二张 K 线。面板 hidden 时停订阅，展开时 refresh。
 * @param options - Vela 给的 body/header 与图表适配器。
 * @param face - 核心详情服务面。
 * @returns 挂载句柄。
 */
function mountInstancePanel(
  options: StockDetailPanelMountOptions,
  face: InstrumentDetailFace,
): StockDetailPanelHandle {
  const panel = options.body.closest<HTMLElement>('.vela-panel');
  const previousPadding = options.body.style.padding;
  const previousOverflow = options.body.style.overflow;
  panel?.classList.add('dsh-invest-stock-detail-panel');
  options.body.style.padding = '0';
  options.body.style.overflow = 'hidden';
  options.header.setTitle('');

  const host = document.createElement('div');
  host.className = 'dsh-invest-stock-detail-host';
  host.style.height = '100%';
  host.style.minHeight = '0';
  options.body.append(host);

  let chart = options.chart;
  const initialColors = resolveDetailColors(chart);
  let offMarket: (() => void) | undefined;
  let offColors: (() => void) | undefined;
  const instance: InstrumentDetailInstance = face.create({
    variant: 'dock',
    template: 'dock',
    persistKey: 'dock',
    initialTab: 'core:news',
    visible: true,
    chrome: { back: false, search: false, pager: false },
    headerSlot: options.header.slot,
    ...(chart?.symbol === undefined ? {} : { target: { instrumentId: chart.symbol } }),
    upColor: initialColors.up,
    downColor: initialColors.down,
  });

  const sync = (): void => {
    if (chart?.symbol !== undefined && chart.symbol.trim() !== '') {
      instance.controller.setTarget({ instrumentId: chart.symbol });
    }
    const colors = resolveDetailColors(chart);
    instance.controller.setColors(colors.up, colors.down);
  };
  const bindChart = (): void => {
    offMarket?.();
    offColors?.();
    offMarket = chart?.on('market:changed', sync);
    offColors = subscribeDetailColors(chart, sync);
  };
  bindChart();
  sync();

  const syncVisibility = (): void => {
    const hidden = panel?.hidden === true;
    instance.controller.setEnvironmentVisible(!hidden && !document.hidden);
  };
  const observer = panel === undefined ? undefined : new MutationObserver(syncVisibility);
  observer?.observe(panel!, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();

  instance.mount(host);

  return {
    onChart(next) {
      chart = next ?? chart;
      bindChart();
      sync();
    },
    onOpen() {
      instance.controller.refresh();
    },
    destroy() {
      offMarket?.();
      offColors?.();
      observer?.disconnect();
      document.removeEventListener('visibilitychange', syncVisibility);
      instance.dispose();
      host.remove();
      panel?.classList.remove('dsh-invest-stock-detail-panel');
      options.body.style.padding = previousPadding;
      options.body.style.overflow = previousOverflow;
    },
  };
}
