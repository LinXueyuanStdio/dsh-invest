/**
 * 一级导航偏好的 SQLite 存储：**全局** `<home>/.dsh-invest/preferences.sqlite`。
 *
 * ## 为什么不是 settings.json
 *
 * 导航偏好按**行**改（加一个插件页面、把某一项隐藏、拖动顺序），如果塞进
 * `settings.json`，每次保存都要把整份设置读出来、合并、再覆盖写回去 —— 两次并发
 * 保存会互相覆盖，而「我刚拖的顺序丢了」没有任何痕迹。这里一张窄表、一行一个
 * 页面，UPSERT 只碰被提交的行。
 *
 * ## 为什么在全局而不是工作区
 *
 * 顺序与显隐是「这台机器上的我」：换工作区不该换一套导航（与主题/语言同一条
 * 边界，见 `docs/architecture/12-user-data.md` §6）。所以文件挂在 home 下，路由
 * 也不带工作区线索。
 *
 * ## 表
 *
 * ```sql
 * CREATE TABLE nav_preferences (
 *   page_id    TEXT    NOT NULL PRIMARY KEY,  -- 页面 id = ui.ensure 的 path
 *   position   INTEGER NOT NULL,              -- 完整列表里的位置(0 起;隐藏项也占位)
 *   visible    INTEGER NOT NULL CHECK (visible IN (0, 1)),
 *   updated_at INTEGER NOT NULL               -- 最近一次保存(epoch ms)
 * );
 * CREATE INDEX nav_preferences_order ON nav_preferences(position, page_id);
 * ```
 *
 * `page_id` 是主键：一个页面一行，重复保存是 UPSERT。未知 id（插件暂时卸载）**不删**，
 * 重装后还能恢复用户的显隐/顺序。`PRAGMA user_version` 就是 schema 版本。
 *
 * @module dsh-invest/host/nav/store
 */

import { mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describeError } from '../../shared/errors.ts';
import {
  NAV_PREFERENCE_SCHEMA_VERSION,
  normalizeNavPreferenceInput,
  normalizeNavPreferencesDocument,
  type NavPreferenceInput,
  type NavPreferencesDocument,
} from '../../shared/nav.ts';

/** 导航偏好存储。 */
export interface NavPreferencesStore {
  /** 数据库文件的绝对路径（诊断/测试用）。 */
  readonly file: string;
  /** 读全部行；空表返回 `pages: []`。 */
  read(): Promise<NavPreferencesDocument>;
  /**
   * 把一次提交写成行（数组顺序即 position）。
   * @param pages - 已通过 `normalizeNavPreferenceInput` 的页面数组。
   * @param at - 写入时刻（缺省 now）。
   * @returns 写后重读的完整文档。
   */
  write(pages: readonly NavPreferenceInput[], at?: number): Promise<NavPreferencesDocument>;
  /** 释放连接。 */
  close(): void;
}

/** 构造参数。 */
export interface NavPreferencesStoreOptions {
  /** 数据库文件路径。 */
  readonly file: string;
  /** 诊断出口。 */
  readonly warn?: (message: string) => void;
  /** 时钟（测试用）。 */
  readonly now?: () => number;
}

/** 表结构。`IF NOT EXISTS` 让空库/旧库都能一次性就绪。 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS nav_preferences (
  page_id    TEXT    NOT NULL PRIMARY KEY,
  position   INTEGER NOT NULL,
  visible    INTEGER NOT NULL CHECK (visible IN (0, 1)),
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS nav_preferences_order ON nav_preferences(position, page_id);
`;

/** SQLite 行（`DatabaseSync` 返回的是无类型记录）。 */
type Row = Record<string, unknown>;

/**
 * 造一个导航偏好存储。打开是**懒**的：`apply` 期间不碰磁盘。
 * @param options - 见 {@link NavPreferencesStoreOptions}。
 * @returns 存储。
 */
