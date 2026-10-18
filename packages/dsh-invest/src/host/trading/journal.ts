/**
 * Run 目录的 append-only journal profile。
 *
 * `append` 只做三件事：分配 per-kind `seq`、补 `runId/at`、把一行 JSON 交给
 * `FileStore.append`。`FileStore` 的 resolve 就是“已 fsync”，所以订单门可以把
 * 它当成发单前的屏障。读侧容忍最后一行被截断，但不会跳过中间损坏的记录。
 *
 * @module dsh-invest/host/trading/journal
 */

import type { FileStore } from './file-store.ts';

/** 四类事实流水。 */
export type JournalKind = 'events' | 'transactions' | 'positions' | 'audit';

/** 快照名字。 */
export type SnapshotName = 'checkpoint.json' | 'result.json';

/** 一次读的结果。 */
export interface JournalRead {
  readonly records: Array<Record<string, unknown>>;
  readonly lastSeq: number;
  /** 最后一行是不完整 JSON 且文件没有换行结尾。 */
  readonly badTail: boolean;
}

/** Run journal。 */
export interface RunJournal {
  /** 追加一行；resolve 前已 fsync。 */
  append(kind: JournalKind, record: Record<string, unknown>): Promise<number>;
  /** 读一段；坏尾行容忍，中间损坏抛错。 */
  read(kind: JournalKind, fromSeq?: number, limit?: number): Promise<JournalRead>;
  /** 原子替换 checkpoint/result。 */
  replaceSnapshot(name: SnapshotName, value: unknown): Promise<void>;
  /** 读快照；不存在时 undefined。 */
  readSnapshot(name: SnapshotName): Promise<unknown | undefined>;
  /** 写人读日志；不分配 seq。 */
  log(line: string): Promise<void>;
  /** 当前最后序号（不存在时 0）。 */
  lastSeq(kind: JournalKind): Promise<number>;
}

/** 构造参数。 */
export interface RunJournalOptions {
  readonly store: FileStore;
  readonly runId: string;
  /** 相对 store 根目录的 Run 目录；缺省 `runs/<runId>`。 */
  readonly dir?: string;
  readonly now?: () => number;
}

/** 取错误码。 */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** 一行 JSON 解析成对象；非对象视为坏行。 */
function objectOf(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

/** 从一行里读 seq。 */
function seqOf(record: Record<string, unknown>): number | undefined {
  return typeof record.seq === 'number' && Number.isSafeInteger(record.seq) ? record.seq : undefined;
}

/**
 * 造一个 Run journal。
 * @param options - store/runId/时钟。
 * @returns journal。
 */
export function createRunJournal(options: RunJournalOptions): RunJournal {
  const { store, runId } = options;
  const now = options.now ?? (() => Date.now());
  const base = options.dir ?? `runs/${runId}`;
  const seqs = new Map<JournalKind, number>();
  let queue: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  const pathOf = (kind: JournalKind): string => `${base}/${kind}.jsonl`;

  /** 读文件；不存在当空。 */
  async function textOf(path: string): Promise<string | undefined> {
    try {
      return await store.readText(path);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return undefined;
      throw error;
    }
  }

  /** 解析一整份 journal；返回记录、最后 seq、坏尾标记。 */
  function parse(text: string): JournalRead {
    const lines = text.split('\n');
    const ended = text.endsWith('\n');
    if (ended) lines.pop();
    const records: Array<Record<string, unknown>> = [];
    let badTail = false;
    let lastSeq = 0;
    lines.forEach((line, index) => {
      if (line.trim() === '') return;
      const record = objectOf(line);
      if (record === undefined) {
        const isTail = index === lines.length - 1 && !ended;
        if (isTail) {
          badTail = true;
          return;
        }
        throw new Error(`journal corrupt at line ${index + 1}`);
      }
      records.push(record);
      const seq = seqOf(record);
      if (seq !== undefined && seq > lastSeq) lastSeq = seq;
    });
    return { records, lastSeq, badTail };
  }

  /** 惰性拿到某类 journal 的当前 seq。 */
  async function ensureSeq(kind: JournalKind): Promise<number> {
    const cached = seqs.get(kind);
    if (cached !== undefined) return cached;
    const text = await textOf(pathOf(kind));
    const last = text === undefined ? 0 : parse(text).lastSeq;
    seqs.set(kind, last);
    return last;
  }

  return {
    append(kind, record) {
      return enqueue(async () => {
        const seq = (await ensureSeq(kind)) + 1;
        const line = `${JSON.stringify({ ...record, seq, at: now(), runId })}\n`;
        await store.append(pathOf(kind), line);
        seqs.set(kind, seq);
        return seq;
      });
    },

    read(kind, fromSeq = 0, limit) {
      return enqueue(async () => {
        const text = await textOf(pathOf(kind));
        if (text === undefined) return { records: [], lastSeq: 0, badTail: false };
        const parsed = parse(text);
        const filtered = parsed.records.filter((record) => (seqOf(record) ?? 0) >= fromSeq);
        return {
          records: limit === undefined ? filtered : filtered.slice(0, limit),
          lastSeq: parsed.lastSeq,
          badTail: parsed.badTail,
        };
      });
    },

    async replaceSnapshot(name, value) {
      await store.replace(`${base}/${name}`, `${JSON.stringify(value, null, 2)}\n`);
    },

    async readSnapshot(name) {
      const text = await textOf(`${base}/${name}`);
      if (text === undefined) return undefined;
      return JSON.parse(text) as unknown;
    },

    log(line) {
      return store.append(`${base}/run.log`, `${line}\n`);
    },

    async lastSeq(kind) {
      return ensureSeq(kind);
    },
  };
}
