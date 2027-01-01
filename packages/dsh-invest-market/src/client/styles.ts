/**
 * 行情页样式表（作用域化 + 容器查询）。
 *
 * 三条规矩与核心一致：
 *  1. 每个顶层选择器都以 `.dsh-invest-market-*` 开头；
 *  2. 主题令牌只用宿主声明过的名字，并且都带 fallback；
 *  3. 响应式走容器查询，不用视口宽度 media query。
 *
 * ## 为什么页面级的规则都收在 `.dsh-invest-market-root` 里
 *
 * 面板宽度从 320 到 1200 都可能（侧栏折叠、拖拽、左栏全局面板），所以这里
 * 用**容器查询**分档，而不是给每个模块写两套版式。卡片材质只取自宿主
 * 的 card-fill / card-fill-hover 两级，涨跌色只从页根的两个变量派生 ——
 * 换主题时整页一起换，不需要逐个模块改。
 *
 * @module dsh-invest-market/client/styles
 */

import { GLOBAL_CSS } from './global/styles.ts';
import { SIGNAL_CSS } from './signal-styles.ts';
import { FUTURES_CSS } from './futures-styles.ts';
import { BOARD_CSS } from './board-styles.ts';
import { PREDICTION_CSS } from './tabs/prediction-styles.ts';
import { ETF_FLOW_CSS } from './etf/styles.ts';

