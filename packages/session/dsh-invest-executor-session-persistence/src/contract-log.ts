import type { ExecutorEventLog, ExecutorSessionHeaderLog } from 'dsh-invest-executor-session-format';

/** list() 的轻量摘要；v2 用 sessionId，与 header 同名。 */
export interface ExecutorSessionSummaryLog {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
}

/** 单个 v2 session 的唯一 in-process writer。 */
export interface ExecutorSessionWriterLog {
  readonly sessionId: string;
  readonly header: ExecutorSessionHeaderLog;
  append(events: readonly ExecutorEventLog[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/** 与后端无关的 v2 persistence seam；错误码沿用 v1 的 PersistenceErrorCode。 */
export interface ExecutorSessionPersistenceLog {
  create(header: ExecutorSessionHeaderLog): Promise<ExecutorSessionWriterLog>;
  open(sessionId: string): Promise<ExecutorSessionWriterLog>;
  list(): Promise<readonly ExecutorSessionSummaryLog[]>;
  read(sessionId: string): Promise<readonly ExecutorEventLog[]>;
  /** 只读 header；列表页投影时用，不抢写锁。 */
  readHeader?(sessionId: string): Promise<ExecutorSessionHeaderLog | undefined>;
}
