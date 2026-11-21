import { readFile, readdir } from 'node:fs/promises';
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

/** 只读扫描 project 目录；跳过未物化和坏 session。 */
export async function listSessionSummaries(
  projectDirectory: string,
  options: { onWarning?: (warning: ExecutorSessionWarning) => void } = {},
): Promise<readonly ExecutorSessionSummary[]> {
  let entries;
  try {
    entries = await readdir(projectDirectory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw io(`cannot read ${projectDirectory}`, error);
  }
  const summaries: ExecutorSessionSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const directory = join(projectDirectory, entry.name);
    try {
      const generations = await listGenerations(directory);
      const generation = generations.at(-1);
      if (generation === undefined) continue;
      const loaded = await readSessionLog(sessionFile(directory, generation), options);
      const executorSessionId = decodeURIComponent(entry.name);
      summaries.push({
        executorSessionId,
        createdAt: loaded.header.createdAt,
        lastSeq: loaded.events.at(-1)?.seq ?? 0,
      });
    } catch (error) {
      options.onWarning?.({
        code: 'unreadable-session',
        file: directory,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return summaries.sort((left, right) => left.createdAt - right.createdAt || left.executorSessionId.localeCompare(right.executorSessionId));
}
