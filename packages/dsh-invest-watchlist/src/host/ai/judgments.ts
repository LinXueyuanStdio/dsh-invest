import { instrumentRefKey } from 'dsh-invest/identity';
import type { InvestMarketWatch, InvestMarketWatchBar } from 'dsh-invest';
import type { WatchlistAiColumn, WatchlistScope } from 'dsh-invest/client/service';
import { directionOf, type CheckedJudgment, type EvaluationWindow, type Judgment } from '../../shared/judgments.ts';
import type { AiComputeItem } from './compute.ts';
import type { AiDiskStore, AiStoredValue } from './store.ts';

export function captureJudgments(column: WatchlistAiColumn, items: readonly AiComputeItem[], values: readonly AiStoredValue[]): Judgment[] {
  const byMember = new Map(items.map((item) => [item.membershipId, item]));
  const records: Judgment[] = [];
  for (const cell of values) {
    const metric = column.metrics[cell.metricIndex];
    const item = byMember.get(cell.membershipId);
    const direction = directionOf(cell.text);
    if (!item || !direction || !metric || metric.kind !== 'text' || cell.status !== 'ok') continue;
    records.push({
      at: cell.computedAt, venue: item.venue, market: item.market, ticker: item.ticker, name: item.name,
      column: metric.label ? column.name + ' · ' + metric.label : column.name,
      provider: metric.provider, model: metric.model, instruction: metric.prompt, version: cell.definitionHash,
      direction, inputPrice: item.quote?.price, inputTime: item.quote?.asOf,
    });
  }
  return records;
}

const DAY = 86_400_000;

/** 用后续日线开盘到第 N 根收盘。必须覆盖判断时点，最后一根至少满 24 小时才算收盘。 */
export function checkJudgment(row: CheckedJudgment, bars: readonly InvestMarketWatchBar[], window: EvaluationWindow, now: number): CheckedJudgment {
  if (row.outcome || row.direction === 'wait') return row;
  const ordered = [...new Map(bars.filter((bar) => Number.isFinite(bar.time) && bar.time <= now)
    .map((bar) => [bar.time, bar])).values()].sort((a, b) => a.time - b.time);
  if (!ordered.length || ordered[0]!.time > row.at) return { ...row, status: 'unavailable' };
  const after = ordered.filter((bar) => bar.time > row.at);
  const first = after[0];
  const last = after[window - 1];
  if (!first || !last || last.time + DAY > now) return { ...row, status: 'pending' };
  if (![first.open, last.close].every((value) => Number.isFinite(value) && value > 0)) {
    return { ...row, status: 'unavailable' };
  }
  const changePct = (last.close / first.open - 1) * 100;
  return {
    ...row, status: 'checked',
    outcome: {
      start: first.time, end: last.time, open: first.open, close: last.close, changePct,
      hit: row.direction === 'up' ? changePct > 0 : changePct < 0,
    },
  };
}

/** 跟随用户打开验证页重查；同标的共用一次读，已经封存的结果无需再查。 */
export async function reviewJudgments(store: AiDiskStore, watch: InvestMarketWatch | undefined, scope: WatchlistScope,
  groupId: string, window: EvaluationWindow, now = Date.now()): Promise<CheckedJudgment[]> {
  const rows = store.judgments(groupId, window);
  const groups = new Map<string, CheckedJudgment[]>();
  for (const row of rows) {
    if (row.status !== 'pending' || row.at + window * DAY > now) continue;
    const key = instrumentRefKey(row);
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const queue = [...groups.values()];
  const worker = async () => {
    for (let list = queue.shift(); list; list = queue.shift()) {
      const { venue, market, ticker } = list[0]!;
      let bars: readonly InvestMarketWatchBar[] = [];
      try {
        const result = await watch?.read({ venue, market, ticker, timeframe: '1d' }, {
          limit: 360, workspace: scope.kind === 'workspace' ? scope.workspace : undefined,
        });
        if (result && !result.stale) bars = result.bars;
      } catch { /* 不用最新行情冒充历史收盘。 */ }
      for (const row of list) {
        const updated = checkJudgment(row, bars, window, now);
        Object.assign(row, updated);
        if (updated.outcome) store.settle(row.id, window, updated.outcome);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  return rows;
}
