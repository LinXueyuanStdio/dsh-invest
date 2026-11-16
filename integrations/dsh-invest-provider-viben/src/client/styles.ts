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

.dsh-invest-viben-auth-modes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 2px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--viben-text) 4%, transparent);
}

.dsh-invest-viben-auth-mode {
  min-height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  color: var(--viben-muted);
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.dsh-invest-viben-auth-mode[aria-pressed='true'] {
  color: var(--viben-text);
  background: color-mix(in srgb, var(--viben-text) 13%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--viben-text) 8%, transparent);
}

.dsh-invest-viben-auth-mode:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--viben-accent) 65%, transparent);
  outline-offset: -1px;
}

.dsh-invest-viben-auth-mode:disabled {
  cursor: default;
  opacity: 0.6;
}

.dsh-invest-viben-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dsh-invest-viben-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.dsh-invest-viben-label {
  color: var(--viben-soft);
  font-size: 11px;
  font-weight: 500;
}

.dsh-invest-viben-label-action {
  color: var(--viben-accent);
  font-size: 11px;
  text-decoration: none;
}

@media (hover: hover) {
  .dsh-invest-viben-label-action:hover {
    text-decoration: underline;
  }
}

.dsh-invest-viben-input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 1px solid color-mix(in srgb, var(--viben-text) 18%, transparent);
  border-radius: 8px;
  color: var(--viben-text);
  background: color-mix(in srgb, var(--viben-text) 5%, transparent);
  font-size: 13px;
}

.dsh-invest-viben-input::placeholder {
  color: var(--viben-muted);
}

.dsh-invest-viben-input[aria-invalid='true'] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #f6465d) 65%, transparent);
}

.dsh-invest-viben-input:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--viben-accent) 65%, transparent);
  outline-offset: 1px;
}

.dsh-invest-viben-field-error {
  color: var(--dsw-alias-state-error-primary, #f6465d);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-field-hint {
  color: var(--viben-muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-password {
  position: relative;
  display: flex;
}

.dsh-invest-viben-password .dsh-invest-viben-input {
  padding-right: 38px;
}

.dsh-invest-viben-reveal {
  position: absolute;
  top: 50%;
  right: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: var(--viben-muted);
  background: transparent;
  cursor: pointer;
  transform: translateY(-50%);
}

@media (hover: hover) {
  .dsh-invest-viben-reveal:hover {
    color: var(--viben-text);
    background: var(--viben-hover);
  }
}

.dsh-invest-viben-reveal:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--viben-accent) 65%, transparent);
  outline-offset: -1px;
}

.dsh-invest-viben-strength {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsh-invest-viben-strength-bars {
  display: flex;
  flex: 1 1 auto;
  gap: 3px;
}

.dsh-invest-viben-strength-bar {
  flex: 1 1 0;
  height: 3px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--viben-text) 10%, transparent);
}

.dsh-invest-viben-strength[data-score='1'] {
  --viben-strength: var(--dsw-alias-state-error-primary, #f6465d);
}

.dsh-invest-viben-strength[data-score='2'] {
  --viben-strength: var(--dsw-alias-state-warn-primary, #d99a2b);
}

.dsh-invest-viben-strength[data-score='3'] {
  --viben-strength: var(--dsw-alias-state-success-primary, #0ecb81);
}

.dsh-invest-viben-strength-bar[data-on='true'] {
  background: var(--viben-strength, var(--viben-accent));
}

.dsh-invest-viben-strength-label {
  flex: none;
  color: var(--viben-muted);
  font-size: 11px;
}

.dsh-invest-viben-auth-terms {
  color: var(--viben-muted);
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.dsh-invest-viben-auth-terms a {
  color: var(--viben-accent);
  text-decoration: none;
}

@media (hover: hover) {
  .dsh-invest-viben-auth-terms a:hover {
    text-decoration: underline;
  }
}

.dsh-invest-viben-button.is-block {
  width: 100%;
  min-height: 34px;
  margin-top: 0;
  font-size: 13px;
}

/*
 * 提交键在弹窗的滚动区里吸底:小屏上表单会超过一屏,主操作不能跟着密码框
 * 滚出视野。背景用弹窗自己的 surface,避免内容从按钮后面透出来。
 */
.dsh-invest-viben-auth-actions {
  position: sticky;
  bottom: 0;
  z-index: 2;
  padding-top: 8px;
  /* 不透明:半透明会让强度/条款从按钮后面透出来,像没对齐的残影。 */
  background: var(--viben-surface);
}

.dsh-invest-viben-hint {
  color: var(--viben-muted);
  font-size: 11px;
  overflow-wrap: anywhere;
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

  .dsh-invest-viben-auth-mode {
    min-height: 40px;
    font-size: 13px;
  }

  .dsh-invest-viben-reveal {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-viben-input {
    height: 40px;
    font-size: 16px;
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
