import type { ClientCtx, InvestWorkbenchServiceLike, LocaleFace } from 'dsh-invest/client/service';
import { title } from '../shared/sentiment.ts';
import { SentimentPage } from './page.tsx';

export const name = '__package__';
const id = '__slug__';

export function apply(ctx: ClientCtx) {
  let locale: LocaleFace | undefined;
  const language = () => locale?.getSnapshot().active === 'en' ? 'en' : 'zh';
  ctx.inject?.(['locale'], service => {
    const face = service.get('locale') as LocaleFace | undefined;
    if (typeof face?.getSnapshot !== 'function') return;
    locale = face;
    return () => { if (locale === face) locale = undefined; };
  });

  ctx.inject?.(['invest'], service => {
    const invest = service.get('invest') as InvestWorkbenchServiceLike | undefined;
    if (!invest?.features?.includes('nav') || !invest.nav?.register || invest.nav.has?.(id)) return;
    const supported = invest.features.includes('scenes') && invest.features.includes('datasets');
    return invest.nav.register({
      id, order: 52,
      title: () => language() === 'zh' ? '市场情绪' : 'Mood',
      description: () => title[language()],
      icon: (size, selected) => (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth={selected ? 2.5 : 1.8} strokeLinecap="round" aria-hidden="true">
          <path d="M3 18a10 10 0 1 1 18 0M12 15l5-6M7 18h10" />
        </svg>
      ),
      component: props => <SentimentPage data={supported ? invest.data : undefined} locale={props.locale ?? language()} />,
    });
  });
}
