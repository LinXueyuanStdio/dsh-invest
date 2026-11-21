import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { AccountView, ExecutorView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import { executorName, kindLabel, modeLabel } from './labels.ts';
import { createSessionUiState, executorPickerState } from './state.ts';

export interface ExecutorPickerProps {
  readonly executors: readonly ExecutorView[];
  readonly accounts?: readonly AccountView[];
  readonly selected: readonly string[];
  onToggle(id: string): void;
  onAll(): void;
  onClear(): void;
}

const VENUE_TONE: Readonly<Record<string, string>> = {
  binance: '#f0b90b', longbridge: '#e08a3c', eastmoney: '#d95c5c', ccxt: '#5b9dff',
};

/** 与 ui.html 同一种“执行器标记”：单字母色块，颜色只用来区分 venue。 */
function venueTone(pluginId: string): { readonly color: string } {
  return { color: VENUE_TONE[pluginId] ?? '#5b9dff' };
}

export function ExecutorPicker({ executors, accounts = [], selected, onToggle, onAll, onClear }: ExecutorPickerProps): ReactElement {
  const [open, setOpen] = useState(false);
  const base = createSessionUiState({ executorIds: executors.map((entry) => entry.executorId) });
  const picker = executorPickerState({ ...base, selectedExecutorIds: selected }, executors);
  const chosen = executors.filter((entry) => selected.includes(entry.executorId));
  const only = chosen.length === 1 ? chosen[0] : undefined;
  const triggerLabel = only === undefined
    ? (chosen.length === 0 ? '选择执行器' : `${chosen.length} 个账户`)
    : `${executorName(only.pluginId)} ${kindLabel(only.kind)}`;
  return (
    <span className="dsh-invest-executor-session-executor-picker">
      <Menu
        open={open}
        portal
        align="end"
        listClassName="dsh-invest-executor-session-executor-menu"
        anchor={(
          <button
            className="dsh-invest-executor-session-executor-trigger"
            type="button"
            data-executor-trigger
            aria-expanded={open}
            aria-haspopup="menu"
            aria-label={`选择执行器：${triggerLabel}`}
            onClick={() => setOpen((value) => !value)}
          >
            {only === undefined
              ? <span className="dsh-invest-executor-session-executor-count">{chosen.length === 0 ? '选择执行器' : `${chosen.length} 个账户`}</span>
              : (
                <>
                  <span className="dsh-invest-executor-session-executor-name">{executorName(only.pluginId)}</span>
                  <span className="dsh-invest-executor-session-executor-kind">{kindLabel(only.kind)}</span>
                </>
              )}
            <svg className="dsh-invest-executor-session-executor-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}
        onClose={() => setOpen(false)}
      >
        <div className="dsh-invest-executor-session-menu-body" data-executor-menu role="group" aria-label="选择执行器">
          <div className="dsh-invest-executor-session-menu-title">
            <span>执行器</span>
            <small>至少保留 1 个</small>
          </div>
          <label className="dsh-invest-executor-session-executor-all" data-executor-all-row>
            <input
              type="checkbox"
              data-executor-all
              checked={picker.checked}
              ref={(element) => { if (element !== null) element.indeterminate = picker.indeterminate; }}
              onChange={() => { if (picker.checked) onClear(); else onAll(); }}
            />
            <span className="dsh-invest-executor-session-executor-main">
              <span className="dsh-invest-executor-session-executor-row-name">全选</span>
              <span className="dsh-invest-executor-session-executor-sub">一键全选，至少保留一个执行器</span>
            </span>
            <span className="dsh-invest-executor-session-executor-row-count">{picker.selectedCount} / {picker.total}</span>
          </label>
          <div className="dsh-invest-executor-session-menu-sep" aria-hidden="true" />
          {executors.map((executor) => {
            const checked = selected.includes(executor.executorId);
            const tone = venueTone(executor.pluginId);
            const account = accounts.find((entry) => entry.accountId === executor.accountId);
            return (
              <label key={executor.executorId} className="dsh-invest-executor-session-executor-row" data-executor-row>
                <input
                  type="checkbox"
                  data-executor-toggle={executor.executorId}
                  checked={checked}
                  disabled={checked && selected.length === 1}
                  onChange={() => onToggle(executor.executorId)}
                />
                <span className="dsh-invest-executor-session-venue" style={tone} aria-hidden="true">
                  {executorName(executor.pluginId).slice(0, 1).toUpperCase()}
                </span>
                <span className="dsh-invest-executor-session-executor-main">
                  <span className="dsh-invest-executor-session-executor-row-name">
                    {executorName(executor.pluginId)}
                    <span className="dsh-invest-executor-session-executor-row-kind">{kindLabel(executor.kind)}</span>
                  </span>
                  <span className="dsh-invest-executor-session-executor-sub">
                    {modeLabel(executor.mode)} · {executor.accountId}
                  </span>
                </span>
                {account === undefined ? null : (
                  <span className="dsh-invest-executor-session-executor-row-balance">
                    {account.equity === null ? '尚未读到' : `${account.equity} ${account.currency ?? ''}`}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </Menu>
    </span>
  );
}
