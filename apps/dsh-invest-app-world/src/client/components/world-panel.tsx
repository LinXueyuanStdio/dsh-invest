import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import { ChevronsDown, ChevronsUp, X } from 'lucide-react';
import type { Translate } from '../i18n.ts';

export type Panel = 'data' | 'table' | 'markets';

interface PanelProps {
  readonly id: string;
  readonly panel: Panel | null;
  readonly selectedId: string | null;
  readonly t: Translate;
  readonly onChange: (panel: Panel) => void;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
}

/** 滚动区只负责原生滚动。尺寸手势仅作用于底部面板，宽屏保留固定侧栏。 */
export function WorldPanel({ id, panel, selectedId, t, onChange, onDismiss, children }: PanelProps) {
  const [expanded, setExpanded] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const drag = useRef<number | null>(null);
  const touch = useRef<{ y: number; top: boolean } | null>(null);
  const wheel = useRef({ at: -Infinity, distance: 0, top: false });
  const tabs = useId();
  const active = panel ?? 'data';
  const toggleLabel = t(expanded ? 'panel.collapse' : 'panel.expand');
  const isSheet = () => Boolean(grip.current?.offsetHeight);
  const atTop = () => {
    const scroll = content.current?.querySelector('.dsh-invest-world-table-scroll') ?? content.current;
    return (scroll?.scrollTop ?? 0) <= 1;
  };

  useLayoutEffect(() => {
    if (!panel) setExpanded(false);
    if (content.current) content.current.scrollTop = 0;
    wheel.current.at = -Infinity;
    touch.current = null;
  }, [panel, selectedId]);

  return (
    <aside
      id={id}
      className="dsh-invest-world-side"
      data-testid="world-side"
      aria-label={t(active === 'table' ? 'table.title' : `header.${active}`)}
      data-panel-kind={panel ?? 'closed'}
      data-expanded={expanded}
      aria-hidden={!panel}
      inert={!panel}
      onWheel={event => {
        if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || !isSheet()) return;
        const gesture = wheel.current;
        // 一次触控板惯性滚动到顶不能顺手把面板收起，等下一次明确的向上滚动。
        if (event.timeStamp - gesture.at > 180 || gesture.distance * event.deltaY < 0) {
          gesture.distance = 0;
          gesture.top = atTop();
        }
        gesture.at = event.timeStamp;
        gesture.distance += event.deltaY * (event.deltaMode === 0 ? 1 : 16);
        if (gesture.distance > 16) setExpanded(true);
        if (gesture.top && gesture.distance < -42) setExpanded(false);
      }}
      onTouchStart={event => {
        touch.current = event.touches.length === 1 && isSheet() && !grip.current?.contains(event.target as Node)
          ? { y: event.touches[0]!.clientY, top: atTop() } : null;
      }}
      onTouchMove={event => {
        const start = touch.current;
        if (!start || event.touches.length !== 1) return;
        const distance = start.y - event.touches[0]!.clientY;
        if (distance > 24 || (start.top && distance < -48)) {
          setExpanded(distance > 0);
          touch.current = null;
        }
      }}
    >
      <button
        ref={grip}
        type="button"
        className="dsh-invest-world-grip"
        aria-label={toggleLabel}
        aria-expanded={expanded}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = event.clientY;
        }}
        onPointerUp={event => {
          if (drag.current === null) return;
          const delta = event.clientY - drag.current;
          drag.current = null;
          setExpanded(Math.abs(delta) < 12 ? !expanded : delta < 0);
        }}
        onPointerCancel={() => { drag.current = null; }}
        onClick={event => { if (event.detail === 0) setExpanded(!expanded); }}
      />
      <div className="dsh-invest-world-side-bar">
        <SegmentedControl<Panel>
          id={tabs}
          label={t('panel.view')}
          className="dsh-invest-world-panel-tabs"
          value={active}
          options={[
            { value: 'data', label: t('header.data') },
            { value: 'table', label: t('header.table') },
            { value: 'markets', label: t('header.markets') },
          ]}
          onChange={onChange}
        />
        <button
          type="button"
          className="dsh-invest-world-side-expand"
          data-testid="world-side-expand"
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronsDown size={17} aria-hidden="true" /> : <ChevronsUp size={17} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="dsh-invest-world-side-dismiss"
          data-testid="world-side-dismiss"
          onClick={onDismiss}
          title={t('panel.dismiss')}
          aria-label={t('panel.dismiss')}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <div
        ref={content}
        id={`${tabs}-${active}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabs}-${active}`}
        className="dsh-invest-world-side-content"
      >
        {children}
      </div>
    </aside>
  );
}
