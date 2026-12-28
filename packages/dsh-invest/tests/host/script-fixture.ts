import type { ScriptEngine, ScriptBar, ScriptParameters, ScriptSnapshot } from '../../src/shared/indicator/engine.ts';

export type BuildSnapshot = (source: string, bars: readonly ScriptBar[], parameters?: ScriptParameters) => Promise<ScriptSnapshot>;

export function fixtureEngine(build: BuildSnapshot): ScriptEngine {
  return {
    language: 'pine', side: 'host',
    capabilities: { streaming: true, inputs: true, visibleRange: true, props: true },
    async prepare(source, parameters) {
      return { token: { source, parameters }, kind: source.includes('strategy(') ? 'strategy' : 'indicator',
        inputs: [], props: [], reactsToViewport: false };
    },
    async execute({ prepared, bars }) {
      const { source, parameters } = prepared.token as { source: string; parameters: ScriptParameters };
      const history = [...bars];
      let output = await build(source, history, parameters);
      return {
        snapshot: () => output,
        async notifyBars(delta) {
          for (const bar of delta) {
            if (history.at(-1)?.time === bar.time) history.pop();
            history.push(bar);
          }
          output = await build(source, history, parameters);
        },
        async update() {}, async setVisibleRange() {}, stop() {},
      };
    },
  };
}
