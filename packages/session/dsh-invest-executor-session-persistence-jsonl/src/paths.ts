import { join, resolve, sep } from 'node:path';

export type SessionPathErrorCode = 'invalid-root' | 'invalid-id' | 'escape';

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

/**
 * 分层化之前的分组目录名。从 DSH agent session 抄来的：那份库的 root 是全局的，
 * 按会话 cwd 分组，没有 cwd 就落 `_no-cwd`；executor 的 root 已经是工作区级，
 * 这一层永远只有一个值，所以只留作迁移来源。
 */
export const LEGACY_PROJECT_SEGMENT = '_no-cwd';

/** 会话根；`root` 必须是绝对路径。 */
export function sessionRoot(root: string): string {
  if (!root.startsWith('/')) throw new SessionPathError('invalid-root', root);
  return resolve(root);
}

/** `<root>/<encoded id>`。 */
export function sessionDirectory(root: string, sessionId: string): string {
  if (!idOk(sessionId)) throw new SessionPathError('invalid-id', sessionId);
  const base = sessionRoot(root);
  const directory = join(base, encodePathSegment(sessionId));
  const prefix = base.endsWith(sep) ? base : base + sep;
  if (!directory.startsWith(prefix)) throw new SessionPathError('escape', directory);
  return directory;
}

/** `<root>/_no-cwd`：分层化之前的分组目录。 */
export function legacyProjectDirectory(root: string): string {
  return join(sessionRoot(root), LEGACY_PROJECT_SEGMENT);
}

/** 一个 session 目录里唯一的日志文件。 */
export function sessionFile(directory: string): string {
  return join(directory, 'session.jsonl');
}
