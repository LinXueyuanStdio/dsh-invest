import { useState } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { formatAmount, formatPct, toneOf } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import { aShareStockTargetOf, boardTargetOf } from '../../instrument-target.ts';
import type { OpenInstrumentTarget } from '../../types.ts';

interface Board {
  code: string;
  name: string;
  changePct: number;
  amount?: number;
  price?: number;
  mainNet?: number;
  inflow?: number;
  leader?: string;
  leaderTicker?: string;
  leaderPct?: number;
}

// Only Eastmoney BK codes have a routable board instrument. Compare other boards
// within the actual sample, without translating a name into an unrelated ticker.
export function useBoardDetail(t: Translate, locale: string, onOpen?: (target: OpenInstrumentTarget) => void) {
  const [selection, set] = useState<{ row: Board; sample: readonly Board[]; metric: string }>();
  function action(row: Board, sample: readonly Board[], metric = t('heat.change'), today = true) {
    const target = boardTargetOf(today ? row : { name: row.name, code: row.code });
    if (target && onOpen) return () => onOpen(target);
    return () => set({ row, sample, metric });
  }
  if (!selection) return { action, detail: null };
  const { row, sample, metric } = selection;
  const rank = 1 + sample.filter(other => other.changePct > row.changePct).length;
  const average = sample.reduce((sum, other) => sum + other.changePct, 0) / sample.length;
  const net = row.mainNet ?? row.inflow;
  const leader = row.leader && row.leaderTicker && aShareStockTargetOf({
    name: row.leader, ticker: row.leaderTicker, changePct: row.leaderPct,
  });
  const detail = <Modal open title={row.name} closeLabel={t('settings.close')} onClose={() => set(undefined)} className="dsh-invest-market-board-modal">
    <div className="dsh-invest-market-board-detail">
      <div className="dsh-invest-market-board-summary">
        <div><small>{metric}</small><strong data-tone={toneOf(row.changePct)}>{formatPct(row.changePct)}</strong></div>
        <span>{t('board.rank', { rank, n: sample.length })}</span>
      </div>
      <dl>
        <div><dt>{t('board.average')}</dt><dd data-tone={toneOf(average)}>{formatPct(average)}</dd></div>
        {row.amount != null && <div><dt>{t('board.turnover')}</dt><dd>{formatAmount(row.amount, locale)}</dd></div>}
        {net != null && <div><dt>{t('board.net')}</dt><dd data-tone={toneOf(net)}>{formatAmount(net, locale)}</dd></div>}
        {row.leader && <div><dt>{t('lens.leader')}</dt><dd>
          {leader && onOpen ? <button type="button" className="dsh-invest-market-board-pick"
            onClick={() => { set(undefined); onOpen(leader); }}>{row.leader} ›</button> : row.leader}
          {row.leaderPct != null && <span data-tone={toneOf(row.leaderPct)}> {formatPct(row.leaderPct)}</span>}</dd></div>}
      </dl>
    </div>
  </Modal>;
  return { action, detail };
}
