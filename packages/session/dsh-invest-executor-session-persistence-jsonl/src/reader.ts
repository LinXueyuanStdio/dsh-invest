import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  assertEventSequence,
  parseExecutorEvent,
  parseExecutorSessionHeader,
  type ExecutorEvent,
  type ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionSummary,
} from 'dsh-invest-executor-session-persistence';
import { listGenerations, sessionFile } from './paths.ts';
import type { ExecutorSessionWarning } from './types.ts';

export interface LoadedSession {
  readonly header: ExecutorSessionHeader;
  readonly events: readonly ExecutorEvent[];
  readonly validBytes: number;
}

function io(detail: string, cause?: unknown): PersistenceError {
  return new PersistenceError('io', detail, cause === undefined ? undefined : { cause });
}

/** 读取一代 JSONL；只丢弃未换行的最后一行，中间损坏一律拒绝。 */
export async function readSessionLog(
  file: string,
  options: { onWarning?: (warning: ExecutorSessionWarning) => void } = {},
): Promise<LoadedSession> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new PersistenceError('not-found', file);
    throw io(`cannot read ${file}`, error);
  }
  if (text === '') throw io(`session file ${file} is empty`);
  const endsWithNewline = text.endsWith('\n');
  const rawLines = endsWithNewline ? text.slice(0, -1).split('\n') : text.split('\n');
  const headerLine = rawLines[0];
  if (headerLine === undefined || headerLine === '') throw io(`session file ${file} has no header`);

  let lines = rawLines.slice(1);
  let validBytes = Buffer.byteLength(text);
  if (!endsWithNewline) {
    if (rawLines.length === 1) throw io(`session file ${file} has a torn header`);
    lines = rawLines.slice(1, -1);
    const lastNewline = text.lastIndexOf('\n');
    validBytes = Buffer.byteLength(text.slice(0, lastNewline + 1));
    options.onWarning?.({ code: 'torn-tail', file });
  }

  let header: ExecutorSessionHeader;
  try {
    header = parseExecutorSessionHeader(JSON.parse(headerLine) as unknown);
  } catch (error) {
    throw io(`invalid header at ${file}`, error);
  }
  const events: ExecutorEvent[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || line === '') throw io(`empty event line at ${file}:${String(index + 2)}`);
    try {
      events.push(parseExecutorEvent(JSON.parse(line) as unknown));
    } catch (error) {
      throw io(`invalid event at ${file}:${String(index + 2)}`, error);
    }
  }
  try {
    assertEventSequence(events);
  } catch (error) {
    throw io(`invalid event sequence in ${file}`, error);
  }
  return { header, events, validBytes };
}

/** 一次列表扫描的缓存值：文件身份 + 已解析的摘要。 */
export interface SessionSummaryCacheEntry {
  readonly file: string;
  readonly mtimeMs: number;
  readonly size: number;
  readonly summary: ExecutorSessionSummary;
}

/**
 * 只读扫描 project 目录；跳过未物化和坏 session。
 *
 * 策略页每 5 秒调一次 `list()`。以前这里会**把每条会话的整份 JSONL 读一遍**，
 * 只为拿 header 和最后一行的 seq —— 会话越多、日志越长，列表越慢，而且每 5 秒
 * 复制一遍。这里按「最新一代文件的 stat 身份（路径 + mtime + size）」缓存摘要：
 * 文件没动就直接复用，追加或换代才重新解析。缓存只活在这一个 persistence 实例里，
 * 进程重启后第一轮重新扫一次，不落盘。
 */
export async function listSessionSummaries(
  projectDirectory: string,
  options: {
    onWarning?: (warning: ExecutorSessionWarning) => void;
    /** 扫描缓存；缺省不缓存(纯函数/一次性调用)。 */
    readonly cache?: Map<string, SessionSummaryCacheEntry>;
    /** 测试/诊断：真正读了一份日志时回调。 */
    readonly onRead?: (file: string) => void;
  } = {},
): Promise<readonly ExecutorSessionSummary[]> {
  let entries;
  try {
    entries = await readdir(projectDirectory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw io(`cannot read ${projectDirectory}`, error);
  }
  const summaries: ExecutorSessionSummary[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const directory = join(projectDirectory, entry.name);
    seen.add(directory);
    try {
      const generations = await listGenerations(directory);
      const generation = generations.at(-1);
      if (generation === undefined) continue;
      const file = sessionFile(directory, generation);
      let info;
      try {
        info = await stat(file);
      } catch {
        continue;
      }
      const cached = options.cache?.get(directory);
      if (
        cached !== undefined
        && cached.file === file
        && cached.mtimeMs === info.mtimeMs
        && cached.size === info.size
      ) {
        summaries.push(cached.summary);
        continue;
      }
      options.onRead?.(file);
      const loaded = await readSessionLog(file, options);
      const summary: ExecutorSessionSummary = {
        executorSessionId: decodeURIComponent(entry.name),
        createdAt: loaded.header.createdAt,
        lastSeq: loaded.events.at(-1)?.seq ?? 0,
      };
      options.cache?.set(directory, {
        file,
        mtimeMs: info.mtimeMs,
        size: info.size,
        summary,
      });
      summaries.push(summary);
    } catch (error) {
      options.onWarning?.({
        code: 'unreadable-session',
        file: directory,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (options.cache !== undefined) {
    for (const key of options.cache.keys()) {
      if (!seen.has(key)) options.cache.delete(key);
    }
  }
  return summaries.sort((left, right) => left.createdAt - right.createdAt || left.executorSessionId.localeCompare(right.executorSessionId));
}