export const MARKET_CSS = `
.dsh-invest-market-world-panel {
  background: var(--market-sheet);
  border: 1px solid var(--market-sheet-stroke);
  border-radius: 10px;
  padding: 8px 12px;
  color: var(--market-text);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dsh-invest-market-world-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: baseline;
  gap: 8px;
  padding: 8px 0;
}
.dsh-invest-market-world-row.is-clickable,
.dsh-invest-market-world-tenors button {
  background: transparent;
  border: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border-radius: 5px;
}
.dsh-invest-market-world-row.is-clickable {
  width: 100%;
  text-align: start;
  min-height: 36px;
}
.dsh-invest-market-world-tenors button { padding: 5px 0; min-width: 0; }
.dsh-invest-market-world-tenors button:disabled { cursor: default; }
.dsh-invest-market-world-row.is-clickable:hover,
.dsh-invest-market-world-tenors button:enabled:hover,
.dsh-invest-market-world-tenors button[aria-pressed=true] { background: var(--market-hover); color: var(--market-accent); }
.dsh-invest-market-world-row.is-clickable:focus-visible,
.dsh-invest-market-world-tenors button:focus-visible { outline: 2px solid var(--market-accent); }
.dsh-invest-market-world-row + .dsh-invest-market-world-row { border-top: 1px solid var(--market-border); }
.dsh-invest-market-world-row > :last-child { text-align: end; min-width: 56px; }
.dsh-invest-market-world-row > :last-child:empty { display: none; }
.dsh-invest-market-world-row > strong { text-align: end; }
.dsh-invest-market-world-panel > .dsh-invest-market-notice + .dsh-invest-market-notice { margin-top: 8px; }
.dsh-invest-market-world-pairs,
.dsh-invest-market-world-tenors {
  display: grid;
  gap: 8px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 126px), 1fr));
}
.dsh-invest-market-world-pairs {
  gap: 0 24px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr));
}
.dsh-invest-market-section[data-section=clock] .dsh-invest-market-world-panel {
  background: none;
  border: none;
  padding: 0;
}
.dsh-invest-market-world-clocks {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 5px;
  font-size: 12px;
  line-height: 1.35;
}
.dsh-invest-market-world-clocks > button {
  --city: var(--market-muted);
  border: 0;
  font: inherit;
  color: inherit;
  text-align: start;
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-areas: "city status" "time time" "next next";
  gap: 3px;
  align-items: center;
  padding: 6px 7px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--city) 7%, var(--market-card));
}
.dsh-invest-market-world-clocks button:enabled { cursor: pointer; }
.dsh-invest-market-world-clocks button:enabled:hover,
.dsh-invest-market-world-clocks button:focus-visible,
.dsh-invest-market-world-clocks button[aria-expanded=true] {
  outline: 1px solid var(--market-accent);
  outline-offset: -1px;
}
.dsh-invest-market-world-sessions { padding: 6px 4px 0; }
.dsh-invest-market-world-clocks [data-open=true] { --city: var(--market-accent); }
.dsh-invest-market-world-clocks [data-paused=true] { --city: #c18a36; }
.dsh-invest-market-world-clocks svg {
  color: var(--city);
  position: absolute;
  right: 3px;
  top: 50%;
  transform: translateY(-50%);
  width: min(38%, 50px);
  max-height: 34px;
  opacity: .46;
  z-index: -1;
}
.dsh-invest-market-world-clocks span:first-of-type { grid-area: city; font-weight: 500; }
.dsh-invest-market-world-clocks span:last-of-type { grid-area: status; color: var(--market-text-soft); font-size: 11px; }
.dsh-invest-market-world-clocks [data-open=true] span:last-of-type { color: var(--market-accent); }
.dsh-invest-market-world-clocks time { grid-area: time; font-size: 18px; font-weight: 550; }
.dsh-invest-market-world-panel .dsh-invest-market-world-clocks small { grid-area: next; font-size: 11px; }
@container (max-width: 535px) {
  .dsh-invest-market-world-clocks { grid-template-columns: 1fr; gap: 2px; }
  .dsh-invest-market-world-clocks > button {
    grid-template-columns: 1fr 54px 50px minmax(96px, 1.4fr);
    grid-template-areas: "city time status next";
    padding-block: 5px;
  }
  .dsh-invest-market-world-clocks svg { display: none; }
  .dsh-invest-market-world-clocks time { font-size: 15px; }
  .dsh-invest-market-world-clocks small { text-align: end; }
}
@container (max-width: 290px) {
  .dsh-invest-market-world-clocks > button {
    grid-template-columns: 1fr 1fr;
    grid-template-areas: "city status" "time next";
  }
  .dsh-invest-market-world-clocks span:last-of-type { text-align: end; }
}
.dsh-invest-market-world-panel small {
  display: block;
  color: var(--market-text-soft);
  font-size: 12px;
}
.dsh-invest-market-world-tenors {
  text-align: center;
  color: var(--market-text-soft);
  gap: 0;
  font-size: 12px;
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
.dsh-invest-market-world-tenors strong { display: block; color: var(--market-text); }
.dsh-invest-market-world-curve { display: block; color: var(--market-accent); width: 100%; }
${GLOBAL_CSS}
${ETF_FLOW_CSS}
/*
 * 变量声明单独一块，并挂在**所有**可能出现的顶层面上：
 * 页面根之外，详情 tab 的内容是核心渲染的（不在 root 里），共用状态件
 * （empty / notice / quote）也得拿到同一套变量，否则颜色声明会整条失效。
 */
.dsh-invest-market-root,
.dsh-invest-market-board-quote,
.dsh-invest-market-detail-tab,
.dsh-invest-market-empty,
.dsh-invest-market-notice,
.dsh-invest-market-quote,
.dsh-invest-market-settings,
.dsh-invest-market-etf-detail {
  --market-up: color-mix(in srgb, var(--dsh-invest-up, var(--dsw-alias-state-error-primary, #f6465d)) 72%, var(--market-text));
  --market-down: color-mix(in srgb, var(--dsh-invest-down, var(--dsw-alias-state-success-primary, #0ecb81)) 60%, var(--market-text));
  --market-text: var(--dsw-alias-label-primary, #1f1f1f);
  --market-text-soft: var(--dsw-alias-label-secondary, #606060);
  --market-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --market-border: var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  --market-divider: var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.26));
  --market-bg: var(--dsw-alias-bg-base, transparent);
  --market-card: var(--dsw-alias-card-fill, rgba(127, 127, 127, 0.06));
  --market-card-hover: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.1));
  --market-hover: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.1));
  --market-skeleton: var(--dsw-alias-bg-skeleton, rgba(127, 127, 127, 0.08));
  --market-accent: var(--dsw-alias-link, #4d8dff);
  --market-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  --market-up-bg: color-mix(in srgb, var(--market-up) 12%, transparent);
  --market-down-bg: color-mix(in srgb, var(--market-down) 12%, transparent);
  --market-accent-bg: color-mix(in srgb, var(--market-accent) 12%, transparent);
  --market-warn-bg: color-mix(in srgb, var(--market-warn) 14%, transparent);
  /*
   * 行情板的「纸面」取宿主的 settings-card 材质（带描边的一层），而不是再把
   * card-fill 的灰盒子叠一层。没有这组 token 的宿主上退回原来的灰底 + 细线。
   */
  --market-sheet: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-1, transparent));
  --market-sheet-stroke: var(--dsw-alias-settings-card-stroke, var(--market-border));
}

.dsh-invest-market-root {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  box-sizing: border-box;
  padding: 0;
  /* 一级导航是浮层：行情页自己让开它（竖栏让左、底部横栏让下，另一档是 0）。 */
  padding-left: var(--dsh-invest-nav-inset-left, 0px);
  padding-bottom: var(--dsh-invest-nav-inset-bottom, 0px);
  color: var(--market-text);
  background: var(--market-bg);
  container-type: inline-size;
  container-name: market-root;
  font-size: 13px;
  line-height: 1.45;
}

.dsh-invest-market-chunk {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 160px;
  height: 100%;
  color: var(--market-text-soft);
  font-size: 13px;
}

.dsh-invest-market-chunk-retry {
  padding: 4px 12px;
  border: 1px solid var(--market-border);
  border-radius: 6px;
  background: var(--market-card);
  color: var(--market-text);
  font: inherit;
  cursor: pointer;
}

.dsh-invest-market-chunk-retry:hover {
  background: var(--market-card-hover);
}

.dsh-invest-market-root .is-up {
  color: var(--market-up);
}

.dsh-invest-market-root .is-down {
  color: var(--market-down);
}

.dsh-invest-market-root .is-flat {
  color: var(--market-text-soft);
}

.dsh-invest-market-root .is-unavailable {
  opacity: 0.55;
}

/* ── 页头（hero）：滚动淡出 ─────────────────────────────────────────────── */

.dsh-invest-market-hero {
  box-sizing: border-box;
  flex: none;
  position: relative;
  overflow: hidden;
  padding: 12px 14px;
  min-height: 62px;
}

.dsh-invest-market-hero-inner {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  transform: translate3d(0, calc(var(--market-scroll, 0px) * 0.35), 0);
  opacity: calc(1 - var(--market-fade, 0));
  will-change: transform, opacity;
}

/*
 * 顶部搜索：外观是输入框、语义是按钮。与首页头部同一份版式。
 * 宽屏开 symbol search 弹窗，窄屏压页面栈的一整页。
 */
.dsh-invest-market-search-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 34px;
  padding: 0 10px;
  border: 1px solid var(--market-divider);
  border-radius: 9px;
  background: color-mix(in srgb, var(--market-text) 5%, transparent);
  color: var(--market-muted);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-search-glyph {
  flex: none;
}

.dsh-invest-market-search-window {
  flex: 1 1 auto;
  min-width: 0;
  height: 1.6em;
  overflow: hidden;
}

.dsh-invest-market-search-track {
  display: flex;
  flex-direction: column;
  height: 100%;
  line-height: 1.6em;
}

/* 每次停留约 3 秒，提示与时段共用一个裁切窗口，图标和点击区域不移动。 */
@media (prefers-reduced-motion: no-preference) {
  .dsh-invest-market-search-track[data-rotating='true'] {
    animation: dsh-invest-market-roll 6.6s ease-in-out infinite;
  }

  .dsh-invest-market-search-track[data-paused='true'] {
    animation-play-state: paused;
  }
}

@keyframes dsh-invest-market-roll {
  0%, 45%, 100% { transform: translateY(0); }
  50%, 95% { transform: translateY(-100%); }
}

.dsh-invest-market-search-trigger-text {
  flex: none;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-search-trigger:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--market-accent) 70%, transparent);
  outline-offset: 1px;
}

/* ── 粘滞分类条 ───────────────────────────────────────────────────────── */

.dsh-invest-market-stick {
  flex: none;
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 0 6px;
  background: color-mix(in srgb, var(--market-bg) 96%, transparent);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid transparent;
  transition: border-color 160ms ease, box-shadow 160ms ease;
}

.dsh-invest-market-root[data-scrolled='true'] .dsh-invest-market-stick {
  border-bottom-color: var(--market-border);
  box-shadow: 0 10px 18px -14px rgba(0, 0, 0, 0.35);
}

.dsh-invest-market-tab {
  flex: none;
}

.dsh-invest-market-root .dsh-invest-market-stick[data-variant='underline'] .dsh-invest-market-tab {
  min-height: 32px;
}

@media (pointer: coarse) {
  .dsh-invest-market-root .dsh-invest-market-stick[data-variant='underline'] .dsh-invest-market-tab {
    min-height: 40px;
  }
}

/* 宽面板尽量均分，长标签至少留出文字宽度。 */
@container (min-width: 900px) {
  .dsh-invest-market-tab {
    flex: 1 1 0;
    min-width: max-content;
    text-align: center;
  }
}

/* ── 翻页轨道与面板 ───────────────────────────────────────────────────── */

.dsh-invest-market-panel {
  box-sizing: border-box;
  flex: 0 0 100%;
  min-width: 0;
  padding: 10px 16px 18px;
}

.dsh-invest-market-status {
  display: inline-flex;
  flex: none;
  height: 100%;
  padding-inline-start: 3px;
  align-items: center;
  gap: 5px;
  color: var(--market-text-soft);
  white-space: nowrap;
}

.dsh-invest-market-status-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--market-muted);
}

.dsh-invest-market-status.is-trading {
  color: var(--market-accent);
}

.dsh-invest-market-status.is-trading .dsh-invest-market-status-dot {
  background: var(--market-accent);
  box-shadow: 0 0 0 3px var(--market-accent-bg);
}

.dsh-invest-market-status.is-auction,
.dsh-invest-market-status.is-break,
.dsh-invest-market-status.is-preopen {
  color: var(--market-warn);
}

.dsh-invest-market-status.is-auction .dsh-invest-market-status-dot,
.dsh-invest-market-status.is-break .dsh-invest-market-status-dot,
.dsh-invest-market-status.is-preopen .dsh-invest-market-status-dot {
  background: var(--market-warn);
}

.dsh-invest-market-stale {
  color: var(--market-warn);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: var(--market-text-soft);
  background: transparent;
  cursor: pointer;
}

.dsh-invest-market-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 38px;
  height: 38px;
  border: 1px solid var(--market-border);
  border-radius: 50%;
  background: var(--market-card);
}

.dsh-invest-market-messages {
  position: relative;
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 9px;
}

.dsh-invest-market-unread {
  position: absolute;
  top: 1px;
  right: 1px;
  min-width: 15px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--dsw-alias-state-business-primary, var(--market-accent));
  color: var(--dsw-alias-label-on-color, #fff);
  font-weight: 500;
  font-size: 9px;
  line-height: 15px;
  text-align: center;
}

/* ── 分类页底部：自定义布局 ─────────────────────────────────────────── */

.dsh-invest-market-layout-footer {
  display: flex;
  justify-content: center;
  /* 页面根是按 order 排模块的 flex column；入口必须排在所有模块之后。 */
  order: 9999;
  padding: 14px 0 2px;
}

.dsh-invest-market-layout-customize {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 14px;
  border: 1px solid var(--market-border);
  border-radius: 8px;
  background: transparent;
  color: var(--market-text-soft);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-market-layout-customize:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

@media (hover: hover) {
  .dsh-invest-market-layout-customize:hover {
    border-color: color-mix(in srgb, var(--market-accent) 55%, var(--market-border));
    background: var(--market-hover);
    color: var(--market-text);
  }

  .dsh-invest-market-search-trigger:hover {
    border-color: color-mix(in srgb, var(--market-accent) 45%, var(--market-divider));
    color: var(--market-text-soft);
  }
}

.dsh-invest-market-phase-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  line-height: 1.5;
}

/* ── 行情研究数据与二级分段 ─────────────────────────────── */

.dsh-invest-market-reading {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(108px, 100%), 1fr));
  gap: 8px 16px; margin: 0; padding: 0 0 12px; font-size: 12px; line-height: 1.4;
}
.dsh-invest-market-reading dt { color: var(--market-text-soft); }
.dsh-invest-market-reading dd { margin: 2px 0 0; font-weight: 550; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dsh-invest-market-reading-item { min-width: 0; border-bottom: 1px solid var(--market-border); }
.dsh-invest-market-reading-item > .dsh-invest-market-research-line { width: 100%; }
.dsh-invest-market-reading-item > a { display: inline-block; color: var(--market-accent); margin-bottom: 10px; font-size: 12px; }
.dsh-invest-market-drill {
  display: flex; align-items: center; text-align: left; width: 100%; gap: 12px; padding: 0;
  font: inherit; background: none; color: inherit; border: 0; cursor: pointer;
}
.dsh-invest-market-drill:hover { background: var(--market-hover); }
.dsh-invest-market-drill > :first-child { flex: 1; }
.dsh-invest-market-drill > span:last-child { font-size: 18px; color: var(--market-accent); }
.dsh-invest-market-detail-tab .dsh-invest-market-segments,
.dsh-invest-market-page .dsh-invest-market-segments { margin-block: 4px; }
.dsh-invest-market-detail-tab .dsh-invest-market-research-search { margin-block: 8px; }
.dsh-invest-market-research { display: grid; min-width: 0; gap: 0; color: var(--market-text); }
.dsh-invest-market-research-line {
  display: flex; justify-content: space-between; align-items: center; text-align: left;
  gap: 10px; border: 0; background: none; color: inherit; padding: 10px 0; min-width: 0;
  font: inherit; font-size: 13px; line-height: 1.45; overflow-wrap: anywhere;
}
.dsh-invest-market-research-line + .dsh-invest-market-research-line,
.dsh-invest-market-research-story + .dsh-invest-market-research-story { border-top: 1px solid var(--market-border); }
.dsh-invest-market-research button.dsh-invest-market-research-line { cursor: pointer; }
.dsh-invest-market-research-line strong { font-weight: 500; }
.dsh-invest-market-research-line > span:nth-child(2) { text-align: right; font-variant-numeric: tabular-nums; flex-shrink: 0; max-width: 48%; }
.dsh-invest-market-research small,
.dsh-invest-market-research-code { color: var(--market-text-soft); font-size: 11.5px; }
.dsh-invest-market-research small { display: block; margin-top: 2px; }
.dsh-invest-market-research-code { display: inline-block; margin-inline-start: 6px; }
.dsh-invest-market-research-line [data-direction='up'] { color: var(--market-up); }
.dsh-invest-market-research-line [data-direction='down'] { color: var(--market-down); }
.dsh-invest-market-auction-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
.dsh-invest-market-auction-filters > .dsh-invest-market-segments { min-width: 0; }
.dsh-invest-market-research-search { display: flex; align-items: center; gap: 12px; min-width: 0; }
.dsh-invest-market-research input, .dsh-invest-market-research-search input {
  flex: 1; min-width: 0; border-radius: 8px; background: var(--market-card); border: 1px solid var(--market-divider);
  padding: 8px 10px; color: var(--market-text); font: inherit; font-size: 13px;
}
.dsh-invest-market-research-stats {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); gap: 8px; padding: 10px 0 4px;
  font-size: 12px; color: var(--market-text-soft); overflow-wrap: anywhere;
}
.dsh-invest-market-research-stats strong { display: block; color: var(--market-text); font-size: 18px; margin-top: 4px; font-variant-numeric: tabular-nums; }
.dsh-invest-market-research-story { padding: 10px 0; font-size: 13px; line-height: 1.55; overflow-wrap: anywhere; }
.dsh-invest-market-research-story a { color: var(--market-accent); }
.dsh-invest-market-research-story p, .dsh-invest-market-research-hint {
  color: var(--market-text-soft); font-size: 12px; line-height: 1.55; margin: 5px 0; overflow-wrap: anywhere;
}
.dsh-invest-market-research article.dsh-invest-market-research-story p {
  color: var(--market-text); font-size: 14px; line-height: 1.75; margin-block: 12px; white-space: pre-wrap;
}
.dsh-invest-market-research :focus-visible, .dsh-invest-market-research-search :focus-visible {
  outline: 2px solid var(--market-accent); outline-offset: 1px;
}
.dsh-invest-market-research-search button:disabled { opacity: .55; cursor: default; }

.dsh-invest-market-segments {
  max-width: 100%;
  box-sizing: border-box;
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  gap: 2px;
  align-self: flex-start;
  padding: 2px;
  border-radius: 9px;
  background: var(--market-card);
}

.dsh-invest-market-segment {
  padding: 6px 10px;
  min-height: 32px;
  border: 0;
  border-radius: 7px;
  color: var(--market-text-soft);
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.dsh-invest-market-segment[aria-pressed='true'] {
  color: var(--market-accent);
  background: var(--market-accent-bg);
}

.dsh-invest-market-segment:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

/* ── 全部分类索引 ─────────────────────────────────────────────────────── */

.dsh-invest-market-categories {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-category-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 100%;
  padding: 12px;
  border: 1px solid var(--market-sheet-stroke);
  border-radius: 10px;
  color: inherit;
  background: var(--market-sheet);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-category-row[aria-current='page'] {
  background: var(--market-card);
}

.dsh-invest-market-category-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  color: var(--market-text-soft);
  background: var(--market-card);
}

.dsh-invest-market-category-main {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1 1 auto;
}

.dsh-invest-market-category-title {
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-market-category-summary {
  color: var(--market-text-soft);
  font-size: 11px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.dsh-invest-market-category-badge {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  color: var(--market-muted);
  background: var(--market-skeleton);
  font-size: 9.5px;
  line-height: 1.6;
  white-space: nowrap;
}

.dsh-invest-market-category-badge.is-full {
  color: var(--market-accent);
  background: var(--market-accent-bg);
}

.dsh-invest-market-category-badge.is-partial {
  color: var(--market-warn);
  background: var(--market-warn-bg);
}

.dsh-invest-market-placeholder {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 18px 16px;
  border-radius: 10px;
  background: var(--market-card);
}

.dsh-invest-market-placeholder-title {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
}

.dsh-invest-market-placeholder-body {
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  line-height: 1.55;
}

/* ── 分类页容器 ───────────────────────────────────────────────────────── */

.dsh-invest-market-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

/* 模块槽：设置里的顺序靠 flex order，隐藏时整个槽不挂载。 */
.dsh-invest-market-module {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

/* ── 行情设置对话框 ───────────────────────────────────────────────────── */

.dsh-invest-market-settings-modal.dsh-invest-market-settings-modal {
  width: min(500px, 100%);
  max-height: min(680px, 100%);
  padding: 0;
}
.dsh-invest-market-settings {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  color: var(--market-text);
  font-size: 13px;
}
.dsh-invest-market-settings[data-long='true'] { height: 680px; }
.dsh-invest-market-settings-head,
.dsh-invest-market-settings-foot {
  flex: none;
  padding: 16px 22px;
}
.dsh-invest-market-settings-head {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-bottom: 10px;
}
.dsh-invest-market-settings-title,
.dsh-invest-market-settings-summary,
.dsh-invest-market-settings-foot,
.dsh-invest-market-settings-row,
.dsh-invest-market-settings-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dsh-invest-market-settings-title,
.dsh-invest-market-settings-foot,
.dsh-invest-market-settings-toggle { justify-content: space-between; }
.dsh-invest-market-settings-title h2 {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 500;
}
.dsh-invest-market-settings-title button { margin-right: -6px; }
.dsh-invest-market-settings-head p {
  margin: 0;
  color: var(--market-text-soft);
  font-size: 13px;
  line-height: 1.5;
}
.dsh-invest-market-settings-head > span { margin-top: 8px; }
.dsh-invest-market-settings-body {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 14px 10px;
  scroll-padding-block: 46px 8px;
}
.dsh-invest-market-settings-group:only-child {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}
.dsh-invest-market-settings-summary {
  flex-wrap: wrap;
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 4px 8px 8px;
  background: var(--dsw-alias-bg-layer-2, var(--market-sheet));
  color: var(--market-text-soft);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-settings-summary h3 {
  margin: 0;
  color: var(--market-text);
  font-size: 13px;
  font-weight: 500;
}
.dsh-invest-market-settings-filter,
.dsh-invest-market-settings-grip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 8px;
  color: var(--market-text-soft);
  background: transparent;
  font: inherit;
  cursor: pointer;
}
.dsh-invest-market-settings-filter {
  gap: 6px;
  margin: 0 -6px 0 auto;
  padding: 0 6px;
  min-height: 28px;
}
.dsh-invest-market-settings-filter[aria-pressed='true'] {
  background: var(--market-accent-bg);
  color: var(--market-accent);
}
.dsh-invest-market-settings-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.dsh-invest-market-settings-row {
  position: relative;
  gap: 4px;
  padding: 0 8px 0 0;
  min-height: 44px;
  border-radius: 8px;
}
.dsh-invest-market-settings-row + .dsh-invest-market-settings-row::before {
  content: '';
  position: absolute;
  inset: 0 8px auto 36px;
  height: 1px;
  background: var(--market-border);
}
.dsh-invest-market-settings-row[data-initial] { background: var(--market-accent-bg); }
.dsh-invest-market-settings-grip {
  width: 32px;
  height: 32px;
  flex: none;
  color: var(--market-muted);
  padding: 0;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.dsh-invest-market-settings-grip[aria-expanded='true'],
.dsh-invest-market-settings-grip:focus-visible { color: var(--market-text); background: var(--market-hover); }
.dsh-invest-market-settings-grip:focus-visible,
.dsh-invest-market-settings-filter:focus-visible { outline: 2px solid var(--market-accent); outline-offset: 1px; }
.dsh-invest-market-settings-toggle {
  cursor: pointer;
  flex: 1;
  min-width: 0;
  min-height: 44px;
}
.dsh-invest-market-settings-toggle > span {
  overflow-wrap: anywhere;
  line-height: 1.5;
  padding-block: 6px;
}
.dsh-invest-market-settings-toggle:has([aria-checked='false']) { color: var(--market-text-soft); }
.dsh-invest-market-settings-row[data-dragging] { opacity: .55; }
.dsh-invest-market-settings-row[data-dragging] .dsh-invest-market-settings-grip { cursor: grabbing; }
.dsh-invest-market-settings-row[data-drop]::after {
  content: '';
  position: absolute;
  inset-inline: 6px;
  height: 2px;
  background: var(--market-accent);
}
.dsh-invest-market-settings-row[data-drop='top']::after { top: 0; }
.dsh-invest-market-settings-row[data-drop='bottom']::after { bottom: 0; }
.dsh-invest-market-settings-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 36px 8px;
  color: var(--market-text-soft);
}
.dsh-invest-market-settings-foot {
  border-top: 1px solid var(--market-border);
  padding-block: 12px 16px;
}
.dsh-invest-market-settings-foot button:first-child { margin-left: -10px; }
.dsh-invest-market-settings-foot button:last-child { min-width: 80px; }
@media (hover: hover) {
  .dsh-invest-market-settings-row:hover { background: var(--market-card-hover); }
  .dsh-invest-market-settings-grip:hover,
  .dsh-invest-market-settings-filter[aria-pressed='false']:hover { color: var(--market-text); background: var(--market-hover); }
}
@media (pointer: coarse) {
  .dsh-invest-market-settings-grip { width: 40px; height: 40px; }
  .dsh-invest-market-settings-filter,
  .dsh-invest-market-settings-foot button,
  .dsh-invest-market-settings-title button { min-height: 40px; min-width: 40px; }
  .dsh-invest-market-settings-toggle { min-height: 48px; }
}
@container (max-width: 400px) {
  .dsh-invest-market-settings-head,
  .dsh-invest-market-settings-foot { padding: 12px 16px; }
  .dsh-invest-market-settings-body { padding-inline: 8px; }
  .dsh-invest-market-settings-summary { gap: 6px; }
}

/* ── 分区骨架 ─────────────────────────────────────────────────────────── */

.dsh-invest-market-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-section-title {
  min-width: 0;
  overflow-wrap: anywhere;
  margin: 0;
  color: var(--market-text);
  font-size: 14px;
  font-weight: 500;
  letter-spacing: 0.02em;
}

.dsh-invest-market-section-rule {
  flex: 1 1 auto;
  min-width: 8px;
  height: 1px;
  background: var(--market-border);
}

.dsh-invest-market-chips {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  flex-wrap: wrap;
  min-width: 0;
}

.dsh-invest-market-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 0;
  border-radius: 999px;
  color: var(--market-muted);
  background: var(--market-card);
  font-family: inherit;
  font-size: 9.5px;
  line-height: 1.6;
  white-space: nowrap;
}

.dsh-invest-market-chip.is-cached {
  color: var(--market-accent);
  background: var(--market-accent-bg);
}

.dsh-invest-market-chip.is-stale {
  color: var(--market-warn);
  background: var(--market-warn-bg);
}

.dsh-invest-market-chip.is-error {
  color: var(--market-up);
  background: var(--market-up-bg);
}

.dsh-invest-market-chip.is-action {
  cursor: pointer;
  color: var(--market-text-soft);
}

.dsh-invest-market-chip.is-action:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

.dsh-invest-market-item-state {
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.4;
  white-space: nowrap;
}

/* ── 模块卡 ───────────────────────────────────────────────────────────── */

.dsh-invest-market-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--market-card);
}

.dsh-invest-market-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-card-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.dsh-invest-market-card-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 2px;
  background: var(--market-muted);
}

.dsh-invest-market-card-dot.is-up {
  background: var(--market-up);
}

.dsh-invest-market-card-dot.is-down {
  background: var(--market-down);
}

/* ── 全球市场：按区域分组的报价板 ─────────────────────────────────────── */

.dsh-invest-market-global {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 2px 0;
}

.dsh-invest-market-global-region,
.dsh-invest-market-quote-region {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-global-region-title,
.dsh-invest-market-quote-region-title {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
}

.dsh-invest-market-global-grid,
.dsh-invest-market-quote-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

/* 报价格三行逐行居中：网格里并排比较时，各格的视觉重心才落在同一条竖线上。 */
.dsh-invest-market-global-item,
.dsh-invest-market-quote-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 2px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: center;
}

.dsh-invest-market-global-item.is-clickable,
.dsh-invest-market-quote-item.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-global-name,
.dsh-invest-market-quote-name {
  color: var(--market-muted);
  font-size: 10px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-global-price,
.dsh-invest-market-quote-price {
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-global-meta,
.dsh-invest-market-quote-meta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
}

.dsh-invest-market-global-pct,
.dsh-invest-market-quote-pct {
  display: inline-flex;
  align-items: center;
  padding: 0 5px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-quote-change {
  color: var(--market-muted);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-quote-change.is-up {
  color: var(--market-up);
}

.dsh-invest-market-quote-change.is-down {
  color: var(--market-down);
}

.dsh-invest-market-global-pct.is-up,
.dsh-invest-market-quote-pct.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-global-pct.is-down,
.dsh-invest-market-quote-pct.is-down {
  background: var(--market-down-bg);
}

/*
 * 全球指数按区域分组。区域共用指数卡宽度，窄屏每行三个标的，宽屏每区一栏。
 */
.dsh-invest-market-quote-board[data-layout='regions'] {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
}

/* 区域共用整块指数卡的断点。保留场景席位，避免嵌套的瀑布流把三个区域排成两行。 */
.dsh-invest-market-quote-board[data-layout='regions'] > .dsh-invest-market-module-grid {
  display: contents;
}

.dsh-invest-market-quote-board[data-layout='regions'] > .dsh-invest-market-module-grid > .dsh-invest-market-module {
  container-type: normal;
  grid-row-end: auto;
  padding-bottom: 0;
}

.dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

/* ── A 股指数：带分时面积图的卡片 ─────────────────────────────────────── */

.dsh-invest-market-indices {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-index {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 9px 10px 6px;
  border: 0;
  border-radius: 10px;
  background: var(--market-card);
  color: inherit;
  font: inherit;
  text-align: center;
}

.dsh-invest-market-index.is-clickable {
  cursor: pointer;
}

/* 名字与涨跌药丸合成一个居中的整体；名字仍是可截断的那一个。 */
.dsh-invest-market-index-head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-market-index-name {
  flex: 0 1 auto;
  max-width: 100%;
  min-width: 0;
  color: var(--market-text-soft);
  font-size: 10.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-index-meta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  color: var(--market-muted);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-index-change {
  white-space: nowrap;
}

.dsh-invest-market-index-amount {
  min-width: 0;
  color: var(--market-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-index-amount::before {
  content: '·';
  margin-right: 5px;
  color: var(--market-border);
}

.dsh-invest-market-index-price {
  font-size: 20px;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-index-pct {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-index-pct.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-index-pct.is-down {
  background: var(--market-down-bg);
}

.dsh-invest-market-index-spark {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 38px;
  min-width: 0;
}

.dsh-invest-market-index-spark .dsh-invest-market-chart {
  height: 38px;
}

.dsh-invest-market-index-spark .dsh-invest-market-chart-empty {
  height: 38px;
}

.dsh-invest-market-index-spark-empty {
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.4;
}

.dsh-invest-market-index-spark-pending {
  display: block;
  width: 100%;
  height: 10px;
  border-radius: 3px;
  background: var(--market-skeleton);
}

/* ── 涨跌家数与两市成交额 ─────────────────────────────────────────────── */

.dsh-invest-market-breadth {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-breadth-figures {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-breadth-figure {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}

.dsh-invest-market-breadth-figure strong {
  font-size: 18px;
  font-weight: 500;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-breadth-figure span {
  font-size: 10px;
  color: var(--market-text-soft);
}

.dsh-invest-market-breadth-track {
  display: flex;
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--market-skeleton);
}

.dsh-invest-market-breadth-seg {
  height: 100%;
}

.dsh-invest-market-breadth-seg.is-up {
  background: var(--market-up);
}

.dsh-invest-market-breadth-seg.is-down {
  background: var(--market-down);
}

.dsh-invest-market-breadth-seg.is-flat {
  background: var(--market-muted);
  opacity: 0.5;
}

.dsh-invest-market-breadth-foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-turnover-head,
.dsh-invest-market-turnover-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  color: var(--market-text-soft);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.dsh-invest-market-turnover-main button:disabled {
  visibility: hidden;
}

.dsh-invest-market-turnover-amount {
  font-size: 20px;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-change {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-turnover-change.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-turnover-change.is-down {
  background: var(--market-down-bg);
}

.dsh-invest-market-turnover-meta strong {
  color: var(--market-text);
  font-weight: 500;
}

.dsh-invest-market-turnover-series {
  display: flex;
  height: 80px;
  padding-top: 2px;
  cursor: crosshair;
  touch-action: pan-y;
  user-select: none;
}

.dsh-invest-market-turnover-series:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 2px;
}

.dsh-invest-market-turnover-bar-wrap {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  justify-items: center;
  gap: 3px;
  flex: 1;
  height: 100%;
  min-width: 0;
}

.dsh-invest-market-turnover-bar {
  align-self: end;
  min-width: 0;
  width: 80%;
  max-width: 32px;
  border-radius: 3px 3px 0 0;
  background: var(--market-accent);
  opacity: 0.35;
}

.dsh-invest-market-turnover-bar.is-latest {
  opacity: 0.6;
}

.dsh-invest-market-turnover-bar-wrap[data-active=true] .dsh-invest-market-turnover-bar {
  opacity: 1;
}

.dsh-invest-market-turnover-bar-label {
  color: var(--market-text-soft);
  font-size: 10px;
  white-space: nowrap;
}

/* ── 榜单与热点：同一种行，两种读法 ───────────────────────────────────── */

.dsh-invest-market-movers {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-hotspots {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-rows {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-row {
  position: relative;
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 5px 2px;
  border-top: 1px solid var(--market-border);
  border-radius: 5px;
}

.dsh-invest-market-row:first-child {
  border-top-color: transparent;
}

.dsh-invest-market-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-rank {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  color: var(--market-text-soft);
  background: var(--market-skeleton);
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-rank.is-up {
  color: var(--market-up);
  background: var(--market-up-bg);
}

.dsh-invest-market-rank.is-down {
  color: var(--market-down);
  background: var(--market-down-bg);
}

.dsh-invest-market-identity {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-market-name {
  font-size: 12px;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsh-invest-market-code {
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-value {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-market-primary {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-primary.is-up {
  background: var(--market-up-bg);
}

.dsh-invest-market-primary.is-down {
  background: var(--market-down-bg);
}

.dsh-invest-market-primary.is-flat {
  background: var(--market-skeleton);
}

.dsh-invest-market-secondary {
  color: var(--market-muted);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-secondary.is-up {
  color: var(--market-up);
}

.dsh-invest-market-secondary.is-down {
  color: var(--market-down);
}

/* ── 多张榜单并排（ETF / 可转债 / 加密货币） ─────────────────────────── */

.dsh-invest-market-lists {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

/* 四张榜两两并排；三张仍然三列。 */
.dsh-invest-market-lists.is-four {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* 两张榜（港股/美股涨跌）并排。 */
.dsh-invest-market-lists.is-two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* ── ETF 行情板 ───────────────────────────────────────────────────────── */

.dsh-invest-market-etf-board {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--market-sheet-stroke);
  border-radius: 12px;
  background: var(--market-sheet);
}

/* 读数带：合计成交额 / 涨跌分布 / 领涨领跌。 */
.dsh-invest-market-etf-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-bottom: 1px solid var(--market-border);
}

.dsh-invest-market-etf-summary-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 12px 14px;
}

.dsh-invest-market-etf-summary-cell.is-movers {
  grid-column: 1 / -1;
  gap: 4px;
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-etf-summary-cell:not(.is-movers) + .dsh-invest-market-etf-summary-cell:not(.is-movers) {
  border-left: 1px solid var(--market-border);
}

.dsh-invest-market-etf-summary-label {
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.4;
}

.dsh-invest-market-etf-summary-value {
  color: var(--market-text);
  font-size: 24px;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-summary-caption {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-etf-summary-counts {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-summary-counts .is-up {
  color: var(--market-up);
}

.dsh-invest-market-etf-summary-counts .is-down {
  color: var(--market-down);
}

.dsh-invest-market-etf-summary-counts .is-flat {
  color: var(--market-muted);
  font-weight: 400;
}

.dsh-invest-market-etf-breadth {
  display: flex;
  gap: 2px;
  width: 100%;
  height: 3px;
  margin-top: 5px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--market-skeleton);
}

.dsh-invest-market-etf-breadth > span {
  flex-basis: 0;
  height: 100%;
}

.dsh-invest-market-etf-breadth .is-up {
  background: var(--market-up);
}

.dsh-invest-market-etf-breadth .is-down {
  background: var(--market-down);
}

.dsh-invest-market-etf-breadth .is-flat {
  background: var(--market-muted);
  opacity: 0.4;
}

.dsh-invest-market-etf-mover {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  font-size: 11.5px;
}

.dsh-invest-market-etf-mover + .dsh-invest-market-etf-mover {
  border-top: 1px solid var(--market-border);
  padding-top: 3px;
}

.dsh-invest-market-etf-mover-tag {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-etf-mover-name {
  min-width: 0;
  overflow: hidden;
  color: var(--market-text-soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-etf-mover strong {
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-mover.is-up strong {
  color: var(--market-up);
}

.dsh-invest-market-etf-mover.is-down strong {
  color: var(--market-down);
}

/* 榜单切换：窄栏一次只看一张榜；宽栏切换器会隐藏，三张榜并排。 */
.dsh-invest-market-etf-switch {
  margin: 10px 14px 2px;
  align-self: flex-start;
  background: var(--market-hover);
}

.dsh-invest-market-etf-lanes {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-market-etf-lane {
  --etf-tone: var(--market-text-soft);
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-market-etf-lane[data-lane='gainers'] {
  --etf-tone: var(--market-up);
}

.dsh-invest-market-etf-lane[data-lane='losers'] {
  --etf-tone: var(--market-down);
}


.dsh-invest-market-etf-lane-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 10px 12px 2px;
}

.dsh-invest-market-etf-lane-mark {
  flex: none;
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--etf-tone);
}

.dsh-invest-market-etf-lane-title {
  margin: 0;
  color: var(--market-text);
  font-size: 12px;
  font-weight: 500;
}

.dsh-invest-market-etf-lane-tools {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  min-width: 0;
}

/* 表头与行共用同一套列宽：数字列才真的对齐，而不是各自右浮动。 */
.dsh-invest-market-etf-columns,
.dsh-invest-market-etf-row {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) 58px 64px;
  align-items: center;
  gap: 8px;
}

.dsh-invest-market-etf-columns {
  padding: 0 12px 4px;
  color: var(--market-muted);
  font-size: 9.5px;
  letter-spacing: 0.02em;
}

.dsh-invest-market-etf-columns > span:nth-child(3),
.dsh-invest-market-etf-columns > span:nth-child(4) {
  text-align: right;
}

.dsh-invest-market-etf-rows {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0 6px 6px;
  list-style: none;
}

.dsh-invest-market-etf-row {
  position: relative;
  padding: 5px 6px;
  border-radius: 6px;
}

.dsh-invest-market-etf-row + .dsh-invest-market-etf-row {
  border-top: 1px solid var(--market-border);
  border-radius: 0;
}

.dsh-invest-market-etf-row[data-rank='1'] {
  box-shadow: inset 2px 0 0 var(--etf-tone);
}

.dsh-invest-market-etf-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-etf-rank {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.dsh-invest-market-etf-row[data-rank='1'] .dsh-invest-market-etf-rank {
  color: var(--market-text);
  font-weight: 500;
}

.dsh-invest-market-etf-fund {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-market-etf-name {
  min-width: 0;
  overflow: hidden;
  color: var(--market-text);
  font-size: 12.5px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-etf-meta {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-price {
  color: var(--market-text-soft);
}

.dsh-invest-market-etf-change {
  font-size: 12.5px;
  font-weight: 500;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-change.is-up {
  color: var(--market-up);
}

.dsh-invest-market-etf-change.is-down {
  color: var(--market-down);
}

.dsh-invest-market-etf-change.is-flat {
  color: var(--market-text-soft);
}

.dsh-invest-market-etf-amount {
  color: var(--market-muted);
  font-size: 10.5px;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* ── 指数估值 ─────────────────────────────────────────────────────────── */

.dsh-invest-market-valuations {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.dsh-invest-market-valuation {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0;
}

.dsh-invest-market-valuation-row {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  align-items: center;
  gap: 2px 8px;
  min-width: 0;
}

.dsh-invest-market-valuation-row dt {
  color: var(--market-muted);
  font-size: 10.5px;
}

.dsh-invest-market-valuation-row dd {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-valuation-row .dsh-invest-market-percentile {
  grid-column: 2;
}

.dsh-invest-market-valuation-pct {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-percentile {
  display: block;
  height: 3px;
  border-radius: 2px;
  background: var(--market-skeleton);
  overflow: hidden;
}

.dsh-invest-market-percentile-fill {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--market-muted);
}

.dsh-invest-market-percentile-fill.is-cheap {
  background: var(--market-accent);
}

.dsh-invest-market-percentile-fill.is-rich {
  background: var(--market-warn);
}

.dsh-invest-market-valuation-asof {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-valuation-empty {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
}

/* ── ETF 概况：一张基金事实表 ─────────────────────────────────────────── */

.dsh-invest-market-etf-profiles {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--market-sheet-stroke);
  border-radius: 12px;
  background: var(--market-sheet);
}

/* 行自己不再是一张灰盒：底色、圆角、内边距全部让给外层的表。 */
.dsh-invest-market-etf-profiles .dsh-invest-market-profile {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: flex-start;
  gap: 4px 16px;
  padding: 12px 14px;
  border-radius: 0;
  background: transparent;
}

.dsh-invest-market-etf-profiles .dsh-invest-market-profile + .dsh-invest-market-profile {
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-etf-profile-fund {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dsh-invest-market-etf-profile-name {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-market-etf-profile-name .dsh-invest-market-profile-name {
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-etf-profile-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  color: var(--market-muted);
  font-size: 10.5px;
  line-height: 1.5;
}

/* 类型与成立日是两个事实，不是一句话；中间用一条细线隔开。 */
.dsh-invest-market-etf-profile-meta > span + span {
  padding-left: 10px;
  border-left: 1px solid var(--market-border);
}

.dsh-invest-market-etf-profile-nav {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-profile-nav-label {
  color: var(--market-muted);
  font-size: 9.5px;
}

.dsh-invest-market-etf-profile-nav-value {
  color: var(--market-text);
  font-size: 15px;
  font-weight: 500;
  line-height: 1.2;
}

.dsh-invest-market-etf-profile-nav-date {
  color: var(--market-muted);
  font-size: 9.5px;
}

/* ── 加密市场总览 ─────────────────────────────────────────────────────── */

.dsh-invest-market-stats {
  display: grid;
  gap: 8px;
}

@container (width < 390px) {
  .dsh-invest-market-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-invest-market-stat:last-child:nth-child(odd) { grid-column: 1 / -1; }
}

@container (390px <= width < 600px) {
  .dsh-invest-market-stats { grid-template-columns: repeat(3, minmax(max-content, 1fr)); }
}

@container (min-width: 600px) {
  .dsh-invest-market-stats {
    grid-auto-flow: column;
    grid-auto-columns: minmax(max-content, 1fr);
  }
}

.dsh-invest-market-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 0;
  border-radius: 8px;
  background: var(--market-card);
  text-align: center;
}

.dsh-invest-market-stat-label {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-stat-value {
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-stat-value.is-up {
  color: var(--market-up);
}

.dsh-invest-market-stat-value.is-down {
  color: var(--market-down);
}

/* ── 涨停池 ───────────────────────────────────────────────────────────── */

.dsh-invest-market-limit-up {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-market-limit-up-count {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-limit-up-row {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 5px 2px;
  border-top: 1px solid var(--market-border);
  border-radius: 5px;
}

.dsh-invest-market-rows.is-limit-up > .dsh-invest-market-limit-up-row:first-child {
  border-top-color: transparent;
}

.dsh-invest-market-limit-up-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-limit-up-row > .dsh-invest-market-primary {
  justify-self: end;
}

.dsh-invest-market-limit-up-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-limit-up-streak {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  color: var(--market-up);
  background: var(--market-up-bg);
  font-size: 9.5px;
  font-weight: 500;
  white-space: nowrap;
}

.dsh-invest-market-limit-up-row.is-clickable:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

/* ── 状态：失败 / 空 / 加载 ───────────────────────────────────────────── */

.dsh-invest-market-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  color: var(--market-text-soft);
  background: var(--market-warn-bg);
  font-size: 11px;
}

.dsh-invest-market-notice-text {
  flex: none;
  color: var(--market-text);
}

.dsh-invest-market-notice-detail {
  flex: 1 1 128px;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--market-text-soft);
}

.dsh-invest-market-text-button {
  flex: none;
  margin-left: auto;
  padding: 2px 8px;
  border: 1px solid var(--market-border);
  border-radius: 6px;
  color: var(--market-text);
  background: transparent;
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-market-empty {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
}

.dsh-invest-market-empty-title {
  color: var(--market-text-soft);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-market-empty-detail {
  font-size: 10px;
}

.dsh-invest-market-empty-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--market-card);
}

.dsh-invest-market-empty-card p {
  margin: 0;
  color: var(--market-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.dsh-invest-market-empty-card strong {
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-market-empty-card-action {
  padding: 4px 10px;
  border: 1px solid var(--market-border);
  border-radius: 8px;
  background: transparent;
  color: var(--market-text);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-market-guide-entry {
  display: flex;
  justify-content: flex-start;
}

.dsh-invest-market-hint {
  margin: 0;
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.45;
}

.dsh-invest-market-loading {
  min-height: 40px;
}

.dsh-invest-market-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

@keyframes dsh-invest-market-shimmer {
  from { opacity: 0.45; }
  to { opacity: 1; }
}

.dsh-invest-market-skeleton-rows {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-skeleton-row {
  display: block;
  height: 11px;
  border-radius: 4px;
  background: var(--market-skeleton);
  animation: dsh-invest-market-shimmer 1.1s ease-in-out infinite alternate;
}

/* ── 分时缩略图 ───────────────────────────────────────────────────────── */

.dsh-invest-market-chart {
  display: block;
  width: 100%;
  height: 56px;
}

.dsh-invest-market-chart-area {
  fill: var(--market-accent);
  opacity: 0.14;
  stroke: none;
}

.dsh-invest-market-chart.is-up .dsh-invest-market-chart-area {
  fill: var(--market-up);
}

.dsh-invest-market-chart.is-down .dsh-invest-market-chart-area {
  fill: var(--market-down);
}

.dsh-invest-market-chart-baseline {
  stroke: var(--market-border);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.dsh-invest-market-chart-average {
  stroke: var(--market-muted);
  stroke-width: 1;
  stroke-dasharray: 2 2;
  opacity: 0.7;
}

.dsh-invest-market-chart-price {
  stroke: var(--market-accent);
  stroke-width: 1.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.dsh-invest-market-chart.is-up .dsh-invest-market-chart-price {
  stroke: var(--market-up);
}

.dsh-invest-market-chart.is-down .dsh-invest-market-chart-price {
  stroke: var(--market-down);
}

.dsh-invest-market-chart-empty {
  display: grid;
  place-items: center;
  width: 100%;
  height: 56px;
  border-radius: 6px;
  color: var(--market-muted);
  background: var(--market-skeleton);
  font-size: 10px;
}

/* ── quote-only 详情：报价卡与日内区间 ───────────────────────────────── */

.dsh-invest-market-quote {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.dsh-invest-market-facts.is-quote {
  grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
  gap: 8px;
}

.dsh-invest-market-facts.is-quote > div {
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--market-card);
}

.dsh-invest-market-facts.is-quote dt {
  font-size: 10px;
}

.dsh-invest-market-facts.is-quote dd {
  margin-top: 4px;
  font-size: 15px;
  font-weight: 500;
}

.dsh-invest-market-range {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-market-range-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 11px;
}

.dsh-invest-market-range-track {
  position: relative;
  height: 6px;
  border-radius: 999px;
  background: var(--market-skeleton);
}

.dsh-invest-market-range-marker {
  position: absolute;
  top: -3px;
  width: 2px;
  height: 12px;
  border-radius: 1px;
  background: var(--market-text);
}

.dsh-invest-market-range-labels {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

/* ── 详情 tab（与页面共用状态件） ─────────────────────────────────────── */

.dsh-invest-market-facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 8px;
  margin: 0;
}

.dsh-invest-market-facts > div {
  padding: 8px;
  border-radius: 6px;
  background: var(--dsh-color-fill-secondary, rgb(127 127 127 / 8%));
}

.dsh-invest-market-facts dt {
  opacity: 0.62;
  font-size: 0.86em;
}

.dsh-invest-market-facts dd {
  margin: 3px 0 0;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.dsh-invest-market-ownership {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dsh-invest-market-ownership-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dsh-invest-market-ownership-title {
  margin: 0;
  font-size: 0.95em;
  opacity: 0.76;
}

.dsh-invest-market-research-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 4px;
  border-bottom: 1px solid var(--dsh-color-border-subtle, rgb(127 127 127 / 16%));
}

.dsh-invest-market-research-title {
  color: inherit;
  font-weight: 550;
  text-decoration: none;
}

.dsh-invest-market-research-title:hover {
  text-decoration: underline;
}

.dsh-invest-market-research-meta {
  opacity: 0.66;
  font-size: 0.92em;
}

.dsh-invest-market-data-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-data-table th,
.dsh-invest-market-data-table td {
  padding: 5px 6px;
  border-bottom: 1px solid var(--dsh-color-border-subtle, rgb(127 127 127 / 16%));
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-market-data-table th:first-child,
.dsh-invest-market-data-table td:first-child {
  text-align: left;
}

.dsh-invest-market-fund-flow-summary {
  display: flex;
  gap: 10px;
  align-items: baseline;
  padding: 6px 4px;
}

.dsh-invest-market-data-table .is-up {
  color: var(--dsh-color-danger, #d33);
}

.dsh-invest-market-data-table .is-down {
  color: var(--dsh-color-success, #080);
}

.dsh-invest-market-detail-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-board-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 8px;
  align-items: center;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-board-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-board-code {
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-change {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-change.is-up {
  color: var(--dsh-color-danger, #d33);
}

.dsh-invest-market-change.is-down {
  color: var(--dsh-color-success, #080);
}

.dsh-invest-market-detail-tab {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-detail-page {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.dsh-invest-market-detail-page > * {
  flex: 1 1 auto;
  min-height: 0;
}

/* ── ETF 详情报价带（market:etf 模板） ──────────────────────────────── */

.dsh-invest-market-etf-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--market-border);
}

.dsh-invest-market-etf-hero-top {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.dsh-invest-market-etf-hero .dsh-invest-instrument-price {
  gap: 8px;
}

.dsh-invest-market-etf-hero-change {
  align-self: center;
  color: var(--market-muted);
  font-size: 12px;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-hero-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  width: 100%;
}

.dsh-invest-market-etf-tag {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 5px;
  color: var(--market-text-soft);
  background: var(--market-card);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-etf-hero-nav {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-hero-nav-label {
  color: var(--market-muted);
  font-size: 10px;
}

.dsh-invest-market-etf-hero-nav-value {
  color: var(--market-text);
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-market-etf-hero-nav-premium {
  font-size: 11px;
  font-style: normal;
  font-weight: 500;
}

.dsh-invest-market-etf-hero-nav-premium.is-up {
  color: var(--market-up);
}

.dsh-invest-market-etf-hero-nav-premium.is-down {
  color: var(--market-down);
}

/* 今日区间：一条线 + 一个现价点；低高写在两端，不另占一行 facts。 */
.dsh-invest-market-etf-range {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dsh-invest-market-etf-range-label {
  color: var(--market-muted);
  font-size: 9.5px;
}

.dsh-invest-market-etf-range-track {
  position: relative;
  display: block;
  height: 4px;
  border-radius: 2px;
  background: var(--market-skeleton);
}

.dsh-invest-market-etf-range-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  border-radius: 2px;
  background: var(--market-text-soft);
  opacity: 0.28;
}

.dsh-invest-market-etf-range-dot {
  position: absolute;
  top: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  border-radius: 50%;
  background: var(--market-text);
  box-shadow: 0 0 0 2px var(--market-sheet, transparent);
  transform: translateY(-50%);
}

.dsh-invest-market-etf-range.is-up .dsh-invest-market-etf-range-dot {
  background: var(--market-up);
}

.dsh-invest-market-etf-range.is-down .dsh-invest-market-etf-range-dot {
  background: var(--market-down);
}

.dsh-invest-market-etf-range-ends {
  display: flex;
  justify-content: space-between;
  color: var(--market-muted);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-etf-hero-facts {
  grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
  gap: 4px 16px;
  margin-top: 2px;
}

/* 核心 facts 是「标签左、值右」；ETF 的四个数更短，紧凑成「标签值」一对更好读。 */
.dsh-invest-market-etf-hero-facts .dsh-invest-instrument-fact {
  justify-content: flex-start;
  gap: 8px;
}

.dsh-invest-market-constituents {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

/* 名单自己的搜索：只在行数过阈值时出现（见 constituent-list.tsx）。 */
.dsh-invest-market-constituent-search {
  display: flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  height: 28px;
  margin: 2px 0 3px;
  padding: 0 8px;
  border: 1px solid var(--market-border);
  border-radius: 6px;
  background: var(--market-card);
}

.dsh-invest-market-constituent-search:focus-within {
  border-color: color-mix(in srgb, var(--market-accent) 60%, transparent);
}

.dsh-invest-market-constituent-search-icon {
  flex: none;
  color: var(--market-muted);
}

.dsh-invest-market-constituent-search-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: 0;
  color: var(--market-text);
  background: transparent;
  font: inherit;
  font-size: 12px;
}

.dsh-invest-market-constituent-search-input::placeholder {
  color: var(--market-muted);
}

.dsh-invest-market-constituent-row.is-static {
  cursor: default;
}

.dsh-invest-market-constituent-more {
  align-self: center;
  /* 共用 text-button 的 margin-left:auto 会把它推到右边；这里两个方向都 auto 才是居中。 */
  margin-inline: auto;
  margin-top: 8px;
}

.dsh-invest-market-constituent-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-constituent-index {
  letter-spacing: 0.04em;
}

/*
 * 表头与行共用同一套网格：名次、身份（两行）、权重、箭头。数字列右对齐，
 * 名称列吃掉剩余宽度 —— 窄栏里先裁名称，不许把权重挤出可视区。
 */
.dsh-invest-market-constituent-columns {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto 14px;
  align-items: center;
  gap: 6px;
  padding: 0 2px 2px;
  color: var(--market-muted);
  font-size: 9.5px;
  letter-spacing: 0.04em;
}

.dsh-invest-market-constituent-column-name {
  grid-column: 2;
}

.dsh-invest-market-constituent-column-weight {
  grid-column: 3;
  min-width: 64px;
  text-align: right;
}

.dsh-invest-market-constituent-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-constituent-row {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto 14px;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 40px;
  padding: 4px 2px;
  border: 0;
  border-top: 1px solid var(--market-border);
  color: inherit;
  background: transparent;
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-market-constituent-list li:first-child .dsh-invest-market-constituent-row {
  border-top: 0;
}

.dsh-invest-market-constituent-columns.is-quoted.is-weighted,
.dsh-invest-market-constituent-row.is-quoted.is-weighted {
  grid-template-columns: 22px minmax(0, 1fr) auto auto 14px;
}

.dsh-invest-market-constituent-row:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

.dsh-invest-market-constituent-rank {
  padding-right: 2px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.dsh-invest-market-constituent-identity {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-market-constituent-name {
  min-width: 0;
  overflow: hidden;
  color: var(--market-text);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-market-constituent-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.2;
}

.dsh-invest-market-constituent-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.2px;
}

.dsh-invest-market-constituent-dot {
  opacity: 0.65;
}

.dsh-invest-market-constituent-market {
  letter-spacing: 0.04em;
}

.dsh-invest-market-constituent-weight-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  min-width: 64px;
}

.dsh-invest-market-constituent-weight {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.dsh-invest-market-constituent-weight-track {
  width: 64px;
  height: 2px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--market-border);
}

.dsh-invest-market-constituent-weight-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--market-accent);
  opacity: 0.7;
}

.dsh-invest-market-constituent-quote {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  min-width: 62px;
}

.dsh-invest-market-constituent-price {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.dsh-invest-market-constituent-pct {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.dsh-invest-market-constituent-price.is-up,
.dsh-invest-market-constituent-pct.is-up {
  color: var(--market-up);
}

.dsh-invest-market-constituent-price.is-down,
.dsh-invest-market-constituent-pct.is-down {
  color: var(--market-down);
}

.dsh-invest-market-constituent-price.is-flat,
.dsh-invest-market-constituent-pct.is-flat {
  color: var(--market-text-soft);
}

.dsh-invest-market-constituent-price.is-empty,
.dsh-invest-market-constituent-pct.is-empty {
  color: var(--market-muted);
}

.dsh-invest-market-constituent-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--market-muted);
  opacity: 0.5;
}

.dsh-invest-market-constituent-nomatch {
  margin: 8px 0;
  color: var(--market-muted);
  font-size: 11px;
}

/* ── 涨跌停情绪 ───────────────────────────────────────────────────────── */

.dsh-invest-market-sentiment {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.dsh-invest-market-sentiment-figures {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-sentiment-figure {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-market-sentiment-figure strong {
  font-size: 19px;
  font-weight: 500;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-sentiment-figure span {
  color: var(--market-muted);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-sentiment-figure.is-warn strong {
  color: var(--market-warn);
}

.dsh-invest-market-sentiment-track {
  display: flex;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--market-skeleton);
}

.dsh-invest-market-sentiment-seg {
  height: 100%;
}

.dsh-invest-market-sentiment-seg.is-up {
  background: var(--market-up);
}

.dsh-invest-market-sentiment-seg.is-warn {
  background: var(--market-warn);
}

.dsh-invest-market-sentiment-seg.is-down {
  background: var(--market-down);
}

.dsh-invest-market-sentiment-ladder {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  min-width: 0;
}

.dsh-invest-market-sentiment-ladder-label {
  flex: none;
  padding-bottom: 15px;
  color: var(--market-muted);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-sentiment-rungs {
  display: flex;
  flex: 1 1 auto;
  align-items: flex-end;
  gap: 6px;
  min-width: 0;
}

.dsh-invest-market-sentiment-rung {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-market-sentiment-rung-count {
  color: var(--market-text-soft);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-sentiment-rung-bar-track {
  display: flex;
  align-items: flex-end;
  width: 100%;
  height: 26px;
}

.dsh-invest-market-sentiment-rung-bar {
  width: 100%;
  max-width: 22px;
  border-radius: 3px 3px 0 0;
  background: color-mix(in srgb, var(--market-up) 55%, transparent);
}

.dsh-invest-market-sentiment-rung-label {
  color: var(--market-muted);
  font-size: 9px;
  white-space: nowrap;
}

.dsh-invest-market-sentiment-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

/* ── 行情热力图 ─────────────────────────────────────────────────────── */

.dsh-invest-market-heat-page { padding: 12px; }
.dsh-invest-market-heat-page > section + section { margin-top: 20px; }
.dsh-invest-market-heat-page .dsh-invest-market-section > small {
  font-size: 12px;
  color: var(--market-text-soft);
}

.dsh-invest-market-tree,
.dsh-invest-market-heat-world {
  background: #0e1116;
  overflow: hidden;
  border-radius: 5px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-tree {
  position: relative;
  height: clamp(280px, 55cqi, 420px);
}
.dsh-invest-market-tree[data-full=true] { height: clamp(440px, 69vh, 880px); }
.dsh-invest-market-heat-group,
.dsh-invest-market-tree .dsh-invest-market-heat-cell {
  position: absolute;
}
.dsh-invest-market-heat-group {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.dsh-invest-market-heat-members { position: relative; flex: 1; }
.dsh-invest-market-heat-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 5px;
  border: none;
  background: transparent;
  color: #e4e7ec;
  font-family: inherit;
  font-size: 11px;
  white-space: nowrap;
  opacity: 1;
}
.dsh-invest-market-heat-heading span { overflow: hidden; text-overflow: ellipsis; }
.dsh-invest-market-heat-heading b.is-up { color: var(--dsh-invest-up, #f6465d); }
.dsh-invest-market-heat-heading b.is-down { color: var(--dsh-invest-down, #0ecb81); }
.dsh-invest-market-heat-heading b.is-flat { color: #b8bfc9; }
.dsh-invest-market-heat-heading:enabled { cursor: pointer; }
.dsh-invest-market-heat-heading:enabled:hover { background: #292d35; }
.dsh-invest-market-heat-world { container: world-map / inline-size; }
.dsh-invest-market-heat-world > div {
  --columns: 4;
  display: flex;
  flex-wrap: wrap;
}
.dsh-invest-market-heat-world .dsh-invest-market-heat-heading {
  flex: 1 0 100%;
  box-sizing: border-box;
  gap: 10px;
  height: 21px;
  padding-inline: 7px;
}
.dsh-invest-market-heat-world .dsh-invest-market-heat-heading span { margin-right: auto; }
.dsh-invest-market-heat-world .dsh-invest-market-heat-heading b { font-weight: 500; }
.dsh-invest-market-heat-world .is-missing { color: #abb4c1; }
.dsh-invest-market-heat-world .dsh-invest-market-heat-cell {
  flex: 1 0 calc(100% / var(--columns) - .1px);
  height: 43px;
}
.dsh-invest-market-heat-world[data-full=true] .dsh-invest-market-heat-cell { height: 66px; }
.dsh-invest-market-heat-world .dsh-invest-market-heat-cell > span {
  font-weight: 500;
  font-size: clamp(11px, 13cqw, 13px);
}
.dsh-invest-market-heat-world .dsh-invest-market-heat-cell > strong { font-size: 13px; }
@container world-map (width < 304px) {
  .dsh-invest-market-heat-world > div { --columns: 3; }
}
@container world-map (min-width: 460px) {
  .dsh-invest-market-heat-world [data-region=asiaPacific] { --columns: 6; }
}
@container world-map (min-width: 578px) {
  .dsh-invest-market-heat-world [data-region=europe] { --columns: 8; }
  .dsh-invest-market-heat-world [data-region=americas] { --columns: 7; }
}
@container world-map (min-width: 870px) {
  .dsh-invest-market-heat-world [data-region=asiaPacific] { --columns: 11; }
}

.dsh-invest-market-heat-legend {
  display: flex;
  justify-content: center;
  gap: 1px;
  font-size: 11px;
  text-align: center;
}
.dsh-invest-market-heat-legend > span {
  flex: 0 1 50px;
  padding-block: 2px;
}
.dsh-invest-market-heat-legend > span:first-child { border-radius: 3px 0 0 3px; }
.dsh-invest-market-heat-legend > span:last-child { border-radius: 0 3px 3px 0; }
.dsh-invest-market-tree .dsh-invest-market-heat-cell,
.dsh-invest-market-heat-world .dsh-invest-market-heat-cell,
.dsh-invest-market-root .dsh-invest-market-heat-legend > span {
  background: color-mix(in srgb, var(--heat-color, #252933) var(--heat-strength), #181b22);
  color: #fff;
}
.dsh-invest-market-heat-cell.is-up, .dsh-invest-market-heat-legend .is-up { --heat-color: var(--dsh-invest-up, #f6465d); }
.dsh-invest-market-heat-cell.is-down, .dsh-invest-market-heat-legend .is-down { --heat-color: var(--dsh-invest-down, #0ecb81); }
.dsh-invest-market-heat-cell.is-accent { --heat-color: var(--market-accent); }

.dsh-invest-market-root .dsh-invest-market-heat-cell {
  container: market-cell / size;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  overflow: hidden;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  box-shadow: inset 1px 1px rgb(5 10 15 / 55%);
  font: inherit;
  text-align: center;
  white-space: nowrap;
  opacity: 1;
}
.dsh-invest-market-heat-cell.is-clickable { cursor: pointer; }
.dsh-invest-market-heat-cell.is-clickable:hover { box-shadow: inset 0 0 0 1px #fff; }
.dsh-invest-market-heat-cell[aria-pressed=true] { outline: 2px solid #fff; outline-offset: -3px; }
.dsh-invest-market-heat-cell > span,
.dsh-invest-market-heat-cell > strong,
.dsh-invest-market-heat-cell > small {
  max-width: calc(100% - 4px);
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: clamp(10px, min(17cqw, 29cqh), 18px);
  font-weight: 600;
  line-height: 1.35;
}
.dsh-invest-market-heat-cell > strong {
  font-size: clamp(10px, min(15cqw, 26cqh), 15px);
  font-weight: 500;
}
.dsh-invest-market-heat-cell > small {
  font-size: clamp(10px, 12cqw, 12px);
  color: #e1e8ed;
  font-weight: 400;
}
@container market-cell (width < 68px) or (height < 62px) {
  .dsh-invest-market-heat-cell > small { display: none; }
}
@container market-cell (width < 47px) or (height < 32px) {
  .dsh-invest-market-heat-cell > strong { display: none; }
}
@container market-cell ((width < 45px) and (height >= 30px)) or ((width < 55px) and (height >= 46px)) {
  .dsh-invest-market-heat-cell > span {
    white-space: normal;
    text-wrap: balance;
    line-height: 1.2;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
}
@container market-cell (width < 26px) or (height < 16px) or ((height < 30px) and (width < 45px)) {
  .dsh-invest-market-heat-cell > span { display: none; }
}
@container market-cell (width >= 55px) and (height >= 50px) {
  .dsh-invest-market-section[data-section=market-heat] .dsh-invest-market-tree > .dsh-invest-market-heat-cell > span {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    white-space: normal;
    text-wrap: balance;
    line-height: 1.2;
    font-size: clamp(11px, min(14cqw, 21cqh), 16px);
  }
}
.dsh-invest-market-heat-line {
  display: grid;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) auto 6em;
  text-align: right;
  background: transparent;
  border: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  padding: 9px 0;
}
.dsh-invest-market-heat-line span:first-child { text-align: left; overflow-wrap: anywhere; }
.dsh-invest-market-heat-filters { display: flex; gap: 4px; flex-wrap: wrap; margin-block: 8px; }
.dsh-invest-market-heat-filters button {
  border: 0;
  border-radius: 6px;
  padding: 6px 9px;
  font: inherit;
  cursor: pointer;
  color: inherit;
  background: var(--market-card);
}
.dsh-invest-market-heat-filters button[aria-pressed="true"],
.dsh-invest-market-heat-line:hover { background: var(--market-hover); color: var(--market-accent); }

/* ── 涨跌分布 / 大小盘 / 昨日涨停表现 / 跨资产条 ─────────────────────── */

.dsh-invest-market-distribution {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-distribution-figures {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.dsh-invest-market-distribution-figure {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.dsh-invest-market-distribution-figure strong {
  font-size: 16px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-distribution-figure span,
.dsh-invest-market-distribution-total {
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-distribution-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
}

.dsh-invest-market-distribution-column {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-market-distribution-count {
  color: var(--market-muted);
  font-size: 8.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-distribution-track {
  display: flex;
  align-items: flex-end;
  width: 100%;
  height: 56px;
}

.dsh-invest-market-distribution-bar {
  width: 100%;
  border-radius: 2px 2px 0 0;
}

.dsh-invest-market-distribution-bar.is-up {
  background: var(--market-up);
  opacity: 0.75;
}

.dsh-invest-market-distribution-bar.is-down {
  background: var(--market-down);
  opacity: 0.75;
}

.dsh-invest-market-distribution-bar.is-flat {
  background: var(--market-muted);
  opacity: 0.5;
}

.dsh-invest-market-distribution-axis {
  display: flex;
  justify-content: space-between;
  color: var(--market-muted);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-size {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.dsh-invest-market-size-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.dsh-invest-market-size-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  min-width: 0;
  padding: 6px 4px;
  border: 0;
  border-radius: 8px;
  background: var(--market-card);
  color: inherit;
  font: inherit;
  text-align: center;
}

.dsh-invest-market-size-cell.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-size-name {
  color: var(--market-muted);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-size-pct {
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-size-price {
  color: var(--market-muted);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-size-spread {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-limit-review {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsh-invest-market-limit-review-figures {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.dsh-invest-market-limit-review-figure {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-market-limit-review-figure strong {
  font-size: 19px;
  font-weight: 500;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-market-limit-review-figure span {
  color: var(--market-muted);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-market-limit-review-figure.is-neutral strong {
  color: var(--market-text);
}

.dsh-invest-market-limit-review-track {
  display: flex;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--market-skeleton);
}

.dsh-invest-market-limit-review-seg {
  height: 100%;
}

.dsh-invest-market-limit-review-seg.is-up {
  background: var(--market-up);
}

.dsh-invest-market-limit-review-seg.is-down {
  background: var(--market-down);
}

.dsh-invest-market-limit-review-seg.is-flat {
  background: var(--market-muted);
  opacity: 0.5;
}

.dsh-invest-market-limit-review-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  color: var(--market-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-cross-asset {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-market-cross-asset-cell {
  --illustration: #9370ce;
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
  padding: 8px;
  border: 0;
  border-radius: 8px;
  background: linear-gradient(116deg, color-mix(in srgb, var(--illustration) 5%, var(--market-card)),
    color-mix(in srgb, var(--illustration) 14%, var(--market-card)));
  color: var(--market-text);
  font: inherit;
  font-size: 12px;
  line-height: 1.35;
  text-align: start;
  cursor: pointer;
}
.dsh-invest-market-cross-asset-cell[data-asset=dxy] { --illustration: #239a85; }
.dsh-invest-market-cross-asset-cell[data-asset=us10y] { --illustration: #507fd8; }
.dsh-invest-market-cross-asset-cell[data-asset=wti] { --illustration: #bc7142; }
.dsh-invest-market-cross-asset-cell[data-asset=brent] { --illustration: #3788a3; }
.dsh-invest-market-cross-asset-cell[data-asset=gold] { --illustration: #c4922d; }
.dsh-invest-market-cross-asset-cell > svg {
  position: absolute;
  z-index: -1;
  right: 1px;
  bottom: 1px;
  width: min(38%, 48px);
  color: var(--illustration);
  opacity: .55;
  pointer-events: none;
}
.dsh-invest-market-cross-asset-cell:disabled {
  color: var(--market-muted);
  cursor: default;
}
.dsh-invest-market-cross-asset-cell.is-error { color: var(--market-accent); }
.dsh-invest-market-cross-asset-name {
  color: var(--market-text-soft);
  font-size: 11px;
  overflow-wrap: anywhere;
}
.dsh-invest-market-cross-asset-price {
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -.02em;
}
.dsh-invest-market-cross-asset-cell:enabled:active { box-shadow: inset 0 0 0 1.5px var(--illustration); }

/* ── 交互态 ───────────────────────────────────────────────────────────── */

.dsh-invest-market-icon-button:focus-visible,
.dsh-invest-market-text-button:focus-visible,
.dsh-invest-market-empty-card-action:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: 1px;
}

.dsh-invest-market-root .dsh-invest-market-index.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-global-item.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-quote-item.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-row.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-etf-row.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-heat-cell.is-clickable:focus-visible,
.dsh-invest-market-root .dsh-invest-market-cross-asset-cell:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

@media (hover: hover) {
  .dsh-invest-market-icon-button:hover {
    color: var(--market-text);
    background: var(--market-hover);
  }

  .dsh-invest-market-chip.is-action:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-text-button:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-empty-card-action:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-index.is-clickable:hover {
    background: var(--market-card-hover);
  }

  .dsh-invest-market-global-item.is-clickable:hover,
  .dsh-invest-market-quote-item.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-row.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-etf-row.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-cross-asset-cell:enabled:hover {
    box-shadow: inset 0 0 0 1px var(--illustration);
  }

  .dsh-invest-market-board-row:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-constituent-row:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-constituent-row.is-static:hover {
    background: transparent;
  }

  .dsh-invest-market-constituent-row:hover .dsh-invest-market-constituent-chevron {
    color: var(--market-accent);
    opacity: 1;
  }


  .dsh-invest-market-category-row:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-limit-up-row.is-clickable:hover {
    background: var(--market-hover);
  }

  .dsh-invest-market-segment:hover {
    background: var(--market-hover);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-invest-market-search-track {
    flex-direction: row;
    gap: 8px;
  }

  .dsh-invest-market-search-trigger-text {
    flex: 0 1 auto;
  }

  .dsh-invest-market-skeleton-row {
    animation: none;
  }
}

/* ── 宽度分档（容器查询） ─────────────────────────────────────────────── */

@container (max-width: 1000px) {
  .dsh-invest-market-movers,
  .dsh-invest-market-lists {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* 只剩一格时不要留半张空表。 */
.dsh-invest-market-etf-summary[data-cells='1'] {
  grid-template-columns: minmax(0, 1fr);
}

.dsh-invest-market-etf-summary[data-cells='1'] .dsh-invest-market-etf-summary-cell.is-movers {
  grid-column: auto;
  border-top: 0;
}

/* 行情板：读数带在 820px 以上三格，榜单在 940px 以上并排。 */
@container (min-width: 820px) {
  .dsh-invest-market-etf-summary[data-cells='3'] {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .dsh-invest-market-etf-summary-cell.is-movers {
    grid-column: auto;
    border-top: 0;
  }

  .dsh-invest-market-etf-summary-cell + .dsh-invest-market-etf-summary-cell {
    border-left: 1px solid var(--market-border);
  }
}

@container (max-width: 680px) {
  .dsh-invest-market-valuations {
    grid-template-columns: minmax(0, 1fr);
  }

  .dsh-invest-market-lists,
  .dsh-invest-market-lists.is-four,
  .dsh-invest-market-lists.is-two {
    grid-template-columns: minmax(0, 1fr);
  }

  .dsh-invest-market-global-grid,
  .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container (min-width: 560px) and (max-width: 730px) {
  .dsh-invest-market-cross-asset-cell { padding: 7px 6px; }
  .dsh-invest-market-cross-asset-cell > svg { width: 26px; }
  .dsh-invest-market-cross-asset-price { font-size: 16px; }
}

@container (width < 560px) {
  .dsh-invest-market-cross-asset { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@container (max-width: 320px) {
  .dsh-invest-market-cross-asset { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@container (max-width: 620px) {
  .dsh-invest-market-indices {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }


}

@container (max-width: 560px) {
  .dsh-invest-market-movers {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container (max-width: 430px) {
  .dsh-invest-market-hotspots {
    grid-template-columns: minmax(0, 1fr);
  }

  .dsh-invest-market-sentiment-figures {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dsh-invest-market-distribution-count {
    display: none;
  }
}

@container (max-width: 420px) {
  .dsh-invest-market-global-grid,
  .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/*
 * 三格正好是「一格三样」的组数，手机上一行放得下；只有窄到 300px 以下的
 * dock 才退两列（再窄价码要折成省略号）。
 */
@container (max-width: 300px) {
  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/*
 * 宽栏的全球指数：三块区域并成三栏，栏内每个标的横排一行。
 * 居中三行的格子在 900px 以上的栏里会摊成三片留白；横排让名字靠左、
 * 价格与涨跌靠右，宽出来的地方由三栏一起吃掉。
 */
@container (min-width: 900px) {
  .dsh-invest-market-quote-board[data-layout='regions'] {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px 20px;
  }

  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }

  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: baseline;
    column-gap: 10px;
    padding: 4px 2px;
    text-align: left;
  }

  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-item + .dsh-invest-market-quote-item {
    border-top: 1px solid var(--market-border);
  }

  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-name {
    text-align: left;
  }

  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-meta {
    justify-content: flex-end;
  }
}

@container (max-width: 360px) {

  .dsh-invest-market-indices {
    grid-template-columns: minmax(0, 1fr);
  }
}

/*
 * 262–320px 的 dock / 分栏：权重列先让位，保住名称与当前页行情。
 * 只挂在详情页的命名容器上，避免和行情页自己的宽度分档互相影响。
 */
@container dsh-invest-instrument (max-width: 320px) {
  .dsh-invest-market-constituent-columns,
  .dsh-invest-market-constituent-row,
  .dsh-invest-market-constituent-columns.is-quoted.is-weighted,
  .dsh-invest-market-constituent-row.is-quoted.is-weighted {
    grid-template-columns: 22px minmax(0, 1fr) auto 14px;
  }

  .dsh-invest-market-constituent-weight-cell,
  .dsh-invest-market-constituent-column-weight {
    display: none;
  }
}

@media (pointer: coarse) {
  .dsh-invest-market-search-trigger {
    padding-inline: 12px;
    min-height: 40px;
  }

  .dsh-invest-market-layout-customize {
    min-height: 40px;
  }

  .dsh-invest-market-avatar,
  .dsh-invest-market-icon-button {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-market-text-button {
    min-height: 40px;
    padding: 8px 12px;
    font-size: 12px;
  }

  .dsh-invest-market-row {
    padding-block: 8px;
  }

  .dsh-invest-market-etf-row {
    min-height: 40px;
    padding-block: 8px;
  }

  .dsh-invest-market-etf-lane-tools .dsh-invest-market-chip.is-action {
    min-height: 40px;
    padding-inline: 10px;
  }

  .dsh-invest-market-limit-up-row {
    padding-block: 8px;
  }

  .dsh-invest-market-segment {
    min-height: 40px;
    padding-inline: 16px;
  }

  .dsh-invest-market-category-row {
    min-height: 44px;
  }

  .dsh-invest-market-constituent-row {
    min-height: 44px;
  }

  /* 宽栏的全球指数把格压成一行，触屏上要补回可点的行高。 */
  .dsh-invest-market-quote-board[data-layout='regions'] .dsh-invest-market-quote-item {
    min-height: 40px;
    align-items: center;
  }

  .dsh-invest-market-constituent-search {
    height: 36px;
  }


  /*
   * iOS Safari 在输入框字号小于 16px 时会自动放大整页；缩回去要用户手动捏合，
   * 而这一下会连带把详情页的滚动位置弄丢。
   */
  .dsh-invest-market-constituent-search-input {
    font-size: 16px;
  }
}

@container market-root (max-width: 560px) {
  .dsh-invest-market-hero { padding: 6px 8px; min-height: 0; }
  .dsh-invest-market-hero-inner { gap: 6px; }
  .dsh-invest-market-tab { --dsh-invest-ui-tab-touch-inset: 10px; }
  .dsh-invest-market-panel { padding: 4px 8px 12px; }
  .dsh-invest-market-page,
  .dsh-invest-market-module { gap: 8px; }
  .dsh-invest-market-page .dsh-invest-market-segments { margin-block: 0; }
  .dsh-invest-market-section { gap: 4px; }
}

/* ── 加密衍生品卡片 ───────────────────────────────────────────────────── */

.dsh-invest-market-section-note {
  margin: -2px 0 0;
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.4;
}

.dsh-invest-market-table-wrap {
  max-width: 100%;
  overflow-x: auto;
}

.dsh-invest-market-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--market-text);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-table th {
  padding: 0 0 3px 8px;
  color: var(--market-muted);
  font-size: 9.5px;
  font-weight: 400;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-market-table th:first-child,
.dsh-invest-market-table td:first-child {
  padding-left: 0;
  text-align: left;
}

.dsh-invest-market-table td {
  padding: 4px 0 4px 8px;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-market-table tbody tr + tr td {
  border-top: 1px solid var(--market-border);
}

.dsh-invest-market-table td.is-up {
  color: var(--market-up);
}

.dsh-invest-market-table td.is-down {
  color: var(--market-down);
}

.dsh-invest-market-table-title {
  display: block;
  font-size: 11.5px;
  line-height: 1.3;
}

.dsh-invest-market-table-sub {
  display: block;
  color: var(--market-muted);
  font-size: 9.5px;
  line-height: 1.3;
}

.dsh-invest-market-crypto-metric {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.dsh-invest-market-crypto-metric-value {
  color: var(--market-text);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-crypto-metric-caption {
  color: var(--market-muted);
  font-size: 10px;
  line-height: 1.4;
}

/* ── 限售解禁日历 ─────────────────────────────────────────────────────── */

.dsh-invest-market-lockup {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsh-invest-market-lockup-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.dsh-invest-market-lockup-count {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-lockup-ranges {
  display: flex;
  gap: 4px;
}

.dsh-invest-market-lockup-range {
  padding: 2px 8px;
  border: 1px solid var(--market-border);
  border-radius: 5px;
  background: transparent;
  color: var(--market-muted);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-market-lockup-range[aria-pressed='true'] {
  border-color: var(--market-accent);
  color: var(--market-accent);
  background: var(--market-accent-bg);
}

.dsh-invest-market-lockup-range:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

.dsh-invest-market-lockup-truncated {
  margin: 0;
  color: var(--market-muted);
  font-size: 11px;
}

.dsh-invest-market-lockup-days {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dsh-invest-market-lockup-day {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dsh-invest-market-lockup-day-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.dsh-invest-market-lockup-date {
  color: var(--market-text);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-lockup-day-meta {
  color: var(--market-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-lockup-rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-market-lockup-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 5px 2px;
  border-top: 1px solid var(--market-border);
  border-radius: 5px;
}

.dsh-invest-market-lockup-row.is-clickable {
  cursor: pointer;
}

.dsh-invest-market-lockup-row.is-clickable:hover {
  background: var(--market-hover);
}

.dsh-invest-market-lockup-row.is-clickable:focus-visible {
  outline: 2px solid var(--market-accent);
  outline-offset: -1px;
}

.dsh-invest-market-lockup-identity {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-market-lockup-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-market-lockup-cap {
  color: var(--market-muted);
  font-size: 11px;
}

.dsh-invest-market-lockup-stamp {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 9.5px;
  white-space: nowrap;
}

.dsh-invest-market-lockup-stamp.is-confirmed {
  color: var(--market-muted);
  background: var(--market-card);
}

.dsh-invest-market-lockup-stamp.is-estimated {
  color: var(--market-warn);
  background: var(--market-warn-bg);
}

${PREDICTION_CSS}
${BOARD_CSS}
${FUTURES_CSS}
${SIGNAL_CSS}
`;

/** 样式元素 id（幂等注入的判据）。 */
const STYLE_ID = 'dsh-invest-market-styles';

/**
 * 注入样式（只注入一份）。
 * @param doc - 文档；缺省用全局 `document`。
 * @returns 本次是否真的插入了。
 */
export function ensureStyles(
  doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
): boolean {
  if (doc === undefined) return false;
  if (doc.getElementById(STYLE_ID) !== null) return false;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = MARKET_CSS;
  doc.head.appendChild(style);
  return true;
}
