import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';

/** 持久化层的封闭错误码。 */
export type PersistenceErrorCode = 'not-found' | 'closed' | 'duplicate' | 'io';

/** 所有 store/writer 失败都落在这个类型上。 */
export class PersistenceError extends Error {
  readonly code: PersistenceErrorCode;

  constructor(code: PersistenceErrorCode, detail?: string, options?: ErrorOptions) {
    super(detail === undefined || detail === '' ? code : `${code}: ${detail}`, options);
    this.name = 'PersistenceError';
    this.code = code;
  }
}

/** list() 的轻量摘要；不需要打开 writer。 */
export interface ExecutorSessionSummary {
  readonly executorSessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
}

/** 单个 session 的唯一 in-process writer。 */
export interface ExecutorSessionWriter {
  readonly executorSessionId: string;
  readonly header: ExecutorSessionHeader;
  append(events: readonly ExecutorEvent[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/** 与后端无关的 persistence seam。 */
export interface ExecutorSessionPersistence {
  create(header: ExecutorSessionHeader): Promise<ExecutorSessionWriter>;
  open(executorSessionId: string): Promise<ExecutorSessionWriter>;
  list(): Promise<readonly ExecutorSessionSummary[]>;
  read(executorSessionId: string): Promise<readonly ExecutorEvent[]>;
  /** 只读 header；列表页投影 mode/risk/账户归属时用，不抢写锁。 */
  readHeader?(executorSessionId: string): Promise<ExecutorSessionHeader | undefined>;
}
