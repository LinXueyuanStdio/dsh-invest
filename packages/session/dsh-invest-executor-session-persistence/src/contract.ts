import type {
  ExecutorEvent,
  ExecutorSessionHeader,
  ExecutorSessionState,
} from 'dsh-invest-executor-session-format';

/** list() 的轻量摘要；state 从日志折叠，列表不再逐条重放。 */
export interface ExecutorSessionSummary {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
  readonly state: ExecutorSessionState;
  readonly updatedAt?: number;
  readonly title?: string;
  readonly agents: readonly string[];
}

/** 读侧需要的标量；打开会话与列表不必再读整份日志。 */
export interface ExecutorSessionStat {
  readonly lastSeq: number;
  readonly state: ExecutorSessionState;
  /** 最后一条事件的 at；没有事件时缺席。 */
  readonly updatedAt?: number;
  /** 最后一条 title/title 的标题。 */
  readonly title?: string;
  /** 仍打开的 agent；header.agents 起手，link 事件增删。 */
  readonly agents: readonly string[];
}

/** 范围读；`fromSeq`/`toSeq` 都是闭区间。 */
export interface ExecutorSessionReadOptions {
  readonly fromSeq?: number;
  readonly toSeq?: number;
  /** 只读指定类型，过滤后再应用 limit。 */
  readonly types?: readonly string[];
  readonly limit?: number;
}

/**
 * 投影检查点。
 *
 * 存储层只认它是一个可 JSON 往返的文档，`snapshot` / `chatBaseline` 是投影层的
 * 不透明状态；`headerDigest` 用来在 header 变化后作废检查点。
 */
export type ExecutorSessionCheckpointKind = 'full' | 'anchor';

export interface ExecutorSessionCheckpoint {
  readonly sessionId: string;
  readonly asOfSeq: number;
  readonly kind: ExecutorSessionCheckpointKind;
  readonly stateVersion: number;
  readonly headerDigest: string;
  readonly snapshot: unknown;
  readonly chatBaseline?: unknown;
}

/** 单个 session 的唯一 in-process writer。 */
export interface ExecutorSessionWriter {
  readonly sessionId: string;
  readonly header: ExecutorSessionHeader;
  append(events: readonly ExecutorEvent[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/** Only diagnostic metadata. No request bodies, account values, responses or credentials. */
export interface ExecutorCall {
  readonly kind: 'agent' | 'strategy';
  readonly caller: string;
  readonly at: number;
  readonly action: string;
  readonly meta: boolean;
  readonly outcome: 'ok' | 'rejected' | 'failed';
  readonly ms: number;
  readonly code?: string;
  readonly argKeys: readonly string[];
  readonly operation?: string;
}

export interface CallMetrics {
  readonly total: number;
  readonly ok: number;
  readonly rejected: number;
  readonly failed: number;
  readonly averageMs: number;
  readonly p95Ms: number;
}

export interface CallStatistics {
  readonly current: CallMetrics;
  readonly previous: CallMetrics;
  readonly actions: readonly {
    readonly action: string;
    readonly calls: number;
    readonly totalMs: number;
    readonly maxMs: number;
  }[];
  readonly buckets: readonly {
    readonly start: number;
    readonly end: number;
    readonly calls: number;
    readonly issues: number;
    readonly totalMs: number;
  }[];
}

export interface ExecutorCallQuery {
  /** Event list only. Matching precedes cursor pagination. */
  readonly search?: string;
  readonly action?: string;
  readonly outcome?: ExecutorCall['outcome'];
  readonly since?: number;
  readonly until?: number;
  readonly participant?: Pick<ExecutorCall, 'kind' | 'caller'>;
  /** Exclusive cursor in this session's call log, unrelated to event.seq. */
  readonly beforeSeq?: number;
  /** Exclusive lower bound for fetching the adjacent newer page. */
  readonly afterSeq?: number;
  readonly limit?: number;
}

export interface ExecutorCallPage {
  /** Outcome totals for the search and action, before outcome or cursor selection. */
  readonly counts?: Pick<CallMetrics, 'total' | 'ok' | 'failed' | 'rejected'>;
  readonly calls: readonly (ExecutorCall & { readonly seq: number })[];
  readonly nextBeforeSeq?: number;
  readonly nextAfterSeq?: number;
}

/** Optional capability for a backend with indexed per-session call history. */
export interface ExecutorCallPersistence {
  appendCall(executorSessionId: string, call: ExecutorCall): Promise<void>;
  readCalls(executorSessionId: string, query: ExecutorCallQuery): Promise<ExecutorCallPage>;
  callStatistics(executorSessionId: string, query: Pick<ExecutorCallQuery, 'participant' | 'since' | 'until'>): Promise<CallStatistics>;
  flushCalls(): void;
  executorForAgent(agentSessionId: string): Promise<string | undefined>;
}

/** 与后端无关的 persistence seam。 */
export interface ExecutorSessionPersistence {
  create(header: ExecutorSessionHeader): Promise<ExecutorSessionWriter>;
  open(sessionId: string): Promise<ExecutorSessionWriter>;
  list(): Promise<readonly ExecutorSessionSummary[]>;
  read(sessionId: string, options?: ExecutorSessionReadOptions): Promise<readonly ExecutorEvent[]>;
  /** 只读 header；列表页投影时用，不抢写锁。 */
  readHeader(sessionId: string): Promise<ExecutorSessionHeader | undefined>;
  /** 最近序号与生命周期状态；不存在时抛 `not-found`。 */
  stat(sessionId: string): Promise<ExecutorSessionStat>;
  /** 最新一条投影检查点；没有或版本不匹配时 undefined。 */
  readCheckpoint(sessionId: string): Promise<ExecutorSessionCheckpoint | undefined>;
  /** 不晚于 `asOfSeq` 的最近一条检查点（full 或 anchor）。 */
  readCheckpointAt(sessionId: string, asOfSeq: number): Promise<ExecutorSessionCheckpoint | undefined>;
  writeCheckpoint(checkpoint: ExecutorSessionCheckpoint): Promise<void>;
}
