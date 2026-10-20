/**
 * Run 目录的文件清单。
 *
 * `FileStore.list` 只给文件名,不给 mtime,也不给大小;所以这里的 `updatedAt` 一律
 * 是 0(界面画 `—`),绝不拿 `Date.now()` 冒充「刚更新」。大小走 `read()` 的字节数
 * 而不是 `readText()` 的字符数 —— 后者在 CJK 上会少算一半。
 *
 * 列目录之后、读大小之前被删掉的文件直接丢掉:清单不能声称一个已经不存在的文件。
 * 其余 IO 错误照抛 —— 读不到不是「这个文件不存在」,把它藏起来会让界面撒谎。
 *
 * @module dsh-invest/host/trading/run-files
 */

import type { FileStore } from './file-store.ts';

/** Run 目录里的一个文件。 */
export interface RunFile {
  readonly name: string;
  readonly size: number;
  /** 文件系统 mtime 的占位:FileStore 不暴露它,0 表示「不知道」。 */
  readonly updatedAt: number;
}

/** 读取入参。 */
export interface RunFilesInput {
  readonly store: FileStore;
  /** 相对 store 根目录的 Run 目录。 */
  readonly dir: string;
}

/** Node 错误码;只有 IO 层会带 `code`。 */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * 读一个文件的字节数。
 * @param store - 文件端口。
 * @param rel - 相对 store 根目录的路径。
 * @returns 字节数;文件在两次系统调用之间被删掉时 undefined。
 */
async function sizeOf(store: FileStore, rel: string): Promise<number | undefined> {
  try {
    return (await store.read(rel)).byteLength;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * 列一个 Run 目录。
 *
 * 名字按字典序排序(文件系统的目录顺序不保证稳定),这样同一份目录每次画出来
 * 的行序一致。
 * @param input - store 与 Run 目录。
 * @returns 文件清单;目录为空时是空数组。
 */
export async function listRunFiles(input: RunFilesInput): Promise<readonly RunFile[]> {
  const names = (await input.store.list(input.dir)).sort();
  const files: RunFile[] = [];
  for (const name of names) {
    const size = await sizeOf(input.store, `${input.dir}/${name}`);
    if (size !== undefined) files.push({ name, size, updatedAt: 0 });
  }
  return files;
}
