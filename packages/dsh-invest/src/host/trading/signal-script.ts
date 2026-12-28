/**
 * 策略的信号脚本 `strategies/<slug>/signal.pine`。
 *
 * 为什么是文件而不是 `Strategy` 字段:脚本是**可执行资产**,与 `strategy.md` 同级,
 * 用户/Agent 都会改它;放进 `strategies.json` 会让每一次改脚本都变成一次集合写入
 * 与 revision 冲突,还会让里面的换行/引号在 JSON 里变得难读。目录归属沿用
 * {@link ./strategy-document.ts} 的规则。
 *
 * 这里只保存脚本与建议参数。交易会话的输出选择与解释由 script-binding 负责。
 *
 * @module dsh-invest/host/trading/signal-script
 */

import type { Strategy } from '../../shared/trading/index.ts';
import type { FileStore } from './file-store.ts';
import { canonicalTimeframe } from '../../shared/market/time.ts';
import { strategyDirectory } from './strategy-document.ts';

/** 信号脚本文件名。 */
export const SIGNAL_SCRIPT_FILE = 'signal.pine';
/** 信号脚本的配置文件名。 */
export const SIGNAL_CONFIG_FILE = 'signal.json';
/** 缺省周期:与价格轮询一致(1 分钟)；契约写法。 */
export const DEFAULT_SIGNAL_TIMEFRAME = '1m';
/** 存在策略里的建议输出名。 */
export const DEFAULT_SIGNAL_PLOT = 'signal';
/** 脚本长度上限(字符)。超过它的多半是贴错了文件。 */
export const MAX_SIGNAL_SCRIPT_CHARS = 20_000;
/** 一次计算最多产生多少条信号:断线补历史时不要用一堆过期信号刷屏。 */
const MAX_TRANSITIONS = 50;

/** 信号脚本的配置(与脚本同目录的 `signal.json`)。 */
export interface SignalScriptConfig {
  /** 契约周期写法（N+单位，如 `'1m'` / `'1h'` / `'1y'`）。 */
  readonly timeframe: string;
  /** 读哪条 `plot` 的标题。 */
  readonly plot: string;
}

/** 读到的信号脚本。 */
export interface StrategySignalScript {
  readonly path: string;
  readonly script: string;
  readonly config: SignalScriptConfig;
}

/** 写脚本的输入。 */
export interface WriteSignalScriptInput {
  readonly script: string;
  readonly timeframe?: string;
  readonly plot?: string;
}

/** 策略目录下的信号脚本路径。 */
export function signalScriptPath(strategy: Strategy): string {
  return `${strategyDirectory(strategy)}/${SIGNAL_SCRIPT_FILE}`;
}

/** 策略目录下的信号配置文件路径。 */
export function signalConfigPath(strategy: Strategy): string {
  return `${strategyDirectory(strategy)}/${SIGNAL_CONFIG_FILE}`;
}

/** 文件不存在是「还没有脚本」,不是读取失败。 */
function missing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

interface CachedSignal {
  readonly scriptId: string;
  readonly configId: string;
  readonly value: StrategySignalScript | undefined;
}

/*
 * 列表/详情/盯盘每秒都可能读脚本与配置；按两份文件的 stat 身份缓存。
 * store 是「一个工作区一个运行时」，所以外层按 store 实例隔离，路径仍是 store 内 key。
 */
const scripts = new WeakMap<FileStore, Map<string, CachedSignal>>();

function cacheOf(store: FileStore): Map<string, CachedSignal> {
  let cache = scripts.get(store);
  if (cache === undefined) {
    cache = new Map();
    scripts.set(store, cache);
  }
  return cache;
}

/** 一份文件的 stat 身份；ENOENT 也返回稳定值，文件出现后自然失配。 */
async function identityOf(store: FileStore, path: string): Promise<string> {
  try {
    const info = await store.stat(path);
    return `${info.mtimeMs}:${info.size}`;
  } catch (error) {
    if (missing(error)) return 'missing';
    throw error;
  }
}

function copyOf(value: StrategySignalScript): StrategySignalScript {
  return { path: value.path, script: value.script, config: { ...value.config } };
}

/**
 * 读配置,坏值降级成默认而**不抛**。
 *
 * `signal.json` 是给人/agent 手改的文件:一个拼错的周期不该让整条策略的推送消失,
 * 降级成 1 分钟并继续跑,比让它静默失效好。
 * @param raw - 解析后的 JSON。
 * @returns 规整后的配置。
 */
