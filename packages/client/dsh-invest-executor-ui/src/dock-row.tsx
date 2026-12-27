import { useId, useState, type ReactElement, type ReactNode } from 'react';

/** 详情和交易动作分开，展开时按钮保持在原位。 */
export function DockRowFooter({ locale, summary, actions, children }: {
  readonly locale: string;
  readonly summary: ReactNode;
  readonly actions: ReactNode;
  readonly children: ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const id = useId();
  const label = locale === 'en-US' ? 'Details' : '明细';
  return (
    <>
      <footer className="dsh-invest-executor-row-foot">
        <button type="button" title={label} aria-description={label} aria-controls={id} aria-expanded={open} data-dock-details onClick={() => setOpen(value => !value)}>
          <span>{summary ?? label}</span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </button>
        {actions}
      </footer>
      <div className="dsh-invest-executor-row-extra" id={id} hidden={!open}>
        {children}
      </div>
    </>
  );
}
