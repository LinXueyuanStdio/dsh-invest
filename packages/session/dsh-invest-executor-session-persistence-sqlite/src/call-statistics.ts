import type { DatabaseSync } from 'node:sqlite';
import type { CallMetrics, CallStatistics, ExecutorCallQuery } from 'dsh-invest-executor-session-persistence';

type Scope = Pick<ExecutorCallQuery, 'participant' | 'since' | 'until'>;
const BUCKETS = 48;
const BATCH = 2048;
const timestamp = "json_extract(body,'$.at')";
const dimensions = "json_extract(body,'$.action'), json_extract(body,'$.outcome'), json_extract(body,'$.ms')";

// Materialize only resolutions actually requested. Each entry is a weighted
// sample, so merging intervals preserves exact percentiles and late arrivals.
export function createCallStatistics(db: DatabaseSync, flush: () => void) {
  const latest = db.prepare('SELECT coalesce(max(seq),0) AS seq FROM action_call');
  const watermark = db.prepare('SELECT value FROM meta WHERE key = ?');
  const save = db.prepare('INSERT OR REPLACE INTO meta(key,value) VALUES (?,?)');
  const extend = db.prepare(`
    INSERT INTO action_call_summary(unit,slot,kind,caller,action,outcome,ms,n)
    SELECT ?, cast(${timestamp} / ? as integer), kind, caller, ${dimensions}, 1
    FROM action_call WHERE seq > ? AND seq <= ?
    ON CONFLICT DO UPDATE SET n = n + 1`);

  // Never hold a write transaction or a session handle across a yield. A
  // concurrent reader can advance the same watermark, so check it under lock.
  function update(unit: number, target: number, last: number): number {
    if (last >= target) return last;
    const key = 'action_call_summary.' + unit;
    const through = () => Number(watermark.get(key)?.['value'] ?? 0);
    db.exec('BEGIN IMMEDIATE');
    try {
      const from = through();
      const end = Math.max(from, Math.min(from + BATCH, target));
      if (from < end) {
        extend.run(unit, unit, from, end);
        save.run(key, String(end));
      }
      db.exec('COMMIT');
      return end;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function read({ participant, since, until }: Scope, target?: number): CallStatistics | number {
    if (target === undefined) {
      flush();
      target = Number(latest.get()?.['seq']);
    }
    const filter = participant ? ' AND kind = ? AND caller = ?' : '';
    const params = participant ? [participant.kind === 'agent' ? 0 : 1, participant.caller] : [];
    const edge = (order: 'ASC' | 'DESC') => db.prepare(
      `SELECT ${timestamp} AS at FROM action_call WHERE 1${filter} ORDER BY ${timestamp} ${order} LIMIT 1`,
    ).get(...params)?.['at'];
    const start = since ?? Number(edge('ASC') ?? 0);
    const end = until ?? Number(edge('DESC') ?? start);
    const span = end - start + 1;
    if (!Number.isSafeInteger(span) || span < 1) throw new RangeError('invalid statistics interval');
    // Use the coarsest grid that can still supply 48 chart bins.
    const unit = [3_600_000, 60_000, 1000, 10].find(size => span >= BUCKETS * size) ?? 1;
    // A new participant or short rolling window can be tiny compared with
    // the session. Probe at most one batch using its time index before
    // committing to a historical build at a new resolution.
    const oldest = since === undefined ? start : start - (end - start);
    const timeIndex = participant ? 'action_call_caller_time' : 'action_call_time';
    const throughSeq = Number(watermark.get('action_call_summary.' + unit)?.['value'] ?? 0);
    const direct = target - throughSeq > BATCH && (participant !== undefined || since !== undefined)
      && !db.prepare(`SELECT seq FROM action_call INDEXED BY ${timeIndex}
        WHERE ${timestamp} BETWEEN ? AND ?${filter} LIMIT 1 OFFSET ?`).get(oldest, end, ...params, BATCH);
    const through = direct ? target : update(unit, target, throughSeq);
    if (through < target) return target;
    const first = Math.floor(start / unit);
    const slots = Math.floor(end / unit) - first + 1;
    const count = Math.min(BUCKETS, slots);
    const buckets = Array.from({ length: count }, (_, index) => ({
      start: Math.max(start, (first + Math.ceil(index * slots / count)) * unit),
      end: Math.min(end, (first + Math.ceil((index + 1) * slots / count)) * unit - 1),
      calls: 0, issues: 0, totalMs: 0,
    }));
    const actions: { action: string; calls: number; totalMs: number; maxMs: number }[] = [];

    function metrics(from: number, to: number, current: boolean): CallMetrics {
      // A rolling window has at most two partial slots. Read these by indexed
      // timestamp so a late completion cannot shift an interval boundary.
      const lower = Math.ceil(from / unit);
      const upper = Math.floor((to + 1) / unit);
      let source = `SELECT slot,action,outcome,ms,n FROM action_call_summary
        WHERE unit = ? AND slot >= ? AND slot < ?${filter}`;
      const args = [unit, lower, direct ? lower : upper, ...params];
      const edges = direct ? [[from, to]] as const : [[from, lower * unit - 1], [upper * unit, to]] as const;
      for (const [left, right] of edges) {
        if (left > right) continue;
        source += ` UNION ALL SELECT cast(${timestamp} / ? as integer), ${dimensions}, 1
          FROM action_call INDEXED BY ${timeIndex} WHERE ${timestamp} BETWEEN ? AND ? AND seq <= ?${filter}`;
        args.push(unit, left, right, through, ...params);
      }

      let total = 0, ok = 0, rejected = 0, elapsed = 0;
      const groups = db.prepare(`SELECT ${current ? 'action' : 'NULL AS action'}, sum(n) calls, sum(ms*n) elapsed,
        max(ms) peak, sum((outcome='ok')*n) ok, sum((outcome='rejected')*n) rejected
        FROM (${source}) ${current ? 'GROUP BY action' : ''}`);
      for (const row of groups.iterate(...args)) {
        const calls = Number(row['calls']);
        total += calls;
        ok += Number(row['ok']);
        rejected += Number(row['rejected']);
        elapsed += Number(row['elapsed']);
        if (current) actions.push({ action: String(row['action']), calls, totalMs: Number(row['elapsed']), maxMs: Number(row['peak']) });
      }

      // Same zero-based rank as the original dashboard. Walk the short tail
      // of the weighted duration distribution, never expand it into samples.
      let remaining = total - Math.floor(total * 0.95);
      let p95Ms = 0;
      if (total) {
        const histogram = db.prepare(`SELECT ms,sum(n) calls FROM (${source}) GROUP BY ms ORDER BY ms DESC`);
        for (const row of histogram.iterate(...args)) {
          remaining -= Number(row['calls']);
          if (remaining <= 0) { p95Ms = Number(row['ms']); break; }
        }
      }
      if (current && total) {
        const timeline = db.prepare(`SELECT cast((slot - ?) * ? / ? AS INTEGER) AS bin,
          sum(n) calls, sum((outcome!='ok') * n) issues, sum(ms*n) elapsed FROM (${source}) GROUP BY bin`);
        for (const row of timeline.iterate(first, count, slots, ...args)) {
          const bucket = buckets[Number(row['bin'])]!;
          bucket.calls = Number(row['calls']);
          bucket.issues = Number(row['issues']);
          bucket.totalMs = Number(row['elapsed']);
        }
      }
      return { total, ok, rejected, failed: total - ok - rejected, averageMs: total ? Math.round(elapsed / total) : 0, p95Ms };
    }

    const current = since === undefined ? metrics(first * unit, (first + slots) * unit - 1, true) : metrics(start, end, true);
    const previous = since === undefined
      ? { total: 0, ok: 0, rejected: 0, failed: 0, averageMs: 0, p95Ms: 0 }
      : metrics(start - (end - start), start - 1, false);
    return { current, previous, actions, buckets: current.total ? buckets : [] };
  }
  return read;
}
