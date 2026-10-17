/**
 * chart.json 的存储:读的降级链 + 原子写 + 上一版备份。
 *
 * 三个决定,都是"坏一次就丢用户数据"的那种:
 *
 * 1. **坏文件永不覆盖**。读不出来时先试 `.bak`,再退回默认文档;主文件原样留着。
 *    覆盖它等于销毁唯一的现场,而用户下次可能只是想让我们读出来。
 * 2. **写入是临时文件 → fsync → rename**。直接写目标文件会在中途失败时留下
 *    半份 JSON,而任何一次崩溃都正好落在那个窗口里。rename 在同一个文件系统内是
 *    原子的,所以读的人只可能看到完整的某一版。
 * 3. **覆盖前先 copyFile 到 `.bak`**。rename 是原子的,但它不可逆:没有备份时
 *    "坏版本被写进去"就无法回滚。
 *
 * 版本不认识(`not-implemented`)**不走**备份链:那不是损坏,是文件比我们新。
 * 把它当损坏处理会静默降级成默认文档,于是下次提交把用户的新版本覆盖掉。
 *
 * @module dsh-invest/host/document/store
 */

import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument } from '../../shared/document.ts';
import { parseDocument } from './shape.ts';

/** 读取结果。`source` 让界面能说清"现在这份是从哪来的"。 */
export type LoadResult =
  | { ok: true; doc: ChartDocument; source: 'file' | 'backup' | 'default' }
  | { ok: false; code: 'not-implemented'; message: string };

/** 提交结果。`stale-revision` 带上当前 revision,调用方据此重读而不是盲目重放。 */
export type CommitResult =
  | { ok: true; revision: number }
  | { ok: false; code: 'stale-revision'; revision: number }
  | { ok: false; code: 'bad-args' | 'not-implemented'; message: string };

/** 文档存储。 */
export interface DocumentStore {
  /** 读文档(必要时落到默认文档或备份)。 */
  load(): Promise<LoadResult>;
  /**
   * 提交一次改动。
   * @param patch - 浅合并的补丁;数组字段整块替换。
   * @param baseRevision - 调用方读到的 revision。
   */
  commit(patch: Partial<ChartDocument>, baseRevision: number): Promise<CommitResult>;
}

/** 依赖注入面(测试显式传目录,不读环境变量)。 */
export interface DocumentStoreOptions {
  /** `chart.json` 的完整路径;备份是同目录的 `${file}.bak`。 */
  readonly file: string;
}

/** 读文件的三种结果。`missing` 与 `unreadable` 必须分开:前者要建默认文档,后者绝不能覆盖。 */
type ReadAttempt =
  | { status: 'ok'; text: string }
  | { status: 'missing' }
  | { status: 'unreadable' };

/** 一个候选文件(主文件或备份)的读取结论。 */
type Candidate =
  | { status: 'doc'; doc: ChartDocument }
  | { status: 'not-implemented'; message: string }
  | { status: 'absent' };

/** 临时文件序号:同一进程内的两次写不会撞名(跨进程由 pid + UUID 分开)。 */
let tempSequence = 0;

/** 取错误码(不引 `NodeJS.ErrnoException`:它是全局类型,而 src 不加载全局 node 类型)。 */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** 读文件,并把"不存在"和"读不出来"分开。 */
async function readAttempt(path: string): Promise<ReadAttempt> {
  try {
    return { status: 'ok', text: await readFile(path, 'utf8') };
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? { status: 'missing' } : { status: 'unreadable' };
  }
}

/** JSON 语法失败的哨兵:`JSON.parse` 不可能返回 `undefined`。 */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** 读一个候选文件并校验。备份链只关心"能不能用",所以失败一律折成 `absent`。 */
async function readCandidate(path: string): Promise<Candidate> {
  const attempt = await readAttempt(path);
  if (attempt.status !== 'ok') return { status: 'absent' };
  const parsed = parseDocument(parseJson(attempt.text));
  if (parsed.ok) return { status: 'doc', doc: parsed.doc };
  if (parsed.code === 'not-implemented') {
    return { status: 'not-implemented', message: parsed.message };
  }
  return { status: 'absent' };
}

/**
 * 默认可文档。
 *
 * 每次给一份新的:默认文档是共享常量,把它交出去之后任何一次原地修改(数组 push)
 * 都会污染下一个工作区的"默认值"。
 */
function defaultDocument(): ChartDocument {
  return {
    ...DEFAULT_CHART_DOCUMENT,
    view: { ...DEFAULT_CHART_DOCUMENT.view },
    studies: [],
    drawings: [],
    reports: [],
  };
}

/** 同目录的唯一临时文件名(rename 必须同文件系统,所以不能放 os.tmpdir)。 */
function tempPathFor(target: string): string {
  tempSequence += 1;
  return join(
    dirname(target),
    `.${basename(target)}.${process.pid}.${tempSequence}.${randomUUID()}.tmp`,
  );
}

/** 把内容写进临时文件并 fsync —— 数据真正落到盘上之后才允许 rename。 */
async function writeTemp(path: string, text: string): Promise<void> {
  const handle = await open(path, 'w');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** 把当前目标拷成备份;"没有上一版"不是错误。 */
async function copyPrevious(target: string, backup: string): Promise<void> {
  try {
    await copyFile(target, backup);
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') throw error;
  }
}

/**
 * 尽力同步目录项。
 *
 * rename 之后目录项是否落盘由文件系统决定;不同步的话断电可能看到"旧目录项"。
 * 有的平台/文件系统直接拒绝同步目录,那种失败不改变已经完成的 rename,所以吞掉。
 */
async function syncDirectory(directory: string): Promise<void> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(directory, 'r');
    await handle.sync();
  } catch {
    /* 见上:同步目录是尽力而为 */
  } finally {
    await handle?.close();
  }
}

