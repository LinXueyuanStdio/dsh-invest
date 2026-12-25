import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import {
  WORLD_LENSES,
  type CuratedMetric,
  type WorldLensId,
} from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';
import { snapshotParams, warmDataset } from '../prewarm.ts';
import { IndicatorSearch } from './indicator-search.tsx';

export interface WorldMetricPickerProps {
  readonly data: InvestDataApi;
  readonly year: string | null;
  readonly metric: CuratedMetric;
  readonly indicatorId: string;
  readonly isCustom: boolean;
  readonly lensId: WorldLensId;
  readonly lensMetrics: readonly CuratedMetric[];
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onSelectMetric: (id: string, officialName?: string) => void;
  readonly onInteract?: () => void;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/** 指标选择器：当前议题的策展指标与全量 WDI 搜索共用同一个入口。 */
export function WorldMetricPicker({
  data,
  year,
  metric,
  indicatorId,
  isCustom,
  lensId,
  lensMetrics,
  t,
  locale,
  onSelectMetric,
  onInteract,
  open,
  onOpenChange,
}: WorldMetricPickerProps) {
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !hint || hint === indicatorId) return;
    return warmDataset(data, 'worldbank:snapshot', snapshotParams(hint, year), 250);
  }, [data, open, hint, indicatorId, year]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const lens = WORLD_LENSES.find((one) => one.id === lensId);

  useEffect(() => {
    if (!open) { setHint(null); return; }
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) onOpenChange(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onOpenChange]);

  const choose = (id: string, name?: string): void => {
    onSelectMetric(id, name);
    onOpenChange(false);
  };

  return (
    <div ref={rootRef} className="dsh-invest-world-picker dsh-invest-world-metric-picker">
      <button
        type="button"
        className="dsh-invest-world-picker-trigger dsh-invest-world-metric-trigger"
        data-testid="world-metric-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${t('globe.current')}: ${metric.name[locale]}`}
        title={isCustom ? `${metric.id} · ${t('lens.custom')}` : metric.id}
        onClick={() => {
          if (!open) onInteract?.();
          onOpenChange(!open);
        }}
      >
        <span className="dsh-invest-world-metric-title">{metric.name[locale]}</span>
        {isCustom ? <span className="dsh-invest-world-tag">{t('lens.custom')}</span> : null}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={menuId}
          className="dsh-invest-world-picker-pop dsh-invest-world-metric-pop"
          data-testid="world-metric-menu"
          role="dialog"
          aria-label={t('globe.current')}
        >
          <div className="dsh-invest-world-metric-pop-head">
            <span>{lens?.name[locale] ?? t('lens.custom')}</span>
            <span>{t('lens.count', { count: lensMetrics.length })}</span>
          </div>
          <div className="dsh-invest-world-metric-options" role="listbox" aria-label={lens?.name[locale] ?? t('lens.title')}>
            {lensMetrics.map((one) => {
              const selected = one.id === indicatorId;
              return (
                <button
                  key={one.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="dsh-invest-world-metric-option"
                  data-testid={`world-metric-${one.id}`}
                  title={one.id}
                  onPointerEnter={event => { if (event.pointerType !== 'touch') setHint(one.id); }}
                  onPointerLeave={() => setHint(null)}
                  onFocus={() => setHint(one.id)}
                  onBlur={() => setHint(null)}
                  onClick={() => { choose(one.id); }}
                >
                  <span>{one.name[locale]}</span>
                  {selected ? <Check size={14} aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
          <div className="dsh-invest-world-metric-pop-search">
            <IndicatorSearch
              data={data}
              t={t}
              locale={locale}
              onSelect={choose}
              onInteract={onInteract}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
