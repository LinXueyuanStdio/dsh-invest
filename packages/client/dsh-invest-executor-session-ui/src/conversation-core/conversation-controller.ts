/** Stable conversation projection updated by the page's journal window. */
import type { ActivityEventView, ExecutorTurnView } from 'dsh-invest-executor-api';
import type { ExecutorProjectionInput } from './types.ts';
import { buildExecutorNodes, buildProjectionNodes } from './build-nodes.ts';
import { deriveTurns } from './derive-turns.ts';
import { buildExecutorGroups, type ExecutorGroupSnapshot } from './group-definition.ts';
import { createExecutorNodeStore, type ExecutorNodeStore } from './node-store.ts';
import type { ExecutorConversationSnapshot } from './conversation.ts';
import { checkNodeParity } from './shadow-parity.ts';

export interface ExecutorConversationController {
  snapshot(): ExecutorConversationSnapshot;
  subscribe(listener: () => void): () => void;
  replace(activity: readonly ActivityEventView[], turns: readonly ExecutorTurnView[], projection?: Omit<ExecutorProjectionInput, 'activity'>): void;
}

/** Preserve NodeStore and group identity while activity/turns are replaced. */
export function createConversationController(
  initialActivity: readonly ActivityEventView[] = [],
  initialTurns: readonly ExecutorTurnView[] = [],
): ExecutorConversationController {
  let currentTurns = initialTurns;
  let previousGroups: ExecutorGroupSnapshot['turns'][number]['groups'] = [];
  let currentNodes = buildExecutorNodes({ activity: initialActivity, turns: currentTurns });
  const nodes: ExecutorNodeStore = createExecutorNodeStore(currentNodes);
  let groups = buildExecutorGroups(currentNodes, currentTurns);
  previousGroups = groups.turns.flatMap((turn) => turn.groups);
  let snapshot: ExecutorConversationSnapshot = {
    entries: initialActivity,
    turns: currentTurns,
    nodes,
    groups,
    parityIssues: checkNodeParity(initialActivity, currentNodes, groups.turns),
  };
  const listeners = new Set<() => void>();
  return {
    snapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    replace(activity, turns, projection) {
      currentTurns = deriveTurns(activity, turns.length === 0 ? currentTurns : turns);
      currentNodes = [
        ...buildExecutorNodes({ activity, turns: currentTurns }),
        ...(projection === undefined ? [] : buildProjectionNodes({ ...projection, activity })),
      ];
      nodes.replace(currentNodes);
      groups = buildExecutorGroups(currentNodes, currentTurns, previousGroups);
      previousGroups = groups.turns.flatMap((turn) => turn.groups);
      snapshot = { entries: activity, turns: currentTurns, nodes, groups, parityIssues: checkNodeParity(activity, currentNodes, groups.turns) };
      for (const listener of [...listeners]) listener();
    },
  };
}
