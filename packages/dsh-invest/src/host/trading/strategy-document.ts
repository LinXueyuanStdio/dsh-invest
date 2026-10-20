/**
 * 策略目录里的 `strategy.md`。
 *
 * 目录是 `strategies/<strategy.slug>/`,策略正文是 `strategy.md`。正文由用户/Agent
 * 编辑,所以读失败必须是可区分的错误,而不是返回一段看起来像策略的默认文本并
 * 覆盖原文件。组合没有正文:组合是账本视图（[18](../../../docs/architecture/18-domain-relations.md)）。
 *
 * @module dsh-invest/host/trading/strategy-document
 */

import type { Strategy } from '../../shared/trading/index.ts';
import type { FileStore } from './file-store.ts';

/** 一次读取的结果。 */
export interface StrategyDocument {
  readonly path: string;
  readonly markdown: string;
}

/** 策略目录。 */
export function strategyDirectory(strategy: Strategy): string {
  return `strategies/${strategy.slug}`;
}

/** 策略文件相对路径。 */
export function strategyPath(strategy: Strategy): string {
  return `${strategyDirectory(strategy)}/strategy.md`;
}

/** 文件不存在时的默认正文。只用于首次创建,不覆盖已有文件。 */
export function defaultStrategyMarkdown(strategy: Strategy): string {
  return `# ${strategy.name}\n\n<!-- dsh-invest: edit this file to describe the strategy for the agent. -->\n\n- strategy: ${strategy.slug}\n`;
}

function missing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

/** 读策略正文;首次访问时创建默认文件。 */
export async function readStrategyDocument(store: FileStore, strategy: Strategy): Promise<StrategyDocument> {
  const path = strategyPath(strategy);
  try {
    return { path, markdown: await store.readText(path) };
  } catch (error) {
    if (!missing(error)) throw error;
  }
  const markdown = defaultStrategyMarkdown(strategy);
  await store.replace(path, markdown);
  return { path, markdown };
}

/** 写入策略正文;空正文不是合法策略文件。 */
export async function writeStrategyDocument(store: FileStore, strategy: Strategy, markdown: string): Promise<StrategyDocument> {
  if (markdown.trim() === '') throw new Error('strategy document is empty');
  const path = strategyPath(strategy);
  const normalized = markdown.endsWith('\n') ? markdown : `${markdown}\n`;
  await store.replace(path, normalized);
  return { path, markdown: normalized };
}

/** 首次创建 Strategy 时落一份默认 strategy.md。 */
export async function ensureStrategyDocument(store: FileStore, strategy: Strategy): Promise<void> {
  try {
    await store.readText(strategyPath(strategy));
  } catch (error) {
    if (!missing(error)) throw error;
    await store.replace(strategyPath(strategy), defaultStrategyMarkdown(strategy));
  }
}
