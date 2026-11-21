import type { ExecutorEvent } from 'dsh-invest-executor-session-format';

export interface Projection<T> {
  initialState(): T;
  apply(state: T, event: ExecutorEvent): T;
}

export interface ProjectionRegistry {
  register<T>(name: string, projection: Projection<T>): () => void;
  list(): readonly string[];
}

export class ProjectionError extends Error {
  readonly code: 'duplicate' | 'unknown';

  constructor(code: 'duplicate' | 'unknown', detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ProjectionError';
    this.code = code;
  }
}

/** 保持注册顺序；duplicate 立即抛错，disposer 只删除同一个实例。 */
export function createProjectionRegistry(): ProjectionRegistry {
  const map = new Map<string, Projection<unknown>>();
  return {
    register<T>(name: string, projection: Projection<T>): () => void {
      if (map.has(name)) throw new ProjectionError('duplicate', `projection "${name}" is already registered`);
      map.set(name, projection as Projection<unknown>);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (map.get(name) === (projection as Projection<unknown>)) map.delete(name);
      };
    },
    list() {
      return [...map.keys()];
    },
  };
}

/** 单次有序 fold，不修改输入。 */
export function foldEvents<T>(projection: Projection<T>, events: readonly ExecutorEvent[]): T {
  let state = projection.initialState();
  for (const event of events) state = projection.apply(state, event);
  return state;
}
