import { mkdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isAbsolute, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  REVIEW_PATH, type BalancePoint, type BalanceSample, type BalanceSeries, type JournalNote,
} from '../shared/review.ts';

const MAX_BODY = 512 * 1024;

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= 1024 && !value.includes('\0');
}

function validSample(value: unknown): value is BalanceSample {
  if (!value || typeof value !== 'object') return false;
  const sample = value as BalanceSample;
  return validId(sample.account) && validId(sample.label)
    && typeof sample.currency === 'string' && sample.currency.length < 64 && !sample.currency.includes('\0')
    && sample.currency !== 'mixed' && Number.isSafeInteger(sample.at) && sample.at > 0
    && sample.at < 8.64e15 && [sample.equity, sample.realized, sample.open].every(Number.isFinite);
}

function validNote(value: unknown): value is JournalNote {
  if (!value || typeof value !== 'object') return false;
  const note = value as JournalNote;
  return validId(note.id) && typeof note.text === 'string' && note.text.length <= 4000 && !note.text.includes('\0')
    && Array.isArray(note.tags) && note.tags.length <= 20
    && note.tags.every((tag) => validId(tag) && tag.length <= 40);
}

/** 同一天只取最后收到的真实账户时点。旧窗口迟到的帧不能覆盖更新的快照。 */
export function createReviewStore(home: string) {
  const root = join(home, 'invest');
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(join(root, 'asset-review.sqlite'));
  try {
    db.exec(`
      PRAGMA busy_timeout=1500;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS balances (
        scope TEXT, account TEXT, label TEXT, currency TEXT, day TEXT, at INTEGER, equity REAL, realized REAL, open REAL,
        PRIMARY KEY(scope,account,currency,day)
      );
      CREATE TABLE IF NOT EXISTS journal (
        scope TEXT, session TEXT, account TEXT, id TEXT, text TEXT, tags TEXT,
        PRIMARY KEY(scope,session,account,id)
      );
    `);
  } catch (error) {
    db.close();
    throw error;
  }
  const insert = db.prepare(`INSERT INTO balances VALUES(?,?,?,?,date(? / 1000,'unixepoch','localtime'),?,?,?,?)
    ON CONFLICT(scope,account,currency,day) DO UPDATE SET label=excluded.label,at=excluded.at,
      equity=excluded.equity,realized=excluded.realized,open=excluded.open WHERE excluded.at>balances.at`);
  return {
    capture(scope: string, samples: readonly BalanceSample[]) {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const s of samples) {
          insert.run(scope, s.account, s.label, s.currency, s.at, s.at, s.equity, s.realized, s.open);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    history(scope: string): BalanceSeries[] {
      const series = new Map<string, Omit<BalanceSeries, 'points'> & { points: BalancePoint[] }>();
      const rows = db.prepare('SELECT account,label,currency,at,equity,realized,open FROM balances WHERE scope=? ORDER BY at DESC').all(scope);
      for (const row of rows as unknown as BalanceSample[]) {
        const { account, label, currency, ...point } = row;
        const key = JSON.stringify([account, currency]);
        const group = series.get(key) ?? { account, label, currency, points: [] };
        group.points.push(point);
        series.set(key, group);
      }
      return [...series.values()].map((series) => ({ ...series, points: series.points.reverse() }));
    },
    write(scope: string, session: string, account: string, note: JournalNote) {
      if (note.text.trim() === '' && !note.tags.length) {
        db.prepare('DELETE FROM journal WHERE scope=? AND session=? AND account=? AND id=?')
          .run(scope, session, account, note.id);
      } else {
        db.prepare('INSERT OR REPLACE INTO journal VALUES(?,?,?,?,?,?)')
          .run(scope, session, account, note.id, note.text, JSON.stringify(note.tags));
      }
    },
    notes(scope: string, session: string, account: string): JournalNote[] {
      const rows = db.prepare('SELECT id,text,tags FROM journal WHERE scope=? AND session=? AND account=?')
        .all(scope, session, account);
      return rows.map((row) => ({ id: String(row.id), text: String(row.text), tags: JSON.parse(String(row.tags)) }));
    },
    close: () => db.close(),
  };
}

type Store = ReturnType<typeof createReviewStore>;
interface ReviewContext {
  get(name: string): unknown;
}

type ReviewSession = { header?: { cwd?: unknown } };

async function sessionWorkspace(ctx: ReviewContext, id: string): Promise<unknown> {
  const sessions = ctx.get('sessions') as { get?(id: string): ReviewSession | undefined } | undefined;
  const cwd = sessions?.get?.(id)?.header?.cwd;
  if (typeof cwd === 'string' && isAbsolute(cwd)) return cwd;
  const query = ctx.get('sessionQuery') as {
    filterSessions?(filters: { kind: 'id'; values: string[] }[]): Promise<readonly ReviewSession[]>;
  } | undefined;
  const rows = await query?.filterSessions?.([{ kind: 'id', values: [id] }]);
  return rows?.[0]?.header?.cwd;
}

export function reviewRoute(store: Store, ctx: ReviewContext) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    if (req.url?.split('?')[0] !== REVIEW_PATH) return false;
    const reply = (code: number, body: object = {}) => {
      res.statusCode = code;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end(JSON.stringify(body));
      return true;
    };
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) return reply(403);
    if (req.method !== 'POST') return reply(405);
    if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return reply(415);
    let body: Record<string, unknown>;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const bytes = Buffer.from(chunk);
        size += bytes.length;
        if (size > MAX_BODY) return reply(413);
        chunks.push(bytes);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!body || typeof body !== 'object') return reply(400);
    } catch { return reply(400); }
    try {
      const sid = req.headers['x-dsh-invest-session'];
      // 工作区只作 SQLite 中的分区键，文件位置永远由宿主确定。
      // 会话已指定却无法解析时拒绝请求，不能用客户端残留的旧工作区读写。
      if (sid !== undefined && !validId(sid)) return reply(400);
      const cwd = sid === undefined ? body.workspace : await sessionWorkspace(ctx, sid);
      if (typeof cwd !== 'string' || !isAbsolute(cwd) || cwd.length > 32_768 || cwd.includes('\0')) return reply(400);
      const scope = resolve(cwd);
      const { op, session, account, note, samples } = body;
      if (op === 'capture') {
        if (!Array.isArray(samples) || !samples.every(validSample)) return reply(400);
        store.capture(scope, samples);
        return reply(200);
      }
      if (op === 'history') return reply(200, { series: store.history(scope) });
      if (!validId(session) || !validId(account)) return reply(400);
      if (op === 'notes') return reply(200, { notes: store.notes(scope, session, account) });
      if (op !== 'write' || !validNote(note)) return reply(400);
      store.write(scope, session, account, note);
      return reply(200);
    } catch { return reply(503); }
  };
}

export function registerReview(ctx: ReviewContext): (() => void) | undefined {
  const home = (ctx.get('invest') as { homeDir?: string } | undefined)?.homeDir;
  const server = ctx.get('webServer') as {
    register?(route: { kind: 'prefix'; path: string; auth: 'required'; handler: ReturnType<typeof reviewRoute> }): void | (() => void);
  } | undefined;
  if (!home || !server?.register) return;
  let store: Store | undefined;
  try {
    store = createReviewStore(home);
    const off = server.register({ kind: 'prefix', path: REVIEW_PATH, auth: 'required', handler: reviewRoute(store, ctx) });
    return () => { try { off?.(); } finally { store?.close(); } };
  } catch {
    store?.close();
    // 只读文件系统或重复注册时保留原有资产能力，界面提示跟踪服务不可用。
    return;
  }
}