export function parseSignalConfig(raw: unknown): SignalScriptConfig {
  const record = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const timeframe = typeof record['timeframe'] === 'string'
    ? canonicalTimeframe(record['timeframe']) ?? DEFAULT_SIGNAL_TIMEFRAME
    : DEFAULT_SIGNAL_TIMEFRAME;
  const plot = typeof record['plot'] === 'string'
    && record['plot'].trim() !== ''
    && record['plot'].trim().length <= 64
    ? record['plot'].trim()
    : DEFAULT_SIGNAL_PLOT;
  return { timeframe, plot };
}

/**
 * 读一个策略的信号脚本;没有脚本时返回 undefined。
 * @param store - 文件存储。
 * @param strategy - 策略。
 * @returns 脚本与配置,或 undefined。
 */
export async function readSignalScript(
  store: FileStore,
  strategy: Strategy,
): Promise<StrategySignalScript | undefined> {
  const path = signalScriptPath(strategy);
  const configPath = signalConfigPath(strategy);
  const cache = cacheOf(store);
  const [scriptId, configId] = await Promise.all([
    identityOf(store, path),
    identityOf(store, configPath),
  ]);
  const cached = cache.get(path);
  if (cached !== undefined && cached.scriptId === scriptId && cached.configId === configId) {
    return cached.value === undefined ? undefined : copyOf(cached.value);
  }
  let script: string;
  try {
    script = await store.readText(path);
  } catch (error) {
    if (missing(error)) {
      cache.set(path, { scriptId, configId, value: undefined });
      return undefined;
    }
    throw error;
  }
  let config: SignalScriptConfig = { timeframe: DEFAULT_SIGNAL_TIMEFRAME, plot: DEFAULT_SIGNAL_PLOT };
  try {
    config = parseSignalConfig(JSON.parse(await store.readText(configPath)));
  } catch (error) {
    // 缺配置或坏 JSON 都按默认值跑:脚本本身仍然是有效的。
    if (!missing(error) && !(error instanceof SyntaxError)) throw error;
  }
  const value = { path, script, config };
  cache.set(path, { scriptId, configId, value });
  return copyOf(value);
}

/**
 * 写一个策略的信号脚本(脚本与配置一起落盘)。
 *
 * 配置写在脚本**之后**:先有脚本、再改配置,中途失败最多是「用旧周期跑新脚本」,
 * 而不是「指向一个不存在的脚本」。
 * @param store - 文件存储。
 * @param strategy - 策略。
 * @param input - 脚本与可选配置。
 * @returns 落盘后的内容。
 */
export async function writeSignalScript(
  store: FileStore,
  strategy: Strategy,
  input: WriteSignalScriptInput,
): Promise<StrategySignalScript> {
  const script = input.script;
  if (script.trim() === '') throw new Error('signal script is empty');
  if (script.length > MAX_SIGNAL_SCRIPT_CHARS) {
    throw new Error(`signal script is too long (${script.length} > ${MAX_SIGNAL_SCRIPT_CHARS})`);
  }
  const timeframe = canonicalTimeframe(input.timeframe?.trim() ?? DEFAULT_SIGNAL_TIMEFRAME);
  if (timeframe === undefined) {
    throw new Error(`signal timeframe is invalid: ${input.timeframe ?? ''}(用 1m / 5m / 1h / 1d / 1w / 1M / 1y 这类契约周期)`);
  }
  const plot = input.plot?.trim() ?? DEFAULT_SIGNAL_PLOT;
  if (plot === '' || plot.length > 64) throw new Error('signal plot is invalid');
  const config: SignalScriptConfig = { timeframe, plot };
  const normalized = script.endsWith('\n') ? script : `${script}\n`;
  await store.replace(signalScriptPath(strategy), normalized);
  await store.replace(signalConfigPath(strategy), `${JSON.stringify(config, null, 2)}\n`);
  cacheOf(store).delete(signalScriptPath(strategy));
  return { path: signalScriptPath(strategy), script: normalized, config };
}

/**
 * 删除信号脚本与配置。
 * @param store - 文件存储。
 * @param strategy - 策略。
 * @returns 是否真的删掉了脚本。
 */
export async function removeSignalScript(store: FileStore, strategy: Strategy): Promise<boolean> {
  let removed = false;
  for (const path of [signalScriptPath(strategy), signalConfigPath(strategy)]) {
    try {
      await store.remove(path);
      removed = true;
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  cacheOf(store).delete(signalScriptPath(strategy));
  return removed;
}