/**
 * 原子替换目标文件:写临时文件 → fsync → 备份上一版 → rename。
 * 任何一步失败都删掉临时文件并把异常抛给调用方(路由会把它们翻成 500),
 * 绝不留下半份 `chart.json`。
 */
async function writeAtomic(target: string, backup: string, doc: ChartDocument): Promise<void> {
  const temp = tempPathFor(target);
  try {
    await writeTemp(temp, `${JSON.stringify(doc, null, 2)}\n`);
    await copyPrevious(target, backup);
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
  await syncDirectory(dirname(target));
}

/** 浅合并一次补丁。数组字段(studies/drawings/reports)因此整块替换。 */
function mergeDocument(current: ChartDocument, patch: Partial<ChartDocument>): ChartDocument {
  return {
    ...current,
    ...patch,
    // 版本与 revision 只能由 store 决定:让 patch 带这两个字段就等于允许调用方
    // 把文件写成自己的下一个版本号,或者写成一个我们自己都不认识的 schemaVersion。
    schemaVersion: current.schemaVersion,
    revision: current.revision + 1,
  };
}

/**
 * 造一个文档存储。
 * @param options - `{ file }`,即 `chart.json` 的完整路径。
 * @returns 存储。
 */
export function createDocumentStore(options: DocumentStoreOptions): DocumentStore {
  const { file } = options;
  const backup = `${file}.bak`;
  /** 上一次读/写成功后的文档;提交在它上面合并,不必每次重读。 */
  let memory: ChartDocument | undefined;
  /**
   * 提交队列的链尾。
   *
   * 读内存 → 比对 revision → 合并 → 落盘之间不能有第二次提交插进来,否则两个提交
   * 会读到同一个 revision,于是都通过比对、都用 `current + 1`,后写的静默盖掉先写的。
   * 链上挂的是「已完成」而不是「结果」:一次写盘失败不该让后面的提交全部跟着 reject,
   * 但它的顺序位置必须保留(那一次没写,内存也没前进)。
   */
  let queue: Promise<unknown> = Promise.resolve();

  /** 把一次提交挂到链尾。 */
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  const load = async (): Promise<LoadResult> => {
    // 父目录不存在时先建:不是错误,是"第一次用这个工作区"。
    await mkdir(dirname(file), { recursive: true });
    const attempt = await readAttempt(file);
    if (attempt.status === 'ok') {
      const parsed = parseDocument(parseJson(attempt.text));
      if (parsed.ok) {
        memory = parsed.doc;
        return { ok: true, doc: parsed.doc, source: 'file' };
      }
      if (parsed.code === 'not-implemented') {
        // 版本比我们新:这不是损坏,不去翻备份(否则会静默降级并覆盖掉它)。
        return { ok: false, code: 'not-implemented', message: parsed.message };
      }
    }
    if (attempt.status === 'missing') {
      const fresh = defaultDocument();
      await writeAtomic(file, backup, fresh);
      memory = fresh;
      return { ok: true, doc: fresh, source: 'default' };
    }
    // 到这里:文件在,但读不出来或形状不对。**不覆盖它**,先看备份。
    const restored = await readCandidate(backup);
    if (restored.status === 'doc') {
      memory = restored.doc;
      return { ok: true, doc: restored.doc, source: 'backup' };
    }
    if (restored.status === 'not-implemented') {
      return { ok: false, code: 'not-implemented', message: restored.message };
    }
    const fresh = defaultDocument();
    memory = fresh;
    return { ok: true, doc: fresh, source: 'default' };
  };

  /** 拿到当前文档:先读一次,之后用内存里的那一份。 */
  const current = async (): Promise<LoadResult> => {
    if (memory !== undefined) return { ok: true, doc: memory, source: 'file' };
    return load();
  };

  return {
    load,
    commit(patch, baseRevision) {
      return enqueue(async () => {
        const loaded = await current();
        if (!loaded.ok) {
          return { ok: false, code: 'not-implemented', message: loaded.message };
        }
        // 过期就**不合并、不重放**:patch 是基于旧文档算出来的,套到新文档上会把
        // 别人刚写进去的字段改回旧值。重读再决定是调用方的事。
        if (baseRevision !== loaded.doc.revision) {
          return { ok: false, code: 'stale-revision', revision: loaded.doc.revision };
        }
        const next = mergeDocument(loaded.doc, patch);
        const parsed = parseDocument(next);
        if (!parsed.ok) {
          // 校验的是**合并后**的文档,不是 patch:只有 patch 时,把必填字段覆盖成
          // `undefined` 会逃过检查,而它落盘后会让下次 load 直接失败。
          return { ok: false, code: 'bad-args', message: parsed.message };
        }
        await writeAtomic(file, backup, parsed.doc);
        // 只有写成功才推进内存:失败的提交不能消耗一个 revision,否则重试会莫名 stale。
        memory = parsed.doc;
        return { ok: true, revision: parsed.doc.revision };
      });
    },
  };
}
