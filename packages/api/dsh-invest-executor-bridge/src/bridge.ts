import type { ActionCall, ActionListing, ActionTarget, ComposeExecutor, InboxItem } from 'dsh-invest-executor';

export type BridgeErrorCode = 'missing-target' | 'foreign-target' | 'unknown-action' | 'bad-admission' | 'rejected' | 'closed';

export type BridgeResult =
  | { readonly ok: true; readonly actionId: string; readonly status: 'queued' }
  | { readonly ok: false; readonly code: BridgeErrorCode; readonly message: string };

export interface ExecutorBridge {
  listActions(): readonly ActionListing[];
  submit(call: ActionCall): Promise<BridgeResult>;
  inbox(): readonly InboxItem[];
}

function freezeTarget(target: ActionTarget): ActionTarget {
  return Object.freeze({ ...target });
}

function freezeListing(listing: ActionListing): ActionListing {
  return Object.freeze({ ...listing, target: freezeTarget(listing.target) });
}

/** 唯一外部适配器；只读 compose 聚合面，不触碰 executor 内部。 */
export function createExecutorBridge(compose: ComposeExecutor): ExecutorBridge {
  return {
    listActions() {
      return Object.freeze(compose.actions().map(freezeListing));
    },
    async submit(_call) {
      return { ok: false, code: 'missing-target', message: 'target is required' };
    },
    inbox() {
      return Object.freeze([]);
    },
  };
}
