import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import type { ComposedAccount, ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import { bookSnapshotOf } from './executor-adapter.ts';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
import type { OpenedExecution } from './executor-host.ts';
import type { ReconcileReport } from './executor-session-contract.ts';
import {
  DEFAULT_RECONCILE_POLICY_ID,
  reconcileDecisionOf,
  type ReconcileDecision,
  type ReconcileDriftClass,
} from './reconcile-policy.ts';

export interface ReconcileOptions {
  readonly handle: ExecutorSessionHandle;
  readonly append: (event: PendingExecutorEvent) => Promise<void>;
  readonly openTrading: (account: ComposedAccount) => Promise<OpenedExecution>;
  readonly now?: () => number;
}

const OPEN = new Set(['intent', 'ack', 'partial']);

function idOf(value: unknown): string | undefined {
  if (typeof value === 'string' && value !== '') return value;
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const row = value as Record<string, unknown>;
    // 交易所的挂单行两种形状：OpenOrderView 带 clientOrderId，原始 payload 带 id。
    const id = row['clientOrderId'] ?? row['id'];
    if (typeof id === 'string' && id !== '') return id;
  }
  return undefined;
}

/** header 里冻结的对账策略 id；缺省回落 record。 */
function policyOf(handle: ExecutorSessionHandle): string {
  const value = handle.header.policies['reconcile']?.value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return DEFAULT_RECONCILE_POLICY_ID;
  const id = (value as Record<string, unknown>)['id'];
  return typeof id === 'string' && id !== '' ? id : DEFAULT_RECONCILE_POLICY_ID;
}

interface Drift {
  readonly driftClass: ReconcileDriftClass;
  readonly field: string;
  readonly local: string;
  readonly venue: string;
}

/**
 * 账户侧对账：拉交易所快照 → 找差异 → 按 policy 给每条差异一个 decision 并 resolved。
 *
 * 没有 assigned/disposition：差异只写进日志，订阅者自己读。`halt` 先拉总闸再收口，
 * 不在这里改账本；`adopt` 补一条 order/adopted 让账本能被后续 fill 收口。
 */
