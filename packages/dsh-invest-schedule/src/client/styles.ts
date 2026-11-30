/**
 * 自动化任务页的样式表。
 *
 * 三条与核心一致的规矩:每个顶层选择器都以 `.dsh-invest-schedule-*` 开头;
 * 主题令牌只用宿主声明过的名字并带 fallback;响应式走容器查询。
 * 唯一的 `@media` 是 `pointer: coarse`(输入能力,不是视口宽度)。
 *
 * @module dsh-invest-schedule/client/styles
 */

/** 样式表 id;幂等注入靠它。 */
export const SCHEDULE_STYLE_ID = 'dsh-invest-schedule-styles';

export const SCHEDULE_CSS = `
.dsh-invest-schedule-root {
  --sch-text: var(--dsw-alias-label-primary, #e6e8eb);
  --sch-text-soft: var(--dsw-alias-label-secondary, #a8adb5);
  --sch-muted: var(--dsw-alias-label-tertiary, #8a8f98);
  --sch-border: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  --sch-bg: var(--dsw-alias-bg-base, transparent);
  --sch-layer: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  --sch-layer-2: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.1));
  --sch-hover: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
  --sch-accent: var(--dsw-alias-brand-primary, #4d8dff);
  --sch-warn: var(--dsw-alias-state-warn-primary, #d99a2b);
  --sch-danger: var(--dsw-alias-state-error-primary, #e5484d);
  --sch-ok: var(--dsw-alias-state-success-primary, #30a46c);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  color: var(--sch-text);
  background: var(--sch-bg);
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.5;
}

/* 页头由核心 PageHeader 画;这里只让内容自己滚,页头不跟着走。 */
.dsh-invest-schedule-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 20px;
  box-sizing: border-box;
}

.dsh-invest-schedule-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.dsh-invest-schedule-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.dsh-invest-schedule-filter {
  padding: 4px 10px;
  border: 1px solid var(--sch-border);
  border-radius: 999px;
  background: transparent;
  color: var(--sch-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-schedule-filter[aria-pressed="true"] {
  border-color: var(--sch-accent);
  background: var(--sch-accent);
  color: var(--dsw-alias-bg-base, #0b1118);
  font-weight: 500;
}

.dsh-invest-schedule-search {
  flex: 1 1 180px;
  min-width: 140px;
  padding: 6px 10px;
  border: 1px solid var(--sch-border);
  border-radius: 8px;
  background: var(--sch-bg);
  color: var(--sch-text);
  font: inherit;
  font-size: 12.5px;
}

.dsh-invest-schedule-search:focus-visible,
.dsh-invest-schedule-input:focus-visible,
.dsh-invest-schedule-select:focus-visible,
.dsh-invest-schedule-textarea:focus-visible,
.dsh-invest-schedule-button:focus-visible,
.dsh-invest-schedule-row:focus-visible {
  outline: 2px solid var(--sch-accent);
  outline-offset: 1px;
}

.dsh-invest-schedule-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.dsh-invest-schedule-panel {
  min-width: 0;
  border: 1px solid var(--sch-border);
  border-radius: 10px;
  background: var(--sch-layer);
  overflow: hidden;
}

.dsh-invest-schedule-rows {
  display: flex;
  flex-direction: column;
}

.dsh-invest-schedule-declared {
  border-top: 1px solid var(--sch-border);
}

.dsh-invest-schedule-declared-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 13px 3px;
  color: var(--sch-muted);
  font-size: 11px;
  font-weight: 600;
}

.dsh-invest-schedule-declared-count {
  font-variant-numeric: tabular-nums;
  font-weight: 400;
}

.dsh-invest-schedule-declared-note {
  margin: 0 0 10px;
  color: var(--sch-muted);
  font-size: 11.5px;
}

.dsh-invest-schedule-declared-children {
  margin-top: 14px;
  border-top: 1px solid color-mix(in srgb, var(--sch-border) 55%, transparent);
}

.dsh-invest-schedule-declared-children-head {
  padding: 9px 0 3px;
  color: var(--sch-muted);
  font-size: 11px;
  font-weight: 600;
}

.dsh-invest-schedule-declared-child {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 3px 10px;
  padding: 8px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--sch-border) 35%, transparent);
}

.dsh-invest-schedule-declared-child:last-child {
  border-bottom: 0;
}

.dsh-invest-schedule-declared-child-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--sch-text);
  font-size: 12.5px;
}

.dsh-invest-schedule-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 3px 10px;
  padding: 11px 13px;
  border: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--sch-border) 55%, transparent);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.dsh-invest-schedule-row:last-child {
  border-bottom: 0;
}

.dsh-invest-schedule-row:hover {
  background: var(--sch-hover);
}

.dsh-invest-schedule-row[aria-current="true"] {
  background: color-mix(in srgb, var(--sch-accent) 12%, transparent);
}

.dsh-invest-schedule-row-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--sch-text);
  font-size: 13.5px;
  font-weight: 500;
}

.dsh-invest-schedule-row-meta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--sch-muted);
  font-size: 11.5px;
}

.dsh-invest-schedule-row-badge {
  align-self: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  white-space: nowrap;
}

.dsh-invest-schedule-tone-ok {
  color: var(--sch-ok);
  background: color-mix(in srgb, var(--sch-ok) 14%, transparent);
}

.dsh-invest-schedule-tone-warn {
  color: var(--sch-warn);
  background: color-mix(in srgb, var(--sch-warn) 14%, transparent);
}

.dsh-invest-schedule-tone-bad {
  color: var(--sch-danger);
  background: color-mix(in srgb, var(--sch-danger) 14%, transparent);
}

.dsh-invest-schedule-tone-muted {
  color: var(--sch-muted);
  background: var(--sch-layer-2);
}

.dsh-invest-schedule-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 13px;
  border-bottom: 1px solid var(--sch-border);
}

.dsh-invest-schedule-detail-title {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 500;
}

.dsh-invest-schedule-tabs {
  display: flex;
  gap: 16px;
  padding: 0 13px;
  border-bottom: 1px solid var(--sch-border);
}

.dsh-invest-schedule-tab {
  padding: 9px 0 7px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--sch-muted);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}

.dsh-invest-schedule-tab[aria-selected="true"] {
  border-bottom-color: var(--sch-accent);
  color: var(--sch-accent);
}

.dsh-invest-schedule-fields {
  display: grid;
  gap: 8px;
  padding: 12px 13px;
}

.dsh-invest-schedule-field {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  gap: 8px;
  font-size: 12.5px;
}

.dsh-invest-schedule-field-label {
  color: var(--sch-muted);
}

.dsh-invest-schedule-field-value {
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--sch-text-soft);
}

.dsh-invest-schedule-code {
  margin: 0 13px 12px;
  padding: 9px 11px;
  border: 1px dashed var(--sch-border);
  border-radius: 8px;
  color: var(--sch-accent);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dsh-invest-schedule-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  padding: 0 13px 13px;
}

.dsh-invest-schedule-button {
  padding: 6px 11px;
  border: 1px solid var(--sch-border);
  border-radius: 7px;
  background: var(--sch-layer-2);
  color: var(--sch-text-soft);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsh-invest-schedule-button:hover {
  background: var(--sch-hover);
}

.dsh-invest-schedule-button:disabled {
  opacity: 0.55;
  cursor: default;
}

.dsh-invest-schedule-button-primary {
  border-color: var(--sch-accent);
  background: var(--sch-accent);
  color: var(--dsw-alias-bg-base, #0b1118);
  font-weight: 500;
}

.dsh-invest-schedule-button-danger {
  border-color: color-mix(in srgb, var(--sch-danger) 55%, transparent);
  color: var(--sch-danger);
}

.dsh-invest-schedule-run {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 3px 8px;
  padding: 9px 13px;
  border-bottom: 1px solid color-mix(in srgb, var(--sch-border) 45%, transparent);
  font-size: 12px;
}

.dsh-invest-schedule-run:last-child {
  border-bottom: 0;
}

.dsh-invest-schedule-run-title {
  color: var(--sch-text-soft);
}

.dsh-invest-schedule-run-meta {
  color: var(--sch-muted);
  font-size: 11.5px;
}

.dsh-invest-schedule-run-error {
  grid-column: 1 / -1;
  color: var(--sch-danger);
  font-size: 11.5px;
  overflow-wrap: anywhere;
}

.dsh-invest-schedule-empty {
  padding: 30px 18px;
  text-align: center;
}

.dsh-invest-schedule-empty-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 500;
}

.dsh-invest-schedule-empty-body {
  margin: 0;
  color: var(--sch-muted);
  font-size: 12.5px;
}

.dsh-invest-schedule-recommendations {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
  margin-top: 16px;
  text-align: left;
}

.dsh-invest-schedule-recommendation {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  border: 1px solid var(--sch-border);
  border-radius: 9px;
  background: var(--sch-layer);
}

.dsh-invest-schedule-recommendation-title {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
}

.dsh-invest-schedule-recommendation-desc {
  margin: 0;
  flex: 1;
  color: var(--sch-muted);
  font-size: 11.5px;
}

.dsh-invest-schedule-form {
  display: grid;
  gap: 10px;
  padding: 13px;
}

.dsh-invest-schedule-form-row {
  display: grid;
  gap: 4px;
}

.dsh-invest-schedule-form-label {
  color: var(--sch-muted);
  font-size: 11.5px;
}

.dsh-invest-schedule-input,
.dsh-invest-schedule-select,
.dsh-invest-schedule-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 9px;
  border: 1px solid var(--sch-border);
  border-radius: 7px;
  background: var(--sch-bg);
  color: var(--sch-text);
  font: inherit;
  font-size: 12.5px;
}

.dsh-invest-schedule-textarea {
  min-height: 76px;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
}

.dsh-invest-schedule-notice {
  margin: 0 0 12px;
  padding: 8px 11px;
  border: 1px solid var(--sch-border);
  border-radius: 8px;
  background: var(--sch-layer-2);
  color: var(--sch-text-soft);
  font-size: 12px;
}

.dsh-invest-schedule-notice-bad {
  border-color: color-mix(in srgb, var(--sch-danger) 45%, transparent);
  color: var(--sch-danger);
}

.dsh-invest-schedule-settings {
  margin-top: 14px;
  border: 1px solid var(--sch-border);
  border-radius: 10px;
  background: var(--sch-layer);
}

.dsh-invest-schedule-settings-head {
  padding: 10px 13px;
  border-bottom: 1px solid var(--sch-border);
  color: var(--sch-muted);
  font-size: 11.5px;
  font-weight: 500;
}

.dsh-invest-schedule-settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 13px;
}

.dsh-invest-schedule-settings-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.dsh-invest-schedule-settings-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
}

.dsh-invest-schedule-settings-note {
  color: var(--sch-muted);
  font-size: 11.5px;
}

.dsh-invest-schedule-switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--sch-border);
  border-radius: 999px;
  background: var(--sch-layer-2);
  cursor: pointer;
}

.dsh-invest-schedule-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--sch-text-soft);
  transition: left 0.14s ease;
}

.dsh-invest-schedule-switch[aria-checked="true"] {
  border-color: var(--sch-accent);
  background: var(--sch-accent);
}

.dsh-invest-schedule-switch[aria-checked="true"]::after {
  left: 18px;
  background: var(--dsw-alias-bg-base, #0b1118);
}

.dsh-invest-schedule-badge-experimental {
  padding: 1px 6px;
  border: 1px solid var(--sch-border);
  border-radius: 999px;
  color: var(--sch-warn);
  font-size: 10px;
  font-weight: 500;
}


@container (max-width: 720px) {
  .dsh-invest-schedule-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (pointer: coarse) {
  .dsh-invest-schedule-root {
    font-size: 16px;
  }
  .dsh-invest-schedule-row-title,
  .dsh-invest-schedule-detail-title,
  .dsh-invest-schedule-empty-title {
    font-size: 16px;
  }
  .dsh-invest-schedule-row-meta,
  .dsh-invest-schedule-field,
  .dsh-invest-schedule-input,
  .dsh-invest-schedule-select,
  .dsh-invest-schedule-textarea,
  .dsh-invest-schedule-search,
  .dsh-invest-schedule-button,
  .dsh-invest-schedule-tab,
  .dsh-invest-schedule-filter {
    font-size: 16px;
  }
  .dsh-invest-schedule-button,
  .dsh-invest-schedule-filter,
  .dsh-invest-schedule-tab {
    min-height: 40px;
  }
  .dsh-invest-schedule-switch {
    width: 52px;
    height: 40px;
  }
  .dsh-invest-schedule-switch::after {
    top: 8px;
    left: 5px;
    width: 24px;
    height: 24px;
  }
  .dsh-invest-schedule-switch[aria-checked="true"]::after {
    left: 23px;
  }
}
`;

/** 幂等注入样式表。 */
export function ensureScheduleStyles(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.getElementById(SCHEDULE_STYLE_ID) !== null) return false;
  const style = document.createElement('style');
  style.id = SCHEDULE_STYLE_ID;
  style.textContent = SCHEDULE_CSS;
  document.head.appendChild(style);
  return true;
}
