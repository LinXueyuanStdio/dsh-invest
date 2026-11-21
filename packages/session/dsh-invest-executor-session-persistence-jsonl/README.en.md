# dsh-invest-executor-session-persistence-jsonl

[中文](README.md) | English

The on-disk backend for executor sessions: one append-only `session.vN.jsonl` per session (the header occupies the first line) plus an exclusive `session.lock`, implementing `ExecutorSessionPersistence` from [`dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence). The `dsh-invest` core host-side trading service is its caller. It is a `private: true` workspace-internal library: not published, not a Cordis plugin, with no profile mount row.

## Responsibility

It owns every fact on the filesystem side: the root / project / session path layout and escaping, the `session.vN.jsonl` generation scan and highest-generation selection, cross-process exclusion through `session.lock` with stale-lock reclamation, materialization on first `append` / `flush` (header + batch + fsync), dropping a torn tail and truncating it during `open`, and the read-only `list()` scan.

It owns none of this: the event envelope and payload rules (`dsh-invest-executor-session-format` validates the header, envelope and `seq`; this package deliberately does **not** call the payload guards, so a stricter guard can never make historical logs unreadable), the interfaces and error vocabulary (`dsh-invest-executor-session-persistence`), projections and folds, or the value of the root (the caller supplies an absolute path). Beyond `session.vN.jsonl` and `session.lock` it writes nothing: no checkpoint, CSV, sidecar, or index.

Failures come in two kinds. Fatal ones are always `PersistenceError`, using only the four codes `not-found` / `closed` / `duplicate` / `io`; `SessionPathError` is thrown only when calling the `paths.ts` helpers directly, and the four backend methods fold it into `io`. The one exception is `create(header)`: it first runs the format package's `parseExecutorSessionHeader`, so an invalid header surfaces as `SessionFormatError`, propagated unchanged rather than folded into `PersistenceError`. Non-fatal ones go through the `onWarning` callback: `torn-tail` (an unterminated last line was dropped) and `unreadable-session` (`list()` hit a broken session, skipped it, and left the rest alone).

## Place in the dependency graph

| Direction | Package | Notes |
|---|---|---|
| Upstream | [`dsh-invest-executor-session-format`](../dsh-invest-executor-session-format) | Value imports `parseExecutorSessionHeader`, `parseExecutorEvent`, `assertEventSequence`; types `ExecutorSessionHeader` / `ExecutorEvent` |
| Upstream | [`dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence) | Implements `ExecutorSessionPersistence` / `ExecutorSessionWriter`, reports through `PersistenceError`, returns `ExecutorSessionSummary` |
| Downstream | `dsh-invest` core (`packages/dsh-invest/src/index.ts`) | The host-side trading service and the legacy-session migrator both persist through it; the core chooses the root and passes `project: null` |
| Downstream | Other backends | This is one implementation of the persistence contract; `tests/contract.spec.ts` proves it with the `./testing` suite |

Two import rules: downstream code always imports by package name, `exports` declares only `"."`, and nobody deep-imports `src/*`; this package imports neither the core, React, projections, nor any provider — the core imports this package (`createJsonlExecutorSessionPersistence` in `packages/dsh-invest/src/index.ts`), so the reverse edge would be a cycle. Its only runtime dependencies are two workspace packages; the rest is Node built-ins (`node:fs/promises`, `node:path`, `node:os`, `node:crypto`).

## Public surface

`"."` (`src/index.ts` → `types.ts` + `paths.ts` + `lock.ts` + `jsonl.ts` + `reader.ts`):

```ts
export type SessionPathErrorCode = 'invalid-root' | 'invalid-id' | 'invalid-generation' | 'escape';

export class SessionPathError extends Error {
  readonly code: SessionPathErrorCode;
  constructor(code: SessionPathErrorCode, detail: string);
}

export function encodePathSegment(value: string): string;
export function projectDirectory(root: string, project: string | null): string;
export function sessionDirectory(root: string, project: string | null, executorSessionId: string): string;
export function sessionFile(directory: string, generation: number): string;
export function listGenerations(directory: string): Promise<number[]>;

export interface SessionLock {
  readonly path: string;
  release(): Promise<void>;
}
export function acquireSessionLock(directory: string): Promise<SessionLock>;

export interface ExecutorSessionWarning {
  readonly code: 'torn-tail' | 'unreadable-session';
  readonly file: string;
  readonly detail?: string;
}
export type WarningSink = (warning: ExecutorSessionWarning) => void;

export interface LoadedSession {
  readonly header: ExecutorSessionHeader;
  readonly events: readonly ExecutorEvent[];
  readonly validBytes: number;
}
export function readSessionLog(
  file: string,
  options?: { onWarning?: (warning: ExecutorSessionWarning) => void },
): Promise<LoadedSession>;
export function listSessionSummaries(
  projectDirectory: string,
  options?: { onWarning?: (warning: ExecutorSessionWarning) => void },
): Promise<readonly ExecutorSessionSummary[]>;

export interface JsonlExecutorSessionPersistenceOptions {
  root: string;
  project: string | null;
  onWarning?: WarningSink;
}
export function createJsonlExecutorSessionPersistence(
  options: JsonlExecutorSessionPersistenceOptions,
): ExecutorSessionPersistence;
```

`ExecutorSessionHeader` / `ExecutorEvent` come from the format package and `ExecutorSessionSummary` / `ExecutorSessionPersistence` from the persistence package; this package re-exports only its own symbols, never those types.

## Usage

