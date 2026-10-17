/**
 * 客户端引擎适配器:把 Pine 接到图表的 `ScriptingEngine` 端口,同时提供批处理
 * `run`(宿主动作与测试用同一条路径)。
 *
 * `velaEngine()` 的返回值是 `unknown`:契约刻意不让核心认识 Vela,核心只把它原样
 * 交给 `vela-controller`。
 *
 * @module dsh-invest-pine/client/engine
 */

import { PineEngine, PineWorkerEngine } from '@luxalgo/vela-pinets';
import type { EngineBar, EngineOutput, InvestEngine } from 'dsh-invest';
import { assertNotAborted, runPine, type RunPineOptions } from '../shared/run.ts';

/** 批处理执行体(默认 `runPine`;用例注入替身)。 */
export interface PineRuntime {
  run(
    script: string,
    bars: readonly EngineBar[],
    opts?: RunPineOptions,
  ): Promise<EngineOutput>;
}

/** 客户端引擎的构造选项。 */
export interface PineEngineOptions {
  /** `false` 跳过 Worker,直接用主线程实现。 */
  worker?: boolean;
  /** 批处理执行体。 */
  runtime?: PineRuntime;
  /**
   * Vela 引擎工厂。参数为 `true` 表示要 Worker 版本,`false` 表示主线程版本。
   *
   * 形状是 `(worker: boolean) => unknown` 而不是两个工厂:回退路径要能复用同一个
   * 构造决策(Worker 不可用时退回主线程),注入点只有一个。
   */
  vela?: (worker: boolean) => unknown;
}

/** 默认工厂:Worker 优先。 */
function defaultVela(worker: boolean): unknown {
  return worker ? new PineWorkerEngine() : new PineEngine();
}

/**
 * 造一个客户端 Pine 引擎。
 * @param options - 构造选项。
 * @returns 注册进 `investEngines` 的引擎。
 */
export function createPineEngine(options: PineEngineOptions = {}): InvestEngine {
  const runtime = options.runtime ?? { run: runPine };
  const createVela = options.vela ?? defaultVela;
  let vela: unknown;
  let built = false;

  /**
   * 懒构造 Vela 引擎,Worker 构造失败时退回主线程。
   *
   * Worker 走 Blob URL,在「CSP 禁止 blob:」「宿主没有 Worker」这类部署里会抛 ——
   * 那时退回主线程仍然可用,而不是让整条指标线消失。
   */
  function buildVela(): unknown {
    const worker = options.worker !== false;
    try {
      return createVela(worker);
    } catch (error) {
      if (!worker) throw error;
      // 每个引擎只构造一次(built 缓存),所以这条告警天然只有一次。
      console.warn(`[dsh-invest-pine] PineWorkerEngine 构造失败,退回主线程 PineEngine:${String(error)}`);
      return createVela(false);
    }
  }

  return {
    language: 'pine',
    side: 'client',
    capabilities: { incremental: true, visibleRange: true, inputs: true },
    // async:同步抛出的中止错误也要以 rejected promise 的形态出现 ——
    // `InvestEngine.run` 的契约是 Promise,调用方不需要再包一层 try。
    async run(script, bars, opts) {
      assertNotAborted(opts?.signal);
      return runtime.run(script, bars, opts);
    },
    velaEngine() {
      if (!built) {
        vela = buildVela();
        built = true;
      }
      return vela;
    },
  };
}