export function createNavPreferencesStore(options: NavPreferencesStoreOptions): NavPreferencesStore {
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  const now = options.now ?? (() => Date.now());
  let db: DatabaseSync | undefined;
  let failed = false;

  /** 另一个实例握着写锁：等下一轮，不能把好库当坏库改名。 */
  function isBusy(error: unknown): boolean {
    const text = String((error as { message?: unknown } | undefined)?.message ?? error);
    return /locked|busy|SQLITE_BUSY/i.test(text);
  }

  /** 打开并建表；失败时把坏库挪开再建一次。 */
  function open(): DatabaseSync | undefined {
    if (db !== undefined) return db;
    if (failed) return undefined;
    try {
      mkdirSync(dirname(options.file), { recursive: true });
      db = fresh();
      return db;
    } catch (error) {
      if (isBusy(error)) {
        warn(`[dsh-invest] 导航偏好数据库被占用，本次跳过（${options.file}）：${describeError(error)}`);
        return undefined;
      }
      warn(`[dsh-invest] 打开导航偏好数据库失败，准备重建（${options.file}）：${describeError(error)}`);
      // WAL 模式会带 -wal / -shm 两个旁车；只挪主文件会让新库继承旧旁车。
      const stamp = now();
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          renameSync(`${options.file}${suffix}`, `${options.file}${suffix}.corrupt-${stamp}`);
        } catch {
          /* 没有这个文件/挪不动：下面直接重建 */
        }
      }
      try {
        db = fresh();
        return db;
      } catch (second) {
        failed = true;
        warn(`[dsh-invest] 重建导航偏好数据库失败（${options.file}）：${describeError(second)}`);
        return undefined;
      }
    }
  }

  /** 建连接 + 建表 + 版本。 */
  function fresh(): DatabaseSync {
    const database = new DatabaseSync(options.file);
    try {
      database.exec(
        'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;',
      );
      database.exec(SCHEMA);
      const row = database.prepare('PRAGMA user_version').get() as Row | undefined;
      const version = Number(row?.['user_version'] ?? 0);
      if (version > NAV_PREFERENCE_SCHEMA_VERSION) {
        warn(
          `[dsh-invest] 导航偏好数据库版本 ${version} 高于本代码的 `
          + `${NAV_PREFERENCE_SCHEMA_VERSION}；只读写已知列（${options.file}）`,
        );
      } else if (version < NAV_PREFERENCE_SCHEMA_VERSION) {
        database.exec(`PRAGMA user_version = ${NAV_PREFERENCE_SCHEMA_VERSION}`);
      }
      return database;
    } catch (error) {
      try {
        database.close();
      } catch {
        /* 已经关掉了 */
      }
      throw error;
    }
  }

  /** 读全部行。 */
  function readAll(database: DatabaseSync): NavPreferencesDocument {
    const rows = database
      .prepare('SELECT page_id, position, visible, updated_at FROM nav_preferences ORDER BY position, page_id')
      .all() as Row[];
    return normalizeNavPreferencesDocument({
      pages: rows.map((row) => ({
        id: row['page_id'],
        position: row['position'],
        visible: Number(row['visible']) === 1,
        updatedAt: row['updated_at'],
      })),
    });
  }

  return {
    file: options.file,

    async read() {
      const database = open();
      if (database === undefined) return normalizeNavPreferencesDocument(undefined);
      try {
        return readAll(database);
      } catch (error) {
        warn(`[dsh-invest] 读取导航偏好失败（${options.file}）：${describeError(error)}`);
        return normalizeNavPreferencesDocument(undefined);
      }
    },

    async write(pages, at) {
      const checked = normalizeNavPreferenceInput({ pages });
      if (!checked.ok) throw new Error(checked.message);
      const database = open();
      if (database === undefined) throw new Error('导航偏好数据库不可用。');
      const stamp = at ?? now();
      const upsert = database.prepare(
        'INSERT INTO nav_preferences(page_id, position, visible, updated_at)'
        + ' VALUES(?, ?, ?, ?)'
        + ' ON CONFLICT(page_id) DO UPDATE SET'
        + ' position=excluded.position, visible=excluded.visible, updated_at=excluded.updated_at',
      );
      database.exec('BEGIN IMMEDIATE');
      try {
        checked.pages.forEach((page, index) => {
          upsert.run(page.id, index, page.visible ? 1 : 0, stamp);
        });
        database.exec('COMMIT');
      } catch (error) {
        try {
          database.exec('ROLLBACK');
        } catch {
          /* 事务已经结束 */
        }
        throw error;
      }
      return readAll(database);
    },

    close() {
      const database = db;
      db = undefined;
      if (database === undefined) return;
      try {
        database.close();
      } catch {
        /* 已经关掉了 */
      }
    },
  };
}
