/**
 * 本地 workspace 菜单:参考 openmarket 的 Guest Workspace 菜单。
 *
 * 没有云端,所以 "Publish" 落成“保存当前布局”, "Explore" 明确为未实现;
 * 不伪造上传/分享。
 *
 * @module dsh-invest/client/components/workspace-menu
 */
import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  ChevronRight,
  Compass,
  LayoutTemplate,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Translate } from '../i18n.ts';

/** 一份本地保存的 workspace。 */
export interface SavedWorkspace {
  id: string;
  name: string;
  updatedAt: number;
}

/** 入参。 */
export interface WorkspaceMenuProps {
  readonly t: Translate;
  readonly layouts: readonly SavedWorkspace[];
  readonly onNew: () => void;
  readonly onSave: () => void;
  readonly onPublish: () => void;
  readonly onApply: (id: string) => void;
  readonly onDelete: (id: string) => void;
  readonly onClose: () => void;
}

/** workspace 菜单。 */
export function WorkspaceMenu(props: WorkspaceMenuProps): ReactElement {
  const { t, layouts, onNew, onSave, onPublish, onApply, onDelete, onClose } = props;
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target) === true) return;
      if (target instanceof Element && target.closest('.dsh-invest-chart-workspace') !== null) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [onClose]);
  const visible = layouts.filter((layout) => layout.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div ref={popoverRef} className="dsh-invest-workspace-popover" role="dialog" aria-label={t('workspace.title')}>
      <div className="dsh-invest-workspace-search">
        <Search size={13} strokeWidth={1.8} aria-hidden="true" />
        <input
          className="dsh-invest-workspace-search-input"
          value={query}
          onChange={(event) => { setQuery(event.currentTarget.value); }}
          placeholder={t('workspace.search')}
          aria-label={t('workspace.search')}
        />
        <button type="button" className="dsh-invest-workspace-close" onClick={onClose} aria-label={t('workspace.close')}>
          <X size={13} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      <button type="button" className="dsh-invest-workspace-item" onClick={onNew}>
        <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>{t('workspace.new')}</span>
      </button>
      <button type="button" className="dsh-invest-workspace-item" onClick={onSave}>
        <Save size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>{t('workspace.save')}</span>
      </button>
      <button type="button" className="dsh-invest-workspace-item" onClick={onPublish}>
        <Upload size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>{t('workspace.publish')}</span>
        <span className="dsh-invest-workspace-soon">{t('workspace.localOnly')}</span>
      </button>
      <button type="button" className="dsh-invest-workspace-item" onClick={() => { setShowAll((open) => !open); }} aria-expanded={showAll}>
        <LayoutTemplate size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>{t('workspace.mine')}</span>
        <span className="dsh-invest-workspace-count">{layouts.length}</span>
        <ChevronRight size={13} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {showAll ? (
        <div className="dsh-invest-workspace-list">
          {visible.length === 0 ? (
            <p className="dsh-invest-workspace-empty">{t('workspace.empty')}</p>
          ) : visible.map((layout) => (
            <div className="dsh-invest-workspace-row" key={layout.id}>
              <button type="button" className="dsh-invest-workspace-apply" onClick={() => { onApply(layout.id); }}>
                <span className="dsh-invest-workspace-name">{layout.name}</span>
                <span className="dsh-invest-workspace-date">
                  {new Date(layout.updatedAt).toLocaleDateString()}
                </span>
              </button>
              <button
                type="button"
                className="dsh-invest-workspace-delete"
                onClick={() => { onDelete(layout.id); }}
                aria-label={t('workspace.delete', { name: layout.name })}
              >
                <Trash2 size={12} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <button type="button" className="dsh-invest-workspace-item" disabled>
        <Compass size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>{t('workspace.explore')}</span>
        <span className="dsh-invest-workspace-soon">{t('workspace.soon')}</span>
      </button>
    </div>
  );
}
