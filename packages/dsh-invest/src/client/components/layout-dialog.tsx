/**
 * openmarket 风格的分割与同步菜单。
 *
 * 只负责投影 `layout-presets` 并调用控制器;不复制 Vela 的 cell 生命周期。
 *
 * @module dsh-invest/client/components/layout-dialog
 */

import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { LayoutGrid, X } from 'lucide-react';
import type { LayoutDefinition } from '@luxalgo/vela/workspace';
import type { Translate } from '../i18n.ts';
import type { WorkspaceInfo, WorkspaceSyncKind } from '../chart/controller.ts';
import {
  LAYOUT_SECTIONS,
  customLayout,
  type LayoutPreset,
} from '../chart/layout-presets.ts';

/** 同步开关。 */
const SYNC_KINDS: readonly { kind: WorkspaceSyncKind; label: string }[] = [
  { kind: 'symbol', label: 'layout.sync.symbol' },
  { kind: 'timeframe', label: 'layout.sync.timeframe' },
  { kind: 'crosshair', label: 'layout.sync.crosshair' },
  { kind: 'style', label: 'layout.sync.time' },
];

/** 从 area 文本里按出现顺序收集 area 名。 */
function areaNames(areas: readonly string[]): string[] {
  const names: string[] = [];
  for (const row of areas) {
    for (const name of row.split(/\s+/)) {
      if (name !== '' && name !== '.' && !names.includes(name)) names.push(name);
    }
  }
  return names;
}

/** 一个预设的缩略图。 */
function Preview({ preset }: { preset: LayoutPreset }): ReactElement {
  const style = {
    gridTemplateColumns: `repeat(${preset.cols}, 1fr)`,
    gridTemplateRows: `repeat(${preset.rows}, 1fr)`,
    gridTemplateAreas: preset.areas.map((row) => `"${row}"`).join(' '),
  } as CSSProperties;
  return (
    <span className="dsh-invest-layout-preview" style={style}>
      {areaNames(preset.areas).map((area) => (
        <span key={area} className="dsh-invest-layout-cell" style={{ gridArea: area }} />
      ))}
    </span>
  );
}

/** 入参。 */
export interface LayoutDialogProps {
  readonly t: Translate;
  readonly layout: WorkspaceInfo;
  readonly onSelect: (id: string) => void;
  readonly onCustom: (definition: LayoutDefinition) => void;
  readonly onSync: (kind: WorkspaceSyncKind, enabled: boolean) => void;
  readonly onClose: () => void;
}

/** 布局 + 同步的 popover。 */
export function LayoutDialog(props: LayoutDialogProps): ReactElement {
  const { t, layout, onSelect, onCustom, onSync, onClose } = props;
  const [custom, setCustom] = useState<readonly string[]>(['0-0']);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  const toggleCustom = (key: string): void => {
    const next = custom.includes(key)
      ? custom.filter((item) => item !== key)
      : [...custom, key];
    if (next.length === 0) return;
    setCustom(next);
    onCustom(customLayout(next));
  };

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

      <span className="dsh-invest-layout-subtitle">{t('layout.splits')}</span>
      <div className="dsh-invest-layout-sections">
        {LAYOUT_SECTIONS.map((section) => (
          <div className="dsh-invest-layout-row" key={section.label}>
            <span className="dsh-invest-layout-count">{section.label}</span>
            <div className="dsh-invest-layout-variants">
              {section.presets.map((preset) => (
                <button
                  type="button"
                  key={preset.id}
                  className="dsh-invest-layout-preset"
                  data-active={layout.id === preset.id ? 'true' : 'false'}
                  data-layout={preset.id}
                  onClick={() => { onSelect(preset.id); }}
                  aria-label={t('layout.preset', { count: preset.label })}
                >
                  <Preview preset={preset} />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <span className="dsh-invest-layout-subtitle">{t('layout.custom')}</span>
      <div className="dsh-invest-layout-custom" aria-label={t('layout.custom')}>
        {Array.from({ length: 16 }, (_value, index) => {
          const key = `${Math.floor(index / 4)}-${index % 4}`;
          return (
            <button
              type="button"
              key={key}
              className="dsh-invest-layout-custom-cell"
              data-selected={custom.includes(key) ? 'true' : 'false'}
              onClick={() => { toggleCustom(key); }}
              aria-label={t('layout.customCell', { row: Math.floor(index / 4) + 1, col: (index % 4) + 1 })}
            />
          );
        })}
      </div>

      <div className="dsh-invest-layout-sync">
        <span className="dsh-invest-layout-subtitle">{t('layout.sync')}</span>
        <div className="dsh-invest-layout-sync-grid">
          {SYNC_KINDS.map(({ kind, label }) => {
            const on = layout.sync[kind] === true;
            return (
              <div key={kind} className="dsh-invest-layout-sync-row">
                <span>{t(label)}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  className="dsh-invest-layout-switch"
                  data-on={on ? 'true' : 'false'}
                  onClick={() => { onSync(kind, !on); }}
                >
                  {on ? t('layout.on') : t('layout.off')}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
