import { expect, test } from 'vitest';
import { assertLosslessJson } from 'dsh-invest-executor-session-format';
import { deliverTriggerFire } from '../../../src/host/trading/executor-session-trigger-delivery.ts';

test('legacy market.pine trigger derives position binding and publishes lossless payload', async () => {
  const frames: unknown[] = [];
  const outcome = await deliverTriggerFire({
    sessionId: 'es_1',
    definition: {
      kind: 'market.pine',
      params: {
        scriptId: 'strategy-signal', venue: 'binance', ticker: 'BTC/USDT', market: 'linear-usdt',
        timeframe: '1h', plot: 'signal',
      },
    },
    fire: {
      triggerId: 'trg_1', fireId: 'fire_1', occurrenceKey: 'k', at: 1_000, generation: 1,
      evidence: { state: 'short', value: -1, plot: 'signal', scriptRevision: 1, close: 48_619.8, barTime: 1_000 },
    },
    agents: ['agent-1'],
    publish: async (frame) => { frames.push(frame); return 1; },
  });
  expect(outcome).toBe('injected');
  const frame = frames[0] as { payload: Record<string, unknown>; text: string };
  expect(frame.payload.binding).toEqual({ kind: 'plot', name: 'signal', interpretation: 'position' });
  expect(frame.payload.plot).toBe('signal');
  expect(frame.payload).not.toHaveProperty('channel');
  expect(frame.payload).not.toHaveProperty('instrument');
  expect(() => assertLosslessJson(frame)).not.toThrow();
  expect(frame.text).toContain('转为 空');
});
