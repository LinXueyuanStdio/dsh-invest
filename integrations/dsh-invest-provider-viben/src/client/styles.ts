/**
 * Viben 面板样式(作用域化)。
 *
 * 三条规矩与核心一致:顶层选择器全部 `.dsh-invest-viben-*`;主题令牌只用宿主声明过
 * 的名字且带 fallback;响应式走容器查询,唯一的 media 是 `(pointer: coarse)` 与
 * `(hover: hover)`。
 *
 * @module dsh-invest-provider-viben/client/styles
 */

export const VIBEN_CSS = `
.dsh-invest-viben-feed,
.dsh-invest-viben-hot,
.dsh-invest-viben-today,
.dsh-invest-viben-today-detail,
.dsh-invest-viben-auth,
.dsh-invest-viben-trending,
.dsh-invest-viben-page {
  --viben-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --viben-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --viben-text: var(--dsw-alias-label-primary, #e6e8eb);
  --viben-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --viben-border-strong: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.32));
  --viben-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --viben-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  --viben-surface: var(--dsw-alias-bg-layer-2, #ffffff);
  --viben-accent: var(--dsw-alias-state-business-primary, #2563eb);
  /* A 股习惯:涨红跌绿(令牌名沿用宿主的 error/success,只是颜色来源)。 */
  --viben-up: var(--dsw-alias-state-error-primary, #f6465d);
  --viben-down: var(--dsw-alias-state-success-primary, #0ecb81);
  color: var(--viben-text);
  font-size: 13px;
  line-height: 1.5;
}

.dsh-invest-viben-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-viben-card {
  padding: 10px 12px;
  border: 1px solid var(--viben-border-strong);
  border-radius: 10px;
  background: var(--viben-layer);
}

.dsh-invest-viben-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-viben-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--viben-hover);
  color: var(--viben-soft);
  font-size: 12px;
  font-weight: 500;
  text-transform: uppercase;
}

.dsh-invest-viben-avatar img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.dsh-invest-viben-author {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-author-name {
  color: var(--viben-text);
  font-weight: 500;
}

.dsh-invest-viben-author-handle {
  margin-left: 4px;
  color: var(--viben-muted);
  font-size: 11px;
}

.dsh-invest-viben-time {
  flex: none;
  margin-left: auto;
  color: var(--viben-muted);
  font-size: 11px;
  white-space: nowrap;
}

.dsh-invest-viben-body {
  margin: 6px 0 0;
  color: var(--viben-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 5;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.dsh-invest-viben-attachment {
  margin: 6px 0 0;
  padding: 6px 8px;
  border: 1px dashed var(--viben-border);
  border-radius: 8px;
  color: var(--viben-soft);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-topics {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 6px 0 0;
}

.dsh-invest-viben-topic {
  padding: 1px 6px;
  border: 1px solid var(--viben-border);
  border-radius: 999px;
  color: var(--viben-soft);
  font-size: 11px;
}

.dsh-invest-viben-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin: 6px 0 0;
  color: var(--viben-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-viben-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
  color: var(--viben-accent);
  font-size: 11px;
  text-decoration: none;
}

.dsh-invest-viben-link:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--viben-accent) 65%, transparent);
  outline-offset: 2px;
  border-radius: 4px;
}

.dsh-invest-viben-state {
  padding: 14px 2px;
  color: var(--viben-soft);
  font-size: 12px;
}

.dsh-invest-viben-state.is-empty {
  padding: 22px 12px;
  border: 1px dashed var(--viben-border-strong);
  border-radius: 10px;
  text-align: center;
}

.dsh-invest-viben-state-title {
  color: var(--viben-text);
  font-size: 14px;
  font-weight: 500;
}

.dsh-invest-viben-state .dsh-invest-viben-button {
  margin-top: 10px;
}

.dsh-invest-viben-state-hint {
  margin-top: 4px;
  color: var(--viben-muted);
}

.dsh-invest-viben-error {
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #f6465d) 40%, var(--viben-border));
  border-radius: 10px;
  color: var(--viben-soft);
  font-size: 12px;
}

.dsh-invest-viben-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  margin-top: 8px;
  padding: 5px 12px;
  border: 1px solid var(--viben-border);
  border-radius: 8px;
  color: var(--viben-text);
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-invest-viben-button:hover:not(:disabled) {
    background: var(--viben-hover);
  }

  .dsh-invest-viben-card:hover {
    border-color: color-mix(in srgb, var(--viben-accent) 35%, var(--viben-border));
  }
}

.dsh-invest-viben-button:disabled {
  cursor: default;
  opacity: 0.55;
}

.dsh-invest-viben-button.is-primary {
  border-color: color-mix(in srgb, var(--viben-accent) 60%, var(--viben-border));
  background: color-mix(in srgb, var(--viben-accent) 16%, transparent);
}

.dsh-invest-viben-auth {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: 340px;
  margin: 2px auto 0;
}

.dsh-invest-viben-auth-hint {
  margin: 0;
  color: var(--viben-soft);
  font-size: 12px;
  line-height: 1.5;
}

.dsh-invest-viben-auth-wait {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
}

.dsh-invest-viben-auth-wait-text {
  color: var(--viben-soft);
  font-size: 12px;
}

.dsh-invest-viben-error-text {
  color: var(--dsw-alias-state-error-primary, #f6465d);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsh-invest-viben-skeleton {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dsh-invest-viben-skeleton-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsh-invest-viben-skeleton-avatar {
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 999px;
  background: color-mix(in srgb, var(--viben-text) 10%, transparent);
}

.dsh-invest-viben-skeleton-line {
  height: 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--viben-text) 8%, transparent);
}

.dsh-invest-viben-skeleton-line.is-name {
  width: 34%;
}

.dsh-invest-viben-skeleton-line.is-body {
  width: 100%;
}

.dsh-invest-viben-skeleton-line.is-body.is-short {
  width: 68%;
}

@media (prefers-reduced-motion: no-preference) {
  .dsh-invest-viben-skeleton-avatar,
  .dsh-invest-viben-skeleton-line {
    animation: dsh-invest-viben-pulse 1.4s ease-in-out infinite;
  }
}

@keyframes dsh-invest-viben-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}

.dsh-invest-viben-sr {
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

.dsh-invest-viben-hot-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-viben-hot-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  padding: 7px 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--viben-border) 55%, transparent);
}

.dsh-invest-viben-hot-item:last-child {
  border-bottom: 0;
}

.dsh-invest-viben-rank {
  flex: none;
  width: 20px;
  color: var(--viben-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.dsh-invest-viben-hot-main {
  min-width: 0;
  flex: 1 1 auto;
}

.dsh-invest-viben-hot-title {
  color: var(--viben-text);
  font-size: 13px;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-hot-sub {
  color: var(--viben-muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-note {
  margin-top: 8px;
  color: var(--viben-muted);
  font-size: 11px;
}

/* ── 今天炒什么(首页卡片与详情) ─────────────────────────────────────── */

.dsh-invest-viben-today-summary {
  display: flex;
  align-items: baseline;
  gap: 9px;
  margin: 0 0 2px;
  padding: 0 0 5px;
  border-bottom: 1px solid color-mix(in srgb, var(--viben-border) 55%, transparent);
  color: var(--viben-muted);
  font-size: 10px;
}

.dsh-invest-viben-today-summary-count {
  color: var(--viben-text);
  font-weight: 500;
}

.dsh-invest-viben-today-summary-likes {
  font-variant-numeric: tabular-nums;
}

.dsh-invest-viben-today-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-viben-today-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  padding: 6px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--viben-border) 50%, transparent);
}

.dsh-invest-viben-today-row:first-child {
  padding-top: 2px;
}

.dsh-invest-viben-today-row:last-child {
  padding-bottom: 2px;
  border-bottom: 0;
}

/* 第一条是导语:标题和摘要放大,其余条目退成紧凑列表。 */
.dsh-invest-viben-today-row[data-lead='true'] {
  padding: 4px 0 8px;
}

.dsh-invest-viben-today-row[data-lead='true'] .dsh-invest-viben-today-rank {
  width: 20px;
  height: 20px;
  color: var(--viben-accent);
  background: color-mix(in srgb, var(--viben-accent) 12%, transparent);
}

.dsh-invest-viben-today-row[data-lead='true'] .dsh-invest-viben-today-title {
  font-size: 13.5px;
  font-weight: 600;
  -webkit-line-clamp: 3;
}

.dsh-invest-viben-today-row[data-lead='true'] .dsh-invest-viben-today-summary {
  margin-top: 3px;
  color: var(--viben-soft);
  font-size: 11.5px;
}

.dsh-invest-viben-today-rank {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--viben-text) 5%, transparent);
  color: var(--viben-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-viben-today-row[data-viben-index='0'] .dsh-invest-viben-today-rank,
.dsh-invest-viben-today-row[data-viben-index='1'] .dsh-invest-viben-today-rank,
.dsh-invest-viben-today-row[data-viben-index='2'] .dsh-invest-viben-today-rank {
  color: var(--viben-accent);
  background: color-mix(in srgb, var(--viben-accent) 12%, transparent);
}

.dsh-invest-viben-today-main {
  min-width: 0;
  flex: 1 1 auto;
}

.dsh-invest-viben-today-title {
  margin: 0;
  color: var(--viben-text);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.dsh-invest-viben-today-detail .dsh-invest-viben-today-title {
  display: block;
  overflow: visible;
  font-size: 14px;
}

.dsh-invest-viben-today-summary {
  margin: 2px 0 0;
  color: var(--viben-soft);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-today-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  color: var(--viben-muted);
  font-size: 10.5px;
}

.dsh-invest-viben-today-author {
  max-width: 10em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 分隔点只出现在第二项起的 meta 子项前:只有 heat 没有 author 时不该有前导的「·」。 */
.dsh-invest-viben-today-meta > * + *::before {
  content: '·';
  margin-right: 6px;
}

.dsh-invest-viben-today-time {
  white-space: nowrap;
}

.dsh-invest-viben-today-tickers {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}

.dsh-invest-viben-today-ticker {
  min-height: 22px;
  padding: 1px 7px;
  border: 1px solid color-mix(in srgb, var(--viben-accent) 26%, var(--viben-border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--viben-accent) 8%, transparent);
  color: var(--viben-accent);
  font: inherit;
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.dsh-invest-viben-today-ticker:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--viben-accent) 65%, transparent);
  outline-offset: 2px;
}

.dsh-invest-viben-today-link {
  display: inline-block;
  margin-top: 6px;
  color: var(--viben-accent);
  font-size: 12px;
  text-decoration: none;
}

.dsh-invest-viben-today-caption {
  margin: 0 0 8px;
  color: var(--viben-soft);
  font-size: 12px;
}

.dsh-invest-viben-today-state {
  padding: 14px 2px;
  color: var(--viben-soft);
  font-size: 12px;
}

.dsh-invest-viben-visually-hidden {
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

.dsh-invest-viben-today-state-loading {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 7px 2px;
}

.dsh-invest-viben-today-skeleton-line {
  height: 8px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--viben-text) 7%, transparent);
}

.dsh-invest-viben-today-skeleton-line.is-wide {
  width: 100%;
}

.dsh-invest-viben-today-skeleton-line.is-mid {
  width: 74%;
}

.dsh-invest-viben-today-skeleton-line.is-short {
  width: 46%;
}

@media (prefers-reduced-motion: no-preference) {
  .dsh-invest-viben-today-skeleton-line {
    animation: dsh-invest-viben-pulse 1.4s ease-in-out infinite;
  }
}

.dsh-invest-viben-today-state-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #f6465d) 40%, var(--viben-border));
  border-radius: 10px;
}

.dsh-invest-viben-today-error-message {
  color: var(--viben-muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-today-retry {
  margin-left: auto;
  min-height: 26px;
  padding: 3px 10px;
  border: 1px solid var(--viben-border);
  border-radius: 8px;
  background: transparent;
  color: var(--viben-text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-viben-today-stale {
  margin-bottom: 6px;
  color: var(--viben-muted);
  font-size: 11px;
}

@media (hover: hover) {
  .dsh-invest-viben-today-ticker:hover,
  .dsh-invest-viben-today-retry:hover {
    background: var(--viben-hover);
  }

  .dsh-invest-viben-today-link:hover {
    text-decoration: underline;
  }
}

@media (pointer: coarse) {
  .dsh-invest-viben-avatar {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-viben-button {
    min-height: 40px;
    padding: 8px 14px;
    font-size: 13px;
  }

  .dsh-invest-viben-button.is-block {
    min-height: 44px;
    font-size: 14px;
  }

  .dsh-invest-viben-link {
    min-height: 40px;
    align-items: center;
  }

  .dsh-invest-viben-hot-item {
    min-height: 40px;
  }

  .dsh-invest-viben-today-ticker,
  .dsh-invest-viben-today-retry {
    min-height: 40px;
    padding: 6px 12px;
  }

  .dsh-invest-viben-today-link {
    display: flex;
    min-height: 40px;
    align-items: center;
  }
}

@container (max-width: 340px) {
  .dsh-invest-viben-auth {
    max-width: none;
  }

  .dsh-invest-viben-card {
    padding: 8px 10px;
  }

  .dsh-invest-viben-time {
    display: none;
  }

  .dsh-invest-viben-today-rank {
    display: none;
  }
}

/* ── Trending:同花顺热榜 + 7×24 快讯 ──────────────────────────────────
 *
 * 两段数据形状不同,排版也不同:榜单是「名次 | 名称/归因 | 涨跌幅」的三列网格,
 * 快讯是「时钟 | 标题/摘要」的时间轴。横向留白交给首页的 tab 面板,这里只补纵向
 * 节奏 —— 否则内容比发现页多缩进一层。
 */
.dsh-invest-viben-trending {
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 2px 0 8px;
  color: var(--viben-text);
}

.dsh-invest-viben-trending-section {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.dsh-invest-viben-trending-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0 0 4px;
}

.dsh-invest-viben-trending-kicker {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.dsh-invest-viben-trending-title {
  margin: 0;
  color: var(--viben-text);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  white-space: nowrap;
}

.dsh-invest-viben-trending-source {
  overflow: hidden;
  color: var(--viben-muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-trending-more {
  appearance: none;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 1px;
  margin: 0;
  padding: 4px 4px 4px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--viben-accent);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.dsh-invest-viben-trending-more:focus-visible,
.dsh-invest-viben-trending-retry:focus-visible,
.dsh-invest-viben-trending-wire-link:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--viben-accent) 65%, transparent);
  outline-offset: -1px;
}

.dsh-invest-viben-trending-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-viben-trending-row {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  /*
   * 行顶对齐:带归因的行比别的行多一行,居中对齐会把涨跌幅压到第二行的高度上,
   * 右列看上去就参差不齐。涨跌幅与名称首行对齐,行高变化只发生在左侧。
   */
  align-items: start;
  column-gap: 10px;
  padding: 7px 0;
  border-top: 1px solid color-mix(in srgb, var(--viben-border) 45%, transparent);
}

.dsh-invest-viben-trending-row:first-child {
  border-top: 0;
}

.dsh-invest-viben-trending-rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  color: var(--viben-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* 只有前三名有底色:名次越靠前越重,4 名之后退成普通数字。 */
.dsh-invest-viben-trending-rank[data-tier='top'] {
  color: var(--viben-text);
  background: color-mix(in srgb, var(--viben-text) 8%, transparent);
  font-weight: 600;
}

.dsh-invest-viben-trending-rank[data-first='true'] {
  background: color-mix(in srgb, var(--viben-text) 13%, transparent);
}

.dsh-invest-viben-trending-identity {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dsh-invest-viben-trending-name-line {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.dsh-invest-viben-trending-name {
  overflow: hidden;
  color: var(--viben-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-trending-ticker {
  flex: none;
  color: var(--viben-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-viben-trending-reason {
  overflow: hidden;
  color: var(--viben-muted);
  font-size: 11.5px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-trending-pct {
  justify-self: end;
  min-width: 62px;
  padding-top: 1px;
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-viben-trending-pct.is-up { color: var(--viben-up); }
.dsh-invest-viben-trending-pct.is-down { color: var(--viben-down); }
.dsh-invest-viben-trending-pct.is-flat { color: var(--viben-muted); }

.dsh-invest-viben-trending-state {
  margin: 0;
  padding: 12px 0;
  color: var(--viben-muted);
  font-size: 12px;
}

.dsh-invest-viben-trending-error {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
}

.dsh-invest-viben-trending-error-text {
  min-width: 0;
  overflow: hidden;
  color: var(--viben-muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-trending-retry {
  appearance: none;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 1px solid var(--viben-border);
  border-radius: 7px;
  background: var(--viben-layer);
  color: var(--viben-text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

/* 骨架与真行同一套网格,数据到达时列表不跳。 */
.dsh-invest-viben-trending-skeleton-row {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 10px;
  padding: 10px 0;
}

.dsh-invest-viben-trending-wire-skel {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  align-items: center;
  column-gap: 10px;
  padding: 10px 0;
}

.dsh-invest-viben-trending-skel {
  display: block;
  height: 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--viben-text) 7%, transparent);
}

.dsh-invest-viben-trending-skel.is-rank { width: 18px; height: 18px; border-radius: 6px; }
.dsh-invest-viben-trending-skel.is-name { width: 46%; }
.dsh-invest-viben-trending-skel.is-pct { width: 46px; justify-self: end; }
.dsh-invest-viben-trending-skel.is-time { width: 28px; }
.dsh-invest-viben-trending-skel.is-title { width: 100%; }

/* 快讯:时钟在左,标题即链接;摘要与标题重复时不出第二行。 */
.dsh-invest-viben-trending-wire {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-viben-trending-wire-row {
  border-top: 1px solid color-mix(in srgb, var(--viben-border) 45%, transparent);
}

.dsh-invest-viben-trending-wire-row:first-child {
  border-top: 0;
}

.dsh-invest-viben-trending-wire-link {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  align-items: start;
  column-gap: 10px;
  padding: 7px 0;
  border-radius: 6px;
  color: inherit;
  text-decoration: none;
}

.dsh-invest-viben-trending-wire-link.is-static {
  cursor: default;
}

.dsh-invest-viben-trending-time {
  padding-top: 1px;
  color: var(--viben-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
}

.dsh-invest-viben-trending-wire-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-viben-trending-wire-title {
  color: var(--viben-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-trending-wire-summary {
  color: var(--viben-soft);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ── 整页榜单(页面栈) ──────────────────────────────────────────────── */
.dsh-invest-viben-page {
  container-type: inline-size;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--dsh-color-bg-elevated, var(--viben-surface));
  color: var(--viben-text);
  font-size: 13px;
}

.dsh-invest-viben-page-head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--viben-border);
  background: inherit;
}

.dsh-invest-viben-page-back {
  appearance: none;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--viben-text);
  cursor: pointer;
}

.dsh-invest-viben-page-back:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--viben-accent) 65%, transparent);
  outline-offset: -1px;
}

.dsh-invest-viben-page-heading {
  flex: 1;
  min-width: 0;
}

.dsh-invest-viben-page-title {
  margin: 0;
  overflow: hidden;
  color: var(--viben-text);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-page-sub {
  margin: 1px 0 0;
  overflow: hidden;
  color: var(--viben-muted);
  font-size: 11px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-page-body {
  flex: 1;
  min-height: 0;
  padding: 2px 14px 24px;
  overflow: auto;
}

.dsh-invest-viben-page-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dsh-invest-viben-page-row {
  position: relative;
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: start;
  column-gap: 10px;
  padding: 9px 0;
  border-top: 1px solid color-mix(in srgb, var(--viben-border) 45%, transparent);
}

.dsh-invest-viben-page-row:first-child {
  border-top: 0;
}

.dsh-invest-viben-page-rank {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}

.dsh-invest-viben-page-rank-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  color: var(--viben-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-viben-page-rank[data-tier='top'] .dsh-invest-viben-page-rank-num {
  color: var(--viben-text);
  background: color-mix(in srgb, var(--viben-text) 8%, transparent);
  font-weight: 600;
}

.dsh-invest-viben-page-rank[data-first='true'] .dsh-invest-viben-page-rank-num {
  background: color-mix(in srgb, var(--viben-text) 13%, transparent);
}

.dsh-invest-viben-page-delta {
  color: var(--viben-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}

.dsh-invest-viben-page-identity {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-viben-page-name-line {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.dsh-invest-viben-page-name {
  overflow: hidden;
  color: var(--viben-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-page-ticker {
  flex: none;
  color: var(--viben-muted);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.dsh-invest-viben-page-tag {
  flex: none;
  padding: 0 5px;
  border: 1px solid color-mix(in srgb, var(--viben-border) 80%, transparent);
  border-radius: 4px;
  color: var(--viben-soft);
  font-size: 10px;
  line-height: 1.6;
  white-space: nowrap;
}

.dsh-invest-viben-page-reason {
  overflow: hidden;
  color: var(--viben-muted);
  font-size: 11.5px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-invest-viben-page-pct {
  position: relative;
  z-index: 1;
  justify-self: end;
  min-width: 64px;
  padding-top: 1px;
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.dsh-invest-viben-page-pct.is-up { color: var(--viben-up); }
.dsh-invest-viben-page-pct.is-down { color: var(--viben-down); }
.dsh-invest-viben-page-pct.is-flat { color: var(--viben-muted); }

/* 整页 50 行:宽容器里单列会拉成一条细线,分两栏/三栏。 */
@container (min-width: 1100px) {
  .dsh-invest-viben-page-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 40px;
  }

  .dsh-invest-viben-page-row:nth-child(2) {
    border-top: 0;
  }
}

@container (min-width: 1700px) {
  .dsh-invest-viben-page-list {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .dsh-invest-viben-page-row:nth-child(3) {
    border-top: 0;
  }
}

.dsh-invest-viben-page-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 28px 0;
  color: var(--viben-muted);
  font-size: 12px;
}

.dsh-invest-viben-page-skel {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 10px;
  padding: 12px 0;
}

@media (hover: hover) {
  .dsh-invest-viben-trending-more:hover,
  .dsh-invest-viben-trending-retry:hover,
  .dsh-invest-viben-page-back:hover {
    background: var(--viben-hover);
  }

  .dsh-invest-viben-trending-wire-link:not(.is-static):hover .dsh-invest-viben-trending-wire-title {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}

@media (pointer: coarse) {
  .dsh-invest-viben-trending-more,
  .dsh-invest-viben-trending-retry,
  .dsh-invest-viben-page-back {
    min-height: 40px;
  }

  .dsh-invest-viben-trending-wire-link {
    padding: 10px 0;
  }
}

/* 宽档(全局面板):榜单定宽,快讯吃掉剩余宽度。榜单行本身不需要更宽;
 * 再宽则让快讯自己分栏 —— 一条快讯横跨上千像素时只会剩空白。 */
@container (min-width: 900px) {
  .dsh-invest-viben-trending {
    display: grid;
    grid-template-columns: minmax(0, 440px) minmax(0, 1fr);
    align-items: start;
    column-gap: 36px;
    row-gap: 0;
  }
}

@container (min-width: 1220px) {
  .dsh-invest-viben-trending-wire,
  .dsh-invest-viben-trending-wire-skeleton {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 28px;
  }

  /* 每一栏的第一行不该在段头下面再画一条线。 */
  .dsh-invest-viben-trending-wire-row:nth-child(2) {
    border-top: 0;
  }
}

@container (min-width: 1600px) {
  .dsh-invest-viben-trending-wire,
  .dsh-invest-viben-trending-wire-skeleton {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .dsh-invest-viben-trending-wire-row:nth-child(3) {
    border-top: 0;
  }
}

@container (max-width: 380px) {
  .dsh-invest-viben-trending-row,
  .dsh-invest-viben-trending-skeleton-row {
    grid-template-columns: 22px minmax(0, 1fr) auto;
    column-gap: 8px;
  }

  .dsh-invest-viben-trending-rank {
    width: 20px;
    height: 20px;
    font-size: 10.5px;
  }

  .dsh-invest-viben-trending-name {
    font-size: 12.5px;
  }

  .dsh-invest-viben-trending-pct {
    min-width: 56px;
  }

  .dsh-invest-viben-page-body {
    padding-inline: 12px;
  }

  .dsh-invest-viben-page-row,
  .dsh-invest-viben-page-skel {
    grid-template-columns: 26px minmax(0, 1fr) auto;
    column-gap: 8px;
  }

  .dsh-invest-viben-page-pct {
    min-width: 58px;
  }
}

`;

/** 样式表元素 id(重复挂载时按它去重)。 */
const STYLE_ID = 'dsh-invest-viben-styles';

/**
 * 注入样式表(幂等)。
 * @returns 本次是否真的注入了。
 */
export function ensureStyles(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.getElementById(STYLE_ID) !== null) return false;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = VIBEN_CSS;
  document.head.appendChild(style);
  return true;
}
