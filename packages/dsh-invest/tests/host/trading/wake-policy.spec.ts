/**
 * agent 订阅的准入面：整本日志与页面投影不给 agent，行情与两条推面放行。
 *
 * 这里钉的是通道，不是通道里的帧 —— 通道进不来，就不存在「什么事件都推给你」。
 */

import { describe, expect, it } from 'vitest';
import { createExecutorDatasets } from '../../../src/host/trading/executor-datasets.ts';
import {
  AGENT_DATASET_DECISIONS,
  AGENT_KIND_DECISIONS,
  agentDenyOf,
} from '../../../src/host/trading/wake-policy.ts';

describe('kind / dataset 准入', () => {
  it('执行会话的三个 kind 一律不给 agent', () => {
    expect(Object.keys(AGENT_KIND_DECISIONS).sort()).toEqual(['exec-equity', 'exec-journal', 'exec-view']);
    for (const decision of Object.values(AGENT_KIND_DECISIONS)) expect(decision).toBe('deny');
  });

  it('日志与视图按排障面拒绝，信号、执行事件与行情放行', () => {
    expect(agentDenyOf('exec-journal', { sessionId: 'es_1' })).toContain('executor.snapshot');
    expect(agentDenyOf('exec-view', {})).toContain('executor.snapshot');
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:session-journal' })).toContain('executor.snapshot');
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:session-view' })).toContain('executor.snapshot');
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:session-signals' })).toBeUndefined();
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:session-execution-events' })).toBeUndefined();
    expect(agentDenyOf('dataset', { dataset: 'dsh-invest:executor-sessions' })).toBeUndefined();
    expect(agentDenyOf('bars', { symbol: 'BTC/USDT' })).toBeUndefined();
    expect(agentDenyOf('ticker', { symbol: 'BTC/USDT' })).toBeUndefined();
  });

  it('每个执行会话 dataset 都必须有准入决定', () => {
    const providers = createExecutorDatasets({
      sessionsFor: async () => { throw new Error('unused'); },
    });
    for (const provider of providers) {
      expect(Object.keys(AGENT_DATASET_DECISIONS)).toContain(provider.id);
    }
    expect(Object.keys(AGENT_DATASET_DECISIONS).sort()).toEqual([
      'dsh-invest:executor-sessions',
      'dsh-invest:session-execution-events',
      'dsh-invest:session-journal',
      'dsh-invest:session-signals',
      'dsh-invest:session-view',
    ]);
  });
});
