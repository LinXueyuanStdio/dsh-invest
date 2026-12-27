import type { ExecutorView, InstrumentRef } from 'dsh-invest-executor-api';
import { resolveSymbolIdentity } from 'dsh-invest-executor-ticket';
import { resolveExecutorUi } from './registry.ts';

export function HistorySymbol({ executor, instrument, fallback }: {
  executor: ExecutorView | undefined;
  instrument: InstrumentRef | undefined;
  fallback: string;
}) {
  const identity = executor && resolveExecutorUi(executor.pluginId, executor.kind).symbolIdentity;
  const symbol = resolveSymbolIdentity(identity, {
    ...(instrument ?? { ticker: fallback }),
    ...(executor && { executor }),
  });
  return (
    <span className="dsh-invest-history-symbol" title={symbol.title}>
      <b>{symbol.name}</b>
      {symbol.code && <small>{symbol.code}</small>}
    </span>
  );
}
