import type { Indicator } from 'pinets';
import type { ScriptEngine, ScriptParameters, PreparedProgram, ScriptSession } from 'dsh-invest';
import { engineMissingError, normalizeError } from './errors.ts';
import { equityTitle, snapshot, withEquityPlot } from './snapshot.ts';
import { createProvider } from './provider.ts';

interface Program {
  source: string;
  parameters: ScriptParameters;
  indicator: Indicator;
  equityKey?: string;
  runtime: typeof import('pinets');
}

/** 缓存只含绑定过参数的只读 Indicator。运行中的 Context、行情和账本由各会话持有。 */
export function createHostPineEngine(): ScriptEngine {
  const cache = new Map<string, PreparedProgram>();

  async function prepare(source: string, parameters: ScriptParameters = {}): Promise<PreparedProgram> {
    const key = JSON.stringify([source, parameters.inputs, parameters.props]);
    const hit = cache.get(key);
    if (hit) return hit;
    const runtime = await import('pinets').catch(error => { throw engineMissingError(error); });
    try {
      const parsed = new runtime.Indicator(source, parameters.inputs);
      const kind = parsed.getDeclarationType();
      if (!kind) {
        await parsed.resolveImports(null);
        parsed.prepare();
        throw new Error('需要 indicator() 或 strategy() 声明');
      }
      const indicator = kind === 'strategy' ? new runtime.Indicator(withEquityPlot(source), parameters.inputs) : parsed;
      for (const [name, value] of Object.entries(parameters.props ?? {})) indicator.prop[name] = value;
      await indicator.resolveImports(null);
      const compiled = indicator.prepare();
      const token: Program = {
        source, indicator, runtime, parameters: structuredClone(parameters),
        ...(kind === 'strategy' ? { equityKey: equityTitle(source) } : {}),
      };
      const result = {
        kind, token, inputs: indicator.getInputsMeta(), props: indicator.getPropsMeta(),
        reactsToViewport: compiled.usesVisibleRange,
      };
      if (cache.size >= 64) cache.delete(cache.keys().next().value!);
      cache.set(key, result);
      return result;
    } catch (error) { throw normalizeError(error); }
  }

  return {
    language: 'pine', side: 'host',
    capabilities: { streaming: true, visibleRange: true, inputs: true, props: true },
    prepare,
    async execute(request) {
      const { market, signal } = request;
      if (!request.bars.length) throw new Error('脚本没有行情');
      const bars = [...request.bars];
      let prepared = request.prepared;
      let visible = request.visibleRange;
      let stopped = false;
      function check() {
        signal?.throwIfAborted();
        if (stopped) throw new Error('脚本会话已关闭');
      }
      async function start(program: PreparedProgram) {
        check();
        const { runtime, indicator } = program.token as Program;
        const feed = createProvider(runtime, market, bars);
        const pine = new runtime.PineTS(feed.provider, feed.ticker, market.timeframe, bars.length);
        pine.setAlertMode('all');
        if (visible) pine.setVisibleRange(visible.left, visible.right);
        try {
          const ctx = await pine.run(feed.forSession(indicator));
          check();
          feed.check(ctx);
          return { pine, ctx, feed };
        } catch (error) {
          check();
          feed.check();
          const ctx = feed.contract?.stopped(error);
          if (ctx) return { pine, ctx, feed };
          if (['bad-args', 'data-unavailable'].includes((error as { code?: string })?.code ?? '')) throw error;
          throw normalizeError(error);
        } finally {
          await feed.contract?.dispose();
        }
      }
      let state: Awaited<ReturnType<typeof start>> | undefined = await start(prepared);
      const session: ScriptSession = {
        snapshot(select) {
          check();
          const contract = state!.feed.contract?.result();
          const output = snapshot(state!.ctx, bars, (prepared.token as Program).equityKey,
            contract ? { ...select, fields: (select?.fields ?? ['plots', 'warnings']).filter(f => f !== 'strategy') } : select);
          if (contract && (!select?.fields || select.fields.includes('strategy'))) output.strategy = contract;
          if (output.alerts) output.alertConditions = [...state!.feed.conditions];
          return output;
        },
        async notifyBars(delta, abort) {
          check();
          abort?.throwIfAborted();
          if (request.mode === 'static') throw new Error('静态脚本不接受行情更新');
          if (!delta.length) return;
          const { pine, ctx, feed } = state!;
          feed.append(delta);
          for (const bar of delta) {
            if (bar.time === bars.at(-1)!.time) bars.pop();
            bars.push(bar);
          }
          // PineTS 0.13 的二级 Context.updateTail 会错位，跨周期时由原生 run
          // 从会话起点回放。只按实际发生的二级查询决定，不扫描脚本文本。
          if (feed.hasSecondary()) {
            state = await start(prepared);
            abort?.throwIfAborted();
            return;
          }
          const changed = await pine.updateTail(ctx);
          check();
          abort?.throwIfAborted();
          feed.check(ctx);
          if (!changed) throw new Error('PineTS 未接受行情更新');
        },
        async update(next) {
          check();
          const { source, parameters } = prepared.token as Program;
          const candidate = await prepare(source, {
            inputs: { ...parameters.inputs, ...next.inputs }, props: { ...parameters.props, ...next.props },
          });
          state = await start(candidate);
          prepared = candidate;
        },
        async setVisibleRange(range) {
          check();
          visible = range;
          if (prepared.reactsToViewport) state = await start(prepared);
        },
        stop() { stopped = true; state = undefined; bars.length = 0; },
      };
      return session;
    },
  };
}
