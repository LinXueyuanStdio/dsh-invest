import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import type {
  ActionCall,
  ActionDescriptor,
  ActionListing,
  ActionTarget,
  ApprovalStamp,
  ClaimableAdmission,
  ComposeError as ComposeErrorType,
  Executor,
  ExecutorReceipt,
  ExecutorSummary,
  InboxItem,
  PendingExecutorEvent,
} from './contract.ts';
import { ComposeError } from './contract.ts';
import { ActionSetError, mergeActionSets } from './action-set.ts';
import { restoreInboxItems } from './executor-inbox.ts';

export interface OwnAction {
  readonly descriptor: ActionDescriptor;
  execute(call: ActionCall): Promise<{ status: 'accepted' | 'rejected'; data?: unknown }> | { status: 'accepted' | 'rejected'; data?: unknown };
}

export type OwnActionResult = { status: 'accepted' | 'rejected'; data?: unknown };

export interface ComposeExecutorOptions {
  readonly ownActions: readonly OwnAction[];
  readonly executors: readonly Executor[];
  readonly append: (event: PendingExecutorEvent) => Promise<void>;
  readonly restore?: readonly ProjectedInboxItem[];
  readonly now?: () => number;
}

export interface ComposeExecutor {
  ownActions(): readonly ActionDescriptor[];
  actions(): readonly ActionListing[];
  executors(): readonly ExecutorSummary[];
  executorOf(target: ActionTarget): Executor | undefined;
  inbox(): readonly InboxItem[];
  claim(admission: ClaimableAdmission): readonly InboxItem[];
  submit(call: ActionCall): Promise<{ actionId: string; status: 'queued' }>;
  runOwn(call: ActionCall): Promise<OwnActionResult>;
  recordResult(actionId: string, receipt: ExecutorReceipt, approval?: ApprovalStamp): Promise<void>;
  append(event: PendingExecutorEvent): Promise<void>;
  close(): Promise<void>;
}

function freezeTarget(target: ActionTarget): ActionTarget {
  return Object.freeze({ ...target });
}

function freezeListing(listing: ActionListing): ActionListing {
  return Object.freeze({ ...listing, target: freezeTarget(listing.target) });
}

function freezeItem(item: InboxItem): InboxItem {
  return Object.freeze({ ...item, target: freezeTarget(item.target) });
}

function asComposeError(error: ActionSetError): ComposeError {
  return new ComposeError(error.code, error.message);
}

export function createComposeExecutor(options: ComposeExecutorOptions): ComposeExecutor {
  if (options.executors.length === 0) throw new ComposeError('invalid-composition', 'at least one executor is required');
  const executorIds = new Set<string>();
  const accountIds = new Set<string>();
  for (const executor of options.executors) {
    if (executorIds.has(executor.executorId)) throw new ComposeError('invalid-composition', `duplicate executor ${executor.executorId}`);
    if (accountIds.has(executor.account.accountId)) throw new ComposeError('invalid-composition', `duplicate account ${executor.account.accountId}`);
    executorIds.add(executor.executorId);
    accountIds.add(executor.account.accountId);
  }
  const ownNames = new Set<string>();
  for (const action of options.ownActions) {
    if (ownNames.has(action.descriptor.name)) throw new ComposeError('duplicate', action.descriptor.name);
    ownNames.add(action.descriptor.name);
  }
  let catalog: readonly ActionListing[];
  try {
    catalog = mergeActionSets(options.ownActions.map((action) => action.descriptor), options.executors);
  } catch (error) {
    if (error instanceof ActionSetError) throw asComposeError(error);
    throw error;
  }
  const byId = new Map(options.executors.map((executor) => [executor.executorId, executor]));
  const ownHandlers = new Map(options.ownActions.map((action) => [action.descriptor.name, action]));
  const composeItems: InboxItem[] = [...restoreInboxItems(options.restore ?? [], { kind: 'compose' })];
  const idle: { status: 'accepted' | 'rejected'; data?: unknown } = { status: 'accepted' };

  return {
    ownActions() {
      return Object.freeze(options.ownActions.map((action) => action.descriptor));
    },
    actions() {
      return Object.freeze(catalog.map(freezeListing));
    },
    executors() {
      return options.executors.map((executor) => ({
        executorId: executor.executorId,
        pluginId: executor.pluginId,
        kind: executor.kind,
        mode: executor.account.mode,
        accountId: executor.account.accountId,
        venue: executor.account.venue,
        health: executor.health ?? 'ok',
      }));
    },
    executorOf(target) {
      if (target.kind !== 'executor') return undefined;
      const executor = byId.get(target.executorId);
      return executor?.account.accountId === target.accountId ? executor : undefined;
    },
    inbox() {
      const items = [
        ...composeItems,
        ...options.executors.flatMap((executor) => executor.inbox()),
      ].map(freezeItem);
      return Object.freeze(items);
    },
    claim(_admission) {
      return Object.freeze([]);
    },
    async submit(call) {
      return { actionId: call.actionId, status: 'queued' };
    },
    async runOwn(call) {
      const action = ownHandlers.get(call.name);
      if (action === undefined) throw new ComposeError('unknown-action', call.name);
      return await action.execute(call);
    },
    async recordResult(_actionId, _receipt, _approval) {},
    async append(event) {
      await options.append(event);
    },
    async close() {
      await Promise.all(options.executors.map((executor) => executor.close()));
    },
  };
}

export function actionCallOf(item: InboxItem): ActionCall {
  return {
    actionId: item.actionId,
    name: item.name,
    actor: item.actor,
    admission: item.admission,
    target: item.target,
    args: item.args,
    ...(item.rationale === undefined ? {} : { rationale: item.rationale }),
  };
}
