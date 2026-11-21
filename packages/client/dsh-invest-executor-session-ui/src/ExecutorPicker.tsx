import type { ExecutorView } from 'dsh-invest-executor-api';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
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
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const base = createSessionUiState({ executorIds: executors.map((entry) => entry.executorId) });
  const picker = executorPickerState({ ...base, selectedExecutorIds: selected }, executors);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event): void => {
      if (menu.current?.contains(event.target as Node) || trigger.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const escape = (event: KeyboardEvent): void => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [open]);

  const menuNode = (
    <div ref={menu} hidden={!open} tabIndex={-1} data-executor-menu className="dsh-invest-executor-session-executor-menu">
      <label data-executor-all-row>
        <input
          type="checkbox"
          data-executor-all
          checked={picker.checked}
          ref={(element) => { if (element !== null) element.indeterminate = picker.indeterminate; }}
          onChange={() => { if (picker.checked) onClear(); else onAll(); }}
        />
        <span>{picker.selectedCount} / {picker.total}</span>
      </label>
      {executors.map((executor) => {
        const checked = selected.includes(executor.executorId);
        const disabled = checked && selected.length === 1;
        return (
          <label key={executor.executorId} data-executor-row>
            <input type="checkbox" data-executor-toggle={executor.executorId} checked={checked} disabled={disabled} onChange={() => onToggle(executor.executorId)} />
            <span>{executor.pluginId}/{executor.kind}</span>
            <span>{executor.accountId} · {executor.mode}</span>
          </label>
        );
      })}
    </div>
  );

  return (
    <span className="dsh-invest-executor-session-executor-picker">
      <button ref={trigger} type="button" data-executor-trigger aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {picker.label}
      </button>
      {open ? createPortal(menuNode, document.body) : menuNode}
    </span>
  );
}
