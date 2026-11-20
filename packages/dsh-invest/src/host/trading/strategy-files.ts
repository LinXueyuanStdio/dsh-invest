/**
 * 策略目录的真实清单。
 *
 * 入参是 Strategy，列的是 `strategies/<strategy.slug>/`。这里只有策略目录:
 * 组合没有目录（组合是账本视图，不落盘，见 [18](../../../docs/architecture/18-domain-relations.md)）。
 *
 * 详情页的文件表曾经只画两行写死的条目（`sessions/` 与 `strategy.md`）：那看起来像
 * 一个目录列表，却没有读过磁盘。这里把「目录里到底有什么」交给文件存储回答，
 * 连大小与 mtime 一起带回去；读不到的项目（文件被删、目录还没建）只丢那一格，
 * 不把整张表判成失败。
 *
 * @module dsh-invest/host/trading/strategy-files
 */

import type { Strategy, StrategyFileEntry, StrategyFiles } from '../../shared/trading/index.ts';
import type { FileStore } from './file-store.ts';
import { strategyDirectory } from './strategy-document.ts';

/** 文件不存在是「这一项没有」,不是读取失败。 */
function missing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

/**
 * 列一个策略目录:先 `sessions/`,后 `strategy.md`、`signal.pine` 与 `signal.json`
 * （与详情页的阅读顺序一致）。
 *
 * 目录行的 `updatedAt` 取它下面各 Executor Session 目录 mtime 的最大值 —— 那是「这个目录最后
 * 什么时候被改过」;一个 Executor Session 目录在两次 stat 之间被删掉只跳过它。
 * @param store - 文件存储。
 * @param strategy - 策略。
 * @returns 目录的相对路径与条目。
 */
export async function listStrategyFiles(store: FileStore, strategy: Strategy): Promise<StrategyFiles> {
  const directory = strategyDirectory(strategy);
  const files: StrategyFileEntry[] = [];

  let executorSessions: string[] = [];
  try {
    executorSessions = await store.dirs(`${directory}/sessions`);
  } catch (error) {
    if (!missing(error)) throw error;
  }
  let runsUpdatedAt = 0;
  for (const slug of executorSessions) {
    try {
      const meta = await store.stat(`${directory}/sessions/${slug}`);
      runsUpdatedAt = Math.max(runsUpdatedAt, meta.mtimeMs);
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  files.push({ name: 'sessions/', kind: 'directory', size: 0, entries: executorSessions.length, updatedAt: runsUpdatedAt });

  for (const name of ['strategy.md', 'signal.pine', 'signal.json']) {
    try {
      const meta = await store.stat(`${directory}/${name}`);
      files.push({ name, kind: 'file', size: meta.size, updatedAt: meta.mtimeMs });
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }

  return { path: directory, files };
}
