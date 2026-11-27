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

/** 一个 session 目录里唯一的日志文件。 */
export function sessionFile(directory: string): string {
  return join(directory, 'session.jsonl');
}
