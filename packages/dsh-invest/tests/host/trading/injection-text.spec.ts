import { describe, expect, it } from 'vitest';
import type { MuxSubscriptionDelivery } from '../../../src/host/mux/session-subscriptions.ts';
import { renderSubscriptionText } from '../../../src/host/trading/injection-text.ts';

function frame(patch: Partial<MuxSubscriptionDelivery>): MuxSubscriptionDelivery {
  return { agentSessionId: 'agent-1', subscriptionId: 'sub_1', kind: 'bars', key: {}, payload: {}, ...patch };
}

describe('订阅帧正文', () => {
  it('K 线折成一行，收线帧标出已收线', () => {
    const text = renderSubscriptionText(frame({
      kind: 'bars',
      key: { venue: 'binance', family: 'perp', symbol: 'EWYUSDT', timeframe: '1m' },
      payload: { time: 1_796_699_340_000, open: 147, high: 147.02, low: 146.68, close: 146.78, volume: 919.25 },
      meta: { closed: true },
    }));
    const [subject, body] = text.split('\n');
    expect(subject).toBe('bars binance perp EWYUSDT 1m');
    expect(body).toContain('收 146.78');
    expect(body).toContain('开 147');
    expect(body).toContain('量 919.25');
    expect(body).toContain('已收线');
    expect(body).toContain(new Date(1_796_699_340_000).toISOString());
  });

  it('执行事件只给身份与状态，不带量价费', () => {
    const text = renderSubscriptionText(frame({
      kind: 'dataset',
      key: { dataset: 'dsh-invest:session-execution-events', params: { sessionId: 'es_1' } },
      payload: {
        seq: 30, eventType: 'fill/fill', at: 1_796_699_340_000,
        instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'EWYUSDT' },
        clientOrderId: 'co_1', fillId: 'fl_1',
      },
    }));
    expect(text.split('\n')[0]).toBe('dsh-invest:session-execution-events es_1');
    expect(text).toContain('EWYUSDT binance');
    expect(text).toContain('fill/fill');
    expect(text).toContain('order co_1');
  });

  it('会话列表给条数与前几行', () => {
    const text = renderSubscriptionText(frame({
      kind: 'dataset',
      key: { dataset: 'dsh-invest:executor-sessions' },
      payload: [
        { executorSessionId: 'es_1', status: 'running' },
        { executorSessionId: 'es_2', status: 'stopped' },
        { executorSessionId: 'es_3', status: 'running' },
        { executorSessionId: 'es_4', status: 'running' },
      ],
    }));
    expect(text).toContain('es_1 running');
    expect(text).toContain('共 4 条');
    expect(text).not.toContain('es_4');
  });

  it('其它对象折成 key=value', () => {
    expect(renderSubscriptionText(frame({ kind: 'ticker', key: { venue: 'binance', symbol: 'BTCUSDT' }, payload: { last: 68_412.5, bid: 68_411 } })))
      .toBe('ticker binance BTCUSDT\nlast=68412.5 · bid=68411');
  });
});
