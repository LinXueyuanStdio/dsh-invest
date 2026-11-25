import type { ExecutorEventV2, ExecutorSessionHeaderV2 } from 'dsh-invest-executor-session-format';

/** list() 的轻量摘要；v2 用 sessionId，与 header 同名。 */
export interface ExecutorSessionSummaryV2 {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
}

/** 单个 v2 session 的唯一 in-process writer。 */
export interface ExecutorSessionWriterV2 {
  readonly sessionId: string;
  readonly header: ExecutorSessionHeaderV2;
  append(events: readonly ExecutorEventV2[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/** 与后端无关的 v2 persistence seam；错误码沿用 v1 的 PersistenceErrorCode。 */
export interface ExecutorSessionPersistenceV2 {
  create(header: ExecutorSessionHeaderV2): Promise<ExecutorSessionWriterV2>;
  open(sessionId: string): Promise<ExecutorSessionWriterV2>;
  list(): Promise<readonly ExecutorSessionSummaryV2[]>;
  read(sessionId: string): Promise<readonly ExecutorEventV2[]>;
  /** 只读 header；列表页投影时用，不抢写锁。 */
  readHeader?(sessionId: string): Promise<ExecutorSessionHeaderV2 | undefined>;
}
