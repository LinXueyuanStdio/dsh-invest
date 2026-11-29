import { describe, expect, it } from 'vitest';
import { parseGammaEvents } from '../src/host/events.ts';

describe('parseGammaEvents', () => {
  it('只保留 negRisk 且至少 3 个 market 的事件', () => {
    const events = parseGammaEvents([
      { id: '1', title: 'Fed', negRisk: true, markets: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
      { id: '2', title: 'Binary', negRisk: false, markets: [{ id: 'd' }, { id: 'e' }, { id: 'f' }] },
      { id: '3', title: 'Small', negRisk: true, markets: [{ id: 'g' }, { id: 'h' }] },
    ]);
    expect(events).toMatchObject([{ id: '1', title: 'Fed', marketIds: ['a', 'b', 'c'] }]);
  });

  it('坏形状静默跳过', () => {
    expect(parseGammaEvents(null)).toEqual([]);
    expect(parseGammaEvents([null, { id: 1, title: '', negRisk: true, markets: [] }])).toEqual([]);
  });
});
