/**
 * 账户密钥的本地存储。
 *
 * 与 `accounts.json` / journal / audit **分开**：账户文件只保存账户配置，密钥只存在
 * 这份 `credentials.json` 里，写入后 chmod 0600。HTTP/agent 的读取路径永远不返回它；
 * 只有执行器在真正下单/探测/对账时由 runtime 注入。
 *
 * 这是本地文件，不是系统钥匙串：能读工作区文件的人就能读它。UI 会明确提示。
 *
 * @module dsh-invest/host/trading/secret-store
 */

import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import type { ExecutionMode } from '../../shared/trading/index.ts';
import type { FileStore } from './file-store.ts';

/** 一份账户密钥。 */
export type SecretValues = Readonly<Record<string, string>>;

interface SecretFile {
  schemaVersion: 1;
  accounts: Record<string, Partial<Record<ExecutionMode, Record<string, string>>>>;
}

/** 密钥存储。 */
export interface SecretStore {
  /** 读某账户某模式的密钥。 */
  get(accountId: string, mode: ExecutionMode): Promise<SecretValues | undefined>;
  /** 写入/合并密钥；空字符串值会保留原值（UI 留空 = 不改）。 */
  set(accountId: string, mode: ExecutionMode, values: Readonly<Record<string, string>>): Promise<void>;
  /** 删除账户的全部密钥。 */
  remove(accountId: string): Promise<void>;
}

/**
 * 造一个密钥存储。
 * @param store - 文件层。
 * @param root - 工作区数据根（chmod 用）。
 * @returns 存储。
 */
export function createSecretStore(store: FileStore, root: string): SecretStore {
  const path = 'credentials.json';
  const filePath = join(root, path);
  let cache: SecretFile | undefined;

  async function load(): Promise<SecretFile> {
    if (cache !== undefined) return cache;
    try {
      const parsed = JSON.parse(await store.readText(path)) as unknown;
      const record = typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {};
      const accounts = typeof record['accounts'] === 'object' && record['accounts'] !== null
        ? record['accounts'] as SecretFile['accounts']
        : {};
      cache = { schemaVersion: 1, accounts };
    } catch {
      cache = { schemaVersion: 1, accounts: {} };
    }
    return cache;
  }

  async function persist(next: SecretFile): Promise<void> {
    await store.replace(path, `${JSON.stringify(next, null, 2)}\n`);
    // 文件可能被 umask 放宽；写完后显式收紧。
    await chmod(filePath, 0o600).catch(() => {});
    cache = next;
  }

  return {
    async get(accountId, mode) {
      const file = await load();
      const values = file.accounts[accountId]?.[mode];
      return values === undefined ? undefined : { ...values };
    },

    async set(accountId, mode, values) {
      const file = await load();
      const current = file.accounts[accountId]?.[mode] ?? {};
      const merged: Record<string, string> = { ...current };
      for (const [key, value] of Object.entries(values)) {
        if (value.trim() !== '') merged[key] = value;
      }
      await persist({
        schemaVersion: 1,
        accounts: {
          ...file.accounts,
          [accountId]: { ...file.accounts[accountId], [mode]: merged },
        },
      });
    },

    async remove(accountId) {
      const file = await load();
      if (file.accounts[accountId] === undefined) return;
      const accounts = { ...file.accounts };
      delete accounts[accountId];
      await persist({ schemaVersion: 1, accounts });
    },
  };
}
