/**
 * 本插件的样式表(作用域化 + 容器查询)。
 *
 * 三条规矩与核心一致:
 *  1. 每个顶层选择器都以 `.dsh-invest-me-*` 开头 —— 这是宿主界面里的一个页面,
 *     裸元素选择器或与宿主撞名的类会污染整个 DSH;
 *  2. 主题令牌只用宿主声明过的名字,并且都带 fallback;
 *  3. 响应式走容器查询,不用视口 media:侧栏宽度跟随折叠/拖拽,而视口不动。
 *
 * 唯一的 `@media` 是输入能力查询(`pointer: coarse`):它问的是有没有精确指针,
 * 与面板多宽无关 —— 手机横屏时容器仍可能很宽。
 *
 * @module dsh-invest-me/client/styles
 */

import { ME_STYLE_ID } from './constants.ts';

export const ME_CSS = `
.dsh-invest-me-root {
  --me-text: var(--dsw-alias-label-primary, #e6e8eb);
  --me-text-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --me-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --me-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --me-bg: var(--dsw-alias-bg-base, transparent);
  --me-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --me-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
  --me-accent: var(--dsw-alias-brand-primary, #4d8dff);
  --me-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: auto;
  color: var(--me-text);
  background: var(--me-bg);
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.45;
}

.dsh-invest-me-inner {
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
  padding: 20px 16px 32px;
  box-sizing: border-box;
}

.dsh-invest-me-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0 4px 14px;
}

.dsh-invest-me-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.dsh-invest-me-lede {
  margin: 0;
  color: var(--me-muted);
  font-size: 12.5px;
  line-height: 1.5;
}

.dsh-invest-me-list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid color-mix(in srgb, var(--me-border) 60%, transparent);
}

.dsh-invest-me-item {
  margin: 0;
  padding: 0;
}

.dsh-invest-me-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 56px;
  margin: 0;
  padding: 10px 8px;
  border: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--me-border) 60%, transparent);
  border-radius: 8px;
  color: inherit;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
  touch-action: manipulation;
}

.dsh-invest-me-row:focus-visible {
  outline: 2px solid var(--me-accent);
  outline-offset: -2px;
}

.dsh-invest-me-row-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  color: var(--me-text-soft);
  background: var(--me-layer);
}

.dsh-invest-me-row-copy {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-invest-me-row-title {
  color: var(--me-text);
  font-size: 14px;
  font-weight: 500;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.dsh-invest-me-row-status {
  color: var(--me-muted);
  font-size: 12.5px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.dsh-invest-me-row-status[data-tone='accent'] {
  color: var(--me-accent);
}

.dsh-invest-me-row-status[data-tone='warn'] {
  color: var(--me-warn);
}

.dsh-invest-me-row-chevron {
  flex: none;
  color: var(--me-muted);
  font-size: 16px;
  line-height: 1;
}

.dsh-invest-me-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 28px 8px;
  color: var(--me-muted);
}

.dsh-invest-me-empty-title {
  margin: 0;
  color: var(--me-text-soft);
  font-size: 14px;
  font-weight: 500;
}

.dsh-invest-me-empty-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
}

.dsh-invest-me-notice {
  margin: 12px 4px 0;
  color: var(--me-warn);
  font-size: 12.5px;
  line-height: 1.5;
}

.dsh-invest-me-page {
  --me-text: var(--dsw-alias-label-primary, #e6e8eb);
  --me-text-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --me-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --me-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --me-bg: var(--dsw-alias-bg-base, transparent);
  --me-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --me-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
  --me-accent: var(--dsw-alias-brand-primary, #4d8dff);
  --me-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: auto;
  color: var(--me-text);
  background: var(--me-bg);
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.5;
}

.dsh-invest-me-page-inner {
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
  padding: 0 16px 32px;
  box-sizing: border-box;
}

.dsh-invest-me-page-head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 -8px;
  padding: 10px 8px;
  background: var(--me-bg);
}

.dsh-invest-me-back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--me-border);
  border-radius: 8px;
  color: var(--me-text-soft);
  background: transparent;
  font: inherit;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.dsh-invest-me-back:focus-visible {
  outline: 2px solid var(--me-accent);
  outline-offset: 2px;
}

.dsh-invest-me-page-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.dsh-invest-me-page-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 6px;
}

.dsh-invest-me-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--me-border) 60%, transparent);
}

.dsh-invest-me-field:last-child {
  border-bottom: 0;
}

.dsh-invest-me-field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.dsh-invest-me-label {
  color: var(--me-muted);
  font-size: 12px;
  line-height: 1.4;
}

.dsh-invest-me-value {
  color: var(--me-text);
  font-size: 13.5px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.dsh-invest-me-code {
  color: var(--me-text-soft);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.dsh-invest-me-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--me-border);
  border-radius: 8px;
  color: var(--me-text);
  background: var(--me-layer);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}

.dsh-invest-me-button:disabled {
  cursor: default;
  opacity: 0.55;
}

.dsh-invest-me-button:focus-visible {
  outline: 2px solid var(--me-accent);
  outline-offset: 2px;
}

.dsh-invest-me-copy {
  flex: none;
}

.dsh-invest-me-copied {
  color: var(--me-accent);
  font-size: 12px;
}

.dsh-invest-me-note {
  margin: 12px 4px 0;
  color: var(--me-muted);
  font-size: 12.5px;
  line-height: 1.5;
}

.dsh-invest-me-error {
  margin: 12px 4px 0;
  color: var(--me-warn);
  font-size: 12.5px;
  line-height: 1.5;
}

.dsh-invest-me-loading {
  padding: 16px 4px;
  color: var(--me-muted);
  font-size: 12.5px;
}

.dsh-invest-me-status-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--me-border) 60%, transparent);
  color: var(--me-text-soft);
  font-size: 13px;
}

.dsh-invest-me-status-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--me-muted);
}

.dsh-invest-me-status-row[data-state='ok'] .dsh-invest-me-status-dot {
  background: var(--dsw-alias-state-success-primary, #0ecb81);
}

.dsh-invest-me-status-row[data-state='error'] .dsh-invest-me-status-dot {
  background: var(--me-warn);
}

@media (hover: hover) {
  .dsh-invest-me-row:hover {
    background: var(--me-hover);
  }

  .dsh-invest-me-back:hover {
    color: var(--me-text);
    background: var(--me-hover);
  }

  .dsh-invest-me-button:hover:not(:disabled) {
    background: var(--me-hover);
  }
}

@container (max-width: 480px) {
  .dsh-invest-me-inner {
    padding: 16px 12px 28px;
  }

  .dsh-invest-me-page-inner {
    padding: 0 12px 28px;
  }

  .dsh-invest-me-row {
    gap: 10px;
    padding: 10px 6px;
  }

  .dsh-invest-me-row-icon {
    width: 34px;
    height: 34px;
  }
}

@media (pointer: coarse) {
  .dsh-invest-me-row {
    min-height: 56px;
  }

  .dsh-invest-me-row-title,
  .dsh-invest-me-row-status,
  .dsh-invest-me-value,
  .dsh-invest-me-status-row {
    font-size: 16px;
  }

  .dsh-invest-me-row-icon {
    width: 40px;
    height: 40px;
  }

  .dsh-invest-me-back {
    width: 40px;
    height: 40px;
    font-size: 18px;
  }

  .dsh-invest-me-button {
    min-height: 40px;
    padding: 6px 14px;
    font-size: 16px;
  }

  .dsh-invest-me-code {
    font-size: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-invest-me-row,
  .dsh-invest-me-back,
  .dsh-invest-me-button {
    transition: none;
  }
}
`;

/**
 * 注入样式表(幂等)。
 * @returns 这次真的插入了时为 true。
 */
export function ensureStyles(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.getElementById(ME_STYLE_ID) !== null) return false;
  const style = document.createElement('style');
  style.id = ME_STYLE_ID;
  style.textContent = ME_CSS;
  document.head.appendChild(style);
  return true;
}
