import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** 测试替身：只实现本包用到的宿主 Menu 语义（锚点 + portal + 关闭）。 */
export function Menu({ open, anchor, children, onClose, listClassName }: {
  readonly open: boolean;
  readonly anchor: ReactNode;
  readonly children?: ReactNode;
  readonly listClassName?: string;
  onClose(): void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, [open, onClose]);
  return (
    <span>
      {anchor}
      {open ? createPortal(<div className={listClassName} role="menu">{children}</div>, document.body) : null}
    </span>
  );
}

export function MenuItemButton({ children, onSelect }: { readonly children: ReactNode; onSelect(): void }) {
  return <button type="button" role="menuitem" onClick={onSelect}>{children}</button>;
}
