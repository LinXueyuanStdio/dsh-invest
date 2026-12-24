import {
  Briefcase,
  Building2,
  Coins,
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

export interface LensRailProps {
  readonly activeLens: WorldLensId | null;
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly onSelectLens: (id: WorldLensId) => void;
}

/** 十个「问题」组成的第一层导航。 */
export function LensRail({ activeLens, t, locale, onSelectLens }: LensRailProps) {
  return (
    <section className="dsh-invest-world-lens-section" aria-labelledby="dsh-invest-world-lens-title">
      <div className="dsh-invest-world-section-head">
        <div>
          <h2 id="dsh-invest-world-lens-title" className="dsh-invest-world-section-title">{t('lens.title')}</h2>
          <p className="dsh-invest-world-section-sub">{t('lens.subtitle')}</p>
        </div>
      </div>
      <div className="dsh-invest-world-lenses" role="group" aria-label={t('lens.title')}>
        {WORLD_LENSES.map((lens) => {
          const Icon = ICONS[lens.icon];
          const active = lens.id === activeLens;
          return (
            <button
              key={lens.id}
              type="button"
              className="dsh-invest-world-lens"
              data-testid={`world-lens-${lens.id}`}
              aria-pressed={active}
              aria-label={lens.name[locale]}
              onClick={() => { onSelectLens(lens.id); }}
              title={`${lens.name[locale]} · ${lens.blurb[locale]}`}
            >
              <span className="dsh-invest-world-lens-icon" aria-hidden="true"><Icon size={17} strokeWidth={1.7} /></span>
              <span className="dsh-invest-world-lens-copy">
                <span className="dsh-invest-world-lens-name">{lens.name[locale]}</span>
                <span className="dsh-invest-world-lens-count">{t('lens.count', { count: lens.metrics.length })}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
