import type { ChartScriptEngine, SubscribeTrades } from 'dsh-invest';
import type { ScriptingEngine } from '@luxalgo/vela';
import { chartFootprints } from '../shared/footprint.ts';

/**
 * 默认的 Worker 可用性探测。
 *
 * 只创建一个空 Blob URL 并立刻 `terminate()`:不 spawn 实际的 pine worker,也不
 * 执行任何脚本。CSP 禁 `blob:`、宿主没有 `Worker`/`Blob`,都会在这里失败 —— 这正是
 * 我们要提前知道的。对象 URL 无论如何都撤销(成功或失败都撤销)。
 * @returns 是否可以用 Worker。
 */
function defaultWorkerAvailable(): boolean {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  let url: string | undefined;
  try {
    url = URL.createObjectURL(new Blob([''], { type: 'text/javascript' }));
    const probe = new Worker(url);
    probe.terminate();
    return true;
  } catch {
    return false;
  } finally {
    if (url !== undefined) URL.revokeObjectURL(url);
  }
}


/** 插件只管理懒加载和资源寿命，执行及上图均由 Vela 接管。 */
export function createPineEngine(options: { worker?: boolean } = {}): ChartScriptEngine {
  let real: (ScriptingEngine & { terminate?(): void }) | undefined;
  let loading: Promise<ScriptingEngine> | undefined;
  let subscribe: SubscribeTrades | undefined;
  let disposed = false;
  const load = async () => {
    const { PineEngine, PineWorkerEngine } = await import('@luxalgo/vela-pinets');
    if (disposed) throw new Error('Pine 引擎已卸载');
    const footprints = chartFootprints((symbol, push) => {
      if (!subscribe) throw new Error('逐笔成交服务不可用');
      return subscribe(symbol, push);
    });
    real = options.worker !== false && defaultWorkerAvailable()
      ? new PineWorkerEngine({ footprints }) : new PineEngine({ footprints });
    return real;
  };
  return {
    language: 'pine',
    side: 'client',
    capabilities: { streaming: true, visibleRange: true, inputs: true, props: true },
    connectTrades(port) { subscribe = port; },
    async prepare(source, instanceId, options) {
      const engine = await (loading ??= load());
      const [prepared, { Indicator }] = await Promise.all([engine.prepare(source, instanceId), import('pinets')]);
      const indicator = new Indicator(source);
      const kind = indicator.getDeclarationType();
      // Vela 的 prepare 只扫描声明和输入。编辑器还需检查未声明的标识符，
      // 使用原生编译器即可，不为校验再执行一次行情。
      if (options?.validate || !kind) indicator.prepare();
      if (!kind) throw new Error('需要 indicator() 或 strategy() 声明');
      return { ...prepared, kind };
    },
    execute(request, handlers) {
      if (!real || disposed) throw new Error('Pine 引擎尚未 prepare');
      return real.execute(request, handlers);
    },
    dispose() {
      disposed = true;
      real?.terminate?.();
      real = undefined;
    },
  };
}
