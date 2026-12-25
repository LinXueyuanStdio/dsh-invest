import { useEffect, useId, useRef } from 'react';
import {
  Briefcase,
  Building2,
  ChevronDown,
  Coins,
  Globe2,
  GraduationCap,
  HeartPulse,
  Leaf,
  Scale,
  Users,
  Wheat,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import type { LocaleId } from 'dsh-invest/client/service';
import {
  WORLD_LENSES,
  type WorldLensIcon,
  type WorldLensId,
} from '../../shared/metrics.ts';
import type { Translate } from '../i18n.ts';

const ICONS: Record<WorldLensIcon, LucideIcon> = {
  Coins,
  Users,
  HeartPulse,
  GraduationCap,
  Briefcase,
  Wheat,
  Leaf,
  Wifi,
  Building2,
  Scale,
};

export interface WorldLensPickerProps {
  readonly activeLens: WorldLensId | null;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onSelectLens: (id: WorldLensId) => void;
  readonly onInteract?: () => void;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/** 议题选择器：收起时只占一枚标签，展开后是一张两列议题索引。 */
export function WorldLensPicker({ activeLens, t, locale, onSelectLens, onInteract, open, onOpenChange }: WorldLensPickerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const active = WORLD_LENSES.find((lens) => lens.id === activeLens);
  const ActiveIcon = active === undefined ? Globe2 : ICONS[active.icon];

  useEffect(() => {
    if (!open) return undefined;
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

  return (
    <div ref={rootRef} className="dsh-invest-world-picker dsh-invest-world-lens-picker">
      <button
        type="button"
        className="dsh-invest-world-picker-trigger dsh-invest-world-lens-trigger"
        data-testid="world-lens-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${t('lens.title')}: ${active?.name[locale] ?? t('lens.title')}`}
        title={t('lens.title')}
        onClick={() => {
          if (!open) onInteract?.();
          onOpenChange(!open);
        }}
      >
        <ActiveIcon size={15} aria-hidden="true" />
        <span className="dsh-invest-world-lens-trigger-name">{active?.name[locale] ?? t('lens.title')}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={menuId}
          className="dsh-invest-world-picker-pop dsh-invest-world-lens-pop"
          data-testid="world-lens-menu"
          role="listbox"
          aria-label={t('lens.title')}
        >
          {WORLD_LENSES.map((lens) => {
            const Icon = ICONS[lens.icon];
            const selected = lens.id === activeLens;
            return (
              <button
                key={lens.id}
                type="button"
                role="option"
                aria-selected={selected}
                className="dsh-invest-world-lens-option"
                data-testid={`world-lens-${lens.id}`}
                title={lens.blurb[locale]}
                onClick={() => {
                  onSelectLens(lens.id);
                  onOpenChange(false);
                }}
              >
                <span className="dsh-invest-world-lens-option-icon" aria-hidden="true">
                  <Icon size={16} strokeWidth={1.7} />
                </span>
                <span>{lens.name[locale]}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
