/**
 * 两组板块热点：行业与概念。
 *
 * @module dsh-invest-market/client/components/modules/hotspots
 */

import { useState, type ReactNode } from 'react';
import { MarketArt } from '../market-art.tsx';
import { formatAmount, formatPct, toneOf } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { HotspotGroup, HotspotsPayload } from '../../market-data.ts';
import type { OpenInstrumentTarget } from '../../types.ts';
import { useBoardDetail } from './board-detail.tsx';
import { Card, EmptyState, RetryNotice, Row, listOf } from './shared.tsx';

/** 两组板块热点。 */
export const HOTSPOT_GROUPS: readonly HotspotGroup[] = ['industry', 'concept'];

/** 行业和概念各自排序。 */
export function HotspotsGrid(props: {
  value: HotspotsPayload;
  locale?: string;
  t: Translate;
  retry: () => void;
  closed: boolean;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, retry, closed } = props;
  const { action, detail } = useBoardDetail(t, props.locale ?? 'zh', props.onOpenInstrument);
  const [turnover, setTurnover] = useState<Partial<Record<HotspotGroup, boolean>>>({});
  const unavailable = listOf<HotspotGroup>(value.unavailable);
  return (
    <div className="dsh-invest-market-hotspots">
      {detail}
      {HOTSPOT_GROUPS.map((group) => {
        const missing = unavailable.includes(group);
        const rows = [...listOf(value[group])];
        const traded = rows.filter(row => row.amount != null && row.amount >= 0)
          .sort((a, b) => b.amount! - a.amount!);
        const sortable = traded.length > 1;
        const top = traded[0];
        const locale = props.locale ?? 'zh';
        const alternate = turnover[group] ? rows.reduce<typeof top>((best, row) =>
          !best || row.changePct > best.changePct ? row : best, undefined) : top;
        const byAmount = sortable && turnover[group] === true;
        if (byAmount) rows.sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1));
        return (
          <Card key={group} module={group} title={t(`hotspots.${group}`)} t={t}>
            {missing ? (
              <RetryNotice t={t} retry={retry} />
            ) : rows.length === 0 ? (
              <EmptyState t={t} closed={closed} />
            ) : (
              <>
              {sortable && alternate && <div className="dsh-invest-market-lens" data-market="sectors">
                <div className="dsh-invest-market-feature">
                  <MarketArt motif="sectors"/>
                  <button className="dsh-invest-market-board-pick" type="button" onClick={action(alternate, rows)}>
                    {t(byAmount ? 'lens.changeHigh' : 'lens.turnoverHigh')} <b>{alternate.name}</b>
                  </button>
                  <button className="dsh-invest-market-lens-toggle" type="button"
                    onClick={() => setTurnover({ ...turnover, [group]: !byAmount })}>
                    {t(byAmount ? 'lens.sortChange' : 'lens.turnover')}
                  </button>
                </div>
              </div>}
              <ul className="dsh-invest-market-rows">
                {rows.map((row, index) => (
                  <Row
                    key={row.code}
                    rank={index + 1}
                    name={row.name}
                    code={row.leader ? t('lens.leader') + ' ' + row.leader : row.code}
                    tone={byAmount ? 'flat' : toneOf(row.changePct)}
                    secondaryTone={byAmount ? toneOf(row.changePct) : undefined}
                    primary={byAmount ? (row.amount == null ? '—' : formatAmount(row.amount, locale)) : formatPct(row.changePct)}
                    secondary={byAmount ? formatPct(row.changePct) : row.amount == null ? undefined : formatAmount(row.amount, locale)}
                    openLabel={t('instrument.open', { name: row.name })}
                    onOpen={action(row, rows)}
                  />
                ))}
              </ul>
              </>
            )}
          </Card>
        );
      })}
    </div>
  );
}