```ts
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';

const root = await mkdtemp(join(tmpdir(), 'executor-jsonl-'));
const persistence = createJsonlExecutorSessionPersistence({
  root,
  project: 'p',
  onWarning: (warning) => console.warn(warning.code, warning.file),
});

const writer = await persistence.create(sampleHeader('es_1'));
// Only the directory and session.lock exist now; session.v1.jsonl does not yet.
await writer.append([{ seq: 1, time: 1762596180001, type: 'order/ack', data: {} }]);

await writer.flush();
expect(await persistence.list()).toEqual([
  { executorSessionId: 'es_1', createdAt: 1762596180000, lastSeq: 1 },
]);
expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
await writer.close(); // releases the lock; only now can a writer be reacquired

const reopened = await persistence.open('es_1');
await reopened.append([{ seq: 2, time: 1762596180002, type: 'order/ack', data: {} }]);
await reopened.close();
```

`seq` is the caller's: a new session starts at `1`, a reopened one continues at the log tail's `seq + 1`, and every batch must be contiguous. To prove your own backend against the same bar:

```ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeExecutorSessionPersistenceContract } from 'dsh-invest-executor-session-persistence/testing';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';

describeExecutorSessionPersistenceContract({
  label: 'jsonl',
  setup: async () => {
    const root = await mkdtemp(join(tmpdir(), 'executor-contract-'));
    return {
      persistence: createJsonlExecutorSessionPersistence({ root, project: 'p' }),
      dispose: async () => {
        await rm(root, { recursive: true, force: true });
      },
    };
  },
});
```

## Invariants

- **The header is an immutable first line.** It is written exactly once, on first materialization, and no code rewrites it afterwards. `create()` and `append([])` write zero bytes (`create()` only makes the directory and the lock), and `close()` on a never-materialized session must leave no `session.v1.jsonl`.
- **Contiguous seq, validated before writing.** `append` requires the whole batch to start at the current tail +1 and increase by one; otherwise it rejects `duplicate` without touching the file, and a later contiguous batch still succeeds. Rolling back relies on the `sizeBefore` recorded before the write: `unlink` when it is `0`, `truncate` back otherwise.
- **Durability happens before resolve.** Both `append` and `flush` call `fsync` before resolving. `flush` is a barrier and materializes a header-only session (`read` yields `[]`, `list` yields `lastSeq: 0`).
- **One writer, enforced by a lock file.** `session.lock` is created with `open(path, 'wx')` and holds `{ token, pid, host, createdAt }`. A lock from this host, with a parseable record and a dead pid, is reclaimed once; a foreign host, a corrupt record, or a live pid always rejects `duplicate`.
- **A torn tail drops only the final line.** The sole criterion is "the file does not end with `\n`": that last line is dropped and `torn-tail` is reported. A corrupt middle line, a complete-but-invalid final line, or a `seq` gap is `io` — never skip a bad line and continue. While holding the lock, `open` truncates the file to `validBytes` before allowing the next `append`.
- **Paths cannot escape the root.** The root must be absolute; an id is first rejected if it is empty or contains `/`, `\`, NUL, or `..`, then percent-encoded into a single segment. `project === null` maps to `_no-cwd`, otherwise to `--<encoded>--`, and the resolved path must stay under `resolve(root) + sep`.
- **Reads take no lock.** `read()` / `list()` never create a writer, a directory, or a file. `list()` skips unmaterialized sessions and reports a broken one as `unreadable-session` without sinking the others; results sort by `createdAt` ascending, then by id via `localeCompare`.
- **Generations are selected numerically.** With several in one directory the reader picks `v10`, not `v2`, and never mutates an older generation. `create()` rejects `duplicate` when the directory already has any generation, and always starts at v1.
- **`read()` returns copies.** Events are returned through `structuredClone`, so mutating the result cannot affect the next read.

## Known limitations and deferred work

- **Generations never roll over on their own.** There is no rollover / compaction / compression API and `create()` always writes v1. A `v2+` file can only arrive from an external writer in the same directory; the read side then correctly selects the highest one.
- **The lock is neither `flock` nor a Windows named semaphore.** It is a real `session.lock` file, so a created-but-unmaterialized session still has a lock on disk until `close()`. A stale lock is reclaimed exactly once, only when it is from this host, parseable, and its pid is confirmed dead; a corrupt or foreign-host lock keeps rejecting `duplicate` — deliberately, since an unattributable lock is never deleted.
- **No directory fsync.** `append` / `flush` sync file contents but not the parent directory; the durability of a newly created file name after a crash is left to the filesystem.
- **`list()` is O(total bytes).** Computing `lastSeq` reads each full log; there is no index or incremental scan.
- **A zero-byte file is unrecoverable.** An empty `session.vN.jsonl` fails like a corrupt middle line: `read()` / `open()` reject, and `list()` skips it with `unreadable-session`.
- **`close()` racing an in-flight `append`.** An `append` that was queued but had not started fails the second `closed` check inside the queue; the normal "await every append, then close" usage never hits it.
- **No Windows-specific primitive.** Cross-process exclusion relies on the atomic-create semantics of `open(..., 'wx')`.

## Development

```bash
pnpm --filter dsh-invest-executor-session-persistence-jsonl exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-persistence-jsonl exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run
```

Related documents:

- Spec: [`docs/invest/index.html`](../../../docs/invest/index.html) §08.4 (why executor implements its own JSONL instead of reusing `ctx.sessionPersistence`), §09 / §09.1 (the two directory trees and the per-path table)
- Plan: [`2026-11-21-invest-executor-03-session-persistence-jsonl.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-03-session-persistence-jsonl.md)
- Upstream interface: [`../dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence)
- Upstream format: [`../dsh-invest-executor-session-format`](../dsh-invest-executor-session-format)
- Neighbouring packages: [`../dsh-invest-executor-session`](../dsh-invest-executor-session) (session id / header / state machine), [`../dsh-invest-executor-session-projection`](../dsh-invest-executor-session-projection) (pure folds over the log)
