import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';

/** list() 的轻量摘要；与 header 同名。 */
export interface ExecutorSessionSummary {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
}

/** 单个 session 的唯一 in-process writer。 */
export interface ExecutorSessionWriter {
  readonly sessionId: string;
  readonly header: ExecutorSessionHeader;
  append(events: readonly ExecutorEvent[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/** 与后端无关的 persistence seam。 */
export interface ExecutorSessionPersistence {
  create(header: ExecutorSessionHeader): Promise<ExecutorSessionWriter>;
  open(sessionId: string): Promise<ExecutorSessionWriter>;
  list(): Promise<readonly ExecutorSessionSummary[]>;
  read(sessionId: string): Promise<readonly ExecutorEvent[]>;
  /** 只读 header；列表页投影时用，不抢写锁。 */
  readHeader?(sessionId: string): Promise<ExecutorSessionHeader | undefined>;
}
