import { parseExecutorSessionHeader, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';

/** 所有 persistence 测试共用的有效 header；clock 是必填字段。 */
export function sampleHeader(executorSessionId = 'es_1', createdAt = 1762596180000): ExecutorSessionHeader {
  return parseExecutorSessionHeader({
    type: 'executor-session',
    version: 1,
    executorSessionId,
    createdAt,
    origin: 'human',
    clock: { schedule: { kind: 'every', everyMs: 60_000 } },
    compose: { executors: [{
      executorId: 'paper:binance:spot',
      pluginId: 'binance',
      kind: 'perp',
      mode: 'paper',
      accountId: 'acc-1',
      venue: 'binance',
      accountRef: 'vault:binance-paper-01',
    }] },
    risk: { mode: 'human-approval', limits: {} },
  });
}
