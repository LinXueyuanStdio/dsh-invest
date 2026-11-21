import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ExecutorView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import { createSessionUiState, executorPickerState } from './state.ts';

export interface ExecutorPickerProps {
  readonly executors: readonly ExecutorView[];
  readonly selected: readonly string[];
  onToggle(id: string): void;
  onAll(): void;
  onClear(): void;
}

export function ExecutorPicker({ executors, selected, onToggle, onAll, onClear }: ExecutorPickerProps): ReactElement {
  const [open, setOpen] = useState(false);
  const base = createSessionUiState({ executorIds: executors.map((entry) => entry.executorId) });
  const picker = executorPickerState({ ...base, selectedExecutorIds: selected }, executors);
  return (
    <span className="dsh-invest-executor-session-executor-picker">
      <Menu
        open={open}
        portal
        listClassName="dsh-invest-executor-session-executor-menu"
        anchor={(
          <button type="button" data-executor-trigger aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((value) => !value)}>
            {picker.label}<span aria-hidden="true">⌄</span>
          </button>
        )}
        onClose={() => setOpen(false)}
      >
        <div data-executor-menu role="group" aria-label="选择执行器" style={{ display: 'grid', gap: 2 }}>
          <label data-executor-all-row>
            <input type="checkbox" data-executor-all checked={picker.checked}
              ref={(element) => { if (element !== null) element.indeterminate = picker.indeterminate; }}
              onChange={() => { if (picker.checked) onClear(); else onAll(); }} />
            <span>全选</span><span>{picker.selectedCount} / {picker.total}</span>
          </label>
          {executors.map((executor) => {
            const checked = selected.includes(executor.executorId);
            return (
              <label key={executor.executorId} data-executor-row>
                <input type="checkbox" data-executor-toggle={executor.executorId} checked={checked} disabled={checked && selected.length === 1} onChange={() => onToggle(executor.executorId)} />
                <span>{executor.pluginId}</span><span>{executor.kind}</span><span>{executor.accountId} · {executor.mode}</span>
              </label>
            );
          })}
        </div>
      </Menu>
    </span>
  );
}
