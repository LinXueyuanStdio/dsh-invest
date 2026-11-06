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
