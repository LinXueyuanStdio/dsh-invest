/**
 * 世界页的作用域样式。所有顶层选择器都在 `.dsh-invest-world-*` 命名空间内；
 * 版式用容器查询（右栏 tab、左栏全局面板与 AI 页面栈宽度差异很大）。
 */

export const WORLD_CSS = `
.dsh-invest-world-root {
  --world-up: var(--dsh-invest-up, var(--dsw-alias-state-error-primary, #f6465d));
  --world-down: var(--dsh-invest-down, var(--dsw-alias-state-success-primary, #0ecb81));
  --world-text: var(--dsw-alias-label-primary, #17202a);
  --world-text-soft: var(--dsw-alias-label-secondary, #586573);
  --world-muted: var(--dsw-alias-label-tertiary, #7e8b99);
  --world-border: var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  --world-divider: var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.26));
  --world-card: var(--dsw-alias-card-fill, rgba(127, 127, 127, 0.06));
  --world-card-hover: var(--dsw-alias-card-fill-hover, rgba(127, 127, 127, 0.1));
  --world-accent: var(--dsw-alias-link, #3c8ae6);
  --world-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  --world-sheet: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-1, transparent));
  --world-sheet-stroke: var(--dsw-alias-settings-card-stroke, var(--world-border));
  --world-brass: #e1b56d;
  --world-serif: "Iowan Old Style", "Palatino Linotype", "Noto Serif SC", "Songti SC", "STSong", Georgia, serif;
  --world-space: #020714;
  --world-space-soft: #0b2443;
  --world-hud-height: 150px;
  position: relative;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  gap: 0;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: clip;
  padding: 0;
  padding-left: var(--dsh-invest-nav-inset-left, 0px);
  padding-bottom: var(--dsh-invest-nav-inset-bottom, 0px);
  color: var(--world-text);
  background: var(--dsw-alias-bg-base, transparent);
  font-size: 13px;
  line-height: 1.45;
  container-type: inline-size;
  isolation: isolate;
}

.dsh-invest-world-root:fullscreen {
  width: 100vw;
  height: 100vh;
  padding: 0;
  background: var(--dsw-alias-bg-base, transparent);
}

.dsh-invest-world-hud {
  --world-card: color-mix(in srgb, var(--dsw-alias-bg-base, #fff) 91%, transparent);
  --world-card-hover: color-mix(in srgb, var(--dsw-alias-bg-base, #fff) 98%, transparent);
  --world-border: color-mix(in srgb, var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18)) 72%, transparent);
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  z-index: 50;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 11px 16px 9px;
  background: transparent;
  pointer-events: none;
}

.dsh-invest-world-hud button,
.dsh-invest-world-hud input,
.dsh-invest-world-hud a,
.dsh-invest-world-hud .dsh-invest-world-country-search,
.dsh-invest-world-hud .dsh-invest-world-indicator-search,

.dsh-invest-world-hud .dsh-invest-world-picker-pop {
  pointer-events: auto;
}

.dsh-invest-world-body {
  --world-deck-h: min(42%, 430px);
  position: relative;
  z-index: 1;
  min-width: 0;
  min-height: 0;
  overflow: clip;
  background: radial-gradient(ellipse 72% 68% at 50% 56%, color-mix(in srgb, var(--world-brass) 9%, transparent) 0%, transparent 68%);
}

.dsh-invest-world-root *,
.dsh-invest-world-root *::before,
.dsh-invest-world-root *::after {
  box-sizing: border-box;
}

.dsh-invest-world-root button,
.dsh-invest-world-root input {
  font: inherit;
}

.dsh-invest-world-root button:focus-visible,
.dsh-invest-world-root input:focus-visible,
.dsh-invest-world-root a:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--world-accent) 76%, white);
  outline-offset: 2px;
}

.dsh-invest-world-root a {
  color: var(--world-accent);
}

.dsh-invest-world-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.dsh-invest-world-overline {
  display: none;
  color: var(--world-muted);
  font-size: 10px;
  line-height: 1.35;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.dsh-invest-world-stackbar {
  display: flex;
  align-items: center;
  gap: 9px;
}

.dsh-invest-world-stack-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 9px 5px 6px;
  border: 1px solid var(--world-border);
  border-radius: 9px;
  color: var(--world-text-soft);
  background: var(--world-card);
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-world-stack-back:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-stack-crumb {
  color: var(--world-muted);
  font-size: 11px;
}

.dsh-invest-world-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}

.dsh-invest-world-header-tools {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 7px;
  min-width: 0;
}

.dsh-invest-world-header-input {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.dsh-invest-world-header-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 7px;
}

.dsh-invest-world-country-search,
.dsh-invest-world-indicator-search {
  position: relative;
  min-width: 0;
}

.dsh-invest-world-country-search {
  flex: 1 1 160px;
}

.dsh-invest-world-country-search .dsh-invest-world-search-input {
  width: 100%;
}

.dsh-invest-world-search-icon {
  position: absolute;
  top: 50%;
  left: 10px;
  z-index: 1;
  color: var(--world-muted);
  pointer-events: none;
  transform: translateY(-50%);
}

.dsh-invest-world-search-input {
  width: 100%;
  height: 40px;
  padding: 0 32px 0 31px;
  border: 1px solid var(--world-border);
  border-radius: 11px;
  color: var(--world-text);
  background: var(--world-card);
  outline: none;
}

.dsh-invest-world-search-input::placeholder {
  color: var(--world-muted);
}

.dsh-invest-world-search-input::-webkit-search-cancel-button {
  display: none;
}

.dsh-invest-world-search-input:focus-visible {
  border-color: color-mix(in srgb, var(--world-accent) 58%, var(--world-border));
  background: var(--world-sheet);
}

.dsh-invest-world-search-clear {
  position: absolute;
  top: 50%;
  right: 6px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: var(--world-muted);
  background: transparent;
  cursor: pointer;
  transform: translateY(-50%);
}

.dsh-invest-world-search-clear:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-search-pop {
  position: absolute;
  z-index: 30;
  top: calc(100% + 6px);
  left: 0;
  width: min(400px, calc(100cqw - 36px));
  max-height: min(440px, 62vh);
  overflow-y: auto;
  padding: 5px;
  border: 1px solid var(--world-divider);
  border-radius: 13px;
  color: var(--world-text);
  background: var(--world-sheet);
  box-shadow: 0 18px 48px rgba(5, 22, 38, 0.18);
}

.dsh-invest-world-country-search .dsh-invest-world-search-pop {
  right: 0;
  left: auto;
}

.dsh-invest-world-indicator-search {
  flex: 0 1 226px;
  width: 226px;
  max-width: 100%;
}

.dsh-invest-world-indicator-search .dsh-invest-world-search-pop {
  right: 0;
  left: auto;
  width: min(440px, calc(100cqw - 36px));
}

.dsh-invest-world-search-pop-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 9px 5px;
  color: var(--world-muted);
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.dsh-invest-world-search-empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 12px 10px;
  color: var(--world-text-soft);
  font-size: 12px;
}

.dsh-invest-world-search-result {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 9px;
  border: 0;
  border-radius: 9px;
  color: var(--world-text);
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-world-search-result:hover,
.dsh-invest-world-search-result[aria-selected='true'] {
  background: var(--world-card-hover);
}

.dsh-invest-world-search-code {
  display: grid;
  place-items: center;
  width: 36px;
  height: 28px;
  flex: none;
  border-radius: 7px;
  color: var(--world-text-soft);
  background: var(--world-card);
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  letter-spacing: 0.04em;
}

.dsh-invest-world-search-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-world-search-name {
  overflow: hidden;
  font-size: 12px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-search-sub {
  overflow: hidden;
  color: var(--world-muted);
  font-size: 10px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-random,
.dsh-invest-world-text-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  border-radius: 8px;
  color: var(--world-accent);
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-world-random,
.dsh-invest-world-hud-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 40px;
  padding: 0 12px;
  border: 1px solid var(--world-border);
  border-radius: 11px;
  color: var(--world-text-soft);
  background: var(--world-card);
  white-space: nowrap;
}

.dsh-invest-world-root button > svg[aria-hidden='true'],
.dsh-invest-world-root a > svg[aria-hidden='true'] {
  display: block;
  flex: none;
}

.dsh-invest-world-hud-button[aria-expanded='true'],
.dsh-invest-world-hud-button[aria-pressed='true'] {
  border-color: color-mix(in srgb, var(--world-accent) 45%, var(--world-border));
  color: var(--world-text);
  background: color-mix(in srgb, var(--world-accent) 13%, var(--world-card));
}

.dsh-invest-world-random:hover,
.dsh-invest-world-hud-button:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-random:disabled,
.dsh-invest-world-hud-button:disabled {
  opacity: 0.5;
  cursor: default;
}

.dsh-invest-world-text-button {
  padding: 2px 4px;
}

.dsh-invest-world-text-button:hover {
  text-decoration: underline;
}

.dsh-invest-world-section-head,
.dsh-invest-world-pulse-head,
.dsh-invest-world-subhead,
.dsh-invest-world-side-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.dsh-invest-world-section-title {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  letter-spacing: -0.005em;
}

.dsh-invest-world-section-sub {
  margin: 2px 0 0;
  color: var(--world-muted);
  font-size: 11px;
}

.dsh-invest-world-tag,
.dsh-invest-world-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border: 1px solid var(--world-border);
  border-radius: 999px;
  color: var(--world-text-soft);
  background: var(--world-card);
  font-size: 10px;
  line-height: 1.5;
  white-space: nowrap;
}

.dsh-invest-world-pulse {
  padding: 13px 15px;
  border: 1px solid var(--world-border);
  border-radius: 15px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--world-card) 80%, transparent), transparent);
}

.dsh-invest-world-pulse-head {
  margin-bottom: 9px;
  align-items: center;
}

.dsh-invest-world-pulse-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 54px;
  color: var(--world-text-soft);
  font-size: 12px;
}

.dsh-invest-world-pulse-error {
  color: var(--world-text-soft);
}

.dsh-invest-world-pulse-track {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.dsh-invest-world-pulse-card {
  display: flex;
  flex: 1 0 140px;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid transparent;
  border-radius: 11px;
  color: var(--world-text);
  background: var(--world-card);
  text-align: left;
  cursor: pointer;
}

.dsh-invest-world-pulse-card:hover {
  border-color: var(--world-border);
  background: var(--world-card-hover);
}

.dsh-invest-world-pulse-card-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}

.dsh-invest-world-pulse-name {
  overflow: hidden;
  color: var(--world-text-soft);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-pulse-year,
.dsh-invest-world-pulse-missing {
  color: var(--world-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-pulse-value {
  font-size: 17px;
  font-weight: 500;
  letter-spacing: -0.015em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-world-pulse-foot {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}

.dsh-invest-world-change {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-change.is-up {
  color: var(--world-up);
}

.dsh-invest-world-change.is-down {
  color: var(--world-down);
}

.dsh-invest-world-change.is-flat {
  color: var(--world-text-soft);
}

.dsh-invest-world-spark {
  display: block;
  overflow: visible;
}

.dsh-invest-world-spark-empty {
  display: inline-block;
  color: var(--world-muted);
  font-size: 11px;
  line-height: 1;
}











.dsh-invest-world-side,
.dsh-invest-world-tour {
  --world-glass: color-mix(in srgb, var(--dsw-alias-bg-base, #fff) 94%, transparent);
  color: var(--world-text);
  border: 1px solid color-mix(in srgb, var(--world-sheet-stroke) 65%, rgba(175, 218, 255, 0.44));
  background: radial-gradient(ellipse at top left, rgba(105, 183, 255, 0.11), transparent 66%), var(--world-glass);
  box-shadow: 0 18px 54px rgba(0, 7, 23, 0.32), 0 3px 12px rgba(0, 7, 23, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(24px) saturate(1.3);
}

.dsh-invest-world-side {
  position: absolute;
  z-index: 40;
  inset: auto 12px 12px;
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: min(78%, max(286px, var(--world-deck-h)));
  overflow: hidden;
  border-radius: 21px;
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
  transform: translateY(calc(100% + 32px));
  transition: transform 280ms cubic-bezier(0.2, 0.75, 0.2, 1), height 280ms cubic-bezier(0.2, 0.75, 0.2, 1), opacity 180ms ease, visibility 0s linear 280ms;
}

.dsh-invest-world-root[data-deck-open='true'] .dsh-invest-world-side {
  visibility: visible;
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
  transition-delay: 0s;
}

@container (max-width: 899px) {
  .dsh-invest-world-side[data-expanded='true'] {
    height: max(78%, calc(100% - var(--world-hud-height, 150px) - 24px));
  }
}

.dsh-invest-world-grip {
  flex: 0 0 20px;
  display: grid;
  place-items: center;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: ns-resize;
  touch-action: none;
}

.dsh-invest-world-grip::before {
  content: '';
  width: 38px;
  height: 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--world-text-soft) 42%, transparent);
}

.dsh-invest-world-grip:hover::before {
  background: var(--world-text-soft);
}

.dsh-invest-world-side-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px 10px;
}

.dsh-invest-world-panel-tabs {
  margin-right: auto;
}

.dsh-invest-world-side [role='tab'] {
  min-height: 30px;
  padding-inline: clamp(10px, 4cqw, 18px);
  font-size: 12px;
}

.dsh-invest-world-side-expand,
.dsh-invest-world-side-dismiss {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid var(--world-border);
  border-radius: 50%;
  color: var(--world-text-soft);
  background: color-mix(in srgb, var(--world-sheet) 55%, transparent);
  cursor: pointer;
  transition: background-color 140ms, color 140ms;
}

.dsh-invest-world-side-expand:hover,
.dsh-invest-world-side-dismiss:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-side-content,
.dsh-invest-world-table-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--world-text-soft) 30%, transparent) transparent;
}

.dsh-invest-world-side-content {
  padding: 0 10px 10px;
}

.dsh-invest-world-side-content > * + * {
  margin-top: 10px;
}

.dsh-invest-world-side[data-panel-kind='table'] .dsh-invest-world-side-content {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}

.dsh-invest-world-table-panel {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow: hidden;
}

.dsh-invest-world-table-panel .dsh-invest-world-side-head {
  align-items: center;
  padding: 0 15px;
}

.dsh-invest-world-table-panel .dsh-invest-world-panel-heading {
  font-weight: 600;
  font-size: 14px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.dsh-invest-world-table-filter {
  align-self: stretch;
  margin: 0 12px;
}

.dsh-invest-world-table-filter [role='tab'] {
  padding-inline: 8px;
}

.dsh-invest-world-table-meta {
  flex: none;
  display: grid;
  justify-items: end;
  gap: 3px;
  color: var(--world-text-soft);
  font-size: 11px;
  max-width: 44%;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-table-scroll {
  scroll-padding-top: 34px;
}

.dsh-invest-world-country-table {
  width: 100%;
  border-spacing: 0;
  border-collapse: separate;
  table-layout: fixed;
  color: var(--world-text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-country-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 0;
  border-block: 1px solid var(--world-border);
  color: var(--world-text-soft);
  background: color-mix(in srgb, var(--dsw-alias-bg-base, #fff) 96%, var(--world-text));
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}

.dsh-invest-world-country-table th button {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 3px;
  padding: 0 5px;
  width: 100%;
  height: 32px;
  border: 0;
  color: inherit;
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.dsh-invest-world-country-table th[aria-sort] button,
.dsh-invest-world-country-table th button:hover {
  color: color-mix(in srgb, var(--world-accent) 77%, var(--world-text));
  background: color-mix(in srgb, var(--world-accent) 7%, transparent);
}

.dsh-invest-world-country-table th:first-child {
  width: 38px;
}

.dsh-invest-world-country-table th:nth-child(2) button {
  justify-content: flex-start;
}

.dsh-invest-world-country-table th:nth-child(3) {
  width: clamp(96px, 30%, 150px);
}

.dsh-invest-world-country-table th:last-child {
  width: clamp(78px, 22%, 110px);
}

.dsh-invest-world-country-table th:last-child button,
.dsh-invest-world-country-table .dsh-invest-world-country-change {
  padding-right: 13px;
}

.dsh-invest-world-country-row {
  cursor: pointer;
  transition: background-color 120ms ease;
}

.dsh-invest-world-country-row td {
  padding: 6px 5px;
  border-bottom: 1px solid color-mix(in srgb, var(--world-border) 62%, transparent);
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-world-country-row.is-active {
  background: color-mix(in srgb, var(--world-accent) 11%, transparent);
  box-shadow: inset 3px 0 var(--world-accent);
}

.dsh-invest-world-side button:focus-visible,
.dsh-invest-world-country-row:focus-visible {
  outline: 2px solid var(--world-accent);
  outline-offset: -2px;
}

.dsh-invest-world-country-rank {
  color: var(--world-text-soft);
  font-size: 11px;
}

.dsh-invest-world-country-table td.dsh-invest-world-country-name {
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}

.dsh-invest-world-country-row td.dsh-invest-world-country-value {
  white-space: normal;
  overflow-wrap: anywhere;
  font-weight: 500;
}

.dsh-invest-world-country-row small {
  display: block;
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0.04em;
  color: var(--world-text-soft);
}

.dsh-invest-world-country-change .dsh-invest-world-change {
  font-size: 12px;
  font-weight: 500;
  white-space: normal;
  overflow-wrap: anywhere;
}

.dsh-invest-world-country-change .dsh-invest-world-change.is-down {
  color: color-mix(in srgb, var(--world-down) 70%, var(--world-text));
}

.dsh-invest-world-country-change .dsh-invest-world-change.is-up {
  color: color-mix(in srgb, var(--world-up) 78%, var(--world-text));
}

.dsh-invest-world-side .dsh-invest-world-panel-tabs [role='tab'] {
  padding-inline: clamp(5px, 2cqw, 12px);
}

.dsh-invest-world-root .dsh-invest-world-market-kind {
  width: auto;
  height: 36px;
  padding-inline: 14px;
  font-size: 12px;
}

.dsh-invest-world-root .dsh-invest-world-market-kind[aria-pressed='true'] {
  color: #b5f1ff;
  border-color: rgba(137, 225, 255, .55);
  background: #103456;
}

.dsh-invest-world-market-unit {
  margin-left: 4px;
  color: #c7ebff;
  font-size: 11px;
}

.dsh-invest-world-markets {
  padding: 4px 5px 0;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-market-head,
.dsh-invest-world-market-breadth {
  display: flex;
  gap: 14px;
  align-items: center;
}

.dsh-invest-world-market-head {
  justify-content: space-between;
}

.dsh-invest-world-market-breadth {
  padding: 9px 6px;
  font-size: 12px;
}

.dsh-invest-world-market-breadth button {
  margin-left: auto;
}

.dsh-invest-world-commodities {
  margin-top: 10px;
  display: grid;
  gap: 7px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.dsh-invest-world-commodities > div {
  padding: 9px;
  background: var(--world-sheet);
  border-radius: 11px;
  border: 1px solid var(--world-border);
  font-size: 11px;
}

.dsh-invest-world-commodities > div > span:first-child,
.dsh-invest-world-markets small {
  display: block;
  font-size: 10px;
  color: var(--world-text-soft);
}

.dsh-invest-world-commodities strong {
  display: inline-block;
  margin: 4px 3px 4px 0;
  font-size: 14px;
  font-weight: 550;
}

.dsh-invest-world-root .dsh-invest-world-market-row {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(74px, 21%);
  align-items: baseline;
  gap: 2px 7px;
  min-height: 44px;
  align-content: center;
  padding: 8px;
  border: 0;
  border-top: 1px solid var(--world-border);
  color: var(--world-text);
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  transition: background-color 140ms;
}

.dsh-invest-world-markets .dsh-invest-world-fixing {
  margin-top: 6px;
  font-size: 11px;
}

.dsh-invest-world-market-row small {
  grid-column: 1 / -1;
}

.dsh-invest-world-market-row strong {
  font-size: 14px;
  font-weight: 550;
}

.dsh-invest-world-market-row .dsh-invest-world-change {
  justify-self: end;
  font-size: 12px;
  font-weight: 550;
}

.dsh-invest-world-markets .dsh-invest-world-change.is-up {
  color: color-mix(in srgb, var(--world-up) 76%, var(--world-text));
}

.dsh-invest-world-markets .dsh-invest-world-change.is-down {
  color: color-mix(in srgb, var(--world-down) 68%, var(--world-text));
}

.dsh-invest-world-market-row:disabled {
  cursor: default;
}

.dsh-invest-world-market-row:enabled:hover {
  background: var(--world-card-hover);
}

.dsh-invest-world-market-row[aria-pressed='true'] {
  background: color-mix(in srgb, var(--world-accent) 11%, transparent);
  box-shadow: inset 3px 0 var(--world-accent);
}

.dsh-invest-world-toolbar {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.dsh-invest-world-toolbar-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
}

.dsh-invest-world-toolbar-main .dsh-invest-world-toolbar-controls {
  margin-left: auto;
}

.dsh-invest-world-picker {
  flex: 0 1 auto;
  min-width: 0;
}

.dsh-invest-world-picker-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  max-width: 100%;
  padding: 4px 8px 4px 10px;
  border: 1px solid var(--world-border);
  border-radius: 12px;
  color: var(--world-text);
  background: var(--world-card);
  backdrop-filter: blur(14px) saturate(1.12);
  cursor: pointer;
  text-align: left;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.dsh-invest-world-picker-trigger:hover {
  background: var(--world-card-hover);
}

.dsh-invest-world-picker-trigger[aria-expanded='true'] {
  border-color: color-mix(in srgb, var(--world-brass) 58%, var(--world-border));
}

.dsh-invest-world-picker-trigger > svg {
  flex: none;
  color: var(--world-text-soft);
}

.dsh-invest-world-lens-trigger > svg:first-child {
  color: var(--world-brass);
}

.dsh-invest-world-lens-trigger-name {
  overflow: hidden;
  max-width: 140px;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-picker-pop {
  position: absolute;
  z-index: 80;
  top: calc(100% + 8px);
  left: 0;
  overflow-y: auto;
  border: 1px solid var(--world-divider);
  border-radius: 16px;
  color: var(--world-text);
  background: var(--world-sheet);
  box-shadow: 0 24px 60px rgba(5, 22, 38, 0.24);
  pointer-events: auto;
  animation: dsh-invest-world-pop-in 180ms cubic-bezier(0.23, 1, 0.32, 1) both;
}

.dsh-invest-world-lens-pop {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  width: min(336px, calc(100cqw - 24px));
  padding: 8px;
}

.dsh-invest-world-lens-option {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 40px;
  padding: 5px 7px;
  border: 0;
  border-radius: 10px;
  color: var(--world-text-soft);
  background: transparent;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-world-lens-option:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-lens-option[aria-selected='true'] {
  color: var(--world-text);
  background: color-mix(in srgb, var(--world-brass) 15%, transparent);
}

.dsh-invest-world-lens-option-icon {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 8px;
  color: var(--world-text-soft);
  background: var(--world-card);
}

.dsh-invest-world-lens-option[aria-selected='true'] .dsh-invest-world-lens-option-icon {
  color: var(--world-brass);
  background: color-mix(in srgb, var(--world-brass) 13%, transparent);
}

.dsh-invest-world-metric-pop {
  width: min(368px, calc(100cqw - 24px));
  max-height: min(520px, 70vh);
  padding: 10px;
}

.dsh-invest-world-metric-pop-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 1px 4px 7px;
  color: var(--world-muted);
  font-size: 10px;
}

.dsh-invest-world-metric-options {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.dsh-invest-world-metric-option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 5px 8px;
  border: 0;
  border-radius: 9px;
  color: var(--world-text);
  background: transparent;
  font-size: 12px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-world-metric-option:hover {
  background: var(--world-card-hover);
}

.dsh-invest-world-metric-option[aria-selected='true'] {
  background: color-mix(in srgb, var(--world-brass) 13%, transparent);
}

.dsh-invest-world-metric-option > svg {
  color: var(--world-brass);
}

.dsh-invest-world-metric-pop-search {
  margin-top: 7px;
  padding-top: 8px;
  border-top: 1px solid var(--world-border);
}

.dsh-invest-world-metric-pop-search .dsh-invest-world-indicator-search {
  flex: none;
  width: 100%;
}

.dsh-invest-world-metric-pop-search .dsh-invest-world-search-pop {
  position: static;
  width: 100%;
  max-height: 230px;
  margin-top: 6px;
  border: 0;
  border-radius: 10px;
  background: var(--world-card);
  box-shadow: none;
}


.dsh-invest-world-metric-title {
  font-family: var(--world-serif);
  font-size: 16px;
  font-weight: 500;
  letter-spacing: -0.01em;
  line-height: 1.3;
}


.dsh-invest-world-toolbar-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.dsh-invest-world-mode-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 36px;
  padding: 0 9px;
  border: 1px solid var(--world-border);
  border-radius: 10px;
  color: var(--world-text-soft);
  background: var(--world-card);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}

.dsh-invest-world-mode-toggle:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-mode-toggle[aria-pressed='true'] {
  border-color: color-mix(in srgb, var(--world-brass) 45%, var(--world-border));
  color: var(--world-text);
  background: color-mix(in srgb, var(--world-brass) 13%, var(--world-card));
}

.dsh-invest-world-mode-toggle > svg {
  flex: none;
}

.dsh-invest-world-year {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  min-height: 36px;
  padding: 2px;
  border: 1px solid var(--world-border);
  border-radius: 10px;
  background: var(--world-card);
}

.dsh-invest-world-year-label {
  min-width: 50px;
  color: var(--world-text);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: center;
  white-space: nowrap;
}

.dsh-invest-world-year .dsh-invest-world-icon-button {
  width: 29px;
  height: 28px;
}

.dsh-invest-world-year-reset {
  font-size: 10px;
  padding: 2px 4px;
}






.dsh-invest-world-icon-button {
  display: inline-grid;
  place-items: center;
  width: 29px;
  height: 29px;
  flex: none;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 9px;
  color: var(--world-text-soft);
  background: transparent;
  cursor: pointer;
}

.dsh-invest-world-icon-button:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-icon-button:disabled {
  opacity: 0.45;
  cursor: default;
}

.dsh-invest-world-stage {
  position: absolute;
  z-index: 0;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 0;
  border-radius: 0;
  color: #e6f4ff;
  background: transparent;
  box-shadow: none;
  transition: right 240ms ease, bottom 240ms ease;
}

.dsh-invest-world-globe {
  position: relative;
  flex: 1 1 auto;
  height: auto;
  min-width: 0;
  min-height: 0;
  overflow: visible;
  background:
    radial-gradient(ellipse at 36% 32%, #12335b80, transparent 52%),
    radial-gradient(ellipse at 72% 74%, #17174375, transparent 48%),
    radial-gradient(ellipse at center, var(--world-space-soft), var(--world-space) 78%);
}

.dsh-invest-world-globe-canvas-frame {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 0;
}

.dsh-invest-world-globe-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
  outline: none;
}

.dsh-invest-world-globe-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.dsh-invest-world-globe-canvas:active {
  cursor: grabbing;
}

.dsh-invest-world-globe-canvas:focus-visible {
  outline: 2px solid rgba(155, 224, 255, 0.86);
  outline-offset: -3px;
}

.dsh-invest-world-globe-state {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 4;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  max-width: min(430px, 78%);
  padding: 11px 15px;
  border: 1px solid rgba(155, 214, 251, 0.2);
  border-radius: 13px;
  color: #dcf3ff;
  background: rgba(4, 18, 31, 0.8);
  font-size: 12px;
  text-align: center;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.dsh-invest-world-globe-state .dsh-invest-world-text-button {
  color: #9bdfff;
  pointer-events: auto;
}

.dsh-invest-world-spinner {
  display: inline-block;
  width: 14px;
  height: 14px;
  flex: none;
  border: 1.5px solid color-mix(in srgb, currentColor 25%, transparent);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: dsh-invest-world-spin 800ms linear infinite;
}

@keyframes dsh-invest-world-spin {
  to { transform: rotate(360deg); }
}

.dsh-invest-world-globe-controls {
  position: absolute;
  top: calc(var(--world-hud-height, 150px) + 11px);
  right: 11px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border: 1px solid rgba(162, 215, 252, 0.17);
  border-radius: 12px;
  background: rgba(3, 16, 28, 0.66);
  backdrop-filter: blur(9px);
}

.dsh-invest-world-globe .dsh-invest-world-icon-button {
  width: 30px;
  height: 30px;
  color: #c8e4f4;
}

.dsh-invest-world-globe .dsh-invest-world-icon-button:hover {
  color: #ffffff;
  background: rgba(140, 210, 249, 0.14);
}

.dsh-invest-world-control-divider {
  width: 19px;
  height: 1px;
  margin: 2px 0;
  background: rgba(166, 215, 246, 0.16);
}

.dsh-invest-world-globe-note {
  position: absolute;
  top: calc(var(--world-hud-height, 150px) + 12px);
  left: 12px;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 55%;
  padding: 5px 8px;
  border: 1px solid rgba(240, 203, 123, 0.28);
  border-radius: 9px;
  color: #f3dfb6;
  background: rgba(30, 23, 10, 0.58);
  font-size: 10px;
  backdrop-filter: blur(8px);
}

.dsh-invest-world-globe-note .dsh-invest-world-text-button {
  color: #ffe7b7;
}

.dsh-invest-world-legend {
  --world-text: #e3f2ff;
  --world-text-soft: #c8dff4;
  --world-muted: #a4bed6;
  --world-accent: #88e3ff;
  font-size: 11px;
  position: absolute;
  bottom: 12px;
  left: 12px;
  z-index: 5;
  width: min(286px, calc(100% - 24px));
  padding: 7px 10px 6px;
  border: 1px solid var(--world-sheet-stroke);
  border-radius: 12px;
  color: var(--world-text);
  background: rgba(5, 18, 37, .88);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
  backdrop-filter: blur(16px) saturate(1.1);
}

.dsh-invest-world-legend-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  color: var(--world-text-soft);
  font-size: 11px;
}

.dsh-invest-world-legend-better {
  color: var(--world-muted);
  font-weight: 400;
  text-align: right;
}

.dsh-invest-world-legend-bar {
  position: relative;
  height: 7px;
  border-radius: 999px;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--world-border) 72%, transparent);
}

.dsh-invest-world-legend-data {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px;
  border: 0;
  border-radius: 6px;
  color: var(--world-accent);
  background: transparent;
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-world-legend-data:hover {
  background: var(--world-card-hover);
}

.dsh-invest-world-legend-actions {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  margin-left: auto;
}

.dsh-invest-world-legend-scale {
  margin: 8px 0 5px;
}

.dsh-invest-world-legend-bar i {
  position: absolute;
  top: 50%;
  width: 3px;
  height: 13px;
  border-radius: 2px;
  background: white;
  box-shadow: 0 0 0 1px #031022;
  transform: translate(-50%, -50%);
}

.dsh-invest-world-legend-ticks {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-legend-ticks span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.dsh-invest-world-legend-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 2px 5px;
}

.dsh-invest-world-legend-nodata {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--world-muted);
}

.dsh-invest-world-legend-nodata i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border: 1px solid var(--world-border);
  border-radius: 2px;
  background: repeating-linear-gradient(45deg, #384962 0 3px, #52637a 3px 5px);
}

.dsh-invest-world-legend-source,
.dsh-invest-world-legend-note {
  margin-top: 0;
  color: var(--world-muted);
  font-size: 10px;
  line-height: 1.3;
}

.dsh-invest-world-legend-note {
  margin-top: 3px;
  color: var(--world-warn);
}

.dsh-invest-world-globe-hint {
  position: absolute;
  right: 13px;
  bottom: 14px;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  max-width: 240px;
  color: rgba(191, 221, 241, 0.54);
  font-size: 9px;
  line-height: 1.45;
  text-align: right;
  pointer-events: none;
}

.dsh-invest-world-globe-hint-key {
  font-size: 9px;
  opacity: 0.72;
}

.dsh-invest-world-stage-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 13px;
  border-top: 1px solid rgba(155, 207, 242, 0.13);
  color: rgba(185, 214, 233, 0.7);
  background: rgba(3, 13, 23, 0.7);
  font-size: 10px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-tooltip {
  position: absolute;
  z-index: 10;
  width: 310px;
  min-width: 0;
  max-width: 100%;
  padding: 11px 12px 9px;
  border: 1px solid rgba(165, 218, 251, 0.2);
  border-radius: 13px;
  color: #e4f3ff;
  background: rgba(5, 21, 35, 0.95);
  box-shadow: 0 22px 50px rgba(0, 5, 12, 0.52);
  backdrop-filter: blur(13px);
  pointer-events: none;
}

.dsh-invest-world-tooltip[data-compact='true'] .dsh-invest-world-tooltip-profile,
.dsh-invest-world-tooltip[data-compact='true'] .dsh-invest-world-tooltip-foot {
  display: none;
}

.dsh-invest-world-tooltip-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 9px;
}

.dsh-invest-world-tooltip-head strong {
  overflow: hidden;
  font-size: 14px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-tooltip-head span {
  color: rgba(183, 219, 244, 0.6);
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
}

.dsh-invest-world-tooltip-meta {
  margin-top: 2px;
  color: rgba(188, 219, 240, 0.69);
  font-size: 10px;
}

.dsh-invest-world-tooltip-metric {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(161, 213, 246, 0.13);
}

.dsh-invest-world-tooltip-metric-label {
  flex-basis: 100%;
  color: rgba(188, 219, 241, 0.7);
  font-size: 10px;
}

.dsh-invest-world-tooltip-metric-value {
  font-size: 18px;
  font-weight: 500;
  letter-spacing: -0.015em;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-tooltip-rank {
  color: rgba(190, 221, 243, 0.67);
  font-size: 10px;
}

.dsh-invest-world-tooltip-missing {
  color: rgba(191, 219, 239, 0.68);
  font-size: 10px;
}

.dsh-invest-world-tooltip-profile {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid rgba(161, 213, 246, 0.13);
}

.dsh-invest-world-tooltip-section {
  display: block;
  margin-bottom: 5px;
  color: rgba(188, 221, 243, 0.61);
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.dsh-invest-world-tooltip-facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px 11px;
}

.dsh-invest-world-tooltip-fact {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-world-tooltip-fact span {
  overflow: hidden;
  color: rgba(182, 214, 238, 0.65);
  font-size: 9px;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-tooltip-fact strong {
  color: #e6f4ff;
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-world-tooltip-foot {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px solid rgba(161, 213, 246, 0.11);
  color: rgba(183, 216, 240, 0.55);
  font-size: 9px;
}

.dsh-invest-world-overview,
.dsh-invest-world-dossier,
.dsh-invest-world-compare,
.dsh-invest-world-ai {
  padding: 13px 14px;
  border: 1px solid var(--world-border);
  border-radius: 15px;
  background: color-mix(in srgb, var(--world-sheet) 84%, transparent);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 2px 5px rgba(0, 12, 33, 0.04);
}

.dsh-invest-world-panel-heading {
  margin: 0;
  font-size: 17px;
  font-weight: 500;
  letter-spacing: -0.012em;
}

.dsh-invest-world-panel-sub {
  margin: 3px 0 0;
  color: var(--world-muted);
  font-size: 11px;
  line-height: 1.4;
}

.dsh-invest-world-panel-title {
  margin: 0;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.01em;
}

.dsh-invest-world-panel-hint {
  margin: 4px 0 0;
  color: var(--world-muted);
  font-size: 11px;
  line-height: 1.45;
}

.dsh-invest-world-side-status,
.dsh-invest-world-profile-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 70px;
  margin: 0;
  color: var(--world-text-soft);
  font-size: 12px;
  line-height: 1.5;
}

.dsh-invest-world-side-status.dsh-invest-world-inline-error,
.dsh-invest-world-inline-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--world-text-soft);
  font-size: 11px;
}

.dsh-invest-world-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: 11px;
}

.dsh-invest-world-stats > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 9px;
  border-radius: 10px;
  background: var(--world-card);
}

.dsh-invest-world-stat-label {
  color: var(--world-muted);
  font-size: 10px;
  line-height: 1.35;
}

.dsh-invest-world-stats strong {
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-hist {
  margin-top: 14px;
}

.dsh-invest-world-hist-hint {
  color: var(--world-muted);
  font-size: 10px;
}

.dsh-invest-world-hist-bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 72px;
  margin-top: 7px;
}

.dsh-invest-world-hist-bar {
  flex: 1 1 0;
  min-width: 2px;
  border-radius: 3px 3px 1px 1px;
  opacity: 0.92;
}

.dsh-invest-world-hist-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 5px;
  color: var(--world-muted);
  font-size: 10px;
}

.dsh-invest-world-ranks {
  margin-top: 15px;
  border-top: 1px solid var(--world-border);
  padding-top: 12px;
}

.dsh-invest-world-rank-block + .dsh-invest-world-rank-block {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--world-border);
}

.dsh-invest-world-rank-title {
  margin: 0 0 4px;
  color: var(--world-text-soft);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.03em;
}

.dsh-invest-world-rank-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
  margin: 0;
  list-style: none;
}

.dsh-invest-world-rank-row {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 5px;
  width: 100%;
  padding: 5px 4px;
  border: 0;
  border-radius: 7px;
  color: var(--world-text);
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-world-rank-row:hover {
  background: var(--world-card-hover);
}

.dsh-invest-world-rank-index {
  color: var(--world-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-rank-name {
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-rank-value {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  max-width: 145px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-world-rank-value small {
  font-size: 9px;
}

.dsh-invest-world-income {
  margin-top: 15px;
  padding-top: 12px;
  border-top: 1px solid var(--world-border);
}

.dsh-invest-world-income-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}

.dsh-invest-world-income-row {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr) 38px;
  align-items: center;
  gap: 7px;
  color: var(--world-text-soft);
  font-size: 11px;
}

.dsh-invest-world-income-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-income-track {
  display: block;
  height: 5px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--world-card);
}

.dsh-invest-world-income-track > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: color-mix(in srgb, var(--world-accent) 62%, var(--world-muted));
}

.dsh-invest-world-income-count {
  color: var(--world-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.dsh-invest-world-overview-hint {
  margin-top: 13px;
  padding-top: 10px;
  border-top: 1px dashed var(--world-border);
}

.dsh-invest-world-dossier-head {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.dsh-invest-world-dossier-head > .dsh-invest-world-icon-button {
  margin-top: -2px;
  margin-left: -5px;
  border-color: var(--world-border);
  background: var(--world-card);
}

.dsh-invest-world-dossier-title-wrap {
  min-width: 0;
}

.dsh-invest-world-dossier-title {
  margin: 1px 0 0;
  font-family: var(--world-serif);
  font-size: 21px;
  font-weight: 500;
  letter-spacing: -0.018em;
  line-height: 1.25;
}

.dsh-invest-world-iso {
  color: var(--world-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0.04em;
}

.dsh-invest-world-dossier-alt {
  margin: 2px 0 0;
  color: var(--world-muted);
  font-size: 11px;
}

.dsh-invest-world-dossier-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 8px;
  margin-top: 9px;
  color: var(--world-text-soft);
  font-size: 11px;
}

.dsh-invest-world-dossier-meta .dsh-invest-world-status-pill {
  border-color: color-mix(in srgb, var(--world-accent) 30%, var(--world-border));
  color: var(--world-text);
  background: color-mix(in srgb, var(--world-accent) 10%, transparent);
}

.dsh-invest-world-measure {
  margin-top: 13px;
  padding-top: 12px;
  border-top: 1px solid var(--world-border);
}

.dsh-invest-world-measure-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 7px;
}

.dsh-invest-world-compare-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border: 1px solid var(--world-border);
  border-radius: 8px;
  color: var(--world-text-soft);
  background: var(--world-card);
  font-size: 10px;
  cursor: pointer;
  white-space: nowrap;
}

.dsh-invest-world-compare-toggle:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-compare-toggle.is-on {
  border-color: color-mix(in srgb, var(--world-accent) 42%, var(--world-border));
  color: var(--world-text);
  background: color-mix(in srgb, var(--world-accent) 11%, transparent);
}

.dsh-invest-world-compare-toggle:disabled {
  opacity: 0.55;
  cursor: default;
}

.dsh-invest-world-measure-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 8px;
}

.dsh-invest-world-measure-name {
  color: var(--world-text-soft);
  font-size: 11px;
}

.dsh-invest-world-measure-loading {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 38px;
  color: var(--world-text-soft);
  font-size: 12px;
}

.dsh-invest-world-measure-value-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 5px 10px;
}

.dsh-invest-world-measure-value {
  font-family: var(--world-serif);
  font-size: 29px;
  font-weight: 500;
  letter-spacing: -0.025em;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-measure-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  color: var(--world-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-empty-note {
  margin: 3px 0 2px;
  color: var(--world-muted);
  font-size: 12px;
}

.dsh-invest-world-trend {
  margin-top: 11px;
  padding: 9px 11px 8px;
  border-radius: 11px;
  background: var(--world-card);
}

.dsh-invest-world-trend .dsh-invest-world-subhead {
  align-items: center;
}

.dsh-invest-world-trend-range {
  color: var(--world-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-trend-spark {
  display: block;
  width: 100%;
  height: 58px;
  margin-top: 5px;
  color: var(--world-accent);
}

.dsh-invest-world-profile {
  margin-top: 15px;
  padding-top: 12px;
  border-top: 1px solid var(--world-border);
}

.dsh-invest-world-profile-status {
  min-height: 54px;
}

.dsh-invest-world-profile-group {
  margin-top: 10px;
}

.dsh-invest-world-profile-group-title {
  margin: 0 0 5px;
  color: var(--world-muted);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.05em;
}

.dsh-invest-world-profile-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.dsh-invest-world-profile-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
  padding: 7px 8px;
  border: 1px solid transparent;
  border-radius: 10px;
  color: var(--world-text);
  background: var(--world-card);
  text-align: left;
  cursor: pointer;
}

.dsh-invest-world-profile-card:hover {
  border-color: var(--world-border);
  background: var(--world-card-hover);
}

.dsh-invest-world-profile-card.is-active {
  border-color: color-mix(in srgb, var(--world-accent) 45%, var(--world-border));
  background: color-mix(in srgb, var(--world-accent) 9%, var(--world-card));
}

.dsh-invest-world-profile-card:disabled {
  opacity: 0.55;
  cursor: default;
}

.dsh-invest-world-profile-name {
  display: -webkit-box;
  min-height: 2.7em;
  overflow: hidden;
  color: var(--world-text-soft);
  font-size: 10px;
  line-height: 1.35;
  text-overflow: ellipsis;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.dsh-invest-world-profile-value {
  overflow: hidden;
  max-width: 100%;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-profile-foot {
  display: flex;
  justify-content: space-between;
  gap: 3px;
  width: 100%;
  color: var(--world-muted);
  font-size: 9px;
  line-height: 1.3;
}

.dsh-invest-world-profile-card .dsh-invest-world-spark {
  width: 100%;
  height: 22px;
}

.dsh-invest-world-profile-missing {
  color: var(--world-muted);
  font-size: 10px;
}

.dsh-invest-world-compare {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsh-invest-world-compare .dsh-invest-world-subhead {
  align-items: center;
}

.dsh-invest-world-compare-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.dsh-invest-world-compare-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 2px 1px 8px;
  border: 1px solid var(--world-border);
  border-radius: 999px;
  background: var(--world-card);
  font-size: 10px;
}

.dsh-invest-world-compare-chip-name {
  padding: 2px 1px;
  border: 0;
  color: var(--world-text);
  background: transparent;
  font-size: 10px;
  cursor: pointer;
  white-space: nowrap;
}

.dsh-invest-world-compare-chip-remove {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: var(--world-muted);
  background: transparent;
  cursor: pointer;
}

.dsh-invest-world-compare-chip-remove:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-compare-scroll {
  max-width: 100%;
  overflow-x: auto;
}

.dsh-invest-world-compare-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-compare-table th,
.dsh-invest-world-compare-table td {
  padding: 5px 6px;
  border-bottom: 1px solid var(--world-border);
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-world-compare-table thead th {
  color: var(--world-muted);
  font-weight: 400;
  vertical-align: bottom;
}

.dsh-invest-world-compare-table th:first-child {
  width: 42%;
  padding-left: 0;
  color: var(--world-text-soft);
  font-weight: 400;
  text-align: left;
  white-space: normal;
  line-height: 1.35;
}

.dsh-invest-world-compare-table td {
  color: var(--world-text);
}

.dsh-invest-world-compare-table tr:last-child th,
.dsh-invest-world-compare-table tr:last-child td {
  border-bottom: 0;
}

.dsh-invest-world-compare-head-button {
  max-width: 86px;
  padding: 0;
  overflow: hidden;
  border: 0;
  color: var(--world-text-soft);
  background: transparent;
  font-size: 10px;
  text-overflow: ellipsis;
  cursor: pointer;
}

.dsh-invest-world-compare-head-button:hover {
  color: var(--world-text);
  text-decoration: underline;
}

.dsh-invest-world-ai {
  background: linear-gradient(135deg, color-mix(in srgb, var(--world-accent) 8%, var(--world-sheet)), var(--world-sheet));
}

.dsh-invest-world-ai-head {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--world-accent);
}

.dsh-invest-world-ai-title {
  margin: 0;
  color: var(--world-text);
  font-size: 12px;
  font-weight: 500;
}

.dsh-invest-world-ai-hint {
  margin: 5px 0 0;
  color: var(--world-text-soft);
  font-size: 11px;
  line-height: 1.45;
}

.dsh-invest-world-ai-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
}

.dsh-invest-world-ai-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 9px;
  border: 1px solid color-mix(in srgb, var(--world-accent) 30%, var(--world-border));
  border-radius: 9px;
  color: var(--world-text);
  background: color-mix(in srgb, var(--world-accent) 8%, transparent);
  font-size: 11px;
  cursor: pointer;
}

.dsh-invest-world-ai-button:hover {
  background: color-mix(in srgb, var(--world-accent) 14%, transparent);
}

.dsh-invest-world-ai-feedback {
  margin: 7px 0 0;
  color: var(--world-muted);
  font-size: 10px;
}

.dsh-invest-world-dossier-foot {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 11px;
  padding-top: 9px;
  border-top: 1px solid var(--world-border);
  color: var(--world-muted);
  font-size: 10px;
  line-height: 1.4;
}

.dsh-invest-world-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 5px 18px;
  padding-top: 2px;
  color: var(--world-muted);
  font-size: 10px;
  line-height: 1.55;
}

.dsh-invest-world-foot a {
  text-underline-offset: 2px;
}

.dsh-invest-world-tour-wrap {
  touch-action: pan-x pinch-zoom;
  position: absolute;
  bottom: 14px;
  right: 14px;
  z-index: 25;
  width: min(330px, calc(100% - 28px));
}

.dsh-invest-world-tour {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 14px 8px;
  border-radius: 18px;
  animation: dsh-invest-world-tour-in 320ms cubic-bezier(0.2, 0.75, 0.2, 1) both;
}

.dsh-invest-world-tour-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.dsh-invest-world-tour-badge {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  color: var(--world-text-soft);
  font-size: 10px;
  white-space: nowrap;
}

.dsh-invest-world-tour-badge i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--world-accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--world-accent) 15%, transparent);
  animation: dsh-invest-world-tour-dot 1.8s ease-in-out infinite;
}

.dsh-invest-world-tour[data-playing='false'] .dsh-invest-world-tour-badge i {
  animation-play-state: paused;
}

.dsh-invest-world-tour-count {
  flex: none;
  color: var(--world-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-tour-progress {
  flex: 1 1 36px;
  min-width: 20px;
  height: 3px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--world-border);
}

.dsh-invest-world-tour-progress i {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, color-mix(in srgb, var(--world-accent) 50%, transparent), var(--world-accent));
  transform-origin: left center;
  animation-name: dsh-invest-world-tour-progress;
  animation-timing-function: linear;
  animation-fill-mode: both;
}

.dsh-invest-world-tour-controls {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
}

.dsh-invest-world-tour-button {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  color: var(--world-text-soft);
  background: transparent;
  cursor: pointer;
}

.dsh-invest-world-tour-button:hover {
  color: var(--world-text);
  background: var(--world-card-hover);
}

.dsh-invest-world-tour-button.is-primary {
  color: var(--world-accent);
  background: color-mix(in srgb, var(--world-accent) 14%, transparent);
}

.dsh-invest-world-tour-main {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  padding-top: 2px;
}

.dsh-invest-world-tour-heading {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-world-tour-eyebrow {
  overflow: hidden;
  color: var(--world-muted);
  font-size: 10px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-tour-country {
  font-family: var(--world-serif);
  font-size: 18px;
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: -0.01em;
}

.dsh-invest-world-tour-metric {
  color: var(--world-text-soft);
  font-size: 11px;
  line-height: 1.35;
}

.dsh-invest-world-tour-measure {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: flex-end;
  text-align: right;
  animation: dsh-invest-world-tour-rise 260ms ease-out both;
}

.dsh-invest-world-tour-value {
  font-family: var(--world-serif);
  font-size: 26px;
  font-weight: 500;
  line-height: 1.05;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dsh-invest-world-tour-value.is-loading {
  color: var(--world-muted);
}

.dsh-invest-world-tour-sub {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 3px 8px;
  margin-top: 2px;
  color: var(--world-muted);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-world-tour-linked {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.dsh-invest-world-tour-link {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 5px 8px 4px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: var(--world-card);
  animation: dsh-invest-world-tour-rise 280ms both;
}

.dsh-invest-world-tour-link:nth-child(2) {
  animation-delay: 50ms;
}

.dsh-invest-world-tour-link:nth-child(3) {
  animation-delay: 100ms;
}

.dsh-invest-world-tour-link span {
  display: -webkit-box;
  overflow: hidden;
  color: var(--world-muted);
  font-size: 9px;
  line-height: 1.25;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.dsh-invest-world-tour-link strong {
  overflow: hidden;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-world-tour-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--world-muted);
  font-size: 9px;
}

.dsh-invest-world-tour-open {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 3px;
  border: 0;
  color: var(--world-accent);
  background: transparent;
  font-size: 10px;
  cursor: pointer;
}

.dsh-invest-world-tour-open:hover {
  text-decoration: underline;
}

@keyframes dsh-invest-world-tour-in {
  from { opacity: 0; transform: translateX(14px) scale(0.985); }
  to { opacity: 1; transform: translateX(0) scale(1); }
}

@keyframes dsh-invest-world-pop-in {
  from { opacity: 0; transform: translateY(-4px) scale(0.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes dsh-invest-world-tour-progress {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}

@keyframes dsh-invest-world-tour-rise {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes dsh-invest-world-tour-dot {
  0%, 100% { opacity: 0.42; transform: scale(0.8); }
  50% { opacity: 1; transform: scale(1.25); }
}

.dsh-invest-world-globe-hint,
.dsh-invest-world-stage-foot {
  display: none;
}

@container (min-width: 900px) {
  .dsh-invest-world-hud {
    padding: 14px 22px 11px;
  }

  .dsh-invest-world-legend {
    width: min(286px, calc(100% - 48px));
  }

  .dsh-invest-world-tour-wrap {
    width: min(360px, calc(100% - 48px));
  }

  .dsh-invest-world-root[data-deck-open='true'] .dsh-invest-world-globe-controls {
    right: 388px;
  }

  .dsh-invest-world-grip,
  .dsh-invest-world-side-expand {
    display: none;
  }

  .dsh-invest-world-side-bar {
    padding-top: 12px;
  }

  .dsh-invest-world-side {
    top: calc(var(--world-hud-height, 150px) + 10px);
    right: 16px;
    bottom: 12px;
    left: auto;
    width: 360px;
    height: auto;
    transform: translateX(calc(100% + 30px));
  }

  .dsh-invest-world-root[data-deck-open='true'] .dsh-invest-world-side {
    transform: translateX(0);
  }

}

@container (min-width: 1280px) {
  .dsh-invest-world-hud {
    flex-direction: row;
    align-items: center;
    gap: 10px;
    padding: 11px 22px 9px;
  }

  .dsh-invest-world-header {
    display: contents;
  }

  .dsh-invest-world-toolbar {
    order: 1;
    flex: 1 1 0;
    min-width: 0;
  }

  .dsh-invest-world-header-input {
    order: 0;
    flex: 0 1 auto;
  }

  .dsh-invest-world-header-tools {
    display: contents;
  }

  .dsh-invest-world-header-actions {
    order: 2;
  }

  .dsh-invest-world-country-search {
    flex: 0 1 auto;
  }

  .dsh-invest-world-toolbar-main {
    flex-wrap: nowrap;
    min-width: 0;
  }

  .dsh-invest-world-random span,
  .dsh-invest-world-hud-button span {
    display: none;
  }

  .dsh-invest-world-random,
  .dsh-invest-world-hud-button {
    width: 40px;
    padding: 0;
  }

  .dsh-invest-world-country-search .dsh-invest-world-search-input {
    width: min(220px, 17cqw);
  }
}

@container (max-width: 899px) {
  .dsh-invest-world-root[data-deck-open='true'] .dsh-invest-world-legend {
    display: none;
  }
}

@container (max-width: 899px) {




  .dsh-invest-world-random span,
  .dsh-invest-world-hud-button span {
    display: none;
  }

  .dsh-invest-world-random,
  .dsh-invest-world-hud-button {
    width: 40px;
    padding: 0;
  }
}

@container (max-width: 620px) {
  .dsh-invest-world-hud {
    gap: 6px;
    padding: 10px 12px 8px;
  }

  .dsh-invest-world-globe-controls {
    top: calc(var(--world-hud-height, 150px) + 8px);
    right: 8px;
  }


  .dsh-invest-world-legend {
    bottom: 9px;
    left: 9px;
    width: min(286px, calc(100% - 18px));
    padding: 6px 8px 5px;
  }

  .dsh-invest-world-profile-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .dsh-invest-world-body {
    --world-deck-h: min(46%, 420px);
  }

  .dsh-invest-world-side {
    border-radius: 18px;
  }

  .dsh-invest-world-tour-wrap {
    bottom: 8px;
    right: 8px;
    width: calc(100% - 16px);
  }

  .dsh-invest-world-root[data-tour-active='true'] .dsh-invest-world-legend {
    display: none;
  }

  .dsh-invest-world-tour {
    gap: 5px;
    padding: 8px 10px 7px;
    border-radius: 16px;
  }

  .dsh-invest-world-tour-country {
    font-size: 16px;
  }

  .dsh-invest-world-tour-value {
    font-size: 22px;
  }

  .dsh-invest-world-tour-linked {
    gap: 4px;
  }

  .dsh-invest-world-tour-link {
    padding: 4px 6px;
  }

  .dsh-invest-world-tour-button {
    width: 40px;
    height: 40px;
  }

}

@container (max-width: 390px) {
  .dsh-invest-world-header-tools {
    width: 100%;
    justify-content: space-between;
  }

  .dsh-invest-world-country-search {
    flex: 1 1 150px;
  }

  .dsh-invest-world-country-search .dsh-invest-world-search-input {
    width: 100%;
  }

  .dsh-invest-world-pulse {
    padding: 11px 12px;
  }

  .dsh-invest-world-row,
  .dsh-invest-world-toolbar-main {
    gap: 8px;
  }

  .dsh-invest-world-measure-value {
    font-size: 25px;
  }

  .dsh-invest-world-profile-card {
    padding: 6px;
  }

  .dsh-invest-world-profile-name {
    font-size: 9px;
  }

  .dsh-invest-world-profile-value {
    font-size: 11px;
  }





  .dsh-invest-world-side {
    right: 8px;
    bottom: 8px;
    left: 8px;
  }

  .dsh-invest-world-body {
    --world-deck-h: 52%;
  }

  .dsh-invest-world-legend {
    bottom: 8px;
    left: 8px;
    width: min(286px, calc(100% - 16px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-invest-world-root *,
  .dsh-invest-world-root *::before,
  .dsh-invest-world-root *::after {
    scroll-behavior: auto !important;
    transition-duration: 0.001ms !important;
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
  }

  .dsh-invest-world-root .dsh-invest-world-tour-progress i {
    animation-duration: 8.5s !important;
    animation-iteration-count: 1 !important;
  }
}
`;

const STYLE_ID = 'dsh-invest-app-world-styles';

/** 幂等地把样式插到 document.head；没有 DOM 的测试环境直接跳过。 */
export function ensureStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID) !== null) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = WORLD_CSS;
  document.head.appendChild(style);
}
