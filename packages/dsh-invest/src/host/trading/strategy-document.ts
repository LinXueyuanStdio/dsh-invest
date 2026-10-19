/**
 * 策略目录里的 `strategy.md`。
 *
 * 一个 Portfolio 就是一个策略:目录是 `strategies/<portfolio.slug>/`,策略正文是
 * `strategy.md`。正文由用户/Agent 编辑,所以读失败必须是可区分的错误,而不是
 * 返回一段看起来像策略的默认文本并覆盖原文件。
 *
 * @module dsh-invest/host/trading/strategy-document
 */

import type { Portfolio } from '../../shared/trading/index.ts';
import type { FileStore } from './file-store.ts';

/** 一次读取的结果。 */
export interface StrategyDocument {
  readonly path: string;
  readonly markdown: string;
}

/** 策略目录。 */
export function strategyDirectory(portfolio: Portfolio): string {
  return `strategies/${portfolio.slug}`;
}

/** 策略文件相对路径。 */
export function strategyPath(portfolio: Portfolio): string {
  return `${strategyDirectory(portfolio)}/strategy.md`;
}

/** 文件不存在时的默认正文。只用于首次创建,不覆盖已有文件。 */
export function defaultStrategyMarkdown(portfolio: Portfolio): string {
  return `# ${portfolio.name}\n\n<!-- dsh-invest: edit this file to describe the strategy for the agent. -->\n\n- portfolio: ${portfolio.slug}\n`;
}

function missing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

/** 读策略正文;首次访问时创建默认文件。 */
export async function readStrategyDocument(store: FileStore, portfolio: Portfolio): Promise<StrategyDocument> {
  const path = strategyPath(portfolio);
  try {
    return { path, markdown: await store.readText(path) };
  } catch (error) {
    if (!missing(error)) throw error;
  }
  const markdown = defaultStrategyMarkdown(portfolio);
  await store.replace(path, markdown);
  return { path, markdown };
}

/** 写入策略正文;空正文不是合法策略文件。 */
export async function writeStrategyDocument(store: FileStore, portfolio: Portfolio, markdown: string): Promise<StrategyDocument> {
  if (markdown.trim() === '') throw new Error('strategy document is empty');
  const path = strategyPath(portfolio);
  const normalized = markdown.endsWith('\n') ? markdown : `${markdown}\n`;
  await store.replace(path, normalized);
  return { path, markdown: normalized };
}

/** 首次创建 Portfolio 时落一份默认 strategy.md。 */
export async function ensureStrategyDocument(store: FileStore, portfolio: Portfolio): Promise<void> {
  try {
    await store.readText(strategyPath(portfolio));
  } catch (error) {
    if (!missing(error)) throw error;
    await store.replace(strategyPath(portfolio), defaultStrategyMarkdown(portfolio));
  }
}
