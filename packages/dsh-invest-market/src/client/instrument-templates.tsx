/**
 * 行情页自定义详情模板：板块页（有 K 线）与全球资产 quote-only 页（无 K 线）。
 *
 * 模板只拼核心插槽，不自己取数；tab 与图表仍由核心/各 provider 贡献。
 *
 * @module dsh-invest-market/client/instrument-templates
 */

import { createElement, type ReactNode } from 'react';
import type {
  InstrumentDetailTemplateProps,
  InstrumentDetailTemplateRegistry,
} from 'dsh-invest/client/service';
import type { LocaleSource } from './i18n.ts';

/** 价格/涨跌的本地格式化（模板只读 quoteHint）。 */
function priceText(value: number | undefined, locale: string): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN', { maximumFractionDigits: 4 });
}

/** 涨跌幅。 */
function pctText(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

/** 行情页模板共用的骨架。 */
function MarketLayout(
  props: InstrumentDetailTemplateProps,
  options: { readonly chart: boolean },
): ReactNode {
  const { ctx, slots } = props;
  const price = ctx.quoteHint?.price;
  const changePct = ctx.quoteHint?.changePct;
  const tone = changePct === undefined ? '' : changePct >= 0 ? 'is-up' : 'is-down';
  return createElement('section', {
    className: `dsh-invest-instrument-detail is-${ctx.variant} market-detail`,
    'data-testid': 'instrument-detail-page',
    'data-symbol': ctx.target.instrumentId,
    'data-template': ctx.template,
  },
  slots.header(),
  createElement('div', { className: 'dsh-invest-instrument-scroll' },
    createElement('div', { className: 'dsh-invest-instrument-quote' },
      createElement('div', {
        className: `dsh-invest-instrument-price ${tone}`,
        'data-testid': 'instrument-detail-price',
      },
        createElement('strong', null, priceText(price, ctx.locale)),
        createElement('span', null, pctText(changePct))),
      slots.facts()),
    options.chart
      ? createElement('div', { className: 'dsh-invest-instrument-chart-block' },
        createElement('div', { className: 'dsh-invest-instrument-chart-stage-wrap' },
          slots.chart(),
          createElement('div', { className: 'dsh-invest-instrument-chart-overlay' }, slots.chartOverlay())),
        slots.chartToolbar())
      : null,
    slots.tabs(),
    createElement('div', {
      className: 'dsh-invest-instrument-body',
      'data-testid': 'instrument-detail-body',
    }, slots.tabBody())));
}

/** 板块模板：header + quote + chart + tabs。 */
function BoardTemplate(props: InstrumentDetailTemplateProps): ReactNode {
  return MarketLayout(props, { chart: true });
}

/** 全球资产模板：header + quote + tabs，没有 K 线。 */
function QuoteTemplate(props: InstrumentDetailTemplateProps): ReactNode {
  return MarketLayout(props, { chart: false });
}

/**
 * 注册两个模板。
 * @param templates - 核心模板注册表。
 * @param _localeSource - 保留给未来标题双语；当前标题用英文短名。
 * @returns 撤销函数。
 */
export function registerMarketTemplates(
  templates: InstrumentDetailTemplateRegistry,
  _localeSource: LocaleSource,
): () => void {
  const disposers = [
    templates.register({
      id: 'market:board',
      title: 'Board',
      order: 210,
      defaults: { tabs: [] },
      render: BoardTemplate,
    }),
    templates.register({
      id: 'market:quote',
      title: 'Quote',
      order: 211,
      defaults: { tabs: [] },
      render: QuoteTemplate,
    }),
  ];
  return () => {
    for (const dispose of disposers.reverse()) {
      try { dispose(); } catch { /* 已撤销 */ }
    }
    disposers.length = 0;
  };
}
