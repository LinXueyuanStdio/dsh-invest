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
.dsh-invest-viben-auth {
  --viben-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --viben-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --viben-text: var(--dsw-alias-label-primary, #e6e8eb);
  --viben-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --viben-border-strong: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.32));
  --viben-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --viben-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.10));
  --viben-surface: var(--dsw-alias-bg-layer-2, #ffffff);
  --viben-accent: var(--dsw-alias-state-business-primary, #2563eb);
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

/* Trending:热榜 + 7×24 两段,数据来自其它 provider。 */
.dsh-invest-viben-trending {
  --viben-up: var(--dsw-alias-state-error-primary, #f6465d);
  --viben-down: var(--dsw-alias-state-success-primary, #0ecb81);
  display: flex; flex-direction: column; gap: 14px; padding: 10px 12px 16px; color: var(--viben-text);
}
.dsh-invest-viben-trending-section { display: flex; flex-direction: column; min-width: 0; }
.dsh-invest-viben-trending-head {
  display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
  margin: 0 0 5px; padding: 0 0 5px;
  border-bottom: 1px solid color-mix(in srgb, var(--viben-border) 60%, transparent);
}
.dsh-invest-viben-trending-head h3 { margin: 0; color: var(--viben-text); font-size: 12px; font-weight: 600; }
.dsh-invest-viben-trending-head span { color: var(--viben-muted); font-size: 10px; }
.dsh-invest-viben-trending-state { margin: 0; padding: 8px 0; color: var(--viben-muted); font-size: 11px; }
.dsh-invest-viben-trending-hot { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.dsh-invest-viben-trending-hot-row {
  display: grid; grid-template-columns: 20px minmax(0, 1fr) minmax(0, 0.9fr) 4.6em;
  align-items: center; gap: 7px; padding: 5px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--viben-border) 45%, transparent);
}
.dsh-invest-viben-trending-hot-row:last-child { border-bottom: 0; }
.dsh-invest-viben-trending-rank {
  display: inline-flex; align-items: center; justify-content: center;
  width: 18px; height: 18px; border-radius: 5px;
  color: var(--viben-muted); background: color-mix(in srgb, var(--viben-text) 5%, transparent);
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace); font-size: 10px;
}
.dsh-invest-viben-trending-name { display: flex; flex-direction: column; min-width: 0; }
.dsh-invest-viben-trending-name strong {
  overflow: hidden; color: var(--viben-text); font-size: 12px; font-weight: 500;
  text-overflow: ellipsis; white-space: nowrap;
}
.dsh-invest-viben-trending-name small { color: var(--viben-muted); font-family: var(--dsw-alias-font-mono, ui-monospace, monospace); font-size: 9.5px; }
.dsh-invest-viben-trending-reason { overflow: hidden; color: var(--viben-muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-viben-trending-pct {
  font-family: var(--dsw-alias-font-mono, ui-monospace, monospace); font-size: 10.5px;
  font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap;
}
.dsh-invest-viben-trending-pct.is-up { color: var(--viben-up); }
.dsh-invest-viben-trending-pct.is-down { color: var(--viben-down); }
.dsh-invest-viben-trending-wire { display: flex; flex-direction: column; }
.dsh-invest-viben-trending-wire-row {
  display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 8px; padding: 6px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--viben-border) 45%, transparent);
}
.dsh-invest-viben-trending-wire-row:last-child { border-bottom: 0; }
.dsh-invest-viben-trending-wire-row time { color: var(--viben-muted); font-family: var(--dsw-alias-font-mono, ui-monospace, monospace); font-size: 10px; }
.dsh-invest-viben-trending-wire-title { margin: 0; color: var(--viben-text); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.dsh-invest-viben-trending-wire-summary {
  margin: 2px 0 0; color: var(--viben-soft); font-size: 11px; line-height: 1.45;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.dsh-invest-viben-trending-wire-row a { display: inline-block; margin-top: 2px; color: var(--viben-accent); font-size: 10.5px; text-decoration: none; }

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
