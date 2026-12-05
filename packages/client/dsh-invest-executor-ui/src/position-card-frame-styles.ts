const POSITION_CARD_CSS = `
/* 持仓回单：与订单卡同一套印刷语言（方形身份块、等宽数字、发丝分隔）。 */
.dsh-invest-executor-pos-card {
  --dsh-pos-side: var(--dsw-alias-border-l3, #c8d0db);
  position: relative;
  display: grid;
  gap: 0;
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, #f6f8fb);
  color: var(--dsw-alias-label-primary, #101827);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
/* 方向色跟宿主涨跌配色走：多头 = up、空头 = down，与订单卡的买/卖同一条语义。 */
.dsh-invest-executor-pos-card[data-pos-side="long"] { --dsh-pos-side: var(--dsh-invest-up, #f6465d); }
.dsh-invest-executor-pos-card[data-pos-side="short"] { --dsh-pos-side: var(--dsh-invest-down, #0ecb81); }
.dsh-invest-executor-pos-card[data-pos-side="flat"] { --dsh-pos-side: var(--dsw-alias-border-l3, #c8d0db); }
.dsh-invest-executor-pos-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dsh-invest-executor-pos-mark {
  display: grid;
  flex: none;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--dsh-pos-venue) 13%, transparent);
  color: var(--dsh-pos-venue);
  font-size: 9px;
  font-weight: 750;
  letter-spacing: 0.02em;
}
.dsh-invest-executor-pos-ticker {
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary, #101827);
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 13px;
  font-weight: 650;
  letter-spacing: 0.01em;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-pos-side {
  flex: none;
  padding: 0 5px;
  border: 1px solid color-mix(in srgb, var(--dsh-pos-side) 34%, transparent);
  border-radius: 4px;
  /* 方向文字与正文色轻混：浅色主题里压暗一档，9px 也保得住对比度；方向签的描边与文字仍用方向色。 */
  color: color-mix(in srgb, var(--dsh-pos-side) 78%, var(--dsw-alias-label-primary, #101827));
  font-size: 9px;
  font-weight: 650;
  line-height: 1.55;
  white-space: nowrap;
}
.dsh-invest-executor-pos-side[data-pos-side="flat"] {
  border-color: var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  color: var(--dsw-alias-label-tertiary, #8794a6);
}
/* 模式是风险信号，不是场所信息：模拟盘是默认语境，只给实盘/测试网彩色小签。 */
.dsh-invest-executor-pos-mode {
  flex: none;
  color: var(--dsw-alias-label-tertiary, #8794a6);
  font-size: 9px;
  line-height: 1.55;
  white-space: nowrap;
}
.dsh-invest-executor-pos-mode[data-mode="live"] {
  padding: 0 4px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b47500) 32%, transparent);
  border-radius: 3px;
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b47500) 8%, transparent);
  color: var(--dsw-alias-state-warn-primary, #b47500);
}
.dsh-invest-executor-pos-mode[data-mode="testnet"] {
  padding: 0 4px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #2f6fed) 30%, transparent);
  border-radius: 3px;
  color: var(--dsw-alias-state-business-primary, #2f6fed);
}
.dsh-invest-executor-pos-margin {
  flex: none;
  padding: 0 5px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18));
  border-radius: 4px;
  color: var(--dsw-alias-label-secondary, #5d6673);
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 9px;
  line-height: 1.55;
  white-space: nowrap;
}
.dsh-invest-executor-pos-qty {
  display: grid;
  flex: none;
  gap: 0;
  margin-left: auto;
  text-align: right;
}
.dsh-invest-executor-pos-qty b {
  color: var(--dsw-alias-label-primary, #101827);
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  white-space: nowrap;
}
.dsh-invest-executor-pos-qty small { color: var(--dsw-alias-label-tertiary, #8794a6); font-size: 8px; line-height: 1.3; }
/* 盈亏是卡片的唯一彩色主角；其余数字保持中性，免得和方向色抢注意力。 */
.dsh-invest-executor-pos-hero {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  margin-top: 7px;
}
.dsh-invest-executor-pos-pnl { display: grid; min-width: 0; }
.dsh-invest-executor-pos-pnl-figure {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.dsh-invest-executor-pos-pnl-figure b {
  overflow: hidden;
  font-size: 18px;
  font-weight: 650;
  letter-spacing: -0.01em;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-pos-pnl-figure span { flex: none; font-size: 10px; font-weight: 600; opacity: 0.9; }
.dsh-invest-executor-pos-label {
  display: block;
  color: var(--dsw-alias-label-tertiary, #8794a6);
  font-size: 9px;
  line-height: 1.35;
}
.dsh-invest-executor-pos-value { display: grid; flex: none; gap: 0; min-width: 0; text-align: right; }
.dsh-invest-executor-pos-value b {
  overflow: hidden;
  color: var(--dsw-alias-label-primary, #101827);
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-pos-value b small {
  margin-left: 3px;
  color: var(--dsw-alias-label-tertiary, #8794a6);
  font-family: inherit;
  font-size: 8.5px;
  font-weight: 500;
}
.dsh-invest-executor-pos-facts {
  display: grid;
  gap: 7px;
  margin-top: 7px;
  padding-top: 7px;
  border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18)) 70%, transparent);
}
.dsh-invest-executor-pos-band {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 10px;
  align-items: start;
}
/* 衍生品才有的第二行：保证金/强平价。和上面的均价/标记同一套单元格。 */
.dsh-invest-executor-pos-extra {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  align-items: start;
}
.dsh-invest-executor-pos-cell { min-width: 0; }
.dsh-invest-executor-pos-cell b {
  display: block;
  overflow: hidden;
  margin-top: 1px;
  color: var(--dsw-alias-label-secondary, #5d6673);
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 11.5px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-pos-delta {
  display: block;
  overflow: hidden;
  margin-top: 1px;
  color: var(--dsw-alias-label-tertiary, #8794a6);
  font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  font-size: 8.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-pos-meter {
  height: 3px;
  margin-top: 4px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-border-l2, #d5dbe3) 65%, transparent);
}
.dsh-invest-executor-pos-meter i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--dsh-pos-side);
  opacity: 0.75;
  transition: width 180ms ease;
}
.dsh-invest-executor-pos-foot {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  margin-top: 7px;
  padding-top: 6px;
  border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.18)) 70%, transparent);
}
.dsh-invest-executor-pos-account {
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary, #8794a6);
  font-size: 9.5px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-invest-executor-pos-actions { display: inline-flex; flex: none; gap: 4px; margin-left: auto; }
.dsh-invest-executor-pos-action {
  flex: none;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.22));
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5d6673);
  font-size: 9.5px;
  white-space: nowrap;
  cursor: pointer;
}
.dsh-invest-executor-pos-action:hover { border-color: var(--dsw-alias-border-l3, #c8d0db); color: var(--dsw-alias-label-primary, #101827); }
.dsh-invest-executor-pos-action[data-pos-action="close"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b47500) 24%, transparent);
  color: var(--dsw-alias-state-warn-primary, #b47500);
}
.dsh-invest-executor-pos-action:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #2f6fed);
  outline-offset: 1px;
}
@media (prefers-reduced-motion: reduce) {
  .dsh-invest-executor-pos-meter i { transition: none; }
}
@container (max-width: 300px) {
  .dsh-invest-executor-pos-band { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .dsh-invest-executor-pos-balance { grid-column: 1 / -1; }
  .dsh-invest-executor-pos-foot { flex-wrap: wrap; }
}
`;
const injected = new WeakSet<Document>();
export function ensurePositionCardStyles(doc: Document): void {
  if (injected.has(doc)) return;
  injected.add(doc);
  const style = doc.createElement('style');
  style.setAttribute('data-dsh-invest-executor', 'position-card');
  style.textContent = POSITION_CARD_CSS;
  doc.head.appendChild(style);
}
export { POSITION_CARD_CSS };
