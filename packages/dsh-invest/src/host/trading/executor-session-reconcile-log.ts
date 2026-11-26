import type { ExecutorSessionHandleLog } from 'dsh-invest-executor-session';
import type { ComposedAccountLog, ExecutorEventLog } from 'dsh-invest-executor-session-format';
import { projectExecutorSessionLog } from 'dsh-invest-executor-session-projection';
import type { PendingExecutorEventLog } from 'dsh-invest-executor';
import type { OpenedExecution } from './executor-host.ts';
import type { ReconcileReport } from './executor-session-contract.ts';

export interface ReconcileLogOptions {
  readonly handle: ExecutorSessionHandleLog;
  readonly append: (event: PendingExecutorEventLog) => Promise<void>;
  readonly openTrading: (account: ComposedAccountLog) => Promise<OpenedExecution>;
  readonly policyId?: string;
  readonly now?: () => number;
}

const OPEN = new Set(['intent', 'ack', 'partial']);

function idOf(value: unknown): string | undefined {
  if (typeof value === 'string' && value !== '') return value;
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const id = (value as Record<string, unknown>)['id'];
    if (typeof id === 'string' && id !== '') return id;
  }
  return undefined;
}

export async function reconcileLogSession(options: ReconcileLogOptions): Promise<ReconcileReport> {
  const events: ExecutorEventLog[] = [];
  for await (const event of options.handle.events()) events.push(event);
  const snapshot = projectExecutorSessionLog(events);
  const now = options.now ?? Date.now;
  const policyId = options.policyId ?? 'record';
  let checked = 0;
  let drift = 0;
  let resolved = 0;
  let failed = 0;

  for (const account of options.handle.header.accounts) {
    let opened: OpenedExecution;
    try {
      opened = await options.openTrading(account);
    } catch (error) {
      failed += 1;
      await options.append({ v: 2, type: 'reconcile/failed', data: { reason: 'open-failed', retryable: true } });
      continue;
    }
    if (typeof opened.trading.reconcile !== 'function' && typeof opened.trading.openOrders !== 'function') continue;
    checked += 1;
    const reconcileId = `rec_${now()}_${account.executorId}`;
    await options.append({ v: 2, type: 'reconcile/started', data: { reconcileId, round: 1, cause: 'periodic', scope: 'account' } });

    const diffs: Array<{ field: string; local: string; external: string; decision: 'adopt' | 'ignore' | 'escalate' }> = [];
    try {
      if (typeof opened.trading.reconcile === 'function') {
        const result = await opened.trading.reconcile(opened.tradingAccount);
        if (!result.ok) diffs.push({ field: 'venue', local: 'ok', external: result.message ?? 'mismatch', decision: 'escalate' });
      }
      if (typeof opened.trading.openOrders === 'function') {
        const external = await opened.trading.openOrders(opened.tradingAccount);
        const externalIds = new Set(external.map(idOf).filter((id): id is string => id !== undefined));
        const local = Object.values(snapshot.orders).filter((order) =>
          order.executorId === account.executorId
          && order.accountId === account.accountId
          && OPEN.has(order.status));
        for (const order of local) {
          if (!externalIds.has(order.clientOrderId) && (order.venueOrderId === undefined || !externalIds.has(order.venueOrderId))) {
            diffs.push({ field: 'open-order', local: order.clientOrderId, external: 'missing', decision: 'ignore' });
          }
        }
        for (const id of externalIds) {
          if (!local.some((order) => order.clientOrderId === id || order.venueOrderId === id)) {
            diffs.push({ field: 'external-order', local: 'missing', external: id, decision: 'adopt' });
          }
        }
      }
    } catch {
      failed += 1;
      await options.append({ v: 2, type: 'reconcile/failed', data: { reason: 'venue-error', retryable: true } });
      await options.append({ v: 2, type: 'reconcile/finished', data: { driftCount: 0, unresolvedCount: 0 } });
      continue;
    }

    let unresolved = 0;
    for (const diff of diffs) {
      drift += 1;
      const driftId = `drift_${now()}_${diff.field}_${drift}`;
      await options.append({
        v: 2,
        type: 'reconcile/drift',
        data: {
          driftId, class: diff.field, policyId, decision: diff.decision,
          field: diff.field, local: diff.local, venue: diff.external,
          severity: diff.decision === 'escalate' ? 'warn' : 'info',
        },
      });
      if (diff.decision === 'adopt') {
        await options.append({ v: 2, type: 'order/adopted', data: { clientOrderId: diff.external, status: 'adopted', source: 'external' } });
      }
      const outstanding = diff.decision === 'escalate';
      await options.append({
        v: 2,
        type: 'reconcile/resolved',
        data: { driftId, decision: diff.decision, policyId, by: 'policy', resultingSeqs: [], ...(outstanding ? { outstanding: true } : {}) },
      });
      resolved += 1;
      if (outstanding) unresolved += 1;
    }
    await options.append({ v: 2, type: 'reconcile/finished', data: { driftCount: diffs.length, unresolvedCount: unresolved } });
  }
  return { checked, drift, resolved, failed };
}
