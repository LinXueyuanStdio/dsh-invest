import { ModuleGrid, ModuleTile } from './module-slot.tsx';
import type { CardId } from '../card-scenes.ts';
import { useState, type ReactNode } from 'react';
import type { LocaleSource, Translate } from '../i18n.ts';
import type { ModulePrefsView } from '../module-prefs.ts';

/** 窄栏切榜，宽栏并排。按钮和榜单共享设置顺序，隐藏当前榜时选剩余的第一张。 */
export function RankingLanes({ prefs, t, lanes, localeSource }: {
  prefs: ModulePrefsView;
  localeSource: LocaleSource;
  t: Translate;
  lanes: readonly { id: CardId; title: string; content: ReactNode }[];
}): ReactNode {
  const [selection, select] = useState<string>();
  const visible = lanes.filter(lane => prefs.enabled(lane.id))
    .sort((a, b) => prefs.order(a.id) - prefs.order(b.id));
  if (!visible.length) return null;
  const active = visible.find(lane => lane.id === selection) ?? visible[0]!;
  return (
    <div className="dsh-invest-market-rankings" data-count={visible.length}>
      {visible.length > 1 && (
        <div className="dsh-invest-market-segments" role="group" aria-label={t('board.rankings')}>
          {visible.map(({ id, title }) => (
            <button key={id} type="button" className="dsh-invest-market-segment" aria-pressed={active.id === id}
              onClick={() => select(id)}>{title}</button>
          ))}
        </div>
      )}
      <ModuleGrid columns={visible.length} localeSource={localeSource}>
        {visible.map(({ id, content }) => (
          <ModuleTile key={id} id={id} prefs={prefs} current={active.id === id}
            onFocus={() => select(id)}>{content}</ModuleTile>
        ))}
      </ModuleGrid>
    </div>
  );
}