export async function reconcileSession(options: ReconcileOptions): Promise<ReconcileReport> {
  const events: ExecutorEvent[] = [];
  for await (const event of options.handle.events()) events.push(event);
  const snapshot = projectExecutorSession(events);
  const now = options.now ?? Date.now;
  const policyId = policyOf(options.handle);
  let checked = 0;
  let drift = 0;
  let resolved = 0;
  let failed = 0;

  for (const account of options.handle.header.accounts) {
    let opened: OpenedExecution;
    try {
      opened = await options.openTrading(account);
    } catch {
      failed += 1;
      await options.append({
        v: 2,
        type: 'reconcile/failed',
        data: {
          reason: 'open-failed', retryable: true,
          executorId: account.executorId, accountId: account.accountId,
        },
      });
      continue;
    }
    if (typeof opened.trading.reconcile !== 'function' && typeof opened.trading.openOrders !== 'function') continue;
    checked += 1;
    const reconcileId = `rec_${String(now())}_${account.executorId}`;
    await options.append({
      v: 2,
      type: 'reconcile/started',
      data: {
        reconcileId, round: 1, cause: 'periodic', scope: 'account',
        executorId: account.executorId, accountId: account.accountId,
      },
    });

    const diffs: Drift[] = [];
    let externalOrders: ReadonlyArray<unknown> = [];
    let venueBook: ReturnType<typeof bookSnapshotOf> | undefined;
    try {
      const snapshot = await opened.trading.snapshot?.(opened.tradingAccount);
      if (snapshot !== undefined) {
        venueBook = bookSnapshotOf(snapshot, (opened.trading as { readonly settleCurrency?: string }).settleCurrency);
      }
    } catch {
      venueBook = undefined;
    }
    try {
      if (typeof opened.trading.reconcile === 'function') {
        const result = await opened.trading.reconcile(opened.tradingAccount);
        if (!result.ok) {
          diffs.push({
            driftClass: 'venue-mismatch',
            field: 'venue', local: 'ok', venue: result.message ?? 'mismatch',
          });
        }
      }
      if (typeof opened.trading.openOrders === 'function') {
        externalOrders = await opened.trading.openOrders(opened.tradingAccount);
        const externalIds = new Set(externalOrders.map(idOf).filter((id): id is string => id !== undefined));
        const local = Object.values(snapshot.orders).filter((order) =>
          order.executorId === account.executorId
          && order.accountId === account.accountId
          && OPEN.has(order.status));
        await options.append({
          v: 2,
          type: 'reconcile/snapshot',
          data: {
            executorId: account.executorId,
            accountId: account.accountId,
            source: 'venue',
            orders: externalOrders,
            ...(venueBook === undefined ? {} : {
              positions: venueBook.positions,
              balances: venueBook.balances,
            }),
          },
        });
        for (const order of local) {
          if (!externalIds.has(order.clientOrderId) && (order.venueOrderId === undefined || !externalIds.has(order.venueOrderId))) {
            diffs.push({
              driftClass: 'missing-order',
              field: 'open-order', local: order.clientOrderId, venue: 'missing',
            });
          }
        }
        for (const id of externalIds) {
          if (!local.some((order) => order.clientOrderId === id || order.venueOrderId === id)) {
            diffs.push({ driftClass: 'external-order', field: 'external-order', local: 'missing', venue: id });
          }
        }
      }
    } catch {
      failed += 1;
      await options.append({
        v: 2,
        type: 'reconcile/failed',
        data: {
          reason: 'venue-error', retryable: true,
          executorId: account.executorId, accountId: account.accountId,
        },
      });
      await options.append({ v: 2, type: 'reconcile/finished', data: { driftCount: 0, unresolvedCount: 0 } });
      continue;
    }

    let unresolved = 0;
    let bookWritten = false;
    for (const diff of diffs) {
      drift += 1;
      const driftId = `drift_${String(now())}_${diff.field}_${String(drift)}`;
      const decision: ReconcileDecision = reconcileDecisionOf(policyId, diff.driftClass);
      await options.append({
        v: 2,
        type: 'reconcile/drift',
        data: {
          driftId,
          class: diff.driftClass,
          policyId,
          decision,
          field: diff.field,
          local: diff.local,
          venue: diff.venue,
          severity: decision === 'halt' || decision === 'escalate' ? 'warn' : 'info',
          executorId: account.executorId,
          accountId: account.accountId,
        },
      });
      // halt 也要先让账本等于交易所（spec R3：先 adopt，再拉闸）。
      if (decision === 'adopt' || (decision === 'halt' && diff.driftClass === 'external-order')) {
        await options.append({
          v: 2,
          type: 'order/adopted',
          data: {
            clientOrderId: diff.venue,
            status: 'adopted',
            source: 'external',
            executorId: account.executorId,
            accountId: account.accountId,
          },
        });
        if (venueBook !== undefined && !bookWritten) {
          bookWritten = true;
          await options.append({
            v: 2,
            type: 'book/snapshot',
            data: {
              executorId: account.executorId,
              accountId: account.accountId,
              source: 'venue',
              positions: venueBook.positions,
              balances: venueBook.balances,
            },
          });
        }
      }
      if (decision === 'halt') {
        // 先拉闸再收口：resolved 的 decision 记 halt，总闸由人恢复（spec R3）。
        await options.append({
          v: 2,
          type: 'risk/kill-switch',
          data: { latched: true, reason: `reconcile-halt:${driftId}` },
        });
      }
      const outstanding = decision === 'escalate';
      await options.append({
        v: 2,
        type: 'reconcile/resolved',
        data: {
          driftId,
          decision,
          policyId,
          by: 'policy',
          resultingSeqs: [],
          ...(outstanding ? { outstanding: true } : {}),
        },
      });
      resolved += 1;
      if (outstanding) unresolved += 1;
    }
    await options.append({
      v: 2,
      type: 'reconcile/finished',
      data: {
        driftCount: diffs.length, unresolvedCount: unresolved,
        executorId: account.executorId, accountId: account.accountId,
      },
    });
  }
  return { checked, drift, resolved, failed };
}
