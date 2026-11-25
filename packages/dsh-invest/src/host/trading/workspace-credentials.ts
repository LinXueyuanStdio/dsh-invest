/**
 * 工作区级凭据层：工作区设置 > 工作区 `.env` > 启动环境 > 继承的全局凭据。
 *
 * 官方凭据域是**全局**的；同一个 DSH 里两个工作区应该能各自配一把 Key。这里不改
 * provider 的读取协议，只在 `CredentialSeam` 前面加一层：provider 照旧 resolve
 * 名字，先命中的那层胜出。
 *
 * 工作区设置落在 `<workspace>/.dsh-invest/provider-credentials.json`（已 gitignore，
 * 0600）；工作区 `.env` 是 `<workspace>/.env`。两处都只按引用名存值，不碰 provider
 * 字段名。
 *
 * @module dsh-invest/host/trading/workspace-credentials
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 一次解析的结果；`source` 只给诊断/界面。 */
export interface WorkspaceSecret {
  readonly value: string;
  readonly source: 'workspace' | 'workspace-env';
}

/** 工作区凭据层。 */
export interface WorkspaceCredentials {
  resolve(ref: string): Promise<WorkspaceSecret | undefined>;
  set(ref: string, value: string): Promise<void>;
  unset(ref: string): Promise<void>;
}

/** 文件形状；版本化是为了以后能迁移。 */
interface SecretFile {
  readonly version: 1;
  readonly refs: Record<string, string>;
}

const FILE_NAME = 'provider-credentials.json';

/** 掩码：短值全掩，长值留末四位。 */
export function maskWorkspaceSecret(value: string): string {
  return value.length <= 8 ? '••••' : `••••${value.slice(-4)}`;
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 读 `.env`（同步：解析器可能被同步的诊断路径调用）。 */
function dotenvOf(root: string): Record<string, string> {
  let text: string;
  try {
    text = readFileSync(join(root, '.env'), 'utf8');
  } catch {
    return {};
  }
  const values: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(line);
    if (match === null) continue;
    const key = match[1];
    const rawValue = match[2];
    if (key === undefined || rawValue === undefined) continue;
    let value = rawValue.trim();
    if ((value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value !== '') values[key] = value;
  }
  return values;
}

/** 读设置文件；坏文件当空（不覆盖、不把旧值清掉）。 */
async function readFileOf(root: string): Promise<SecretFile> {
  let raw: string;
  try {
    raw = await readFile(join(root, '.dsh-invest', FILE_NAME), 'utf8');
  } catch {
    return { version: 1, refs: {} };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { version: 1, refs: {} };
    const refs = (parsed as { refs?: unknown }).refs;
    if (typeof refs !== 'object' || refs === null) return { version: 1, refs: {} };
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(refs)) {
      const text = textOf(value);
      if (text !== undefined) clean[key] = text;
    }
    return { version: 1, refs: clean };
  } catch {
    return { version: 1, refs: {} };
  }
}

/** 写设置文件：临时文件 + rename，权限 0600。 */
async function writeFileOf(root: string, file: SecretFile): Promise<void> {
  const dir = join(root, '.dsh-invest');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const target = join(dir, FILE_NAME);
  const temp = `${target}.${String(process.pid)}.tmp`;
  await writeFile(temp, `${JSON.stringify(file, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await rename(temp, target);
}

/**
 * 造一个工作区凭据层。
 * @param rootOf - 当前工作区根；返回 undefined 表示没有工作区（只用全局层）。
 * @returns 凭据层。
 */
export function createWorkspaceCredentials(rootOf: () => string | undefined): WorkspaceCredentials {
  /*
   * 配置页会一次读几百个 provider；每个 secret 都摸一遍磁盘会把列表拖过 HTTP
   * 超时。设置与 `.env` 都是用户手动改的，短 TTL 足够；写入路径立即刷新缓存。
   */
  const TTL_MS = 1_000;
  let fileCache: { readonly root: string; readonly at: number; readonly file: SecretFile } | undefined;

  const fileOf = async (root: string): Promise<SecretFile> => {
    const now = Date.now();
    if (fileCache !== undefined && fileCache.root === root && now - fileCache.at < TTL_MS) return fileCache.file;
    const file = await readFileOf(root);
    fileCache = { root, at: now, file };
    return file;
  };
  const remember = (root: string, file: SecretFile): void => {
    fileCache = { root, at: Date.now(), file };
  };

  return {
    async resolve(ref) {
      const root = rootOf();
      if (root === undefined) return undefined;
      const stored = (await fileOf(root)).refs[ref];
      if (stored !== undefined) return { value: stored, source: 'workspace' };
      const env = dotenvOf(root)[ref];
      if (env !== undefined) return { value: env, source: 'workspace-env' };
      return undefined;
    },

    async set(ref, value) {
      const root = rootOf();
      if (root === undefined) return;
      fileCache = undefined;
      const file = await fileOf(root);
      file.refs[ref] = value;
      await writeFileOf(root, file);
      remember(root, file);
    },

    async unset(ref) {
      const root = rootOf();
      if (root === undefined) return;
      fileCache = undefined;
      const file = await fileOf(root);
      if (!Object.hasOwn(file.refs, ref)) return;
      delete file.refs[ref];
      await writeFileOf(root, file);
      remember(root, file);
    },
  };
}

/** 当前进程的工作区根；没有显式覆盖就是 cwd。 */
export function processWorkspaceRoot(): string | undefined {
  const raw = process.env.DSH_INVEST_WORKSPACE;
  return raw === undefined || raw.trim() === '' ? process.cwd() : raw;
}

/** 一个进程级工作区层（provider 配置与数据读取共用）。 */
export function createProcessWorkspaceCredentials(): WorkspaceCredentials {
  return createWorkspaceCredentials(() => processWorkspaceRoot());
}

/** 诊断文件名。 */
export const WORKSPACE_SECRETS_FILE = FILE_NAME;

/** 目录名（导出给测试断言路径）。 */
export const WORKSPACE_SECRETS_DIR = '.dsh-invest';

/** 把文件位置写清楚（不上报值）。 */
export function workspaceSecretsPath(root: string): string {
  return join(root, WORKSPACE_SECRETS_DIR, WORKSPACE_SECRETS_FILE);
}

