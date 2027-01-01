import type { ClientCtx, InvestWorkbenchServiceLike, LocaleFace } from 'dsh-invest/client/service';
import { PageHeader } from 'dsh-invest/client';
import type { CalendarParams } from '../scenes.ts';
import { copy } from './copy.ts';
import { CalendarView, type CalendarViewProps } from './view.tsx';

export { CalendarView };
export type { CalendarViewProps } from './view.tsx';
export type { CalendarParams };
export const name = 'dsh-invest-calendar';
export const inject = ['slots'];
export const CALENDAR_PAGE = 'calendar';
const TABS = 'dsh-invest-home.tabs';

export function apply(ctx: ClientCtx): void {
  ctx.inject?.(['invest'], injected => {
    const invest = injected.get('invest') as InvestWorkbenchServiceLike | undefined;
    const pages = invest?.pages;
    if (!pages || typeof pages.register !== 'function' || pages.registration?.(CALENDAR_PAGE)) return;
    return pages.register<CalendarParams>({
      kind: CALENDAR_PAGE,
      title: (_, env) => copy(env.locale).title,
      component: ({ params, back, t, locale }) => <>
        <PageHeader title={copy(locale).title} back={back} t={t} />
        <CalendarView data={invest?.features?.includes('datasets') ? invest.data : undefined}
          pages={pages} locale={locale} initial={params} />
      </>,
    });
  });

  const slots = ctx.slots;
  if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return;
  ctx.inject?.(['invest', 'investHome'], injected => {
    const invest = injected.get('invest') as InvestWorkbenchServiceLike | undefined;
    if (!invest || !injected.get('investHome')) return;
    return slots.inject(TABS, () => {
      try {
        const entries = slots.entries?.(TABS);
        if (Array.isArray(entries) && entries.some(entry => entry?.options?.id === CALENDAR_PAGE)) return;
      } catch { /* 无法读取账本时仍尝试注册。 */ }
      return slots.register({
        name: TABS, id: CALENDAR_PAGE, order: 45,
        label: () => copy((ctx.get?.('locale') as LocaleFace | undefined)?.getSnapshot?.().active).tab,
      }, function CalendarTab(props: { active: boolean; locale?: string; search: string; SceneSource?: CalendarViewProps['SceneSource'] }) {
        return <CalendarView data={invest.features?.includes('datasets') ? invest.data : undefined}
          pages={invest.pages} active={props.active} SceneSource={props.SceneSource}
          locale={props.locale} initial={{ search: props.search }} />;
      });
    });
  });
}
