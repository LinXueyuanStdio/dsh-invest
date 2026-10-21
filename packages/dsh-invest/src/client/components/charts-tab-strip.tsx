/**
 * 图表标签条：菜单触发器 / 一排 tab / 新建。
 *
 * 纯展示 —— 打开哪张、关哪张都由宿主页面决定。这样「关闭不能顺带切换」这种
 * 交互约束可以只靠 `stopPropagation` 实现，而不用把状态机搬进组件。
 *
 * 视觉目标是 `docs/openchart/charts.png`：当前 tab 像一张凸起的小卡片、盖住下面
 * 那条 1px 分隔线；头像是 ticker 首字母（**不伪造交易所 logo**），底色由 symbol
 * 稳定哈希到 6 个色位。
 *
 * @module dsh-invest/client/components/charts-tab-strip
 */

import { ChevronDown, ChevronUp, Plus, SquareStack, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent, type ReactElement } from 'react';
import type { ChartSummary } from '../../shared/charts.ts';
import type { Translate } from '../i18n.ts';

/** 入参。 */
export interface ChartsTabStripProps {
  readonly t: Translate;
  /** 只含「打开着的」图，顺序即 tab 顺序。 */
  readonly charts: readonly ChartSummary[];
  readonly active: string | null;
  readonly menuOpen: boolean;
  readonly onSelect: (slug: string) => void;
  readonly onClose: (slug: string) => void;
  readonly onCreate: () => void;
  readonly onOpenMenu: () => void;
}

/** 标的的 ticker 段（`BINANCE:BTCUSDT` → `BTCUSDT`）。 */
function tickerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? symbol : symbol.slice(at + 1);
}

/** 头像里的那个字母：ticker 首字母；没有标的时退回名字首字母。 */
function initialOf(chart: ChartSummary): string {
  const source = tickerOf(chart.symbol) || chart.name;
  return (source.trim()[0] ?? '?').toUpperCase();
}

/**
 * 稳定色位：同一个 symbol 永远同一个底色。
 *
 * 用简单累加而不是随机/索引：数组顺序一变，颜色跟着变会让人以为认错了图。
 */
function toneOf(symbol: string): number {
  let sum = 0;
  for (const char of symbol) sum = (sum + char.codePointAt(0)!) % 6;
  return sum;
}

/** 标签条。 */
export function ChartsTabStrip(props: ChartsTabStripProps): ReactElement {
  const { t, charts, active, menuOpen } = props;
  const stripRef = useRef<HTMLDivElement>(null);

  /*
   * 当前 tab 自己滚进可视区：tab 一多，横向滚动条又被隐藏，切到一张藏在右边的图
   * 会让「现在看的是哪张」完全看不出来。
   */
  useEffect(() => {
    const strip = stripRef.current;
    if (strip === null) return;
    const selected = strip.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    selected?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  /** 键盘：左右/Home/End 在 tab 之间移动（WAI-ARIA 的自动激活）。 */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number): void => {
    const keys: Record<string, number> = {
      ArrowRight: (index + 1) % charts.length,
      ArrowLeft: (index - 1 + charts.length) % charts.length,
      Home: 0,
      End: charts.length - 1,
    };
    const next = keys[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = charts[next];
    if (target === undefined) return;
    props.onSelect(target.slug);
    stripRef.current
      ?.querySelector<HTMLElement>(`[role="tab"][data-slug="${target.slug}"]`)
      ?.focus();
  };

  return (
    <div
      className="dsh-invest-chart-tabs"
      role="tablist"
      aria-label={t('chartTabs.tabs')}
      ref={stripRef}
    >
      <button
        type="button"
        className="dsh-invest-chart-tabs-menu"
        aria-label={t('chartTabs.menu')}
        aria-expanded={menuOpen}
        data-state={menuOpen ? 'open' : 'closed'}
        onClick={props.onOpenMenu}
      >
        <SquareStack size={14} aria-hidden="true" />
        <span className="dsh-invest-chart-tabs-caret" aria-hidden="true">
          {menuOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        </span>
      </button>
      <div className="dsh-invest-chart-tabs-scroll">
      {charts.map((chart, index) => {
        const selected = chart.slug === active;
        const ticker = tickerOf(chart.symbol);
        /*
         * 没起过名字的图，名字就是 ticker；再在 meta 里重复一遍 ticker 只会把
         * 标签挤成省略号。所以两者相同就只留周期。
         */
        const meta = ticker === '' || chart.timeframe === ''
          ? undefined
          : chart.name === ticker
            ? chart.timeframe
            : `${ticker} · ${chart.timeframe}`;
        return (
          <div
            key={chart.slug}
            role="tab"
            tabIndex={selected ? 0 : -1}
            aria-selected={selected}
            data-slug={chart.slug}
            data-active={selected}
            {...(chart.broken === undefined
              ? { title: meta === undefined ? chart.name : `${chart.name} — ${meta}` }
              : { 'data-broken': 'true', title: t('chartTabs.broken') })}
            className="dsh-invest-chart-tab"
            onClick={() => props.onSelect(chart.slug)}
            onKeyDown={(event) => onKeyDown(event, index)}
            onAuxClick={(event) => {
              // 中键关闭（与浏览器标签页一致）：只关标签，不动文件。
              if (event.button !== 1) return;
              event.preventDefault();
              event.stopPropagation();
              props.onClose(chart.slug);
            }}
          >
            <span
              className="dsh-invest-chart-tab-avatar"
              data-tone={toneOf(chart.symbol || chart.slug)}
              aria-hidden="true"
            >
              {initialOf(chart)}
            </span>
            <span className="dsh-invest-chart-tab-label">{chart.name}</span>
            {meta === undefined ? null : <span className="dsh-invest-chart-tab-meta">{meta}</span>}
            {chart.broken === undefined
              ? null
              : <span className="dsh-invest-chart-tab-dot" aria-hidden="true" />}
            <button
              type="button"
              className="dsh-invest-chart-tab-close"
              aria-label={t('chartTabs.closeTab', { name: chart.name })}
              onClick={(event) => { event.stopPropagation(); props.onClose(chart.slug); }}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      </div>
      <button
        type="button"
        className="dsh-invest-chart-tabs-new"
        aria-label={t('chartTabs.newTab')}
        onClick={props.onCreate}
      >
        <Plus size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
