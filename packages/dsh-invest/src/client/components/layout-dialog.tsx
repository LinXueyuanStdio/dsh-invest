/**
 * 布局与同步的宿主菜单。
 *
 * Vela 0.8.4 自带的 layout picker 只有一块 4×4 画布;参考图里的
 * 1/2/3/4/6/8/9/12/16 预设需要在宿主侧补一层。这里不复制 Vela 的
 * cell 生命周期,只调用 `setLayout` / `setSync`。
 *
 * @module dsh-invest/client/components/layout-dialog
 */

import { useEffect, type ReactElement } from 'react';
import { LayoutGrid, X } from 'lucide-react';
import type { Translate } from '../i18n.ts';
import type { WorkspaceInfo, WorkspaceSyncKind } from '../chart/controller.ts';

/** 一个布局预设。 */
interface LayoutPreset {
  id: string;
  label: string;
  rows: number;
  cols: number;
  /** preview 里实际画几个格子(5 格布局不是矩形)。 */
  cells?: number;
}

/** 预设顺序与参考图一致。 */
const PRESETS: readonly LayoutPreset[] = [
  { id: '1', label: '1', rows: 1, cols: 1 },
  { id: '2h', label: '2', rows: 1, cols: 2 },
  { id: '2v', label: '2', rows: 2, cols: 1 },
  { id: 'g1x3', label: '3', rows: 1, cols: 3 },
  { id: 'g2x2', label: '4', rows: 2, cols: 2 },
  { id: 'dsh-5', label: '5', rows: 2, cols: 3, cells: 5 },
  { id: 'g2x3', label: '6', rows: 2, cols: 3 },
  { id: 'g2x4', label: '8', rows: 2, cols: 4 },
  { id: 'g3x3', label: '9', rows: 3, cols: 3 },
  { id: 'g3x4', label: '12', rows: 3, cols: 4 },
  { id: 'g4x4', label: '16', rows: 4, cols: 4 },
];

/** 同步开关。 */
const SYNC_KINDS: readonly { kind: WorkspaceSyncKind; label: string }[] = [
  { kind: 'symbol', label: 'layout.sync.symbol' },
  { kind: 'timeframe', label: 'layout.sync.timeframe' },
  { kind: 'crosshair', label: 'layout.sync.crosshair' },
  { kind: 'style', label: 'layout.sync.style' },
];

/** 入参。 */
export interface LayoutDialogProps {
  readonly t: Translate;
  readonly layout: WorkspaceInfo;
  readonly onSelect: (id: string) => void;
  readonly onSync: (kind: WorkspaceSyncKind, enabled: boolean) => void;
  readonly onClose: () => void;
}

/** 布局 + 同步的 popover。 */
export function LayoutDialog(props: LayoutDialogProps): ReactElement {
  const { t, layout, onSelect, onSync, onClose } = props;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  return (
    <div className="dsh-invest-layout-popover" role="dialog" aria-label={t('layout.title')}>
      <div className="dsh-invest-layout-popover-head">
        <span className="dsh-invest-layout-popover-title">
          <LayoutGrid size={14} strokeWidth={1.8} aria-hidden="true" />
          {t('layout.title')}
        </span>
        <button type="button" className="dsh-invest-layout-close" onClick={onClose} aria-label={t('layout.close')}>
          <X size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      <div className="dsh-invest-layout-grid">
        {PRESETS.map((preset) => {
          const active = layout.id === preset.id;
          return (
            <button
              type="button"
              key={preset.id}
              className="dsh-invest-layout-preset"
              data-active={active ? 'true' : 'false'}
              data-layout={preset.id}
              onClick={() => { onSelect(preset.id); }}
              aria-label={t('layout.preset', { count: preset.label })}
            >
              <span
                className="dsh-invest-layout-preview"
                style={{
                  gridTemplateColumns: `repeat(${preset.cols}, 1fr)`,
                  gridTemplateRows: `repeat(${preset.rows}, 1fr)`,
                }}
              >
                {Array.from({ length: preset.cells ?? preset.rows * preset.cols }, (_value, index) => (
                  <span key={index} className="dsh-invest-layout-cell" />
                ))}
              </span>
              <span className="dsh-invest-layout-count">{preset.label}</span>
            </button>
          );
        })}
      </div>
      <div className="dsh-invest-layout-sync">
        <span className="dsh-invest-layout-subtitle">{t('layout.sync')}</span>
        <div className="dsh-invest-layout-sync-grid">
          {SYNC_KINDS.map(({ kind, label }) => (
            <label key={kind} className="dsh-invest-layout-sync-row">
              <span>{t(label)}</span>
              <input
                type="checkbox"
                className="dsh-invest-dialog-switch"
                checked={layout.sync[kind] === true}
                onChange={(event) => { onSync(kind, event.currentTarget.checked); }}
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
