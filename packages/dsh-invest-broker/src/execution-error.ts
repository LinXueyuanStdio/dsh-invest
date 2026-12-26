/** 与核心 order-gate 和 Binance 一致。只允许固定诊断，绝不透传券商响应、凭据或 SDK 异常。 */
export type ExecutionErrorCode = 'unauthorized' | 'not-covered' | 'rejected' | 'venue-error' | 'unknown';

const safe = Symbol('broker-execution-error');

export function executionError(code: ExecutionErrorCode, message: string) {
  return Object.assign(new Error(message), { name: 'ExecutionError', code, [safe]: true as const });
}

export function isExecutionError(error: unknown): error is ReturnType<typeof executionError> {
  return error instanceof Error && safe in error;
}

/** 写请求发出后，网络错误不能被解释为拒单。只有驱动已确认的拒单才可以透传。 */
export async function guarded<T>(phase: 'read' | 'write', run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (isExecutionError(error)) throw error;
    if (phase === 'write')
      throw executionError('unknown', 'Broker request unconfirmed. Check the order before retrying.');
    throw executionError('venue-error', 'Broker query failed or returned incomplete data.');
  }
}
