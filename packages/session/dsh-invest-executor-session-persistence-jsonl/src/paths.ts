import { readdir } from 'node:fs/promises';
import { isAbsolute, join, resolve, sep } from 'node:path';

export type SessionPathErrorCode = 'invalid-root' | 'invalid-id' | 'invalid-generation' | 'escape';

export class SessionPathError extends Error {
  readonly code: SessionPathErrorCode;

  constructor(code: SessionPathErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'SessionPathError';
    this.code = code;
  }
}

/** 把任意 id 编码成单个安全路径段；encodeURIComponent 是单射的。 */
export function encodePathSegment(value: string): string {
  return encodeURIComponent(value);
}

function idOk(id: string): boolean {
  return id !== '' && !id.includes('/') && !id.includes('\\') && !id.includes('\u0000') && !id.includes('..');
}

/** `<root>/--<project>--`，或 `<root>/_no-cwd`。 */
export function projectDirectory(root: string, project: string | null): string {
  if (!isAbsolute(root)) throw new SessionPathError('invalid-root', root);
  let projectSegment = '_no-cwd';
  if (project !== null) {
    if (project === '' || project.includes('\u0000') || project.includes('..')) {
      throw new SessionPathError('invalid-id', project);
    }
    projectSegment = `--${encodePathSegment(project)}--`;
  }
  return join(resolve(root), projectSegment);
}

/** `<root>/--<project>--/<encoded id>`，或 `<root>/_no-cwd/<encoded id>`。 */
export function sessionDirectory(root: string, project: string | null, executorSessionId: string): string {
  if (!idOk(executorSessionId)) throw new SessionPathError('invalid-id', executorSessionId);
  const base = projectDirectory(root, project);
  const directory = join(base, encodePathSegment(executorSessionId));
  const prefix = base.endsWith(sep) ? base : base + sep;
  if (!directory.startsWith(prefix)) throw new SessionPathError('escape', directory);
  return directory;
}

/** session 的某一代 JSONL 文件。 */
export function sessionFile(directory: string, generation: number): string {
  if (!Number.isSafeInteger(generation) || generation <= 0) {
    throw new SessionPathError('invalid-generation', String(generation));
  }
  return join(directory, `session.v${String(generation)}.jsonl`);
}

/** 只识别 session.vN.jsonl；缺失目录返回空。 */
export async function listGenerations(directory: string): Promise<number[]> {
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const generations: number[] = [];
  for (const entry of entries) {
    const match = /^session\.v(\d+)\.jsonl$/.exec(entry);
    if (match === null) continue;
    const generation = Number(match[1]);
    if (Number.isSafeInteger(generation) && generation > 0) generations.push(generation);
  }
  return generations.sort((left, right) => left - right);
}
