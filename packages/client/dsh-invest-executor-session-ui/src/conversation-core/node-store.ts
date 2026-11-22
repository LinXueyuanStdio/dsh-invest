/** Keyed conversation store with identity-stable per-key sources. */
import type { ExecutorChatNode } from './types.ts';

export interface ExecutorNodeSource {
  getSnapshot(): ExecutorChatNode | undefined;
  subscribe(listener: () => void): () => void;
}

export interface ExecutorNodeStore {
  readonly order: readonly string[];
  get(key: string): ExecutorChatNode | undefined;
  source(key: string): ExecutorNodeSource;
  values(): readonly ExecutorChatNode[];
  replace(nodes: readonly ExecutorChatNode[]): void;
}

/**
 * Keep node identity independent of render order and page prepends. Sources are
 * lazily created and survive removal, so a keyed seat can stay subscribed.
 */
export function createExecutorNodeStore(initial: readonly ExecutorChatNode[] = []): ExecutorNodeStore {
  let byKey = new Map(initial.map((node) => [node.key, node]));
  let order = initial.map((node) => node.key);
  const sources = new Map<string, ExecutorNodeSource>();
  const listeners = new Map<string, Set<() => void>>();

  const source = (key: string): ExecutorNodeSource => {
    const existing = sources.get(key);
    if (existing !== undefined) return existing;
    const created: ExecutorNodeSource = {
      getSnapshot: () => byKey.get(key),
      subscribe(listener) {
        let set = listeners.get(key);
        if (set === undefined) {
          set = new Set();
          listeners.set(key, set);
        }
        set.add(listener);
        return () => {
          set?.delete(listener);
          if (set?.size === 0) listeners.delete(key);
        };
      },
    };
    sources.set(key, created);
    return created;
  };

  return {
    get order() { return order; },
    get: (key) => byKey.get(key),
    source,
    values: () => order.flatMap((key) => {
      const node = byKey.get(key);
      return node === undefined ? [] : [node];
    }),
    replace(nodes) {
      const nextByKey = new Map(nodes.map((node) => [node.key, node]));
      const changed = new Set<string>();
      for (const [key, node] of byKey) if (nextByKey.get(key) !== node) changed.add(key);
      for (const key of nextByKey.keys()) if (!byKey.has(key)) changed.add(key);
      byKey = nextByKey;
      order = nodes.map((node) => node.key);
      for (const key of changed) {
        const set = listeners.get(key);
        if (set === undefined) continue;
        for (const listener of [...set]) listener();
      }
    },
  };
}
