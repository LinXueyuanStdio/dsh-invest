import { useFlowPlot } from '../flow-plot.tsx';
import { FlowHeat, HeatLegend } from '../heat-map.tsx';
import { formatAmount, formatPct } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { BoardFlowPayload, BoardFlowRow } from '../../market-data.ts';
import type { OpenInstrumentTarget } from '../../types.ts';
import { boardTargetOf } from '../../instrument-target.ts';
import { EmptyState, listOf } from './shared.tsx';

export function SectorHeatmap(props: {
  readonly flow?: boolean;
  readonly preview?: boolean;
  readonly value: BoardFlowPayload;
  readonly t: Translate;
  readonly locale: string;
  readonly closed: boolean;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}) {
  const { t, locale, closed, flow, preview, onOpenInstrument } = props;
  const rows = listOf(props.value.rows)
    .map(row => flow ? { ...row, changePct: row?.mainPct } : row)
    .filter((row): row is BoardFlowRow & { changePct: number } => Number.isFinite(row?.changePct))
    .sort((a, b) => b.changePct - a.changePct);
  const { plot, visible } = useFlowPlot(rows, row => row.mainNet, t, locale, 'sector');
  if (!rows.length) return <EmptyState t={t} closed={closed} />;
  const turnover = props.value.weight === 'turnover';
  const peak = flow ? 15 : 3;
  const cells = rows.filter((_, i) => flow || preview || visible(i)).map(row => {
    const target = boardTargetOf(flow || props.value.period !== 'today' ? { code: row.code, name: row.name } : row);
    const weight = turnover ? row.amount : row.mainNet;
    return {
      id: row.code, board: row.code, name: row.name, value: formatPct(row.changePct),
      change: row.changePct, peak, net: weight,
      detail: weight === undefined ? undefined : formatAmount(weight, locale),
      onClick: onOpenInstrument && target ? () => onOpenInstrument(target) : undefined,
    };
  });
  return <>
    <small>{t(turnover ? 'heat.turnover' : 'heat.sample', { n: props.value.rows.length })}</small>
    <FlowHeat cells={cells} preview={preview} label={t('sectorHeat.aria', { count: cells.length })} />
    <HeatLegend peak={peak} />
    {!flow && !preview && plot}
  </>;
}
